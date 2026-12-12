import 'reflect-metadata';
import './env-file.ts';

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { logRequests, pipeline, requestId } from '@azerothjs/http';
import { handleShutdownSignals, serve } from '@azerothjs/http/node';
import { manifestOf } from '@azerothjs/http/api';
import type { PageRenderer, PageRoute } from '@azerothjs/kit';

import { buildApi } from './api.ts';
import { buildApp, requestLog } from './app.ts';
import { buildPorts } from './services.ts';
import { dataSource } from './data-source.ts';
import { seedWalletFixtures } from './db/seed-wallets.ts';
import { seedReference } from './db/seed-reference.ts';
import { migrate, migrationSource, targetOf } from './db/migrate.ts';
import { behindTheEntities } from './db/schema.ts';
import { loadServerConfig } from './env.ts';
import { watchBuild } from './http/build-watch.ts';
import { gzipOnTheWay, ownTypes, precompressed } from './http/compression.ts';
import { headersFor } from './http/headers.ts';
import { metricsAt } from './http/metrics.ts';
import { createOps } from './http/ops.ts';
import { SAMPLE_MS } from './ops/measures.ts';
import { createMonitor } from './ops/monitor.ts';
import { poolOf } from './ops/sample.ts';
import { apiRateLimit, publicInviteRateLimit, rewardRateLimit, signInRateLimit } from './http/rate-limit.ts';
import { createServerLogger } from './logger.ts';
import { createChatService } from './domains/chat/service.ts';
import { createFranking } from './domains/chat/franking.ts';
import { createIdentityService } from './domains/identity/service.ts';
import { createSocialService } from './domains/social/service.ts';
import { attachRealtime } from './realtime/gateway.ts';
import { voiceCall } from './domains/table/voice.ts';
import { callRoom } from './domains/call/rooms.ts';
import { CALL_ROOM } from './domains/call/rules.ts';
import { keyedQueue } from './lib/keyed-queue.ts';
import { createHub } from './realtime/hub.ts';
import { HANDSHAKES_A_MINUTE, SOCKETS_MOST, SOCKETS_PER_ACCOUNT } from './realtime/limits.ts';
import { SESSION_TTL_SECONDS } from './http/auth.ts';

const CLIENT_DIR = fileURLToPath(new URL('../.dist-frontend', import.meta.url));

const SSR_ENTRY = new URL('../.dist-server/entry.server.js', import.meta.url);

const BUILT = new URL('../.dist-frontend/.vite/built.json', import.meta.url);

const BUILD_LOOK_MS = 5_000;

/** sysexits' "temporary failure, try again": a supervisor starts the server again, on the new build. */
const REBUILT_EXIT = 75;

const config = loadServerConfig();
const log = createServerLogger(config);

await dataSource.initialize();
log.info('database ready', { pool: config.databasePoolMax });

// The database is brought to the entities before anything reads it, by the start itself
// (db/migrate.ts): built when empty, every migration file not yet applied run in order, and what
// still differs applied and written down as the next version. On its own connection, with a
// migration's time limits.
{
    const migrator = migrationSource(dataSource.options);

    try
    {
        await migrator.initialize();

        const done = await migrate(targetOf(migrator), log);

        if (done.done === 'built')
        {
            log.info('schema built onto an empty database');
        }
        else
        {
            if (done.done === 'adopted')
            {
                log.info('schema versioned from here');
            }
            else if (done.applied.length > 0)
            {
                log.info('migrations applied', { applied: done.applied });
            }

            if (done.changed !== null)
            {
                log.info('schema brought to the entities', { version: done.changed.version, statements: done.changed.statements.slice(0, 20) });
            }
        }
    }
    catch (error)
    {
        const code = (error as { driverError?: { code?: string } }).driverError?.code ?? '';

        log.error('the database could not be brought to this version', {
            reason: error instanceof Error ? error.message : String(error),
            ...(code.startsWith('23') || code.startsWith('22') || code === '42804'
                ? { fix: 'the rows in the database cannot take this change as they are (a NOT NULL column with no default on a table that has rows, a value that does not cast): it was rolled back and nothing moved. Give the column a default in its entity, or add a migration file that moves the rows (npm run migration:new), and start again' }
                : {})
        });
        process.exit(1);
    }
    finally
    {
        if (migrator.isInitialized)
        {
            await migrator.destroy();
        }
    }
}

// The catalogue is part of the product, not development data: every environment needs identical
// rows and the app is broken without them. The upsert is idempotent, so running it on every boot
// is how a deploy picks up a changed blurb without a migration.
try
{
    await seedReference(dataSource);
}
catch (error)
{
    if (behindTheEntities(error))
    {
        log.error('this database is behind the entities', {
            reason: error instanceof Error ? error.message : String(error),
            fix: 'the start could not bring the database to the entities: the warning above names what still differs'
        });
        process.exit(1);
    }

    throw error;
}

log.info('reference catalogue seeded');

// Development only, and it refuses to run anywhere else. Real accounts, signing in through the
// real wallet route, so there is a populated room to look at AND the sealed half of the product
// has a thread it can be seen on.
if (config.env === 'development')
{
    await seedWalletFixtures(dataSource, { origin: config.origin, chainId: config.chainId });
    log.info('development fixtures seeded');
}

// One self-contained SSR bundle carries both the route table and the renderer, so importing it
// gives the kit everything it needs. Only when this process is the one serving the browser -
// under `azeroth dev` vite does that, and there is no bundle to import.
/**
 * The hub, and the ports that tell it what changed.
 *
 * Built in this order on purpose: the hub needs domain services to answer its questions, and
 * `buildPorts` needs the hub to notify after a write. The services are cheap closures over the
 * DataSource, so building a second set here costs nothing and keeps the cycle from existing.
 */
const social = createSocialService(dataSource);
const chat = createChatService(dataSource, social, createFranking(config.secret));
const identity = createIdentityService(dataSource, {
    origin: config.origin,
    chainId: config.chainId,
    rpcUrl: config.rpcUrl,
    sessionTtlSeconds: SESSION_TTL_SECONDS,
    vault: config.vaultAddress,
    telegramBotToken: config.telegramBotToken,
    note: (event, fields, level = 'info') => log[level](event, fields)
});

/** One person's comings and goings in a call's room are written in the order they happened. */
const moves = keyedQueue();

const hub = createHub({
    now: () => Date.now(),
    accountMax: SOCKETS_PER_ACCOUNT,

    async edgesFor(userId)
    {
        const loaded = await social.edgesFor(userId);
        if (loaded === null)
        {
            return { party: { id: userId, isMinor: false, allowStrangerMessages: false, showOnline: false }, handle: userId, friends: new Set(), blocks: new Set(), loadedAt: Date.now() };
        }
        return { ...loaded, loadedAt: Date.now() };
    },

    recipientsOf: (conversationId) => chat.recipients(conversationId),
    aliveSessions: (ids) => identity.aliveSessions(ids),

    touchSeen: (ids) =>
    {
        void social.touchSeen(ids).catch((error) => log.debug('last-seen touch failed', { error }));
    },

    leaving: (ids) =>
    {
        void social.lastSeen(ids).catch((error) => log.debug('last-seen write failed', { error }));
    },

    report: (error, where) => log.error('realtime failure', { where, error }),

    async voiceCall(userId, room)
    {
        if (room.startsWith(CALL_ROOM))
        {
            return await callRoom(dataSource, userId, room);
        }

        const call = await voiceCall(dataSource, userId, room);

        return call === null ? null : { call, held: false, lines: true, most: null };
    },

    voiceMoved: (userId, call, here) =>
    {
        void moves.run(userId, () => ports.jobs.callMoved(userId, call, here))
            .catch((error: unknown) => log.error('realtime failure', { where: 'realtime.call', error }));
    },

    async mayTalk(a, b)
    {
        const [there, back] = await Promise.all([social.mayMessage(a, b), social.mayMessage(b, a)]);
        return there === null && back === null;
    },

    pulse: () => ports.pulse(),

    delivered: (ms) => monitor.delivered(ms)
});

let goingDown = false;

// ONE instance, shared by the API and by the gateway. It used to be built twice here, once for
// the manifest and once inside `buildApp`, and neither survived the expression it was created in.
const ops = createOps();

const monitor = createMonitor({
    now: () => Date.now(),
    sample: () => ports.jobs.sample(),
    sockets: () => hub.size(),
    outboxes: () => hub.outboxes(),
    families: (minutes) => ops.families(minutes),
    familyTotals: () => ops.familyTotals(),
    process: () =>
    {
        const health = ops.health();

        return { uptime: health.uptime, rss: health.rss, heap: health.heap, loop: health.loop, pool: poolOf(dataSource) };
    },
    said: (level, event, fields) => (level === 'error' ? log.error(event, fields) : log.warn(event, fields))
});

const ports = buildPorts(dataSource, config, hub, {
    present: (userIds) => goingDown ? new Set(userIds) : hub.present(userIds),
    online: () => hub.online(),
    calls: () => hub.calls(),
    sockets: () => hub.size(),
    looking: (tableId) => hub.looking(tableId)
}, (event, fields, level = 'info') => log[level](event, fields), undefined, { health: () => ops.health(), watch: monitor });

const emptied = await ports.jobs.emptyCallRooms();

if (emptied > 0)
{
    log.info('everybody out of the call rooms this server starts without', { emptied });
}

const serving = config.servePages;

const ssr = serving
    ? await import(SSR_ENTRY.href)
        .catch((error: unknown) =>
        {
            /*
             * The SSR bundle is built by `npm run build` and imported here at boot. Missing, this
             * throw is the whole of what a deploy sees - so it says which file and which command,
             * rather than leaving an ERR_MODULE_NOT_FOUND pointing into `.dist-server`.
             */
            log.error('the SSR bundle is missing - run `npm run build` before starting', {
                path: fileURLToPath(SSR_ENTRY),
                error
            });

            throw error;
        }) as { routes: PageRoute[]; renderPage: PageRenderer }
    : undefined;

const app = buildApp({
    db: dataSource,
    config,
    log,
    ports,
    observe: ops.observer(logRequests(requestLog(log))),
    pages: ssr === undefined
        ? undefined
        : {
            routes: ssr.routes,
            clientDir: CLIENT_DIR,
            renderer: ssr.renderPage,

            // Embedded into every served page, so the typed client boots synchronously instead
            // of spending a round trip on /api/_manifest before its first call.
            manifest: manifestOf(buildApi(ports)),

            // Negotiated per request from the cookie `setLocale()` writes, then Accept-Language.
            // `prefix` routing is what search engines want and is recorded as broken in
            // AzerothJS/framework-bugs.md #1 - the router has no client half for it.
            locales: { supported: ['en', 'fa', 'ar', 'es', 'pt', 'hi', 'zh', 'ru', 'fr', 'tr'], default: 'en', routing: 'negotiate' }
        }
});

const handler = pipeline(
    app,
    ownTypes,
    requestId(),
    headersFor(config.env === 'production'),
    gzipOnTheWay,
    ...(ssr === undefined ? [] : [precompressed(CLIENT_DIR, ['/assets/', '/world/'])]),

    // Scoped to /api and /ws. Wrapping the whole handler would meter the forty static assets a
    // cold page load pulls, and a visitor would start taking 429s on their own JavaScript.
    apiRateLimit({ limit: config.apiRateMax, trustProxy: config.env === 'production' }),
    signInRateLimit({ apiLimit: config.apiRateMax, trustProxy: config.env === 'production' }),
    publicInviteRateLimit({ apiLimit: config.apiRateMax, trustProxy: config.env === 'production' }),
    rewardRateLimit({ apiLimit: config.apiRateMax, trustProxy: config.env === 'production' }),

    // Inside the limiters, so a guess at the token is metered like any other request.
    metricsAt(config.metricsToken, () => monitor.metrics())
);

const served = await serve(handler, { port: config.port, hostname: config.host });

// IMMEDIATELY after `serve`, with nothing awaited in between: until the upgrade listener is
// registered, an Upgrade-flagged request falls through to `mountPages`' catch-all, and every
// awaited statement here widens that window from a tick into however long the await takes.
const detachRealtime = attachRealtime(served.server, {
    ports,
    hub,
    config,
    log,
    limits: { handshakes: HANDSHAKES_A_MINUTE, sockets: SOCKETS_MOST },
    watch: monitor
});

/**
 * Deletes what has run out.
 *
 * Every minute, because the finest grain the product offers is an hour and a message that outlives
 * its moment by under a minute in the DATABASE has already stopped being served - the read filters
 * on `expires_at` so nobody ever sees one. This is the pass that actually empties the rows.
 *
 * `unref` so it never holds the process open, and one failure is logged rather than thrown: a
 * sweep that cannot run is a housekeeping problem, and taking the server down over it would turn a
 * growing table into an outage.
 */
/**
 * How long the close frames get before the sockets under them are destroyed.
 *
 * A WebSocket close is a small write; a quarter of a second is far longer than it needs on a
 * loopback or a healthy link, and short enough that a restart does not feel stalled. Waiting for
 * every peer to ECHO the close would be the complete answer and is not worth it here - a client
 * that has read the frame already knows the code, which is the whole point.
 */
const GOODBYE_MS = 250;

const expiries = setInterval(() =>
{
    void chat.sweepExpired()
        .then((gone) => { if (gone > 0) { log.info('expired messages swept', { gone }); } })
        .catch((error: unknown) => log.error('expiry sweep failed', { error }))
        .then(() => chat.sweepVoice())
        .then((gone) => { if (gone > 0) { log.info('voice files let go', { gone }); } })
        .catch((error: unknown) => log.error('voice sweep failed', { error }))
        .then(() => chat.sweepFiles())
        .then((gone) => { if (gone > 0) { log.info('chat files let go', { gone }); } })
        .catch((error: unknown) => log.error('file sweep failed', { error }));
}, 60_000);

expiries.unref();

const suspensions = setInterval(() =>
{
    void ports.jobs.liftSuspensions()
        .then((lifted) => { if (lifted > 0) { log.info('suspensions ran out', { lifted }); } })
        .catch((error: unknown) => log.error('suspension sweep failed', { error }));
}, 60_000);

suspensions.unref();

/**
 * Gram deposits: scan the house wallet and credit what arrived. Inert while no house
 * wallet is configured (the sweep answers unavailable without touching the chain),
 * and TON_DEPOSIT_POLL_SECONDS=0 leaves only the player's own refresh button.
 */
const GRAM_DEPOSIT_POLL_MS = (config.tonDepositPollSeconds === '' ? 15 : Number(config.tonDepositPollSeconds)) * 1000;

if (GRAM_DEPOSIT_POLL_MS > 0)
{
    const gramDeposits = setInterval(() =>
    {
        void ports.jobs.sweepGramDeposits()
            .then((sweep) =>
            {
                if (sweep.credited > 0 || sweep.posted > 0)
                {
                    log.info('gram deposits swept', { credited: sweep.credited, posted: sweep.posted });
                }
            })
            .catch((error: unknown) => log.error('gram deposit sweep failed', { error }));
    }, GRAM_DEPOSIT_POLL_MS);

    gramDeposits.unref();
}

/**
 * Gram withdrawal recovery: sends what never broadcast, resolves what did
 * against the chain, and reverses only what provably never landed. Runs
 * whether or not deposits poll, and once soon after boot - a restart is
 * exactly when pending withdrawals need resolving.
 */
const gramWithdrawals = setInterval(() =>
{
    void ports.jobs.sweepGramWithdrawals()
        .then((sweep) =>
        {
            if (sweep.sent > 0 || sweep.failed > 0)
            {
                log.info('gram withdrawals swept', { sent: sweep.sent, failed: sweep.failed, pending: sweep.pending });
            }
        })
        .catch((error: unknown) => log.error('gram withdrawal sweep failed', { error }));
}, 30_000);

gramWithdrawals.unref();
setTimeout(() =>
{
    void ports.jobs.sweepGramWithdrawals()
        .catch((error: unknown) => log.error('gram withdrawal sweep failed', { error }));
}, 5_000).unref();

const TIDY_MS = 24 * 60 * 60 * 1000;

const tidyNow = () =>
{
    void ports.jobs.tidy()
        .then((gone) => log.info('housekeeping', gone))
        .catch((error: unknown) => log.error('housekeeping failed', { error }));
};

const housekeeping = setInterval(tidyNow, TIDY_MS);

housekeeping.unref();
setTimeout(tidyNow, 60_000).unref();

const TURN_SWEEP_MS = 5_000;

const TURN_SWEEP_BUDGET_MS = 4_000;

let turns: NodeJS.Timeout | null = null;

const sweepTurns = () =>
{
    void ports.jobs.sweepTurns(TURN_SWEEP_BUDGET_MS)
        .then(({ played, stuck }) =>
        {
            if (played > 0)
            {
                log.info('expired turns played', { played });
            }

            for (const one of stuck)
            {
                log.error('unplayable match', one);
            }
        })
        .catch((error: unknown) => log.error('turn sweep failed', { error }))
        .finally(() =>
        {
            if (turns !== null)
            {
                turns = setTimeout(sweepTurns, TURN_SWEEP_MS);
                turns.unref();
            }
        });
};

turns = setTimeout(sweepTurns, TURN_SWEEP_MS);
turns.unref();

const TABLE_SWEEP_MS = 30_000;

let tables: NodeJS.Timeout | null = null;

let crowded = false;

const sweepTables = () =>
{
    void ports.jobs.sweepTables()
        .then(({ stoodUp, closed, idle, failed }) =>
        {
            if (stoodUp > 0)
            {
                log.info('absent players stood up', { stoodUp, closed });
            }

            if (idle > 0)
            {
                log.info('idle tables closed', { idle });
            }

            for (const one of failed)
            {
                log.error('chair not freed', one);
            }
        })
        .then(async () =>
        {
            const games = await ports.jobs.waiting();

            if (games.length > 0)
            {
                log.info('waiting for a game', { games });
            }

            const others = await ports.jobs.otherServers();

            if (others > 0 && !crowded)
            {
                log.warn('another server is using this database, and players on two servers cannot find, hear or reach each other: run one server per database', { others });
            }

            crowded = others > 0;
        })
        .catch((error: unknown) => log.error('table sweep failed', { error }))
        .finally(() =>
        {
            if (tables !== null)
            {
                tables = setTimeout(sweepTables, TABLE_SWEEP_MS);
                tables.unref();
            }
        });
};

tables = setTimeout(sweepTables, TABLE_SWEEP_MS);
tables.unref();

const TOURNAMENT_SWEEP_MS = 5_000;

let tournamentSweep: NodeJS.Timeout | null = null;

const sweepTournaments = () =>
{
    void ports.jobs.sweepTournaments()
        .then(({ failed }) =>
        {
            for (const one of failed)
            {
                log.error('tournament did not advance', one);
            }
        })
        .catch((error: unknown) => log.error('tournament sweep failed', { error }))
        .finally(() =>
        {
            if (tournamentSweep !== null)
            {
                tournamentSweep = setTimeout(sweepTournaments, TOURNAMENT_SWEEP_MS);
                tournamentSweep.unref();
            }
        });
};

tournamentSweep = setTimeout(sweepTournaments, TOURNAMENT_SWEEP_MS);
tournamentSweep.unref();

const CALL_SWEEP_MS = 5_000;

let calling: NodeJS.Timeout | null = null;

const sweepCalls = () =>
{
    void ports.jobs.sweepCalls()
        .then(({ missed, ended }) =>
        {
            if (missed + ended > 0)
            {
                log.info('calls ended by time', { missed, ended });
            }
        })
        .catch((error: unknown) => log.error('call sweep failed', { error }))
        .finally(() =>
        {
            if (calling !== null)
            {
                calling = setTimeout(sweepCalls, CALL_SWEEP_MS);
                calling.unref();
            }
        });
};

calling = setTimeout(sweepCalls, CALL_SWEEP_MS);
calling.unref();

const STAKE_SWEEP_MS = 2_000;

const STAKE_SWEEP_BUDGET_MS = 4_000;

let stakes: NodeJS.Timeout | null = null;

const told = new Map<string, string>();

const sweepStakes = () =>
{
    void ports.jobs.sweepStakes(STAKE_SWEEP_BUDGET_MS)
        .then(({ begun, closed, failed, faults }) =>
        {
            monitor.passed('stakes', { faults: faults.map((one) => one.escrow), failed });

            if (begun + closed + failed > 0)
            {
                log.info('stakes moved', { begun, closed, failed });
            }

            const now = new Map(faults.map((one) => [one.escrow, one.error]));

            for (const [escrow, error] of now)
            {
                if (told.get(escrow) !== error)
                {
                    log.warn('stake step failed', { escrow, error });
                }
            }

            told.clear();
            now.forEach((error, escrow) => told.set(escrow, error));
        })
        .catch((error: unknown) => log.error('stake sweep failed', { error }))
        .finally(() =>
        {
            if (stakes !== null)
            {
                stakes = setTimeout(sweepStakes, STAKE_SWEEP_MS);
                stakes.unref();
            }
        });
};

stakes = setTimeout(sweepStakes, STAKE_SWEEP_MS);
stakes.unref();

const SHOP_SWEEP_MS = 3_000;

const SHOP_SWEEP_BUDGET_MS = 4_000;

let shopping: NodeJS.Timeout | null = null;

const shopTold = new Map<string, string>();

const sweepShop = () =>
{
    void ports.jobs.sweepShop(SHOP_SWEEP_BUDGET_MS)
        .then(({ paid, refunded, failed, expired, faults }) =>
        {
            monitor.passed('shop', { faults: faults.map((one) => one.order) });

            if (paid + refunded + failed + expired > 0)
            {
                log.info('shop orders moved', { paid, refunded, failed, expired });
            }

            const now = new Map(faults.map((one) => [one.order, one.error]));

            for (const [order, error] of now)
            {
                if (shopTold.get(order) !== error)
                {
                    log.warn('shop order step failed', { order, error });
                }
            }

            shopTold.clear();
            now.forEach((error, order) => shopTold.set(order, error));
        })
        .catch((error: unknown) => log.error('shop sweep failed', { error }))
        .finally(() =>
        {
            if (shopping !== null)
            {
                shopping = setTimeout(sweepShop, SHOP_SWEEP_MS);
                shopping.unref();
            }
        });
};

shopping = setTimeout(sweepShop, SHOP_SWEEP_MS);
shopping.unref();

const DONATION_SWEEP_MS = 3_000;

const DONATION_SWEEP_BUDGET_MS = 4_000;

let giving: NodeJS.Timeout | null = null;

const givingTold = new Map<string, string>();

const sweepDonations = () =>
{
    void ports.jobs.sweepDonations(DONATION_SWEEP_BUDGET_MS)
        .then(({ confirmed, reverted, expired, failed, faults }) =>
        {
            monitor.passed('gifts', { faults: faults.map((one) => one.donation) });

            if (confirmed + reverted + expired + failed > 0)
            {
                log.info('donations moved', { confirmed, reverted, expired, failed });
            }

            const now = new Map(faults.map((one) => [one.donation, one.error]));

            for (const [donation, error] of now)
            {
                if (givingTold.get(donation) !== error)
                {
                    log.warn('donation step failed', { donation, error });
                }
            }

            givingTold.clear();
            now.forEach((error, donation) => givingTold.set(donation, error));
        })
        .catch((error: unknown) => log.error('donation sweep failed', { error }))
        .finally(() =>
        {
            if (giving !== null)
            {
                giving = setTimeout(sweepDonations, DONATION_SWEEP_MS);
                giving.unref();
            }
        });
};

giving = setTimeout(sweepDonations, DONATION_SWEEP_MS);
giving.unref();

const REWARD_SWEEP_MS = 3_000;

const REWARD_SWEEP_BUDGET_MS = 4_000;

let rewarding: NodeJS.Timeout | null = null;

const rewardTold = new Map<string, string>();

const sweepRewards = () =>
{
    void ports.jobs.sweepRewards(REWARD_SWEEP_BUDGET_MS)
        .then(({ mined, retried, failed, faults }) =>
        {
            if (mined + retried + failed > 0)
            {
                log.info('reward payouts moved', { mined, retried, failed });
            }

            const now = new Map(faults.map((one) => [one.payout, one.error]));
            for (const [payout, error] of now)
            {
                if (rewardTold.get(payout) !== error)
                {
                    log.warn('reward payout step failed', { payout, error });
                }
            }

            rewardTold.clear();
            now.forEach((error, payout) => rewardTold.set(payout, error));
        })
        .catch((error: unknown) => log.error('reward payout sweep failed', { error }))
        .finally(() =>
        {
            if (rewarding !== null)
            {
                rewarding = setTimeout(sweepRewards, REWARD_SWEEP_MS);
                rewarding.unref();
            }
        });
};

rewarding = setTimeout(sweepRewards, REWARD_SWEEP_MS);
rewarding.unref();

const MARKET_SWEEP_MS = 3_000;

const MARKET_SWEEP_BUDGET_MS = 4_000;

let marketing: NodeJS.Timeout | null = null;

const marketsTold = new Map<string, string>();

const sweepMarkets = () =>
{
    void ports.jobs.sweepMarkets(MARKET_SWEEP_BUDGET_MS)
        .then(({ faults, ...moved }) =>
        {
            monitor.passed('markets', { faults: faults.map((one) => one.market), moves: moved });

            if (Object.values(moved).some((count) => count > 0))
            {
                log.info('markets moved', moved);
            }

            const now = new Map(faults.map((one) => [one.market, one.error]));

            for (const [market, error] of now)
            {
                if (marketsTold.get(market) !== error)
                {
                    log.warn('market step failed', { market, error });
                }
            }

            marketsTold.clear();
            now.forEach((error, market) => marketsTold.set(market, error));
        })
        .catch((error: unknown) => log.error('market sweep failed', { error }))
        .finally(() =>
        {
            if (marketing !== null)
            {
                marketing = setTimeout(sweepMarkets, MARKET_SWEEP_MS);
                marketing.unref();
            }
        });
};

marketing = setTimeout(sweepMarkets, MARKET_SWEEP_MS);
marketing.unref();

/**
 * Owned looks and legendary achievements mirrored on NuraChain (docs/design/2026-11-02-nft-design.md):
 * a minute apart and a few sends a pass, because nothing on a page waits for a token, and a backfill
 * sent all at once would empty the minter's gas. Off, with nothing asked of the chain, until the
 * minter key and both contracts are set.
 */
const NFT_SWEEP_MS = 60_000;

let minting: NodeJS.Timeout | null = null;

const sweepNfts = () =>
{
    void ports.jobs.sweepNfts()
        .then((moved) =>
        {
            if (Object.values(moved).some((count) => count > 0))
            {
                log.info('nfts moved', { ...moved });
            }
        })
        .catch((error: unknown) => log.error('nft sweep failed', { error }))
        .finally(() =>
        {
            if (minting !== null)
            {
                minting = setTimeout(sweepNfts, NFT_SWEEP_MS);
                minting.unref();
            }
        });
};

minting = setTimeout(sweepNfts, NFT_SWEEP_MS);
minting.unref();

const RECONCILE_MS = 60_000;

const RECONCILE_FIRST_MS = 30_000;

const RECONCILE_BUDGET_MS = 20_000;

let reconciling: NodeJS.Timeout | null = null;

const reconcileTold = new Map<string, string>();

const reconcile = () =>
{
    void ports.jobs.reconcile(RECONCILE_BUDGET_MS)
        .then(({ faults, reached }) =>
        {
            monitor.reconciled(reached);

            const now = new Map(faults.map((one) => [`${ one.family } ${ one.record }`, one]));

            for (const [key, one] of now)
            {
                if (reconcileTold.get(key) !== one.error)
                {
                    log.warn('reconcile step failed', { family: one.family, record: one.record, error: one.error });
                }
            }

            reconcileTold.clear();
            now.forEach((one, key) => reconcileTold.set(key, one.error));
        })
        .catch((error: unknown) => log.error('reconcile pass failed', { error }))
        .finally(() =>
        {
            if (reconciling !== null)
            {
                reconciling = setTimeout(reconcile, RECONCILE_MS);
                reconciling.unref();
            }
        });
};

reconciling = setTimeout(reconcile, RECONCILE_FIRST_MS);
reconciling.unref();

let sampling: NodeJS.Timeout | null = null;

/** What the monitor reads from the database, then every alert judged against it: `ops/monitor.ts`. */
const sample = () =>
{
    void monitor.sample()
        .catch((error: unknown) => log.error('monitor sample failed', { error }))
        .finally(() =>
        {
            if (sampling !== null)
            {
                sampling = setTimeout(sample, SAMPLE_MS);
                sampling.unref();
            }
        });
};

sampling = setTimeout(sample, SAMPLE_MS);
sampling.unref();

let rebuilt = false;

const unwatchBuild = serving
    ? watchBuild(() => readFile(BUILT, 'utf8').catch(() => null), () =>
    {
        rebuilt = true;
        log.error('a new build was finished under this server, whose pages still name the files of the one it started on: it stops, so it can be started on the new build');

        // Emitted rather than sent: Windows has no signal a process can send itself, and kills it outright.
        process.emit('SIGTERM');
    }, BUILD_LOOK_MS)
    : () => undefined;

handleShutdownSignals(served, {
    /**
     * The window where connections are still live.
     *
     * Sockets get closed HERE, with a close frame carrying a code, because after this the
     * framework destroys what is left and the other end sees 1006 - indistinguishable from the
     * network failing. The database must still be up while that drain runs.
     */
    beforeShutdown: async () =>
    {
        unwatchBuild();

        // A close FRAME with a code, before anything is destroyed. `detach()` destroys what is
        // left, and a destroyed socket reaches the other end as 1006 - indistinguishable from the
        // network failing, which sends every client into a reconnect backoff for a restart they
        // were told about.
        clearInterval(expiries);
        clearInterval(suspensions);
        clearInterval(housekeeping);
        ops.stop();
        if (turns !== null)
        {
            clearTimeout(turns);
            turns = null;
        }
        if (tables !== null)
        {
            clearTimeout(tables);
            tables = null;
        }
        if (tournamentSweep !== null)
        {
            clearTimeout(tournamentSweep);
            tournamentSweep = null;
        }
        if (calling !== null)
        {
            clearTimeout(calling);
            calling = null;
        }
        if (stakes !== null)
        {
            clearTimeout(stakes);
            stakes = null;
        }
        if (shopping !== null)
        {
            clearTimeout(shopping);
            shopping = null;
        }
        if (giving !== null)
        {
            clearTimeout(giving);
            giving = null;
        }
        if (rewarding !== null)
        {
            clearTimeout(rewarding);
            rewarding = null;
        }
        if (marketing !== null)
        {
            clearTimeout(marketing);
            marketing = null;
        }
        if (minting !== null)
        {
            clearTimeout(minting);
            minting = null;
        }
        if (reconciling !== null)
        {
            clearTimeout(reconciling);
            reconciling = null;
        }
        if (sampling !== null)
        {
            clearTimeout(sampling);
            sampling = null;
        }

        goingDown = true;

        const saidGoodbye = hub.closeAll(1001, 'Server restarting');

        // And the goodbye has to actually LEAVE before the socket under it is destroyed. `close()`
        // is a write, and `detach()` was called in the same synchronous block - so the frame was
        // still in Node's outgoing buffer when the socket was torn down, and every client got the
        // 1006 the comment above says this ordering prevents. The ordering was right and the
        // timing was not.
        //
        // Bounded, and skipped entirely when nobody is connected: a restart must not wait a
        // quarter of a second for an empty server.
        if (saidGoodbye > 0)
        {
            await new Promise<void>((resolve) => setTimeout(resolve, GOODBYE_MS));
        }

        detachRealtime();
        log.info('sockets closed', { saidGoodbye });
    },

    /** Nothing is connected any more, so the pool can go. */
    beforeExit: async () =>
    {
        await dataSource.destroy();
        log.info('database closed');
    },

    exit: (code) => process.exit(rebuilt ? REBUILT_EXIT : code)
});

log.info('listening', { port: served.port, env: config.env, origin: config.origin });
