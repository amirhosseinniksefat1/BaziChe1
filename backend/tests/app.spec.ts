import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import type { DataSource } from 'typeorm';

import { NotFoundError } from '@azerothjs/http';

import { buildApp, requestLog } from '../src/app.ts';
import { tokenIdOf, tokenPathOf } from '../src/chain/minting.ts';
import { Unanswered, reached } from '../src/chain/rpc.ts';
import { RUNGS } from '../src/domains/achieve/families.ts';
import { VOICE_FILE_MOST } from '../src/domains/chat/voice.ts';
import { CALL_REFUSALS, type CallRefusal } from '../src/domains/call/refusals.ts';
import { callRefusal } from '../src/domains/call/service.ts';
import { ludoEngine } from '../src/domains/match/engines/ludo.ts';
import { partyRefusal, partyRefused } from '../src/domains/party/refusal.ts';
import { PARTY_REFUSALS, type PartyRefusal } from '../src/domains/party/rules.ts';
import { tableRefusal } from '../src/domains/table/service.ts';
import type { ServerConfig } from '../src/env.ts';
import type { Ports } from '../src/ports.ts';

/**
 * Every server test drives the App through `app.handle(new Request(...))`.
 *
 * Nothing binds a port, nothing reaches the network, and nothing needs a database unless the
 * route under test actually reads one — so the suite runs in the same second on a laptop with no
 * Postgres as it does in CI with one.
 */

const silent = {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    debug: () => undefined,
    trace: () => undefined,
    fatal: () => undefined,
    child: () => silent
} as unknown as Parameters<typeof buildApp>[0]['log'];

/**
 * The configuration a test app runs under. Plain http, so cookies are minted without Secure and
 * the suite exercises the same branch a developer's browser does.
 */
const config = {
    port: 0,
    env: 'test',
    databaseUrl: '',
    databasePoolMax: 1,
    secret: 'test-secret',
    origin: 'http://localhost:3100',
    chainId: '',
    rpcUrl: '',
    servePages: false
} as unknown as ServerConfig;

function fakeDb(answers: { initialized: boolean; query?: () => Promise<unknown> })
{
    return {
        isInitialized: answers.initialized,
        query: answers.query ?? (() => Promise.resolve([{ '?column?': 1 }]))
    } as unknown as DataSource;
}

const call = (app: ReturnType<typeof buildApp>, path: string) =>
    app.handle(new Request(`http://local${ path }`));

describe('the notice everybody sees', () =>
{
    it('is sent with the live counts as its id, its two lines and its end, and nothing else', async () =>
    {
        const notice = { id: 'n-1', en: 'Back at ten', fa: 'ساعت ده برمی‌گردیم', until: '2026-10-22T22:00:00.000Z' };
        const games = [{ game: 'ludo', status: 'available', playing: 2, tables: 1 }];
        const app = (answer: unknown) => buildApp({
            db: fakeDb({ initialized: true }),
            config,
            log: silent,
            ports: { catalogue: { live: () => Promise.resolve(answer) } } as unknown as Ports
        });

        expect(await (await call(app({ games, notice: { ...notice, by: 'mina', staffId: 'a-uuid' } }), '/api/catalogue/live')).json()).toEqual({ games, notice });
        expect(await (await call(app({ games }), '/api/catalogue/live')).json()).toEqual({ games });
    });
});

describe('a profile for somebody signed out', () =>
{
    const SARA = { person: { handle: 'sara.k', displayName: 'Sara', bio: 'Plays Hokm', hue: 40 }, joinedAt: '2026-10-01T00:00:00.000Z' };
    const asked: string[] = [];
    const app = () => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: { principal: () => Promise.resolve(null) },
            social: { shown: (handle: string) => Promise.resolve(handle === 'sara.k' ? { ...SARA, person: { ...SARA.person, isMinor: false, lastSeenAt: 'now' } } : null) },
            match: {
                record: (handle: string) =>
                {
                    asked.push(handle);
                    return Promise.resolve(null);
                }
            },
            chain: { configured: false, person: () => Promise.resolve(null) }
        } as unknown as Ports
    });

    it('is read with no session, and carries nothing the screen does not draw', async () =>
    {
        const response = await call(app(), '/api/public/people/sara.k');

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(SARA);
        expect(await (await call(app(), '/api/public/people/sara.k/face')).json()).toEqual({ configured: false });
    });

    it('answers a minor, a suspended account and a handle nobody holds alike, and asks nothing else about them', async () =>
    {
        asked.length = 0;
        const missing = await call(app(), '/api/public/people/nobody');
        const record = await call(app(), '/api/public/people/nobody/record');

        expect(missing.status).toBe(404);
        expect(record.status).toBe(404);
        expect(await record.text()).toBe(await (await call(app(), '/api/public/people/nobody')).text());
        expect(asked).toEqual([]);
    });
});

describe('inviting friends', () =>
{
    const CAMPAIGN = { name: 'Spring friends', inviter: 'dice.storm', milestones: [{ count: 5, item: 'decoration.void' }], review: false };

    const SUMMARY = { code: 'ABCD2345', link: 'http://localhost:3100/join/ABCD2345', since: '2026-10-30T10:00:00.000Z', visits: 3, joined: 2, played: 1, campaign: CAMPAIGN };

    const RENEWED = { code: 'WXYZ6789', link: 'http://localhost:3100/join/WXYZ6789', since: '2026-10-30T11:00:00.000Z', next: '2026-10-31T11:00:00.000Z', visits: 3, joined: 2, played: 1 };

    const FACE = { handle: 'sara.k', displayName: 'Sara', hue: 40, avatar: 'http://localhost:3100/avatars/abc.webp', deco: 'decoration.jade' };

    const PEOPLE = { people: [{ person: FACE, joinedAt: '2026-10-30T12:00:00.000Z', played: true }], cursor: '1792540800000000|00000000-0000-4000-8000-000000000001' };

    const BOARD = { listed: true, campaign: { name: 'Spring friends' }, rows: [{ place: 1, person: FACE, friends: 3 }], me: { place: 1, friends: 3 } };

    const VISITOR = 'Ab3_-xyzAb3_-xyzAb3_-x';

    const invitesAs = (told: unknown[][], who: unknown = { userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' }) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: { principal: () => Promise.resolve(who) },
            invites: {
                summary: (...said: unknown[]) =>
                {
                    told.push(['summary', ...said]);
                    return Promise.resolve({ ...SUMMARY, campaign: { ...CAMPAIGN, id: 'a-uuid', state: 'active', createdBy: 'a-uuid' } });
                },
                people: (...said: unknown[]) =>
                {
                    told.push(['people', ...said]);
                    return Promise.resolve({
                        ...PEOPLE,
                        people: PEOPLE.people.map((one) => ({ ...one, inviteeId: 'a-uuid', person: { ...one.person, id: 'a-uuid', bio: 'Plays Hokm', isMinor: false, lastSeenAt: 'now' } }))
                    });
                },
                renew: (...said: unknown[]) =>
                {
                    told.push(['renew', ...said]);
                    return Promise.resolve(RENEWED);
                },
                board: (...said: unknown[]) =>
                {
                    told.push(['board', ...said]);
                    return Promise.resolve({ ...BOARD, rows: BOARD.rows.map((row) => ({ ...row, id: 'a-uuid', person: { ...row.person, id: 'a-uuid', isMinor: false, bio: 'Plays Hokm' } })) });
                },
                listed: (...said: unknown[]) =>
                {
                    told.push(['listed', ...said]);
                    return Promise.resolve({ listed: true });
                },
                list: (...said: unknown[]) =>
                {
                    told.push(['list', ...said]);
                    return Promise.resolve({ listed: said[1] });
                },
                card: (...said: unknown[]) =>
                {
                    told.push(['card', ...said]);

                    if (said[0] === 'NOPE2345')
                    {
                        return Promise.reject(new NotFoundError('That invite link no longer works.'));
                    }

                    return Promise.resolve(said[0] === 'MINR2345' ? {} : { inviter: { ...FACE, isMinor: false, bio: 'Plays Hokm', lastSeenAt: 'now', id: 'a-uuid' } });
                },
                visit: (...said: unknown[]) =>
                {
                    told.push(['visit', ...said]);
                    return Promise.resolve();
                }
            }
        } as unknown as Ports
    });

    const post = (app: ReturnType<typeof buildApp>, path: string, body?: unknown) =>
        app.handle(new Request(`http://local/api${ path }`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body ?? {})
        }));

    it('is the reader\'s own code for somebody signed in, and its page and its visits for anybody', async () =>
    {
        const told: unknown[][] = [];
        const manifest = await (await invitesAs(told).handle(new Request('http://local/api/_manifest'))).json() as Record<string, Record<string, { method: string; path: string }>>;

        expect(Object.entries(manifest.invites).map(([name, route]) => `${ name } ${ route.method } ${ route.path }`).sort()).toEqual([
            'board GET /invites/top',
            'earnings GET /invites/earnings',
            'list POST /invites/listed',
            'listed GET /invites/listed',
            'people GET /invites/people',
            'renew POST /invites/code',
            'summary GET /invites'
        ]);
        expect(Object.entries(manifest.public).filter(([name]) => name.startsWith('invit') || name === 'visit').map(([name, route]) => `${ name } ${ route.method } ${ route.path }`).sort()).toEqual([
            'invite GET /public/invites/:code',
            'visit POST /public/invites/:code/visit'
        ]);
    });

    it('answers the reader their code with what came of it, a new one, and whom they invited, and nobody who is not signed in', async () =>
    {
        const told: unknown[][] = [];

        expect(await (await call(invitesAs(told), '/api/invites')).json()).toEqual(SUMMARY);
        expect(await (await post(invitesAs(told), '/invites/code')).json()).toEqual(RENEWED);
        expect(await (await call(invitesAs(told), '/api/invites/people')).json(), 'nothing of a person the page does not draw').toEqual(PEOPLE);
        expect(await (await call(invitesAs(told), `/api/invites/people?cursor=${ encodeURIComponent(PEOPLE.cursor) }`)).json()).toEqual(PEOPLE);
        expect((await call(invitesAs(told), `/api/invites/people?cursor=${ 'x'.repeat(81) }`)).status).toBe(422);
        expect(told).toEqual([['summary', 'somebody'], ['renew', 'somebody'], ['people', 'somebody', null], ['people', 'somebody', PEOPLE.cursor]]);

        const nobody: unknown[][] = [];

        expect((await call(invitesAs(nobody, null), '/api/invites')).status).toBe(401);
        expect((await post(invitesAs(nobody, null), '/invites/code')).status).toBe(401);
        expect((await call(invitesAs(nobody, null), '/api/invites/people')).status).toBe(401);
        expect(nobody).toEqual([]);
    });

    it('shows the top inviters with nothing of a person the list does not draw, and the reader on them or off them, to nobody who is not signed in', async () =>
    {
        const told: unknown[][] = [];

        expect(await (await call(invitesAs(told), '/api/invites/top')).json()).toEqual(BOARD);
        expect(await (await call(invitesAs(told), '/api/invites/listed')).json()).toEqual({ listed: true });
        expect(await (await post(invitesAs(told), '/invites/listed', { on: false })).json()).toEqual({ listed: false });
        expect(await (await post(invitesAs(told), '/invites/listed', { on: true })).json()).toEqual({ listed: true });

        for (const body of [{}, { on: 'no' }, { on: 1 }])
        {
            expect((await post(invitesAs(told), '/invites/listed', body)).status, JSON.stringify(body)).toBe(422);
        }

        expect(told).toEqual([['board', 'somebody'], ['listed', 'somebody'], ['list', 'somebody', false], ['list', 'somebody', true]]);

        const nobody: unknown[][] = [];

        expect((await call(invitesAs(nobody, null), '/api/invites/top')).status).toBe(401);
        expect((await call(invitesAs(nobody, null), '/api/invites/listed')).status).toBe(401);
        expect((await post(invitesAs(nobody, null), '/invites/listed', { on: false })).status).toBe(401);
        expect(nobody).toEqual([]);
    });

    it('shows a link\'s inviter to anybody with nothing the page does not draw, and a link that no longer works as a missing page', async () =>
    {
        const told: unknown[][] = [];
        const app = invitesAs(told, null);
        const shown = await call(app, '/api/public/invites/ABCD2345');

        expect(shown.status).toBe(200);
        expect(await shown.json()).toEqual({ inviter: FACE });
        expect(await (await call(app, '/api/public/invites/MINR2345')).json()).toEqual({});

        const gone = await call(app, '/api/public/invites/NOPE2345');

        expect(gone.status).toBe(404);
        expect(told.map((one) => one[1])).toEqual(['ABCD2345', 'MINR2345', 'NOPE2345']);
    });

    it('counts a visit with the reader when there is one, and a visitor that is no token not at all', async () =>
    {
        const told: unknown[][] = [];

        expect(await (await post(invitesAs(told), '/public/invites/ABCD2345/visit', { visitor: VISITOR })).json()).toEqual({ ok: true });
        expect(await (await post(invitesAs(told, null), '/public/invites/ABCD2345/visit', { visitor: VISITOR })).json()).toEqual({ ok: true });
        expect(told).toEqual([['visit', 'ABCD2345', VISITOR, 'somebody'], ['visit', 'ABCD2345', VISITOR, null]]);

        for (const visitor of ['short', `${ VISITOR }x`, 'Ab3_-xyzAb3_-xyzAb3_-!', ''])
        {
            expect((await post(invitesAs(told), '/public/invites/ABCD2345/visit', { visitor })).status, visitor).toBe(422);
        }

        expect(told).toHaveLength(2);
    });

    it('takes an invite with a wallet sign-in, and no handle under the name it had', () =>
    {
        const api = readFileSync(fileURLToPath(new URL('../src/api.ts', import.meta.url)), 'utf8');

        expect(api).toContain('invite: context.input.invite,');
        expect(api).not.toContain('ref: context.input.ref');
    });
});

describe('health', () =>
{
    it('reports ok only when the database actually answers', async () =>
    {
        const app = buildApp({ db: fakeDb({ initialized: true }), config, log: silent });
        const response = await call(app, '/api/healthz');

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ status: 'ok', database: true });
    });

    it('is degraded, not ok, when the pool is up but the query fails', async () =>
    {
        const app = buildApp({
            db: fakeDb({ initialized: true, query: () => Promise.reject(new Error('no route to host')) }),
            config,
            log: silent
        });
        const response = await call(app, '/api/healthz');

        // 503 rather than 200, because a load balancer reads the status line and not the body.
        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ status: 'degraded', database: false });
    });

    it('does not run a query at all before the DataSource is initialized', async () =>
    {
        let queried = false;
        const app = buildApp({
            db: fakeDb({
                initialized: false,
                query: () =>
                {
                    queried = true;
                    return Promise.resolve([]);
                }
            }),
            config,
            log: silent
        });
        const response = await call(app, '/api/healthz');

        expect(response.status).toBe(503);
        expect(queried).toBe(false);
    });
});

describe('api surface', () =>
{
    it('serves the wire version the client must speak', async () =>
    {
        const app = buildApp({ db: fakeDb({ initialized: true }), config, log: silent });
        const response = await call(app, '/api/meta');

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ wire: 'nura-e2ee/v1' });
    });

    it('publishes a manifest whose every entry is a method and a path', async () =>
    {
        const app = buildApp({ db: fakeDb({ initialized: true }), config, log: silent });
        const manifest = await (await call(app, '/api/_manifest')).json() as
            Record<string, Record<string, { method: string; path: string }>>;

        // The manifest is what the browser builds its typed client from. It must contain routing
        // and nothing else - no schemas, no handler names, nothing that describes the server.
        const routes = Object.values(manifest).flatMap((one) => Object.values(one));
        expect(routes.length).toBeGreaterThan(0);
        for (const route of routes)
        {
            expect(Object.keys(route).sort()).toEqual(['method', 'path']);
        }
    });

    it('answers 404 for an unmounted path rather than falling through', async () =>
    {
        const app = buildApp({ db: fakeDb({ initialized: true }), config, log: silent });
        expect((await call(app, '/api/nothing-here')).status).toBe(404);
    });
});

describe('a chain that cannot be reached', () =>
{
    const heard = () =>
    {
        const lines: string[] = [];
        const log = {
            ...silent,
            info: (said: string) => lines.push(`info: ${ said }`),
            warn: (said: string) => lines.push(`warn: ${ said }`),
            error: (said: string) => lines.push(`error: ${ said }`)
        } as unknown as Parameters<typeof buildApp>[0]['log'];

        return { lines, log };
    };

    const asking = (person: () => Promise<unknown>, log: Parameters<typeof buildApp>[0]['log']) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log,
        ports: {
            identity: {
                principal: () => Promise.resolve({ userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            chain: { configured: true, registry: '', chainId: '1020', person }
        } as unknown as Ports
    });

    it('is answered as that, in a sentence, and written down as a warning and not as a fault of ours', async () =>
    {
        const { lines, log } = heard();
        const response = await call(asking(() => reached(Promise.reject(new Unanswered('the explorer answered 502'))), log), '/api/chain/people/dana.w');

        expect(response.status).toBe(503);
        expect(await response.json()).toEqual({ error: { code: 'chain-unreachable', message: 'We could not reach the network. Try again in a moment.' } });
        expect(lines).toEqual(['warn: request could not be served']);
    });

    it('has its request written down as a warning too, where a fault of ours and an ordinary request are written as they were', () =>
    {
        const { lines, log } = heard();
        const written = requestLog(log);

        written.error('request failed', { status: 503, path: '/api/chain/nfts' });
        written.error('request failed', { status: 500, path: '/api/chain/nfts' });
        written.error('request failed');
        written.info('request', { status: 200, path: '/api/chain/nfts' });

        expect(lines).toEqual(['warn: request failed', 'error: request failed', 'error: request failed', 'info: request']);
    });

    it('is the log the server is started with, or none of this reaches a running one', () =>
    {
        const main = readFileSync(fileURLToPath(new URL('../src/main.ts', import.meta.url)), 'utf8');

        expect(main).toContain('observe: ops.observer(logRequests(requestLog(log))),');
        expect(main).toContain(`}, (event, fields, level = 'info') => log[level](event, fields), undefined, { health: () => ops.health(), watch: monitor });`);
        expect(main).toContain('    online: () => hub.online(),');
        expect(main).toContain('    calls: () => hub.calls(),');
        expect(main).toContain('    sockets: () => hub.size()');
        expect(main).toContain('        ops.stop();');
    });

    it('is not what a fault of our own is answered as, or written down as', async () =>
    {
        const { lines, log } = heard();
        const response = await call(asking(() => Promise.reject(new TypeError('held.slice is not a function')), log), '/api/chain/people/dana.w');

        expect(response.status).toBe(500);
        expect(await response.json()).toMatchObject({ error: { code: 'internal' } });
        expect(lines).toEqual(['error: request threw']);
    });
});

describe('quick play', () =>
{
    const answering = (told: unknown[][]) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                principal: () => Promise.resolve({ userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            table: {
                quick: (...said: unknown[]) =>
                {
                    told.push(said);

                    return Promise.resolve({
                        id: 'a-table',
                        code: 'abc234',
                        game: 'ludo',
                        seats: 4,
                        mode: 'live',
                        privacy: 'public',
                        target: 0,
                        cube: false,
                        blinds: 'low',
                        chat: true,
                        voice: 'off',
                        teams: false,
                        status: 'open',
                        chairs: [],
                        taken: 1,
                        mine: 0,
                        createdAt: '2026-10-07T00:00:00.000Z'
                    });
                },
                view: () => Promise.reject(new Error('quick was read as a table id'))
            }
        } as unknown as Ports
    });

    const quick = (app: ReturnType<typeof buildApp>, body: unknown) =>
        app.handle(new Request('http://local/api/tables/quick', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body)
        }));

    it('is one request, answered with the table the caller was seated at', async () =>
    {
        const told: unknown[][] = [];
        const response = await quick(answering(told), { game: 'ludo', voice: 'table', seats: 4 });

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ id: 'a-table', mine: 0 });
        expect(told).toEqual([['somebody', { game: 'ludo', voice: 'table', seats: 4 }]]);
    });

    it('is not passed on until it says the game and who the call is for', async () =>
    {
        const told: unknown[][] = [];
        const app = answering(told);

        for (const body of [{}, { game: 'ludo' }, { voice: 'off' }, { game: 'ludo', voice: true }, { game: 'ludo', voice: 'off', seats: 12 }])
        {
            const response = await quick(app, body);

            expect(response.status, JSON.stringify(body)).toBe(422);
            expect(await response.json(), JSON.stringify(body)).toMatchObject({ error: { code: 'validation-failed' } });
        }

        expect(told).toEqual([]);
    });

    it('left no list of open tables behind for a browser to walk', async () =>
    {
        const app = answering([]);
        const manifest = await (await call(app, '/api/_manifest')).json() as Record<string, Record<string, { method: string; path: string }>>;

        expect(Object.keys(manifest.tables)).toContain('quick');
        expect(Object.keys(manifest.tables)).not.toContain('open');
        expect(Object.values(manifest.tables).filter((route) => route.method === 'GET' && /\/tables\/?$/.test(route.path))).toEqual([]);
        expect((await call(app, '/api/tables')).status).toBeGreaterThanOrEqual(400);
    });
});

describe('a table played for NURA', () =>
{
    const TABLE = '00000000-0000-4000-8000-00000000000a';
    const shown = {
        id: TABLE,
        code: 'abc234',
        game: 'ludo',
        seats: 2,
        mode: 'live',
        privacy: 'public',
        target: 0,
        cube: false,
        blinds: 'low',
        chat: true,
        voice: 'off',
        teams: false,
        status: 'playing',
        chairs: [],
        taken: 2,
        stake: '10000000000000000000',
        money: {
            state: 'settled',
            feeBps: 500,
            openTx: `0x${ 'a'.repeat(64) }`,
            closeTx: `0x${ 'b'.repeat(64) }`,
            winners: [1],
            failed: 'StakeUnfunded',
            blame: 'omid.k'
        },
        createdAt: '2026-10-21T00:00:00.000Z'
    };
    const terms = { typedData: '{"primaryType":"Stake"}', deadline: '2026-10-21T00:30:00.000Z' };

    const staking = (told: unknown[][]) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                principal: () => Promise.resolve({ userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            table: {
                view: (...said: unknown[]) =>
                {
                    told.push(['view', ...said]);
                    return Promise.resolve(shown);
                },
                stake: (...said: unknown[]) =>
                {
                    told.push(['stake', ...said]);
                    return Promise.resolve(terms);
                },
                quickStake: (...said: unknown[]) =>
                {
                    told.push(['quickStake', ...said]);
                    return Promise.resolve(terms);
                },
                setReady: (...said: unknown[]) =>
                {
                    told.push(['ready', ...said]);
                    return Promise.resolve(shown);
                }
            }
        } as unknown as Ports
    });

    const post = (app: ReturnType<typeof buildApp>, path: string, body?: unknown) =>
        app.handle(new Request(`http://local/api${ path }`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) })
        }));

    it('says the stake and what became of the money wherever the table is read', async () =>
    {
        const response = await call(staking([]), `/api/tables/${ TABLE }`);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(shown);
    });

    it('hands the reader the stake to sign for the table they ask about', async () =>
    {
        const told: unknown[][] = [];
        const response = await post(staking(told), `/tables/${ TABLE }/stake`);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(terms);
        expect(told).toEqual([['stake', 'somebody', TABLE]]);
    });

    it('hands a searcher the stake to sign for what they look for, never reading the search as a table', async () =>
    {
        const told: unknown[][] = [];
        const app = staking(told);
        const response = await post(app, '/tables/quick/stake', { game: 'ludo', stake: '5000000000000000000' });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(terms);

        for (const body of [{}, { game: 'ludo' }, { stake: '5' }, { game: 'ludo', stake: 5 }, { game: 'ludo', stake: '9'.repeat(41) }])
        {
            expect((await post(app, '/tables/quick/stake', body)).status, JSON.stringify(body)).toBe(422);
        }

        expect(told).toEqual([['quickStake', 'somebody', 'ludo', '5000000000000000000']]);
    });

    it('passes a ready\'s signature on as it came, and refuses one that is not a bounded text', async () =>
    {
        const told: unknown[][] = [];
        const app = staking(told);

        expect((await post(app, `/tables/${ TABLE }/ready`, { ready: true, signature: '0xab' })).status).toBe(200);
        expect((await post(app, `/tables/${ TABLE }/ready`, { ready: false })).status).toBe(200);

        for (const body of [{ ready: true, signature: 5 }, { ready: true, signature: `0x${ 'a'.repeat(4095) }` }, { signature: '0xab' }])
        {
            expect((await post(app, `/tables/${ TABLE }/ready`, body)).status, JSON.stringify(body).slice(0, 40)).toBe(422);
        }

        expect(told).toEqual([['ready', 'somebody', TABLE, true, '0xab'], ['ready', 'somebody', TABLE, false, undefined]]);
    });
});

describe('a write from a page on another site', () =>
{
    const told: unknown[][] = [];

    const app = buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                principal: () => Promise.resolve({ userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            table: {
                close: (...said: unknown[]) =>
                {
                    told.push(said);

                    return Promise.resolve();
                }
            }
        } as unknown as Ports
    });

    const close = (headers: Record<string, string>) =>
        app.handle(new Request('http://local/api/tables/7c9e6679-7425-40de-944b-e07fc1f90ae7/close', { method: 'POST', headers }));

    it('is refused before anybody is asked, and the same write from this site is not', async () =>
    {
        const refused = await close({ 'origin': 'https://evil.example', 'sec-fetch-site': 'cross-site' });

        expect(refused.status).toBe(403);
        expect(await refused.json()).toMatchObject({ error: { code: 'cross-site' } });
        expect(told, 'a cross-site write reached the table').toEqual([]);

        const sibling = await close({ 'origin': 'http://games.localhost:3100', 'sec-fetch-site': 'same-site' });

        expect(sibling.status).toBe(403);

        const ours = await close({ 'origin': config.origin, 'sec-fetch-site': 'same-origin' });

        expect(ours.status).toBe(200);
        expect(told, 'a write from this site never reached the table').toHaveLength(1);
    });
});

describe('taking somebody out of a chair', () =>
{
    const table = {
        id: 'a-table',
        code: 'abc234',
        game: 'ludo',
        seats: 4,
        mode: 'live',
        privacy: 'public',
        target: 0,
        cube: false,
        blinds: 'low',
        chat: true,
        voice: 'off',
        teams: false,
        status: 'open',
        chairs: [{ seat: 0, who: 'somebody', ready: false, host: true }],
        taken: 1,
        mine: 0,
        createdAt: '2026-10-08T00:00:00.000Z'
    };

    const hostedBy = (told: unknown[][], answer: () => Promise<unknown>) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                principal: () => Promise.resolve({ userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            table: {
                remove: (...said: unknown[]) =>
                {
                    told.push(said);

                    return answer();
                },
                claim: () => Promise.reject(tableRefusal('kept-out', 'The host took you out of that table.')),
                view: () => Promise.resolve(null)
            }
        } as unknown as Ports
    });

    const remove = (app: ReturnType<typeof buildApp>, body: string | undefined) =>
        app.handle(new Request('http://local/api/tables/a-table/remove', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body
        }));

    it('tells the table who asked and the name they gave, and answers with the table as it stands', async () =>
    {
        const told: unknown[][] = [];
        const response = await remove(hostedBy(told, () => Promise.resolve(table)), JSON.stringify({ id: 'sara.k' }));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(table);
        expect(told).toEqual([['somebody', 'a-table', 'sara.k']]);
    });

    it('sends the host the names of whoever is kept out of the table, on that same answer', async () =>
    {
        const kept = { ...table, keptOut: ['sara.k', 'mina'] };
        const response = await remove(hostedBy([], () => Promise.resolve(kept)), JSON.stringify({ id: 'sara.k' }));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(kept);
    });

    it('is not passed on until it names somebody', async () =>
    {
        const told: unknown[][] = [];
        const app = hostedBy(told, () => Promise.resolve(table));

        for (const body of ['{}', '{"id":7}', '{"id":null}', '{"handle":"sara.k"}'])
        {
            const response = await remove(app, body);

            expect(response.status, body).toBe(422);
            expect(await response.json(), body).toMatchObject({ error: { code: 'validation-failed' } });
        }

        expect((await remove(app, undefined)).status).toBe(400);
        expect(told).toEqual([]);
    });

    it('sends a refusal in the very bytes a table that is not there is answered with', async () =>
    {
        const app = hostedBy([], () => Promise.reject(new NotFoundError('No table there.')));
        const refused = await remove(app, JSON.stringify({ id: 'sara.k' }));
        const missing = await call(app, '/api/tables/a-table');

        expect(missing.status).toBe(404);
        expect(refused.status).toBe(404);
        expect(await refused.text()).toBe(await missing.text());
    });

    it('tells whoever was taken out why a chair there is refused, in a word of its own', async () =>
    {
        const app = hostedBy([], () => Promise.resolve(table));
        const response = await app.handle(new Request('http://local/api/tables/a-table/seat', { method: 'POST' }));

        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({ error: { code: 'kept-out', message: 'The host took you out of that table.' } });
    });
});

describe('teaming up', () =>
{
    const PARTY = '3f0e3c2a-1111-4222-8333-444455556666';

    const state = {
        party: { id: PARTY, game: 'hokm', leader: 'somebody', member: 'mina', stage: 'inviting', remainingMs: 90_000 },
        invites: [{ id: 'another', game: 'ludo', from: 'omid.k', remainingMs: 12 }],
        ended: { id: 'an-older-one', reason: 'declined', by: 'sara.k' }
    };

    const teamedAs = (told: unknown[][], answer: () => Promise<unknown> = () => Promise.resolve(state), who: unknown = { userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' }) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: { principal: () => Promise.resolve(who) },
            party: Object.fromEntries(['state', 'invite', 'accept', 'decline', 'leave'].map((verb) => [verb, (...said: unknown[]) =>
            {
                told.push([verb, ...said]);

                return answer();
            }]))
        } as unknown as Ports
    });

    const post = (app: ReturnType<typeof buildApp>, path: string, body?: string) =>
        app.handle(new Request(`http://local/api${ path }`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            ...(body === undefined ? {} : { body })
        }));

    it('reads the reader their own team, the invitations they hold and why the last one ended', async () =>
    {
        const told: unknown[][] = [];
        const response = await call(teamedAs(told), '/api/parties');

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(state);
        expect(told).toEqual([['state', 'somebody']]);
    });

    it('tells the registry who asked, the name they gave and the game, and answers with the team as it stands', async () =>
    {
        const told: unknown[][] = [];
        const response = await post(teamedAs(told), '/parties', JSON.stringify({ id: 'mina', game: 'hokm' }));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(state);
        expect(told).toEqual([['invite', 'somebody', 'mina', 'hokm']]);
    });

    it('is not passed on until it names somebody and a game', async () =>
    {
        const told: unknown[][] = [];
        const app = teamedAs(told);

        for (const body of ['{}', '{"id":"mina"}', '{"game":"hokm"}', '{"id":7,"game":"hokm"}', '{"id":"mina","game":null}', '{"handle":"mina","game":"hokm"}'])
        {
            const response = await post(app, '/parties', body);

            expect(response.status, body).toBe(422);
            expect(await response.json(), body).toMatchObject({ error: { code: 'validation-failed' } });
        }

        expect((await post(app, '/parties')).status).toBe(400);
        expect(told).toEqual([]);
    });

    it('hands a yes, a not now and a leave the id out of the address, as it came', async () =>
    {
        const told: unknown[][] = [];
        const app = teamedAs(told);
        const yes = await post(app, `/parties/${ PARTY }/accept`);
        const no = await post(app, '/parties/not-a-uuid/decline');
        const gone = await post(app, `/parties/${ PARTY }/leave`);

        expect(yes.status).toBe(200);
        expect(await yes.json()).toEqual(state);
        expect(await no.json()).toEqual({ ok: true });
        expect(await gone.json()).toEqual({ ok: true });
        expect(told).toEqual([['accept', 'somebody', PARTY], ['decline', 'somebody', 'not-a-uuid'], ['leave', 'somebody', PARTY]]);
    });

    it('sends nothing about a team that the wire does not declare', async () =>
    {
        const loose = {
            party: { ...state.party, until: 1_700_000_000_000, silent: true, leaderId: 'a-uuid' },
            invites: [{ ...state.invites[0], member: 'somebody', silent: false }],
            ended: { ...state.ended, at: 5 },
            cooldown: 30_000
        };

        for (const response of [await call(teamedAs([], () => Promise.resolve(loose)), '/api/parties'), await post(teamedAs([], () => Promise.resolve(loose)), '/parties', JSON.stringify({ id: 'mina', game: 'hokm' }))])
        {
            expect(await response.json()).toEqual(state);
        }
    });

    it('sends each refusal as its word, at its status, in the sentence it was refused with', async () =>
    {
        for (const word of Object.keys(PARTY_REFUSALS) as PartyRefusal[])
        {
            const refusal = partyRefusal(word);
            const response = await post(teamedAs([], () => Promise.reject(refusal)), '/parties', JSON.stringify({ id: 'mina', game: 'hokm' }));

            expect(response.status, word).toBe(PARTY_REFUSALS[word]);
            expect(await response.json(), word).toEqual({ error: { code: word, message: refusal.message } });
        }
    });

    it('answers somebody who cannot be asked in the very bytes a table’s invitation is refused with', async () =>
    {
        const refused = await post(teamedAs([], () => Promise.reject(partyRefused('no-invitee'))), '/parties', JSON.stringify({ id: 'mina', game: 'hokm' }));

        expect(refused.status).toBe(404);
        expect(await refused.text()).toBe(JSON.stringify({ error: { code: 'no-invitee', message: 'No one by that name can be invited.' } }));
    });

    it('answers an id that is no id in the very bytes of a team that is not there, whatever was asked of it', async () =>
    {
        const app = teamedAs([], () => Promise.reject(partyRefusal('party-missing')));
        const answers = await Promise.all([`/parties/${ PARTY }/accept`, '/parties/not-a-uuid/accept', '/parties/not-a-uuid/decline', '/parties/x/leave'].map(async (path) =>
        {
            const response = await post(app, path);

            return `${ response.status } ${ await response.text() }`;
        }));

        expect(new Set(answers).size).toBe(1);
        expect(answers[0]).toMatch(/^404 /);
    });

    it('is nobody’s to ask without a session', async () =>
    {
        const told: unknown[][] = [];
        const app = teamedAs(told, () => Promise.resolve(state), null);

        expect((await call(app, '/api/parties')).status).toBe(401);
        expect((await post(app, '/parties', JSON.stringify({ id: 'mina', game: 'hokm' }))).status).toBe(401);
        expect((await post(app, `/parties/${ PARTY }/accept`)).status).toBe(401);
        expect((await post(app, `/parties/${ PARTY }/decline`)).status).toBe(401);
        expect((await post(app, `/parties/${ PARTY }/leave`)).status).toBe(401);
        expect(told).toEqual([]);
    });

    it('is five routes and no more: nothing here searches for a table yet', async () =>
    {
        const manifest = await (await call(teamedAs([]), '/api/_manifest')).json() as Record<string, Record<string, { method: string; path: string }>>;

        expect(Object.entries(manifest.parties).map(([name, route]) => `${ name } ${ route.method } ${ route.path }`).sort()).toEqual([
            'accept POST /parties/:id/accept',
            'decline POST /parties/:id/decline',
            'invite POST /parties',
            'leave POST /parties/:id/leave',
            'state GET /parties'
        ]);
    });
});

describe('calls', () =>
{
    const CALL = '3f0e3c2a-1111-4222-8333-444455556666';
    const ROOM = '0b5e1d3c-2222-4333-8444-555566667777';

    const view = {
        id: CALL,
        room: ROOM,
        kind: 'direct',
        state: 'ringing',
        out: true,
        person: 'mina',
        rung: false,
        remainingMs: 44_000,
        at: '2026-11-03T01:00:00.000Z'
    };

    const calledAs = (told: unknown[][], answer: (verb: string) => Promise<unknown> = (verb) => Promise.resolve(verb === 'state' ? { calls: [view] } : view), who: unknown = { userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' }) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: { principal: () => Promise.resolve(who) },
            calls: Object.fromEntries(['state', 'view', 'ring', 'join', 'accept', 'decline', 'hangUp', 'end', 'room', 'hand', 'hold', 'holdAll', 'remove', 'history'].map((verb) => [verb, (...said: unknown[]) =>
            {
                told.push([verb, ...said]);

                return answer(verb);
            }]))
        } as unknown as Ports
    });

    const post = (app: ReturnType<typeof buildApp>, path: string, body?: string) =>
        app.handle(new Request(`http://local/api${ path }`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            ...(body === undefined ? {} : { body })
        }));

    it('reads the reader their calls, and one by its id', async () =>
    {
        const told: unknown[][] = [];
        const app = calledAs(told);
        const all = await call(app, '/api/calls');
        const one = await call(app, `/api/calls/${ CALL }`);

        expect(all.status).toBe(200);
        expect(await all.json()).toEqual({ calls: [view] });
        expect(await one.json()).toEqual(view);
        expect(told).toEqual([['state', 'somebody'], ['view', 'somebody', CALL]]);
    });

    it('reads the reader the calls that ended a page at a time, by the cursor as it came, and nothing it does not declare', async () =>
    {
        const told: unknown[][] = [];
        const ended = { id: CALL, room: ROOM, kind: 'direct', with: 'mina', out: false, ending: 'missed', at: '2026-11-03T01:00:00.000Z', seconds: 0, startedBy: 'a-uuid' };
        const page = { calls: [ended, { ...ended, kind: 'group', with: undefined, group: 'friday-night-crew', out: true, ending: 'answered', seconds: 754 }], cursor: '1793682000000000|3f0e3c2a-1111-4222-8333-444455556666' };
        const app = calledAs(told, () => Promise.resolve(page));
        const first = await call(app, '/api/calls/history');
        const next = await call(app, `/api/calls/history?cursor=${ encodeURIComponent(page.cursor) }`);

        expect(first.status).toBe(200);
        expect(await first.json()).toEqual({
            calls: [
                { id: CALL, room: ROOM, kind: 'direct', with: 'mina', out: false, ending: 'missed', at: '2026-11-03T01:00:00.000Z', seconds: 0 },
                { id: CALL, room: ROOM, kind: 'group', group: 'friday-night-crew', out: true, ending: 'answered', at: '2026-11-03T01:00:00.000Z', seconds: 754 }
            ],
            cursor: page.cursor
        });
        expect(next.status).toBe(200);
        expect(told, 'not read as a call by that id').toEqual([['history', 'somebody', null], ['history', 'somebody', page.cursor]]);
    });

    it('hands the page everybody\'s place in a voice chat and whether the reader may run it, which the page asks before offering to', async () =>
    {
        const voiceChat = {
            ...view,
            kind: 'group',
            state: 'live',
            person: undefined,
            remainingMs: undefined,
            people: [{ who: 'mina', held: false, hand: true, here: true, role: 'admin' }, { who: 'sara.k', held: true, hand: false, here: true, role: 'member' }],
            may: { calls: true }
        };
        const app = calledAs([], () => Promise.resolve(voiceChat));
        const read = await (await call(app, `/api/calls/${ CALL }`)).json() as typeof voiceChat;

        expect(read.people).toEqual(voiceChat.people);
        expect(read.may).toEqual({ calls: true });
    });

    it('rings the room it is given, and is not passed on until it names one', async () =>
    {
        const told: unknown[][] = [];
        const app = calledAs(told);
        const rang = await post(app, '/calls', JSON.stringify({ room: ROOM }));

        expect(rang.status).toBe(200);
        expect(await rang.json()).toEqual(view);

        for (const body of ['{}', '{"room":7}', '{"room":null}', '{"conversation":"x"}', JSON.stringify({ room: 'x'.repeat(65) })])
        {
            const response = await post(app, '/calls', body);

            expect(response.status, body).toBe(422);
        }

        expect(told).toEqual([['ring', 'somebody', ROOM]]);
    });

    it('hands a join, an answer, a decline, a hang up and an end the id out of the address, as it came', async () =>
    {
        const told: unknown[][] = [];
        const app = calledAs(told);

        for (const path of [`/calls/${ CALL }/join`, `/calls/${ CALL }/accept`, '/calls/not-a-uuid/decline', `/calls/${ CALL }/hang-up`, `/calls/${ CALL }/end`])
        {
            const response = await post(app, path);

            expect(response.status, path).toBe(200);
            expect(await response.json(), path).toEqual(view);
        }

        expect(told).toEqual([['join', 'somebody', CALL], ['accept', 'somebody', CALL], ['decline', 'somebody', 'not-a-uuid'], ['hangUp', 'somebody', CALL], ['end', 'somebody', CALL]]);
    });

    it('hands a hand, a hold, a hold of everybody and a removal what they say, and passes nothing on that does not say it', async () =>
    {
        const told: unknown[][] = [];
        const app = calledAs(told);

        for (const [path, body] of [
            [`/calls/${ CALL }/hand`, '{"up":true}'],
            [`/calls/${ CALL }/hold`, '{"id":"mina","held":false}'],
            [`/calls/${ CALL }/hold-all`, undefined],
            [`/calls/${ CALL }/remove`, '{"id":"mina"}']
        ] as const)
        {
            const response = await post(app, path, body);

            expect(response.status, path).toBe(200);
            expect(await response.json(), path).toEqual(view);
        }

        for (const [path, body] of [
            [`/calls/${ CALL }/hand`, '{}'],
            [`/calls/${ CALL }/hand`, '{"up":"yes"}'],
            [`/calls/${ CALL }/hold`, '{"id":"mina"}'],
            [`/calls/${ CALL }/hold`, '{"id":"","held":true}'],
            [`/calls/${ CALL }/remove`, JSON.stringify({ id: 'x'.repeat(33) })]
        ] as const)
        {
            expect((await post(app, path, body)).status, `${ path } ${ body }`).toBe(422);
        }

        expect(told).toEqual([['hand', 'somebody', CALL, true], ['hold', 'somebody', CALL, 'mina', false], ['holdAll', 'somebody', CALL], ['remove', 'somebody', CALL, 'mina']]);
    });

    it('reads the voice chat running in a room for its head, the room out of the address as it came, and nothing it does not declare', async () =>
    {
        const told: unknown[][] = [];
        const running = { call: { id: CALL, here: 2, faces: ['mina', 'sara.k'], startedBy: 'a-uuid' }, room: ROOM };
        const app = calledAs(told, (verb) => Promise.resolve(verb === 'room' ? running : view));
        const read = await call(app, `/api/calls/room/${ ROOM }`);

        expect(read.status).toBe(200);
        expect(await read.json()).toEqual({ call: { id: CALL, here: 2, faces: ['mina', 'sara.k'] } });

        const none = await call(calledAs([], () => Promise.resolve({})), '/api/calls/room/not-a-uuid');

        expect(await none.json()).toEqual({});
        expect(told).toEqual([['room', 'somebody', ROOM]]);

        const out = await call(calledAs([], () => Promise.resolve({ call: { ...running.call, removed: true } })), `/api/calls/room/${ ROOM }`);

        expect(await out.json(), 'a reader taken out of it').toEqual({ call: { id: CALL, here: 2, faces: ['mina', 'sara.k'], removed: true } });
    });

    it('says who is in a group\'s voice chat, and nothing more of them', async () =>
    {
        const group = { id: CALL, room: ROOM, kind: 'group', state: 'live', out: true, rung: false, at: view.at, answeredAt: '2026-11-03T01:00:01.000Z' };
        const loose = { ...group, people: [{ who: 'mina', held: true, hand: true, here: false, id: 'a-uuid', removedAt: null }] };
        const read = await call(calledAs([], () => Promise.resolve(loose)), `/api/calls/${ CALL }`);

        expect(await read.json()).toEqual({ ...group, people: [{ who: 'mina', held: true, hand: true, here: false }] });
    });

    it('sends nothing about a call that the wire does not declare', async () =>
    {
        const loose = { ...view, startedBy: 'a-uuid', conversationId: ROOM, rungAt: 5 };
        const answers = [await call(calledAs([], () => Promise.resolve(loose)), `/api/calls/${ CALL }`), await post(calledAs([], () => Promise.resolve(loose)), '/calls', JSON.stringify({ room: ROOM }))];

        for (const response of answers)
        {
            expect(await response.json()).toEqual(view);
        }
    });

    it('sends each refusal as its word, at its status, in the sentence it was refused with', async () =>
    {
        for (const word of Object.keys(CALL_REFUSALS) as CallRefusal[])
        {
            const refusal = callRefusal(word);
            const response = await post(calledAs([], () => Promise.reject(refusal)), '/calls', JSON.stringify({ room: ROOM }));

            expect(response.status, word).toBe(CALL_REFUSALS[word]);
            expect(await response.json(), word).toEqual({ error: { code: word, message: refusal.message } });
        }
    });

    it('is nobody’s to ask without a session', async () =>
    {
        const told: unknown[][] = [];
        const app = calledAs(told, () => Promise.resolve(view), null);

        expect((await call(app, '/api/calls')).status).toBe(401);
        expect((await call(app, `/api/calls/${ CALL }`)).status).toBe(401);
        expect((await post(app, '/calls', JSON.stringify({ room: ROOM }))).status).toBe(401);

        for (const verb of ['join', 'accept', 'decline', 'hang-up', 'end', 'hold-all'])
        {
            expect((await post(app, `/calls/${ CALL }/${ verb }`)).status, verb).toBe(401);
        }

        expect((await call(app, `/api/calls/room/${ ROOM }`)).status).toBe(401);
        expect(told).toEqual([]);
    });

    it('is fourteen routes', async () =>
    {
        const manifest = await (await call(calledAs([]), '/api/_manifest')).json() as Record<string, Record<string, { method: string; path: string }>>;

        expect(Object.entries(manifest.calls).map(([name, route]) => `${ name } ${ route.method } ${ route.path }`).sort()).toEqual([
            'accept POST /calls/:id/accept',
            'decline POST /calls/:id/decline',
            'end POST /calls/:id/end',
            'hand POST /calls/:id/hand',
            'hangUp POST /calls/:id/hang-up',
            'history GET /calls/history',
            'hold POST /calls/:id/hold',
            'holdAll POST /calls/:id/hold-all',
            'join POST /calls/:id/join',
            'remove POST /calls/:id/remove',
            'ring POST /calls',
            'room GET /calls/room/:room',
            'state GET /calls',
            'view GET /calls/:id'
        ]);
    });
});

describe('the vault', () =>
{
    const VAULT = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
    const open = {
        configured: true,
        vault: VAULT,
        chainId: 31337,
        fee: 500,
        games: { hokm: 700 },
        maxStake: '1000000000000000000000',
        reclaimAfter: 259200,
        paused: false,
        ladder: ['1000000000000000000'],
        may: 'yes',
        balances: { address: VAULT, free: '1', locked: '0', wallet: '2' }
    };
    const call = { from: VAULT, to: VAULT, data: '0xd0e30db0', value: '0x5', chainId: 31337 };
    const played = {
        games: [{
            id: '00000000-0000-4000-8000-000000000001',
            game: 'ludo',
            amount: '10000000000000000000',
            feeBps: 500,
            seats: 2,
            seat: 1,
            state: 'settled',
            won: true,
            share: '19000000000000000000',
            openTx: `0x${ 'a'.repeat(64) }`,
            closeTx: `0x${ 'b'.repeat(64) }`,
            at: '2026-10-21T00:00:00.000Z'
        }],
        cursor: '1792540800000000|00000000-0000-4000-8000-000000000001'
    };

    const vaultAs = (told: unknown[][], who: unknown = { userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' }, state: unknown = open) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: { principal: () => Promise.resolve(who) },
            vault: Object.fromEntries(['state', 'accept', 'rest', 'deposit', 'withdraw', 'games', 'reclaim'].map((verb) => [verb, (...said: unknown[]) =>
            {
                told.push([verb, ...said]);

                return Promise.resolve(verb === 'games' ? played : verb === 'deposit' || verb === 'withdraw' || verb === 'reclaim' ? call : state);
            }]))
        } as unknown as Ports
    });

    const post = (app: ReturnType<typeof buildApp>, path: string, body: unknown) =>
        app.handle(new Request(`http://local/api${ path }`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body)
        }));

    it('is seven routes, and every one of them is for somebody signed in', async () =>
    {
        const told: unknown[][] = [];
        const app = vaultAs(told, null);
        const manifest = await (await app.handle(new Request('http://local/api/_manifest'))).json() as Record<string, Record<string, { method: string; path: string }>>;

        expect(Object.entries(manifest.vault).map(([name, route]) => `${ name } ${ route.method } ${ route.path }`).sort()).toEqual([
            'accept POST /vault/terms',
            'deposit POST /vault/deposit',
            'games GET /vault/games',
            'reclaim POST /vault/reclaim',
            'rest POST /vault/break',
            'state GET /vault',
            'withdraw POST /vault/withdraw'
        ]);

        expect((await app.handle(new Request('http://local/api/vault'))).status).toBe(401);
        expect((await post(app, '/vault/terms', { adult: true })).status).toBe(401);
        expect((await post(app, '/vault/break', { days: 7 })).status).toBe(401);
        expect((await post(app, '/vault/deposit', { amount: '5' })).status).toBe(401);
        expect((await post(app, '/vault/withdraw', { amount: '5' })).status).toBe(401);
        expect((await app.handle(new Request('http://local/api/vault/games'))).status).toBe(401);
        expect((await post(app, '/vault/reclaim', { id: 'x' })).status).toBe(401);
        expect(told).toEqual([]);
    });

    it('tells the port who asked and what, and answers with what it said', async () =>
    {
        const told: unknown[][] = [];
        const app = vaultAs(told);

        const state = await app.handle(new Request('http://local/api/vault'));
        expect(state.status).toBe(200);
        expect(await state.json()).toEqual(open);

        expect(await (await post(app, '/vault/terms', { adult: true })).json()).toEqual(open);
        expect(await (await post(app, '/vault/break', { days: 30 })).json()).toEqual(open);
        expect(await (await post(app, '/vault/deposit', { amount: '5' })).json()).toEqual(call);
        expect(await (await post(app, '/vault/withdraw', { amount: '7' })).json()).toEqual(call);

        expect(told).toEqual([
            ['state', 'somebody'],
            ['accept', 'somebody'],
            ['rest', 'somebody', 30],
            ['deposit', 'somebody', '5'],
            ['withdraw', 'somebody', '7']
        ]);
    });

    it('reads the reader their paid games from where the last page ended, and hands them a reclaim to send', async () =>
    {
        const told: unknown[][] = [];
        const app = vaultAs(told);

        const first = await app.handle(new Request('http://local/api/vault/games'));
        expect(first.status).toBe(200);
        expect(await first.json()).toEqual(played);

        await app.handle(new Request(`http://local/api/vault/games?cursor=${ encodeURIComponent(played.cursor) }`));
        expect(await (await post(app, '/vault/reclaim', { id: played.games[0].id })).json()).toEqual(call);
        expect((await post(app, '/vault/reclaim', { id: 'x'.repeat(37) })).status).toBe(422);

        expect(told).toEqual([
            ['games', 'somebody', null],
            ['games', 'somebody', played.cursor],
            ['reclaim', 'somebody', played.games[0].id]
        ]);
    });

    it('answers a server with no vault in its own shape', async () =>
    {
        const response = await vaultAs([], undefined, { configured: false }).handle(new Request('http://local/api/vault'));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ configured: false });
    });

    it('takes only a day, a week or a month of break, terms an adult confirmed, and an amount written as text, before the port hears of it', async () =>
    {
        const told: unknown[][] = [];
        const app = vaultAs(told);

        for (const days of [0, 2, 365, '7', 7.5, null])
        {
            expect((await post(app, '/vault/break', { days })).status, String(days)).toBe(422);
        }

        for (const body of [{}, { adult: false }, { adult: 'yes' }])
        {
            expect((await post(app, '/vault/terms', body)).status, JSON.stringify(body)).toBe(422);
        }

        for (const body of [{}, { amount: 5 }, { amount: '9'.repeat(41) }, { amount: `1${ String.fromCharCode(0) }` }])
        {
            expect((await post(app, '/vault/deposit', body)).status, JSON.stringify(body)).toBe(422);
            expect((await post(app, '/vault/withdraw', body)).status, JSON.stringify(body)).toBe(422);
        }

        expect(told).toEqual([]);
    });
});

describe('the shop', () =>
{
    const collection = {
        owned: [{ item: 'dice.shiraz', via: 'gift', at: '2026-10-27T00:00:00.000Z', from: 'mina' }],
        chosen: [{ slot: 'ludo.dice', item: 'dice.shiraz' }]
    };

    const ORDER = { id: 'o-1', item: 'dice.shiraz', price: '12000000000000000000', state: 'quoted', deadline: '2026-10-27T10:30:00.000Z', at: '2026-10-27T10:00:00.000Z' };

    const CALL = { from: '0x00000000000000000000000000000000A11ce001', to: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512', data: '0x', value: '0xa688906bd8b00000', chainId: 1020 };

    const SENT = `0x${ 'AB'.repeat(32) }`;

    const ANSWERS: Record<string, unknown> = {
        collection,
        choose: collection,
        state: { open: true, chainId: 1020, items: [{ id: 'dice.shiraz', price: '12000000000000000000', sale: { price: '6000000000000000000', until: '2026-10-28T00:00:00.000Z' } }], featured: 'glow', may: 'yes' },
        balance: { address: CALL.from, wallet: '5' },
        purchase: { order: ORDER, call: CALL },
        orders: { orders: [ORDER] },
        one: ORDER,
        sent: { ...ORDER, state: 'sent', hash: SENT.toLowerCase() },
        earnings: { address: CALL.from, earnings: '3', share: 1000 },
        claim: CALL
    };

    const shopAs = (told: unknown[][], who: unknown = { userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' }, answers = ANSWERS) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: { principal: () => Promise.resolve(who) },
            shop: Object.fromEntries(Object.entries(answers).map(([verb, answer]) => [verb, (...said: unknown[]) =>
            {
                told.push([verb, ...said]);

                return Promise.resolve(answer);
            }]))
        } as unknown as Ports
    });

    const post = (app: ReturnType<typeof buildApp>, path: string, body: unknown) =>
        app.handle(new Request(`http://local/api${ path }`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body)
        }));

    it('is the shop, a reader\'s collection, their orders and their earnings, for somebody signed in', async () =>
    {
        const told: unknown[][] = [];
        const app = shopAs(told, null);
        const manifest = await (await app.handle(new Request('http://local/api/_manifest'))).json() as Record<string, Record<string, { method: string; path: string }>>;
        const routes = Object.values(manifest.shop);

        expect(Object.entries(manifest.shop).map(([name, route]) => `${ name } ${ route.method } ${ route.path }`).sort()).toEqual([
            'balance GET /shop/balance',
            'choose POST /shop/chosen',
            'claim POST /shop/earnings/claim',
            'collection GET /shop/collection',
            'earnings GET /shop/earnings',
            'one GET /shop/orders/:id',
            'order POST /shop/orders',
            'orders GET /shop/orders',
            'sent POST /shop/orders/:id/sent',
            'state GET /shop'
        ]);

        for (const route of routes)
        {
            const path = route.path.replace(':id', ORDER.id);
            const answer = route.method === 'GET' ? await app.handle(new Request(`http://local/api${ path }`)) : await post(app, path, {});

            expect(answer.status, `${ route.method } ${ path }`).toBe(401);
        }

        expect(told).toEqual([]);
    });

    it('orders a look, hands in its transaction and reads the orders, the wallet and the earnings, telling the port who asked', async () =>
    {
        const told: unknown[][] = [];
        const app = shopAs(told);
        const read = async (path: string) => await (await app.handle(new Request(`http://local/api${ path }`))).json();

        expect(await read('/shop')).toEqual(ANSWERS.state);
        expect(await (await post(app, '/shop/orders', { item: 'dice.shiraz' })).json()).toEqual(ANSWERS.purchase);
        expect((await post(app, '/shop/orders', { item: 'back.glow', for: 'mina' })).status).toBe(200);
        expect(await (await post(app, `/shop/orders/${ ORDER.id }/sent`, { hash: SENT })).json()).toEqual(ANSWERS.sent);
        expect(await read('/shop/orders?cursor=abc')).toEqual(ANSWERS.orders);
        expect(await read('/shop/orders')).toEqual(ANSWERS.orders);
        expect(await read(`/shop/orders/${ ORDER.id }`)).toEqual(ORDER);
        expect(await read('/shop/balance')).toEqual(ANSWERS.balance);
        expect(await read('/shop/earnings')).toEqual(ANSWERS.earnings);
        expect(await (await post(app, '/shop/earnings/claim', {})).json()).toEqual(CALL);

        expect(told).toEqual([
            ['state', 'somebody'],
            ['purchase', 'somebody', 'dice.shiraz', undefined],
            ['purchase', 'somebody', 'back.glow', 'mina'],
            ['sent', 'somebody', ORDER.id, SENT],
            ['orders', 'somebody', 'abc'],
            ['orders', 'somebody', null],
            ['one', 'somebody', ORDER.id],
            ['balance', 'somebody'],
            ['earnings', 'somebody'],
            ['claim', 'somebody']
        ]);
    });

    it('hands on a look given at Buy, and a shop that says the reader pays nothing for their own looks, as they came', async () =>
    {
        const app = shopAs([], undefined, { ...ANSWERS, state: { ...(ANSWERS.state as object), free: true }, purchase: { given: true } });

        expect(await (await post(app, '/shop/orders', { item: 'dice.shiraz' })).json()).toEqual({ given: true });
        expect(await (await app.handle(new Request('http://local/api/shop'))).json()).toEqual({ ...(ANSWERS.state as object), free: true });
    });

    it('says a shop that is turned off with its catalogue, and nothing that names a chain', async () =>
    {
        const catalogue = { items: [{ id: 'dice.glow', price: '5000000000000000000' }], featured: 'glow', may: 'yes' };
        const app = shopAs([], undefined, { ...ANSWERS, state: { open: false, chainId: 1020, ...catalogue } });

        expect(await (await app.handle(new Request('http://local/api/shop'))).json()).toEqual({ open: false, ...catalogue });
    });

    it('refuses what is no order and no transaction before the port is asked', async () =>
    {
        const told: unknown[][] = [];
        const app = shopAs(told);
        const nul = String.fromCharCode(0);

        for (const body of [{}, { item: 'd'.repeat(41) }, { item: 5 }, { item: 'dice.shiraz', for: 'm'.repeat(41) }, { item: `dice.${ nul }` }])
        {
            expect((await post(app, '/shop/orders', body)).status, JSON.stringify(body)).toBe(422);
        }

        for (const body of [{}, { hash: 'nope' }, { hash: `0x${ 'ab'.repeat(31) }` }, { hash: `0x${ 'zz'.repeat(32) }` }, { hash: `${ SENT }ab` }])
        {
            expect((await post(app, `/shop/orders/${ ORDER.id }/sent`, body)).status, JSON.stringify(body)).toBe(422);
        }

        expect(told).toEqual([]);
    });

    it('tells the port who chose what, Classic as no look, and answers with the collection', async () =>
    {
        const told: unknown[][] = [];
        const app = shopAs(told);

        expect(await (await app.handle(new Request('http://local/api/shop/collection'))).json()).toEqual(collection);
        expect(await (await post(app, '/shop/chosen', { slot: 'ludo.dice', item: 'dice.shiraz' })).json()).toEqual(collection);
        expect((await post(app, '/shop/chosen', { slot: 'table.celebration' })).status).toBe(200);

        expect(told).toEqual([
            ['collection', 'somebody'],
            ['choose', 'somebody', 'ludo.dice', 'dice.shiraz'],
            ['choose', 'somebody', 'table.celebration', null]
        ]);
    });

    it('refuses a slot nobody knows and a look that cannot be one before the port is asked', async () =>
    {
        const told: unknown[][] = [];
        const app = shopAs(told);

        for (const body of [{}, { slot: 'ludo.board', item: 'dice.shiraz' }, { slot: 'ludo.dice', item: 'd'.repeat(41) }, { slot: 'ludo.dice', item: 5 }, { slot: 'ludo.dice', item: `dice.${ String.fromCharCode(0) }` }])
        {
            expect((await post(app, '/shop/chosen', body)).status, JSON.stringify(body)).toBe(422);
        }

        expect(told).toEqual([]);
    });

    it('keeps the looks a person wears on every read that draws them, and a public read to the face and the page', async () =>
    {
        const listed = { deco: 'decoration.gold', nameplate: 'nameplate.neon' };
        const page = { theme: 'theme.shiraz', effect: 'effect.glow' };
        const joinedAt = '2026-10-01T00:00:00.000Z';
        const dana = { id: 'dana.w', handle: 'dana.w', displayName: 'Dana', bio: 'Plays Ludo', hue: 40, isMinor: false, ...listed };
        const face = { handle: 'dana.w', displayName: 'Dana', bio: 'Plays Ludo', hue: 40, ...listed };
        const standings = [{ handle: 'dana.w', person: { handle: 'dana.w', displayName: 'Dana', hue: 40, ...listed }, rating: 1250, played: 9, won: 3, xp: 400, rank: 1 }];
        const app = buildApp({
            db: fakeDb({ initialized: true }),
            config,
            log: silent,
            ports: {
                identity: {
                    principal: () => Promise.resolve({ userId: 'somebody', handle: 'dana.w', isMinor: false, sessionId: 'a-session' }),
                    me: () => Promise.resolve({ ...dana, joinedAt, ...page })
                },
                social: {
                    graph: () => Promise.resolve({ friends: [dana], incoming: [], outgoing: [], blocked: [], mutes: [] }),
                    directory: () => Promise.resolve([dana]),
                    names: () => Promise.resolve([dana]),
                    view: () => Promise.resolve({ person: dana, relation: 'friend', mutual: 0, joinedAt, ...page }),
                    shown: () => Promise.resolve({ person: { ...face, isMinor: false }, joinedAt, ...page })
                },
                match: { leaderboard: () => Promise.resolve({ game: 'ludo', window: 'all', standings }) }
            } as unknown as Ports
        });
        const read = async (path: string) => await (await app.handle(new Request(`http://local/api${ path }`))).json();

        expect(await read('/auth/me')).toEqual({ account: { ...dana, joinedAt, ...page } });
        expect(await read('/social')).toEqual({ friends: [dana], incoming: [], outgoing: [], blocked: [], mutes: [] });
        expect(await read('/social/people')).toEqual({ people: [dana] });
        expect(await read('/social/names?handles=dana.w')).toEqual({ people: [dana] });
        expect(await read('/social/people/dana.w')).toEqual({ person: dana, relation: 'friend', mutual: 0, joinedAt, ...page });
        expect(await read('/public/people/dana.w')).toEqual({ person: face, joinedAt, ...page });
        expect(await read('/catalogue/games/ludo/leaderboard')).toEqual({ game: 'ludo', window: 'all', standings });
    });
});

describe('markets', () =>
{
    const POSITION = {
        id: 'p-1',
        market: 'k-1',
        match: 'm-1',
        game: 'ludo',
        outcome: 1,
        choice: { kind: 'seat', seat: 1, who: 'sara.k' },
        address: '0x71c7656ec7ab88b098defb751b7401b5f6d8976f',
        amount: '5000000000000000000',
        state: 'prepared',
        deadline: '2026-10-28T10:02:00.000Z',
        at: '2026-10-28T10:00:00.000Z'
    };

    const CALL = { from: '0x00000000000000000000000000000000A11ce001', to: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512', data: '0x', value: '0x4563918244f40000', chainId: 1020 };

    const STATE = { open: true, may: 'yes', presets: ['1000000000000000000'], least: '1000000000000000000', most: '500000000000000000000', perBettor: '1', perDay: '2', pool: '3', feeBps: 0, window: 90 };

    const VIEW = { id: 'k-1', match: 'm-1', game: 'ludo', state: 'open', closesAt: '2026-10-28T10:01:30.000Z', feeBps: 0, minBettors: 2, minOutcomes: 2, outcomes: [{ choice: { kind: 'draw' }, pool: '0' }], pool: '0', bettors: 0, mine: [] };

    const SENT = `0x${ 'AB'.repeat(32) }`;

    const ANSWERS: Record<string, unknown> = {
        state: STATE,
        disclose: STATE,
        view: { market: VIEW },
        place: { position: POSITION, call: CALL },
        positions: { positions: [POSITION] },
        one: POSITION,
        sent: { ...POSITION, state: 'sent', hash: SENT.toLowerCase() },
        claim: CALL,
        claimSent: { positions: [POSITION] }
    };

    /** Every verb told the port with what it was handed. */
    const marketsAs = (told: unknown[][], who: unknown = { userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' }) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: { principal: () => Promise.resolve(who) },
            markets: Object.fromEntries(Object.entries(ANSWERS).map(([verb, answer]) => [verb, (...said: unknown[]) =>
            {
                told.push([verb, ...said]);

                return Promise.resolve(answer);
            }]))
        } as unknown as Ports
    });

    const send = (app: ReturnType<typeof buildApp>, path: string, body?: unknown) =>
        app.handle(new Request(`http://local/api${ path }`, {
            ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }),
            headers: { 'content-type': 'application/json' }
        }));

    it('is markets, a game\'s market, positions and their claims, for somebody signed in', async () =>
    {
        const told: unknown[][] = [];
        const app = marketsAs(told, null);
        const manifest = await (await app.handle(new Request('http://local/api/_manifest'))).json() as Record<string, Record<string, { method: string; path: string }>>;

        expect(Object.entries(manifest.markets).map(([name, route]) => `${ name } ${ route.method } ${ route.path }`).sort()).toEqual([
            'claim POST /markets/claims',
            'claimSent POST /markets/claims/sent',
            'disclose POST /markets/disclosure',
            'game GET /markets/matches/:match',
            'one GET /markets/positions/:id',
            'place POST /markets/:id/positions',
            'positions GET /markets/positions',
            'sent POST /markets/positions/:id/sent',
            'state GET /markets'
        ]);

        for (const route of Object.values(manifest.markets))
        {
            const path = route.path.replace(':id', 'k-1').replace(':match', 'm-1');
            const answer = route.method === 'GET' ? await app.handle(new Request(`http://local/api${ path }`)) : await send(app, path, {});

            expect(answer.status, `${ route.method } ${ path }`).toBe(401);
        }

        expect(told).toEqual([]);
    });

    it('tells the port who asked, and hands on what it answers', async () =>
    {
        const told: unknown[][] = [];
        const app = marketsAs(told);
        const read = async (path: string) => await (await send(app, path)).json();

        expect(await read('/markets')).toEqual(STATE);
        expect(await (await send(app, '/markets/disclosure', {})).json()).toEqual(STATE);
        expect(await read('/markets/matches/m-1')).toEqual({ market: VIEW });
        expect(await (await send(app, '/markets/k-1/positions', { outcome: 1, amount: '5000000000000000000' })).json()).toEqual(ANSWERS.place);
        expect(await read('/markets/positions?cursor=abc')).toEqual(ANSWERS.positions);
        expect(await read('/markets/positions/p-1')).toEqual(POSITION);
        expect(await (await send(app, '/markets/positions/p-1/sent', { hash: SENT })).json()).toEqual(ANSWERS.sent);
        expect(await (await send(app, '/markets/claims', { positions: ['p-1'] })).json()).toEqual(CALL);
        expect(await (await send(app, '/markets/claims/sent', { hash: SENT, positions: ['p-1'] })).json()).toEqual(ANSWERS.claimSent);

        expect(told).toEqual([
            ['state', 'somebody'],
            ['disclose', 'somebody'],
            ['view', 'somebody', 'm-1'],
            ['place', 'somebody', 'k-1', { outcome: 1, amount: '5000000000000000000' }],
            ['positions', 'somebody', 'abc'],
            ['one', 'somebody', 'p-1'],
            ['sent', 'somebody', 'p-1', SENT],
            ['claim', 'somebody', ['p-1']],
            ['claimSent', 'somebody', SENT, ['p-1']]
        ]);
    });

    it('refuses an outcome, an amount, a transaction or a list of positions that cannot be one before the port is asked', async () =>
    {
        const told: unknown[][] = [];
        const app = marketsAs(told);
        const many = Array.from({ length: 51 }, (_, index) => `p-${ index }`);

        for (const body of [{}, { outcome: 16, amount: '1' }, { outcome: -1, amount: '1' }, { outcome: 1.5, amount: '1' }, { outcome: 0, amount: '1.5' }, { outcome: 0, amount: '9'.repeat(41) }, { outcome: 0 }])
        {
            expect((await send(app, '/markets/k-1/positions', body)).status, JSON.stringify(body)).toBe(422);
        }

        for (const body of [{}, { hash: 'nope' }, { hash: `0x${ 'ab'.repeat(31) }` }])
        {
            expect((await send(app, '/markets/positions/p-1/sent', body)).status, JSON.stringify(body)).toBe(422);
        }

        for (const body of [{}, { positions: [] }, { positions: many }, { positions: ['x'.repeat(65)] }])
        {
            expect((await send(app, '/markets/claims', body)).status, JSON.stringify(body).slice(0, 60)).toBe(422);
            expect((await send(app, '/markets/claims/sent', { hash: SENT, ...body })).status, JSON.stringify(body).slice(0, 60)).toBe(422);
        }

        expect(told).toEqual([]);
    });
});

describe('the owner\'s view of the vault', () =>
{
    const owned = (told: unknown[][], answer: unknown) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                principal: () => Promise.resolve({ userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            admin: Object.fromEntries(['vault', 'fee', 'ceiling', 'fees', 'pause', 'staff', 'setStaff', 'log', 'people', 'person', 'history', 'note', 'suspend', 'lift', 'clear', 'signOut', 'minor', 'reports', 'reportsWaiting', 'report', 'review', 'play', 'switchGame', 'liveMatches', 'waitingTables', 'voidMatch', 'closeTable', 'overview', 'checks', 'closeCheck', 'live', 'notice', 'putNotice', 'endNotice', 'shop', 'shopItem', 'shopFeature', 'shopOrders', 'giveLook', 'takeLook', 'shopMoney', 'shopWithdraw', 'shopShare', 'shopSeller', 'shopPause', 'shopRefund', 'minters', 'minterGrant', 'minterRevoke', 'minterSent', 'invites', 'campaigns', 'writeCampaign', 'changeCampaign', 'moveCampaign', 'rewards', 'decideReward'].map((verb) => [verb, (...said: unknown[]) =>
            {
                told.push([verb, ...said]);

                return Promise.resolve(answer);
            }]))
        } as unknown as Ports
    });

    const sent = (app: ReturnType<typeof buildApp>, path: string, body?: unknown) => app.handle(new Request(`http://local/api/admin${ path }`, body === undefined
        ? {}
        : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

    it('answers anybody who is not the owner as a page that is not there, on every route', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const answers = [
            await sent(app, '/vault'),
            await sent(app, '/vault/fee', { bps: 400 }),
            await sent(app, '/vault/ceiling', { amount: '9' }),
            await sent(app, '/vault/fees', { amount: '2' }),
            await sent(app, '/vault/pause', { paused: true })
        ];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([['vault', 'somebody'], ['fee', 'somebody', 400], ['ceiling', 'somebody', '9'], ['fees', 'somebody', '2'], ['pause', 'somebody', true]]);
    });

    it('hands the owner\'s wallet the call the port composed, and nothing the wire does not declare', async () =>
    {
        const call = { from: `0x${ 'ab'.repeat(20) }`, to: `0x${ '12'.repeat(20) }`, data: '0x1234', value: '0x0', chainId: 31337 };
        const response = await sent(owned([], { ...call, secret: 'x' }), '/vault/fee', { bps: 400 });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(call);
    });

    it('refuses a fee the wire cannot hold before any port is asked', async () =>
    {
        const told: unknown[][] = [];
        const response = await sent(owned(told, null), '/vault/fee', { bps: 10_001 });

        expect(response.status).toBe(422);
        expect(told).toEqual([]);
    });

    it('answers anybody who is not on the staff as a page that is not there, on the staff and the log as well', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const change = { handle: 'mina', role: 'moderator', reason: 'Reads the reports' };
        const answers = [await sent(app, '/staff'), await sent(app, '/staff', change), await sent(app, '/log?kind=grant&person=mina')];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([['staff', 'somebody'], ['setStaff', 'somebody', change], ['log', 'somebody', { kind: 'grant', person: 'mina' }]]);
    });

    it('answers anybody who may not read the people as a page that is not there, on the list, a person and every action on one', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const note = { text: 'Watches the Friday tables' };
        const suspension = { days: 7, category: 'harassment', reason: 'Rude at a Ludo table' };
        const lifting = { reason: 'Said sorry to the table' };
        const clearing = { part: 'name', reason: 'A name meant to insult' };
        const ending = { reason: 'Their wallet was taken' };
        const marking = { minor: true, reason: 'Said they are fifteen in a report' };
        const answers = [
            await sent(app, '/people?list=minors&q=mina'),
            await sent(app, '/people/mina'),
            await sent(app, '/people/mina/history?cursor=abc'),
            await sent(app, '/people/mina/notes', note),
            await sent(app, '/people/mina/suspend', suspension),
            await sent(app, '/people/mina/lift', lifting),
            await sent(app, '/people/mina/clear', clearing),
            await sent(app, '/people/mina/sign-out', ending),
            await sent(app, '/people/mina/minor', marking)
        ];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([
            ['people', 'somebody', { list: 'minors', q: 'mina' }],
            ['person', 'somebody', 'mina'],
            ['history', 'somebody', 'mina', 'abc'],
            ['note', 'somebody', 'mina', note],
            ['suspend', 'somebody', 'mina', suspension],
            ['lift', 'somebody', 'mina', lifting],
            ['clear', 'somebody', 'mina', clearing],
            ['signOut', 'somebody', 'mina', ending],
            ['minor', 'somebody', 'mina', marking]
        ]);
    });

    it('answers anybody who may not run the games as a page that is not there, on the games, a switch, a game ended and a table closed', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const off = { on: false, reason: 'A bug in the deal, off until it is fixed' };
        const ending = { reason: 'Stuck after a fault in the sweep' };
        const answers = [
            await sent(app, '/play'),
            await sent(app, '/play/games/ludo', off),
            await sent(app, '/play/matches?list=stuck&game=ludo&cursor=abc'),
            await sent(app, '/play/tables?game=hokm'),
            await sent(app, '/play/matches/m1/void', ending),
            await sent(app, '/play/tables/t1/close', ending)
        ];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([
            ['play', 'somebody'],
            ['switchGame', 'somebody', 'ludo', off],
            ['liveMatches', 'somebody', { list: 'stuck', game: 'ludo', cursor: 'abc' }],
            ['waitingTables', 'somebody', { game: 'hokm' }],
            ['voidMatch', 'somebody', 'm1', ending],
            ['closeTable', 'somebody', 't1', ending]
        ]);
        expect((await sent(app, '/play/matches?list=open')).status).toBe(422);
        expect((await sent(app, '/play/matches/m1/void', { reason: 'no' })).status).toBe(422);
        expect((await sent(app, '/play/matches/m1/void', {})).status).toBe(422);
        expect((await sent(app, '/play/tables/t1/close', { reason: 'no' })).status).toBe(422);
        expect((await sent(app, '/play/tables/t1/close', {})).status).toBe(422);
        expect((await sent(app, '/play/games/ludo', { on: 'no', reason: 'A bug in the deal' })).status).toBe(422);
        expect((await sent(app, '/play/games/ludo', { on: false, reason: 'no' })).status).toBe(422);
        expect((await sent(app, '/play/games/ludo', { on: false })).status).toBe(422);
    });

    it('answers anybody who may not see the overview or who is online as a page that is not there', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const answers = [await sent(app, '/overview'), await sent(app, '/live?cursor=mina')];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([['overview', 'somebody'], ['live', 'somebody', { cursor: 'mina' }]]);
        expect((await sent(app, `/live?cursor=${ 'x'.repeat(81) }`)).status).toBe(422);
    });

    it('carries the alerts standing, the server\'s measures and the money on its way as the port answers them', async () =>
    {
        const overview = {
            at: '2026-10-28T22:00:00.000Z',
            people: { total: 1, day: 0, week: 0, active: 1, suspended: 0, minors: 0 },
            online: 1,
            games: [],
            stuck: 0,
            reports: 0,
            alerts: [{ alert: 'backlog', about: 'orders', level: 'warn', value: 700, limit: 600, since: '2026-10-28T21:00:00.000Z' }],
            health: {
                uptime: 60,
                rss: 100,
                heap: 50,
                loop: { busy: 0.1, stall: 2 },
                pool: { total: 4, idle: 3, waiting: 0 },
                sockets: 3,
                requests: 9,
                failed: 0,
                failures: [],
                watch: {
                    opened: 4,
                    closed: { 1000: 3, 4413: 1 },
                    refused: { ceiling: 1 },
                    deepest: 2,
                    waiting: 5,
                    delivery: { frames: 60, p50: 11, p95: 28, p99: 34 },
                    families: [{ family: 'tables', requests: 9, failed: 0 }],
                    queues: [{ queue: 'orders', count: 2, oldest: 700 }, { queue: 'gifts', count: 0 }],
                    moves: { settled: 1 },
                    sampledAt: '2026-10-28T21:59:50.000Z'
                }
            },
            payouts: { stuck: 1, markets: { count: 1, oldest: 90 }, failedLocks: 2, failing: [{ worker: 'stakes', count: 1, oldest: 130 }], reachable: false, checks: { open: 1, oldest: 300 } }
        };
        const response = await sent(owned([], overview), '/overview');

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(overview);
    });

    it('answers anybody whose role does not open Money as a page that is not there when they ask what NuraChain disagrees with', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const response = await sent(app, '/checks?list=closed&cursor=12|x');
        const body = await response.json() as { error: { code: string; message: string } };

        expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        expect(told).toEqual([['checks', 'somebody', { list: 'closed', cursor: '12|x' }]]);
        expect((await sent(app, '/checks?list=everything')).status).toBe(422);
        expect((await sent(app, `/checks?cursor=${ 'x'.repeat(81) }`)).status).toBe(422);
    });

    it('closes a disagreement only for a role that opens Money, and only with a reason', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const response = await sent(app, '/checks/c1/close', { reason: 'Looked at the receipt' });
        const body = await response.json() as { error: { code: string; message: string } };

        expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        expect(told).toEqual([['closeCheck', 'somebody', 'c1', { reason: 'Looked at the receipt' }]]);
        expect((await sent(app, '/checks/c1/close', {})).status).toBe(422);
        expect((await sent(app, '/checks/c1/close', { reason: 'no' })).status).toBe(422);
        expect((await sent(app, '/checks/c1/close', { reason: '   ' })).status).toBe(422);
    });

    it('answers anybody who may not run the notice as a page that is not there, and takes one only in both languages for the hours offered', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const put = { en: 'Back at ten', fa: 'ساعت ده برمی‌گردیم', hours: 6, reason: 'Maintenance tonight' };
        const answers = [await sent(app, '/notice'), await sent(app, '/notice', put), await sent(app, '/notice/end', { id: 'n-1', reason: 'It is done' })];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([['notice', 'somebody'], ['putNotice', 'somebody', put], ['endNotice', 'somebody', { id: 'n-1', reason: 'It is done' }]]);

        for (const bad of [
            { ...put, en: 'no' },
            { ...put, fa: '     ' },
            { ...put, en: 'x'.repeat(201) },
            { ...put, hours: 2 },
            { ...put, hours: '6' },
            { ...put, reason: 'no' },
            { en: put.en, hours: 6, reason: put.reason }
        ])
        {
            expect((await sent(app, '/notice', bad)).status).toBe(422);
        }

        expect((await sent(app, '/notice/end', {})).status).toBe(422);
        expect((await sent(app, '/notice/end', { reason: 'It is done' })).status).toBe(422);
        expect((await sent(app, '/notice/end', { id: 'x'.repeat(37), reason: 'It is done' })).status).toBe(422);
        expect(told).toHaveLength(3);
    });

    it('hands the notice\'s lines to the port without the spaces round them', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);

        await sent(app, '/notice', { en: '  Back at ten  ', fa: ' ساعت ده برمی‌گردیم ', hours: 1, reason: 'Maintenance tonight' });

        expect(told).toEqual([['putNotice', 'somebody', { en: 'Back at ten', fa: 'ساعت ده برمی‌گردیم', hours: 1, reason: 'Maintenance tonight' }]]);
    });

    it('answers anybody who may not work the reports as a page that is not there, on the queue, the count, a report and an outcome', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const outcome = { outcome: 'reviewed', reason: 'Read it, nothing to do' };
        const answers = [
            await sent(app, '/reports?status=all&cursor=abc'),
            await sent(app, '/reports/waiting'),
            await sent(app, '/reports/r1'),
            await sent(app, '/reports/r1/review', outcome)
        ];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([
            ['reports', 'somebody', { status: 'all', cursor: 'abc' }],
            ['reportsWaiting', 'somebody'],
            ['report', 'somebody', 'r1'],
            ['review', 'somebody', 'r1', outcome]
        ]);
        expect((await sent(app, '/reports?status=open')).status).toBe(422);
        expect((await sent(app, '/reports/r1/review', { outcome: 'closed', reason: 'Closed it for good' })).status).toBe(422);
        expect((await sent(app, '/reports/r1/review', { outcome: 'actioned', reason: 'ok' })).status).toBe(422);
    });

    it('refuses a change with no real reason, a role the page cannot grant, and a kind the log does not have, before any port is asked', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);

        expect((await sent(app, '/staff', { handle: 'mina', role: 'moderator', reason: 'ok' })).status).toBe(422);
        expect((await sent(app, '/staff', { handle: 'mina', role: 'moderator', reason: '      ' })).status).toBe(422);
        expect((await sent(app, '/people/mina/notes', { text: 'ok' })).status).toBe(422);
        expect((await sent(app, '/people/mina/notes', { text: `\t${ ' '.repeat(40) }\n` })).status).toBe(422);
        expect((await sent(app, '/people/mina/notes', { text: 'x'.repeat(501) })).status).toBe(422);
        expect((await sent(app, '/people?list=everybody')).status).toBe(422);
        expect((await sent(app, '/people/mina/suspend', { days: 2, category: 'spam', reason: 'Two days of it' })).status).toBe(422);
        expect((await sent(app, '/people/mina/suspend', { days: 7, category: 'rude', reason: 'Rude all week' })).status).toBe(422);
        expect((await sent(app, '/people/mina/suspend', { category: 'spam', reason: '   ' })).status).toBe(422);
        expect((await sent(app, '/people/mina/lift', { reason: 'ok' })).status).toBe(422);
        expect((await sent(app, '/people/mina/clear', { part: 'avatar', reason: 'An old picture' })).status).toBe(422);
        expect((await sent(app, '/people/mina/clear', { part: 'bio', reason: '  ' })).status).toBe(422);
        expect((await sent(app, '/people/mina/sign-out', {})).status).toBe(422);
        expect((await sent(app, '/people/mina/minor', { reason: 'Said they are fifteen' })).status).toBe(422);
        expect((await sent(app, '/people/mina/minor', { minor: 'yes', reason: 'Said they are fifteen' })).status).toBe(422);
        expect((await sent(app, '/people/mina/minor', { minor: true, reason: 'ok' })).status).toBe(422);
        expect((await sent(app, `/people/mina/history?cursor=${ 'x'.repeat(81) }`)).status).toBe(422);
        expect((await sent(app, '/staff', { handle: 'mina', role: 'owner', reason: 'Runs it all now' })).status).toBe(422);
        expect((await sent(app, '/staff', { handle: 'mina', role: 'admin', reason: 'x'.repeat(501) })).status).toBe(422);
        expect((await sent(app, '/log?kind=delete')).status).toBe(422);
        expect(told).toEqual([]);
    });

    it('answers anybody who may not give a look as a page that is not there, and takes a look and a reason only in the shapes the wire offers', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const give = { item: 'dice.jade', reason: 'For winning the cup' };
        const take = { reason: 'Given by mistake' };
        const answers = [await sent(app, '/people/mina/looks', give), await sent(app, '/people/mina/looks/dice.jade/take', take)];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([['giveLook', 'somebody', 'mina', give], ['takeLook', 'somebody', 'mina', 'dice.jade', take]]);
        expect((await sent(app, '/people/mina/looks', { item: 'x'.repeat(41), reason: give.reason })).status).toBe(422);
        expect((await sent(app, '/people/mina/looks', { item: 'dice.jade', reason: 'no' })).status).toBe(422);
        expect((await sent(app, '/people/mina/looks', { reason: give.reason })).status).toBe(422);
        expect((await sent(app, '/people/mina/looks/dice.jade/take', {})).status).toBe(422);
        expect(told).toHaveLength(2);
    });

    it('answers anybody who may not read or move the shop\'s money as a page that is not there, and takes each call only in the shape the wire offers', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const order = '0a6a3f0e-1111-4222-8333-444455556666';
        const answers = [
            await sent(app, '/shop/money'),
            await sent(app, '/shop/money/withdraw', { amount: '5000000000000000000' }),
            await sent(app, '/shop/money/share', { bps: 1500 }),
            await sent(app, '/shop/money/seller', { address: '0x00000000000000000000000000000000000000aa' }),
            await sent(app, '/shop/money/pause', { paused: true }),
            await sent(app, `/shop/orders/${ order }/refund`, { reason: 'It delivered nothing' })
        ];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([
            ['shopMoney', 'somebody'],
            ['shopWithdraw', 'somebody', '5000000000000000000'],
            ['shopShare', 'somebody', 1500],
            ['shopSeller', 'somebody', '0x00000000000000000000000000000000000000aa'],
            ['shopPause', 'somebody', true],
            ['shopRefund', 'somebody', order, { reason: 'It delivered nothing' }]
        ]);
        expect((await sent(app, `/shop/orders/${ order }/refund`, { reason: 'no' })).status).toBe(422);
        expect((await sent(app, '/shop/money/share', { bps: 'all' })).status).toBe(422);
        expect((await sent(app, '/shop/money/pause', {})).status).toBe(422);
        expect(told).toHaveLength(6);
    });

    it('answers anybody who may not see or change the NFT minter\'s roles as a page that is not there, and takes a change only in the shapes the wire offers', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const change = '0a6a3f0e-1111-4222-8333-444455556666';
        const hash = `0x${ 'ab'.repeat(32) }`;
        const answers = [
            await sent(app, '/minters'),
            await sent(app, '/minters/looks/grant', { reason: 'The minter was refused' }),
            await sent(app, '/minters/achievements/revoke', { reason: 'The key was replaced' }),
            await sent(app, `/minters/changes/${ change }/sent`, { hash })
        ];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([
            ['minters', 'somebody'],
            ['minterGrant', 'somebody', 'looks', { reason: 'The minter was refused' }],
            ['minterRevoke', 'somebody', 'achievements', { reason: 'The key was replaced' }],
            ['minterSent', 'somebody', change, { hash }]
        ]);
        expect((await sent(app, '/minters/looks/grant', { reason: 'no' })).status).toBe(422);
        expect((await sent(app, '/minters/looks/grant', {})).status).toBe(422);
        expect((await sent(app, '/minters/looks/revoke', { reason: 'x'.repeat(501) })).status).toBe(422);
        expect((await sent(app, `/minters/changes/${ change }/sent`, { hash: '0x1234' })).status).toBe(422);
        expect((await sent(app, `/minters/changes/${ change }/sent`, { hash: `0x${ 'zz'.repeat(32) }` })).status).toBe(422);
        expect((await sent(app, `/minters/changes/${ change }/sent`, {})).status).toBe(422);
        expect(told).toHaveLength(4);
    });

    it('hands the owner\'s wallet the call the port composed for a change and its id, and nothing the wire does not declare', async () =>
    {
        const id = '0a6a3f0e-1111-4222-8333-444455556666';
        const call = { from: `0x${ 'ab'.repeat(20) }`, to: `0x${ '12'.repeat(20) }`, data: '0x1234', value: '0x0', chainId: 31337 };
        const response = await sent(owned([], { change: id, call: { ...call, secret: 'x' }, key: 'not-for-the-wire' }), '/minters/looks/grant', { reason: 'The minter was refused' });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ change: id, call });
    });

    it('answers anybody who may not run invites as a page that is not there, and takes a campaign, a move and a decision only in the shapes the wire offers', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const id = '0a6a3f0e-1111-4222-8333-444455556666';
        const campaign = { name: 'Bring a friend', inviterItem: 'dice.glow', milestones: [{ count: 3, item: 'decoration.jade' }], review: false, reason: 'Spring is here' };
        const answers = [
            await sent(app, '/invites'),
            await sent(app, '/invites/campaigns?cursor=c'),
            await sent(app, '/invites/campaigns', campaign),
            await sent(app, `/invites/campaigns/${ id }`, campaign),
            await sent(app, `/invites/campaigns/${ id }/state`, { to: 'active', reason: 'Spring is here' }),
            await sent(app, '/invites/rewards?list=given'),
            await sent(app, `/invites/rewards/${ id }`, { to: 'given', reason: 'A real friend' })
        ];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([
            ['invites', 'somebody'],
            ['campaigns', 'somebody', { cursor: 'c' }],
            ['writeCampaign', 'somebody', campaign],
            ['changeCampaign', 'somebody', id, campaign],
            ['moveCampaign', 'somebody', id, { to: 'active', reason: 'Spring is here' }],
            ['rewards', 'somebody', { list: 'given' }],
            ['decideReward', 'somebody', id, { to: 'given', reason: 'A real friend' }]
        ]);
        expect((await sent(app, '/invites/campaigns', { ...campaign, name: 'ab' })).status).toBe(422);
        expect((await sent(app, '/invites/campaigns', { ...campaign, milestones: Array.from({ length: 6 }, (_, at) => ({ count: at + 1, item: 'dice.glow' })) })).status).toBe(422);
        expect((await sent(app, '/invites/campaigns', { ...campaign, most: 0 })).status).toBe(422);
        expect((await sent(app, '/invites/campaigns', { ...campaign, review: undefined })).status).toBe(422);
        expect((await sent(app, `/invites/campaigns/${ id }/state`, { to: 'draft', reason: 'Back to the start' })).status).toBe(422);
        expect((await sent(app, `/invites/rewards/${ id }`, { to: 'review', reason: 'Look again' })).status).toBe(422);
        expect((await sent(app, '/invites/rewards?list=pending')).status).toBe(422);
        expect(told).toHaveLength(7);
    });

    it('hands the owner\'s wallet the shop\'s call as the port composed it', async () =>
    {
        const call = { from: '0x00000000000000000000000000000000000000aa', to: '0x00000000000000000000000000000000000000bb', data: '0x5c975abb', value: '0x0', chainId: 31337 };
        const app = owned([], call);
        const response = await sent(app, '/shop/money/pause', { paused: false });

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual(call);
    });

    it('answers anybody who may not run the shop as a page that is not there, and takes a price, a sale, a status or a collection only in the shapes the wire offers', async () =>
    {
        const told: unknown[][] = [];
        const app = owned(told, null);
        const price = { price: '7000000000000000000', reason: 'Seven for the launch' };
        const sale = { sale: { price: '5000000000000000000', hours: 72 }, reason: 'A weekend sale' };
        const ended = { sale: false, reason: 'The weekend is over' };
        const status = { status: 'hidden', reason: 'Off the shelf for now' };
        const featured = { collection: 'jade', reason: 'Jade for the new year' };
        const answers = [
            await sent(app, '/shop'),
            await sent(app, '/shop/items/dice.glow', price),
            await sent(app, '/shop/items/dice.glow', sale),
            await sent(app, '/shop/items/bundle.jade', ended),
            await sent(app, '/shop/items/dice.glow', status),
            await sent(app, '/shop/featured', featured),
            await sent(app, '/shop/orders?state=paid&delivered=no&item=dice.glow&person=@mina&cursor=abc')
        ];

        for (const response of answers)
        {
            const body = await response.json() as { error: { code: string; message: string } };

            expect([response.status, body.error.code, body.error.message]).toEqual([404, 'not-found', 'Nothing there.']);
        }

        expect(told).toEqual([
            ['shop', 'somebody'],
            ['shopItem', 'somebody', 'dice.glow', price],
            ['shopItem', 'somebody', 'dice.glow', sale],
            ['shopItem', 'somebody', 'bundle.jade', ended],
            ['shopItem', 'somebody', 'dice.glow', status],
            ['shopFeature', 'somebody', featured],
            ['shopOrders', 'somebody', { state: 'paid', delivered: 'no', item: 'dice.glow', person: '@mina', cursor: 'abc' }]
        ]);

        for (const bad of [
            { price: '0', reason: price.reason },
            { price: '07', reason: price.reason },
            { price: '1.5', reason: price.reason },
            { price: '1'.repeat(25), reason: price.reason },
            { price: 7, reason: price.reason },
            { sale: { price: '5', hours: 2 }, reason: sale.reason },
            { sale: { price: '0', hours: 24 }, reason: sale.reason },
            { sale: true, reason: sale.reason },
            { status: 'gone', reason: status.reason },
            { price: price.price, reason: 'ok' },
            { price: price.price }
        ])
        {
            expect((await sent(app, '/shop/items/dice.glow', bad)).status, JSON.stringify(bad)).toBe(422);
        }

        expect((await sent(app, '/shop/featured', { collection: 'bronze', reason: featured.reason })).status).toBe(422);
        expect((await sent(app, '/shop/featured', { collection: 'jade', reason: '   ' })).status).toBe(422);
        expect((await sent(app, '/shop/orders?state=lost')).status).toBe(422);
        expect((await sent(app, '/shop/orders?delivered=yes')).status).toBe(422);
        expect((await sent(app, `/shop/orders?person=${ 'x'.repeat(41) }`)).status).toBe(422);
        expect(told).toHaveLength(7);
    });

    it('sends the shop and its orders as the wire declares them, and nothing the port added', async () =>
    {
        const item = { id: 'dice.glow', price: '7', listed: '12', sale: { price: '5', until: '2026-10-30T09:00:00.000Z' }, status: 'on-sale', sold: 3 };
        const order = {
            id: 'o-1',
            item: 'dice.glow',
            price: '7',
            state: 'paid',
            buyer: { handle: 'sara.k', displayName: 'Sara', hue: 20 },
            for: { handle: 'mina', displayName: 'Mina', hue: 40 },
            at: '2026-10-29T09:00:00.000Z',
            paidAt: '2026-10-29T09:01:00.000Z',
            hash: `0x${ 'ab'.repeat(32) }`,
            delivered: true
        };
        const shop = await sent(owned([], { featured: 'jade', items: [{ ...item, salePrice: '5' }], secret: 'x' }), '/shop');
        const orders = await sent(owned([], { rows: [{ ...order, buyerId: 'a-uuid', buyer: { ...order.buyer, id: 'a-uuid' } }], cursor: 'c' }), '/shop/orders');

        expect(await shop.json()).toEqual({ featured: 'jade', items: [item] });
        expect(await orders.json()).toEqual({ rows: [order], cursor: 'c' });
    });

    it('sends the staff and the log as the wire declares them, and nothing the port added', async () =>
    {
        const owner = { handle: 'dana.w', displayName: 'Dana', hue: 210, role: 'owner' };
        const member = { handle: 'mina', displayName: 'Mina', hue: 40, role: 'moderator', grantedBy: 'dana.w', grantedAt: '2026-10-22T09:00:00.000Z' };
        const list = await sent(owned([], { owners: [{ ...owner, address: '0xsecret' }], members: [{ ...member, address: '0xsecret' }], secret: 'x' }), '/staff');
        const row = { id: 'a-row', at: '2026-10-22T09:00:00.000Z', staff: 'dana.w', staffRole: 'owner', kind: 'grant', person: 'mina', reason: 'Reads the reports', details: { to: 'moderator' } };
        const log = await sent(owned([], { rows: [{ ...row, staffId: 'a-uuid' }] }), '/log');

        expect(await list.json()).toEqual({ owners: [owner], members: [member] });
        expect(await log.json()).toEqual({ rows: [row] });
    });
});

describe('checking a game played for NURA', () =>
{
    const proof = {
        game: 'ludo',
        variant: 'standard',
        seats: [0, 1],
        target: 0,
        cube: false,
        blinds: 'low',
        chainId: 31337,
        vault: `0x${ '12'.repeat(20) }`,
        amount: '10000000000000000000',
        feeBps: 500,
        state: 'settled',
        players: [{
            seat: 0,
            who: 'dana',
            address: `0x${ 'ab'.repeat(20) }`,
            commit: `0x${ '01'.repeat(32) }`,
            secret: `0x${ '02'.repeat(32) }`,
            nonce: `0x${ '03'.repeat(32) }`,
            deadline: 1_900_000_000,
            signature: `0x${ '04'.repeat(65) }`
        }],
        actions: [{ rev: 1, seat: -1, kind: 'open', payload: '{}', events: '[]' }],
        openTx: `0x${ 'ab'.repeat(32) }`
    };

    const checkedAs = (told: unknown[][], answer: unknown = proof) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                principal: () => Promise.resolve({ userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            match: {
                proof: (...said: unknown[]) =>
                {
                    told.push(said);

                    return Promise.resolve(answer);
                }
            }
        } as unknown as Ports
    });

    it('hands the read the reader and the id as it came, and sends what the wire declares and nothing else', async () =>
    {
        const told: unknown[][] = [];
        const response = await call(checkedAs(told, { ...proof, secrets: 'x', players: [{ ...proof.players[0], key: 'y' }] }), '/api/matches/A-MATCH/proof');

        expect(response.status).toBe(200);
        expect(told).toEqual([['somebody', 'A-MATCH']]);
        expect(await response.json()).toEqual(proof);
    });

    it('answers a game it will not prove in the bytes of a game that is not there', async () =>
    {
        const response = await call(checkedAs([], null), '/api/matches/a-match/proof');
        const body = await response.json() as { error: { code: string; message: string } };

        expect(response.status).toBe(404);
        expect([body.error.code, body.error.message]).toEqual(['not-found', 'No game there.']);
    });
});

describe('watching a game', () =>
{
    const shown = {
        match: {
            id: 'a-match',
            tableId: 'a-table',
            game: 'ludo',
            rev: 3,
            seats: 2,
            players: [{ seat: 0, who: 'dana' }, { seat: 1, who: 'omid' }],
            turn: 0,
            view: ludoEngine.view(ludoEngine.create([0, 1], { die: () => 1 }, { target: 0, cube: false, blinds: 'low', variant: 'standard' }).state, null),
            startedAt: '2026-10-12T00:00:00.000Z'
        },
        live: true,
        events: [{ rev: 3, seat: 0, at: '2026-10-12T00:00:31.000Z', log: { kind: 'ludo', moves: [{ e: 'roll', seat: 0, die: 4 }] } }]
    };

    const watchedAs = (told: unknown[][], answer: unknown = shown) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                principal: () => Promise.resolve({ userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            match: {
                watch: (...said: unknown[]) =>
                {
                    told.push(said);

                    return Promise.resolve(answer);
                }
            }
        } as unknown as Ports
    });

    it('hands the read the id as it came and the revision the reader holds', async () =>
    {
        const told: unknown[][] = [];
        const response = await call(watchedAs(told), '/api/matches/A-MATCH/watch?rev=2');

        expect(response.status).toBe(200);
        expect(told).toEqual([['somebody', 'A-MATCH', 2]]);
    });

    it('reads a revision that is absent, or is no whole number, as no revision at all', async () =>
    {
        const told: unknown[][] = [];
        const app = watchedAs(told);
        const queries = ['', '?rev=', '?rev=abc', '?rev=-1', '?rev=1.5', '?rev=2e3', '?rev=12abc', '?rev=%201', '?rev=99999999999999999999'];

        for (const query of queries)
        {
            expect((await call(app, `/api/matches/a-match/watch${ query }`)).status, query).toBe(200);
        }

        expect(told.map((said) => said[2])).toEqual(queries.map(() => null));
    });

    it('sends the events beside the board, and nothing the wire does not declare', async () =>
    {
        const answer = { ...shown, secret: 'x', events: [{ ...shown.events[0], secret: 'y' }] };
        const body = await (await call(watchedAs([], answer), '/api/matches/a-match/watch?rev=0')).json() as Record<string, unknown>;

        expect(body.events).toEqual(shown.events);
        expect(Object.keys(body).sort()).toEqual(['events', 'live', 'match']);
    });

    it('answers nothing to watch in one sentence, whatever revision was asked from', async () =>
    {
        const app = watchedAs([], null);
        const said: unknown[] = [];

        for (const query of ['', '?rev=0', '?rev=7', '?rev=abc'])
        {
            const response = await call(app, `/api/matches/a-match/watch${ query }`);
            const body = await response.json() as { error: { code: string; message: string } };

            expect(response.status, query).toBe(404);
            said.push([body.error.code, body.error.message]);
        }

        expect(new Set(said.map((one) => JSON.stringify(one))).size).toBe(1);
        expect(said[0]).toEqual(['not-found', 'No game to watch there.']);
    });
});

describe('leaving a table', () =>
{
    const seatedAs = (told: unknown[][]) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                principal: () => Promise.resolve({ userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            table: {
                leave: (...said: unknown[]) =>
                {
                    told.push(said);

                    return Promise.resolve();
                }
            }
        } as unknown as Ports
    });

    const leave = (app: ReturnType<typeof buildApp>, body: string | undefined) =>
        app.handle(new Request('http://local/api/tables/a-table/leave', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body
        }));

    it('has to say whether it may forfeit, and is not passed on until it does', async () =>
    {
        const told: unknown[][] = [];
        const app = seatedAs(told);

        for (const body of ['{}', '{"forfeit":"yes"}', '{"forfeit":1}', '{"forfeit":null}'])
        {
            const response = await leave(app, body);

            expect(response.status, body).toBe(422);
            expect(await response.json(), body).toMatchObject({ error: { code: 'validation-failed' } });
        }

        expect((await leave(app, undefined)).status).toBe(400);
        expect(told).toEqual([]);
    });

    it('tells the table what the request said, either way', async () =>
    {
        const told: unknown[][] = [];
        const app = seatedAs(told);

        for (const forfeit of [false, true])
        {
            const response = await leave(app, JSON.stringify({ forfeit }));

            expect(response.status).toBe(200);
            expect(await response.json()).toEqual({ ok: true });
        }

        expect(told).toEqual([['somebody', 'a-table', false], ['somebody', 'a-table', true]]);
    });
});

describe('a voice message’s file', () =>
{
    const FILE = '0b5b0d47-5a3c-4f8e-9a51-6f0b3c2d1e7a';

    const voiced = (told: unknown[][], options: { signedIn?: boolean; fresh?: boolean; held?: Uint8Array | null } = {}) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                principal: () => Promise.resolve(options.signedIn === false ? null : { userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            chat: {
                storeVoice: (me: string, id: string, bytes: Uint8Array) =>
                {
                    told.push(['store', me, id, bytes.byteLength]);
                    return Promise.resolve({ id, size: bytes.byteLength, fresh: options.fresh !== false });
                },
                voiceFile: (me: string, id: string) =>
                {
                    told.push(['fetch', me, id]);
                    return Promise.resolve(options.held === undefined ? new Uint8Array([1, 2, 3, 4]) : options.held);
                },
                played: (me: string, conversationId: string, messageId: string) =>
                {
                    told.push(['played', me, conversationId, messageId]);
                    return Promise.resolve();
                }
            }
        } as unknown as Ports
    });

    const put = (app: ReturnType<typeof buildApp>, body: Uint8Array, headers: Record<string, string> = {}) =>
        app.handle(new Request(`http://local/api/chat/voice/${ FILE }`, {
            method: 'PUT',
            headers: { 'content-type': 'application/octet-stream', ...headers },
            body: body as BufferSource
        }));

    it('is kept for somebody signed in, answered as made the first time and as kept on a retry', async () =>
    {
        const told: unknown[][] = [];

        const first = await put(voiced(told), new Uint8Array(4096));
        const again = await put(voiced(told, { fresh: false }), new Uint8Array(4096));

        expect(first.status).toBe(201);
        expect(await first.json()).toEqual({ id: FILE, size: 4096 });
        expect(again.status).toBe(200);
        expect(told).toEqual([['store', 'somebody', FILE, 4096], ['store', 'somebody', FILE, 4096]]);
    });

    it('is kept at minutes long, past the framework’s own limit of a megabyte for a body', async () =>
    {
        const told: unknown[][] = [];
        const response = await put(voiced(told), new Uint8Array(2 * 1024 * 1024));

        expect(response.status).toBe(201);
        expect(told).toEqual([['store', 'somebody', FILE, 2 * 1024 * 1024]]);
    });

    it('is refused before anything is kept to nobody signed in, to another type and past its size', async () =>
    {
        const told: unknown[][] = [];

        expect((await put(voiced(told, { signedIn: false }), new Uint8Array(4096))).status, 'nobody').toBe(401);

        const typed = await put(voiced(told), new Uint8Array(4096), { 'content-type': 'audio/webm' });

        expect(typed.status, 'a type that is not bytes').toBe(415);
        expect(await typed.json()).toMatchObject({ error: { code: 'voice-type' } });

        const large = await put(voiced(told), new Uint8Array(VOICE_FILE_MOST + 1));

        expect(large.status, 'past its size').toBe(413);
        expect(await large.json()).toMatchObject({ error: { code: 'voice-size' } });
        expect(told, 'nothing kept').toEqual([]);
    });

    it('is refused from a page on another site', async () =>
    {
        const told: unknown[][] = [];
        const response = await put(voiced(told), new Uint8Array(4096), { origin: 'https://elsewhere.example', 'sec-fetch-site': 'cross-site' });

        expect(response.status).toBe(403);
        expect(told).toEqual([]);
    });

    it('is answered as bytes the browser may keep, to whoever may hear it', async () =>
    {
        const told: unknown[][] = [];
        const response = await voiced(told).handle(new Request(`http://local/api/chat/voice/${ FILE }`));

        expect(response.status).toBe(200);
        expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([1, 2, 3, 4]);
        expect(Object.fromEntries(['content-type', 'cache-control', 'etag', 'x-content-type-options', 'content-security-policy'].map((name) => [name, response.headers.get(name)]))).toEqual({
            'content-type': 'application/octet-stream',
            'cache-control': 'private, max-age=31536000, immutable',
            'etag': `"${ FILE }"`,
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'"
        });
        expect(told).toEqual([['fetch', 'somebody', FILE]]);
    });

    it('is answered unchanged without its bytes once the browser has them, and only after asking who may hear it', async () =>
    {
        const told: unknown[][] = [];
        const cached = await voiced(told).handle(new Request(`http://local/api/chat/voice/${ FILE }`, { headers: { 'if-none-match': `"${ FILE }"` } }));

        expect(cached.status).toBe(304);
        expect(await cached.text()).toBe('');
        expect(told).toEqual([['fetch', 'somebody', FILE]]);

        const refused = await voiced([], { held: null }).handle(new Request(`http://local/api/chat/voice/${ FILE }`, { headers: { 'if-none-match': `"${ FILE }"` } }));

        expect(refused.status, 'a reader who may not hear it, whatever they held').toBe(404);
    });

    it('is answered as a file that is not there to anybody who may not hear it, and to nobody signed in as such', async () =>
    {
        const missing = await voiced([], { held: null }).handle(new Request(`http://local/api/chat/voice/${ FILE }`));

        expect(missing.status).toBe(404);
        expect(await missing.json()).toMatchObject({ error: { code: 'voice-missing' } });
        expect((await voiced([], { signedIn: false }).handle(new Request(`http://local/api/chat/voice/${ FILE }`))).status).toBe(401);
    });

    it('is marked played by the reader the path names', async () =>
    {
        const told: unknown[][] = [];
        const response = await voiced(told).handle(new Request('http://local/api/chat/a-room/messages/a-line/played', { method: 'POST' }));

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true });
        expect(told).toEqual([['played', 'somebody', 'a-room', 'a-line']]);
    });
});

describe.each([
    ['voice', 'reportVoice'],
    ['file', 'reportFile']
] as const)('a file a report keeps (its %s), for the staff', (kind, port) =>
{
    const REPORT = '5f1c7a0e-3b2d-4c8e-9a61-2d4e6f8a0b1c';

    const desk = (told: unknown[][], options: { signedIn?: boolean; held?: Uint8Array | null } = {}) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                principal: () => Promise.resolve(options.signedIn === false ? null : { userId: 'somebody', handle: 'somebody', isMinor: false, sessionId: 'a-session' })
            },
            admin: {
                [port]: (me: string, id: string) =>
                {
                    told.push([port, me, id]);
                    return Promise.resolve(options.held === undefined ? new Uint8Array([5, 6, 7]) : options.held);
                },
                report: () => Promise.resolve(null)
            }
        } as unknown as Ports
    });

    const asked = (app: ReturnType<typeof buildApp>, path = `/api/admin/reports/${ REPORT }/${ kind }`) => app.handle(new Request(`http://local${ path }`));

    it('is answered as bytes nobody keeps, to whoever the report port answers', async () =>
    {
        const told: unknown[][] = [];
        const response = await asked(desk(told));

        expect(response.status).toBe(200);
        expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([5, 6, 7]);
        expect(Object.fromEntries(['content-type', 'cache-control', 'x-content-type-options', 'content-security-policy'].map((name) => [name, response.headers.get(name)]))).toEqual({
            'content-type': 'application/octet-stream',
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'"
        });
        expect(told).toEqual([[port, 'somebody', REPORT]]);
    });

    it('is answered to anybody else in the bytes of an admin page that is not there, and to nobody signed in as such', async () =>
    {
        const app = desk([], { held: null });
        const kept = await asked(app);
        const page = await asked(app, `/api/admin/reports/${ REPORT }`);

        expect(kept.status).toBe(404);
        expect(await kept.text(), 'the bytes of the report itself, refused').toBe(await page.text());
        expect((await asked(desk([], { signedIn: false }))).status).toBe(401);
    });
});

describe('who is signed in, asked by the browser', () =>
{
    const DANA = { id: 'dana.w', handle: 'dana.w', displayName: 'Dana', bio: '', hue: 40, isMinor: false, joinedAt: '2026-10-01T00:00:00.000Z' };
    const appAs = (signedIn: boolean, ended: 'revoked' | null) => buildApp({
        db: fakeDb({ initialized: true }),
        config,
        log: silent,
        ports: {
            identity: {
                secureCookies: false,
                principal: () => Promise.resolve(signedIn ? { userId: 'somebody', handle: 'dana.w', isMinor: false, sessionId: 'a-session' } : null),
                ended: () => Promise.resolve(ended),
                me: () => Promise.resolve(DANA)
            }
        } as unknown as Ports
    });
    const me = (app: ReturnType<typeof appAs>, cookie = 'nura.session=the-token') =>
        app.handle(new Request('http://local/api/auth/me', { headers: { cookie } }));

    it('sends the session cookie again with every answer that finds the person, so a session in use does not run out', async () =>
    {
        const response = await me(appAs(true, null));
        const set = response.headers.get('set-cookie') ?? '';

        expect(await response.json()).toEqual({ account: DANA, token: 'the-token' });
        expect(set).toContain('nura.session=the-token');
        expect(set).toContain(`Max-Age=${ 30 * 24 * 60 * 60 }`);
    });

    it('says a session was ended, so the browser that held it throws its chat keys away', async () =>
    {
        const response = await me(appAs(false, 'revoked'));

        expect(await response.json()).toEqual({ ended: 'revoked' });
        expect(response.headers.get('set-cookie')).toBeNull();
    });

    it('says nothing of a session that only ran out, so the same person signing back in reads what they read before', async () =>
    {
        expect(await (await me(appAs(false, null))).json()).toEqual({});
    });
});

describe('what a wallet shows of a minted look or legendary achievement', () =>
{
    const app = buildApp({ db: fakeDb({ initialized: true }), config, log: silent, ports: {} as unknown as Ports });
    const read = (path: string) => app.handle(new Request(`http://local/api/nft/${ path }`));
    const pathOf = (key: string) => tokenPathOf(tokenIdOf(key));
    const legendary = RUNGS.find((rung) => rung.rarity === 'legendary')!;
    const normal = RUNGS.find((rung) => rung.rarity === 'normal')!;

    it('names a look by its collection and kind, draws it with the shop\'s own preview, and says it is soulbound', async () =>
    {
        const response = await read(`looks/${ pathOf('dice.shiraz') }.json`);
        const body = await response.json() as { name: string; image: string; description: string; attributes: unknown[] };

        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('public, max-age=3600');
        expect(body.name).toBe('Shiraz Garden Dice');
        expect(body.image).toBe(`${ config.origin }/looks/dice.shiraz.svg`);
        expect(body.description).toContain('soulbound');
        expect(body.attributes).toEqual([
            { trait_type: 'Kind', value: 'Dice' },
            { trait_type: 'Collection', value: 'Shiraz Garden' },
            { trait_type: 'Tier', value: expect.any(String) }
        ]);
    });

    it('names a legendary achievement and draws its medal, escaping nothing it did not need to', async () =>
    {
        const meta = await (await read(`achievements/${ pathOf(legendary.id) }.json`)).json() as { name: string; image: string; attributes: { trait_type: string; value: string }[] };

        expect(meta.name).toBe(legendary.nameEn);
        expect(meta.image).toBe(`${ config.origin }/api/nft/achievements/${ pathOf(legendary.id) }.svg`);
        expect(meta.attributes).toContainEqual({ trait_type: 'Rarity', value: 'Legendary' });

        const medal = await read(`achievements/${ pathOf(legendary.id) }.svg`);
        expect(medal.headers.get('content-type')).toBe('image/svg+xml');
        expect(medal.headers.get('content-security-policy')).toContain("default-src 'none'");
        expect(await medal.text()).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    });

    it('answers 404 for what is no token: an achievement that is not legendary, a look under the wrong name, an id that is not one', async () =>
    {
        expect((await read(`achievements/${ pathOf(normal.id) }.json`)).status, 'only legendary achievements are minted').toBe(404);
        expect((await read(`looks/${ pathOf(legendary.id) }.json`)).status, 'an achievement is not a look').toBe(404);
        expect((await read(`looks/${ pathOf('dice.shiraz') }.svg`)).status, 'a look is drawn by the shop').toBe(404);
        expect((await read(`looks/${ pathOf('dice.shiraz').toUpperCase() }.json`)).status, 'the id in lower case only').toBe(404);
        expect((await read('looks/nope.json')).status).toBe(404);
    });
});
