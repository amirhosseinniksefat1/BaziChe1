import { createHash, createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import type { DataSource, EntityManager } from 'typeorm';

import { fairStreamOf, serverSeedHashOf } from '../src/domains/casino/fair.ts';
import {
    crashMultiplierBpsAt, crashPointBpsOf, handTotal, isBlackjack, rouletteMaxPayoutOf,
    roulettePayoutOf, shuffledShoe, slotMultiplierOf, slotRtp, slotSymbolOf, type Card
} from '../src/domains/casino/games.ts';
import { createCasino, type CasinoConfig } from '../src/domains/casino/service.ts';
import { bonusProgress } from '../src/domains/gram/bonus.ts';
import {
    casinoBlackjack, casinoCrash, casinoCrashStart, casinoHistory, casinoRoulette,
    casinoSlots, casinoState
} from '../src/schemas.ts';

const HOUSE = `0:${ 'aa'.repeat(32) }`;
const SERVER_SEED = 'ab'.repeat(32);
const user = (n: number) => `00000000-0000-4000-8000-00000000000${ n }`;
const GRAM = 1_000_000_000n;

let requestSeq = 0;
const requestId = () => `11111111-1111-4111-8111-${ String(++requestSeq).padStart(12, '0') }`;

interface LedgerRow
{
    accountKey: string;
    userId: string | null;
    kind: string;
    status: string;
    delta: bigint;
    key: string;
    reference: string;
}

interface RoundRow
{
    id: string;
    user_id: string;
    network: string;
    game: string;
    status: string;
    request_id: string;
    bet_nano: string;
    bonus_bet_nano: string;
    real_bet_nano: string;
    payout_nano: string;
    max_payout_nano: string;
    server_seed: string;
    server_seed_hash: string;
    client_seed: string;
    nonce: number;
    detail: Record<string, unknown>;
    created_at: Date;
    seq: number;
}

/** The smallest database the casino service can tell from Postgres, by statement shape. */
const fakeDb = () =>
{
    const users = new Map<string, { minor: boolean; suspended: boolean; linked: boolean }>();
    let ledger: LedgerRow[] = [];
    let rounds: RoundRow[] = [];
    let seeds: { user_id: string; network: string; server_seed: string; client_seed: string; nonce: number }[] = [];
    let seq = 0;
    let now = 1_700_000_000_000;

    // Mirrors the SQL: the reserved real net recorded at open, else the
    // real share of the maximum payout minus the real stake.
    const exposureOf = (round: RoundRow): bigint =>
    {
        const reserved = (round.detail as { reservedNetNano?: string }).reservedNetNano;
        if (reserved !== undefined)
        {
            return BigInt(reserved);
        }
        const bet = BigInt(round.bet_nano);
        return bet === 0n ? 0n
            : BigInt(round.max_payout_nano)
                - (BigInt(round.max_payout_nano) * BigInt(round.bonus_bet_nano)) / bet
                - BigInt(round.real_bet_nano);
    };

    const balance = (accountKey: string) => ledger
        .filter((row) => row.accountKey === accountKey && row.status === 'posted')
        .reduce((total, row) => total + row.delta, 0n);

    const query = async (sql: string, params: unknown[] = []): Promise<unknown> =>
    {
        if (sql.includes('pg_advisory_xact_lock'))
        {
            return [];
        }
        if (sql.includes('insert into casino_seeds'))
        {
            if (!seeds.some((row) => row.user_id === String(params[0]) && row.network === String(params[1])))
            {
                seeds.push({
                    user_id: String(params[0]), network: String(params[1]),
                    server_seed: String(params[2]), client_seed: String(params[3]), nonce: 0
                });
            }
            return [];
        }
        if (sql.includes('update casino_seeds set server_seed'))
        {
            const row = seeds.find((one) => one.user_id === String(params[0]));
            if (row !== undefined)
            {
                row.server_seed = String(params[2]);
                row.nonce = 0;
            }
            return [];
        }
        if (sql.includes('update casino_seeds set client_seed'))
        {
            const row = seeds.find((one) => one.user_id === String(params[0]));
            if (row !== undefined)
            {
                row.client_seed = String(params[2]);
            }
            return [];
        }
        if (sql.includes('from casino_seeds'))
        {
            const row = seeds.find((one) => one.user_id === String(params[0]));
            return row === undefined ? [] : [{ ...row }];
        }
        if (sql.includes('insert into casino_rounds'))
        {
            seq += 1;
            rounds.push({
                id: String(params[0]), user_id: String(params[1]), network: String(params[2]),
                game: String(params[3]), status: String(params[4]), request_id: String(params[5]),
                bet_nano: String(params[6]), bonus_bet_nano: String(params[7]),
                real_bet_nano: String(params[8]), payout_nano: String(params[9]),
                max_payout_nano: String(params[10]), server_seed: String(params[11]),
                server_seed_hash: String(params[12]), client_seed: String(params[13]),
                nonce: Number(params[14]), detail: JSON.parse(String(params[15])) as Record<string, unknown>,
                created_at: new Date(1_700_000_000_000 + seq * 1000), seq
            });
            return [];
        }
        if (sql.includes('update casino_rounds') && sql.includes('set status'))
        {
            const round = rounds.find((one) => one.id === String(params[0])
                && (one.status === 'playing' || one.status === 'running'));
            if (round === undefined)
            {
                return [];
            }
            round.status = String(params[1]);
            round.payout_nano = String(params[2]);
            round.detail = JSON.parse(String(params[3])) as Record<string, unknown>;
            return [{ id: round.id }];
        }
        if (sql.includes('update casino_rounds') && sql.includes('set bet_nano'))
        {
            const round = rounds.find((one) => one.id === String(params[0]));
            if (round !== undefined)
            {
                round.bet_nano = String(params[1]);
                round.bonus_bet_nano = String(params[2]);
                round.real_bet_nano = String(params[3]);
            }
            return [];
        }
        if (sql.includes('update casino_rounds set detail'))
        {
            const round = rounds.find((one) => one.id === String(params[0]));
            if (round !== undefined)
            {
                round.detail = JSON.parse(String(params[1])) as Record<string, unknown>;
            }
            return [];
        }
        if (sql.includes('insert into gram_ledger'))
        {
            for (let at = 0; at < params.length; at += 8)
            {
                const key = String(params[at + 6]);
                if (ledger.some((row) => row.key === key))
                {
                    throw Object.assign(new Error('unique'), { code: '23505' });
                }
                ledger.push({
                    accountKey: String(params[at + 2]),
                    userId: params[at + 3] === null ? null : String(params[at + 3]),
                    kind: String(params[at + 4]),
                    status: 'posted',
                    delta: BigInt(String(params[at + 5])),
                    key,
                    reference: String(params[at + 7])
                });
            }
            return [];
        }
        if (sql.includes('as granted_total'))
        {
            const rows = ledger.filter((row) => row.status === 'posted'
                && (row.accountKey === String(params[1]) || row.accountKey === String(params[2])));
            const total = (account: string, kind: string, sign: 1n | -1n) => rows
                .filter((row) => row.accountKey === account && row.kind === kind
                    && (sign > 0n ? row.delta > 0n : row.delta < 0n))
                .reduce((sum, row) => sum + (sign > 0n ? row.delta : -row.delta), 0n)
                .toString();
            return [{
                granted_total: total(String(params[2]), 'bonus', 1n),
                staked_total: total(String(params[2]), 'bet', -1n),
                refunded_total: total(String(params[2]), 'refund', 1n),
                bonus_balance: balance(String(params[2])).toString(),
                deposited_total: total(String(params[1]), 'deposit', 1n),
                open_bonus_bet: rows.some((row) => row.accountKey === String(params[2])
                    && row.kind === 'bet' && row.delta < 0n
                    && rounds.some((round) => round.id === row.reference
                        && (round.status === 'playing' || round.status === 'running')))
            }];
        }
        if (sql.includes(`reference like 'bonus-convert:%'`))
        {
            return ledger
                .filter((row) => row.accountKey === 'house:bonus' && row.userId === String(params[2])
                    && row.kind === 'adjustment' && row.reference.startsWith('bonus-convert:'))
                .map((row) => ({ reference: row.reference }));
        }
        if (sql.includes('as profit'))
        {
            const open = rounds.filter((round) => round.status === 'playing' || round.status === 'running');
            return [{
                profit: balance('house:casino').toString(),
                rounds: String(rounds.length),
                wagered: rounds.reduce((sum, round) => sum + BigInt(round.bet_nano), 0n).toString(),
                payout: rounds.reduce((sum, round) => sum + BigInt(round.payout_nano), 0n).toString(),
                open_rounds: String(open.length),
                open_exposure: open.reduce((sum, round) => sum + exposureOf(round), 0n).toString()
            }];
        }
        if (sql.includes('as open_exposure'))
        {
            const sum = (match: (row: LedgerRow) => boolean) => ledger
                .filter(match)
                .reduce((total, row) => total + row.delta, 0n)
                .toString();
            return [{
                players: sum((row) => row.accountKey.startsWith('user:') && row.status === 'posted'),
                pots: sum((row) => row.accountKey.startsWith('pot:') && row.status === 'posted'),
                bonus_in_pots: '0',
                pending_deposits: sum((row) => row.accountKey.startsWith('user:') && row.status === 'pending'),
                pending_withdrawals: '0',
                open_exposure: rounds
                    .filter((round) => round.status === 'playing' || round.status === 'running')
                    .reduce((total, round) => total + exposureOf(round), 0n)
                    .toString(),
                casino_profit: balance('house:casino').toString(),
                rake: balance('house:rake').toString()
            }];
        }
        if (sql.includes('from casino_rounds'))
        {
            if (sql.includes('request_id = $3'))
            {
                const round = rounds.find((one) => one.user_id === String(params[0])
                    && one.request_id === String(params[2]));
                return round === undefined ? [] : [structuredClone(round)];
            }
            if (sql.includes('limit 30'))
            {
                return rounds
                    .filter((round) => round.user_id === String(params[0]))
                    .sort((a, b) => b.seq - a.seq)
                    .slice(0, 30)
                    .map((round) => structuredClone(round));
            }
            if (sql.includes('limit 100'))
            {
                return rounds
                    .filter((round) => round.status === 'playing' || round.status === 'running')
                    .sort((a, b) => a.seq - b.seq)
                    .slice(0, 100)
                    .map((round) => structuredClone(round));
            }
            if (sql.includes(`status in ('playing', 'running')`))
            {
                return rounds
                    .filter((round) => round.user_id === String(params[0])
                        && (round.status === 'playing' || round.status === 'running'))
                    .sort((a, b) => a.seq - b.seq)
                    .map((round) => structuredClone(round));
            }
            const round = rounds.find((one) => one.id === String(params[0])
                && one.user_id === String(params[1]));
            return round === undefined ? [] : [structuredClone(round)];
        }
        if (sql.includes('from users u'))
        {
            const held = users.get(String(params[0]));
            return held === undefined ? [] : [{
                id: String(params[0]),
                is_minor: held.minor,
                is_suspended: held.suspended,
                linked: held.linked,
                balance: balance(`user:${ String(params[0]) }`).toString(),
                bonus: balance(`bonus:${ String(params[0]) }`).toString()
            }];
        }
        if (sql.includes('as balance'))
        {
            return [{
                balance: balance(String(params[1])).toString(),
                bonus: balance(String(params[2])).toString()
            }];
        }
        throw new Error(`unexpected query: ${ sql }`);
    };

    const db = {
        query,
        transaction: async <T>(work: (tx: EntityManager) => Promise<T>): Promise<T> =>
        {
            const snapshot = structuredClone({ ledger, rounds, seeds });
            try
            {
                return await work({ query } as unknown as EntityManager);
            }
            catch (error)
            {
                ledger = snapshot.ledger;
                rounds = snapshot.rounds;
                seeds = snapshot.seeds;
                throw error;
            }
        }
    } as unknown as DataSource;

    const pair = (from: string, to: string, userId: string | null, kind: string, amount: bigint, key: string) =>
    {
        ledger.push(
            { accountKey: from, userId: null, kind, status: 'posted', delta: -amount, key, reference: 'seed' },
            { accountKey: to, userId, kind, status: 'posted', delta: amount, key: `${ key }:to`, reference: 'seed' }
        );
    };

    return {
        db,
        get ledger() { return ledger; },
        get rounds() { return rounds; },
        get now() { return now; },
        set now(value: number) { now = value; },
        balance,
        addUser(id: string, over: Partial<{ minor: boolean; suspended: boolean; linked: boolean }> = {})
        {
            users.set(id, { minor: false, suspended: false, linked: true, ...over });
        },
        deposit(id: string, nano: bigint)
        {
            pair('house', `user:${ id }`, id, 'deposit', nano, `seed-deposit:${ id }:${ ledger.length }`);
        },
        bonusGrant(id: string, nano: bigint)
        {
            pair('house:bonus', `bonus:${ id }`, id, 'bonus', nano, `seed-bonus:${ id }:${ ledger.length }`);
        },
        presetSeed(id: string, clientSeed = 'client-1')
        {
            seeds.push({
                user_id: id, network: 'testnet',
                server_seed: SERVER_SEED, client_seed: clientSeed, nonce: 0
            });
        }
    };
};

const setup = (over: Partial<CasinoConfig> = {}) =>
{
    const fake = fakeDb();
    const seedsMade: string[] = [];
    const casino = createCasino(fake.db, {
        network: 'testnet',
        houseWallet: HOUSE,
        // No test reaches the chain: the balance is unreadable (fallback
        // cover) unless a test hands over a reader of its own.
        readHouseBalance: async () =>
        {
            throw new Error('no chain in tests');
        },
        now: () => fake.now,
        makeSeed: () =>
        {
            const seed = (seedsMade.length + 1).toString(16).padStart(64, '0');
            seedsMade.push(seed);
            return seed;
        },
        gates: { depositGateNano: GRAM, wagerMultiplierBps: 30_000 },
        ...over
    });
    return { fake, casino, seedsMade };
};

/** A funded, eligible player with the known server seed waiting. */
const player = (fake: ReturnType<typeof fakeDb>, id = user(1), real = 5n * GRAM, bonus = 0n) =>
{
    fake.addUser(id);
    if (real > 0n)
    {
        fake.deposit(id, real);
    }
    if (bonus > 0n)
    {
        fake.bonusGrant(id, bonus);
    }
    fake.presetSeed(id);
    return id;
};

/** Finds a client seed whose round, dealt from the known server seed, satisfies the probe. */
const clientSeedFor = (
    game: string,
    probe: (stream: ReturnType<typeof fairStreamOf>) => boolean
): string =>
{
    for (let at = 0; at < 100_000; at += 1)
    {
        const clientSeed = `probe-${ at }`;
        if (probe(fairStreamOf(SERVER_SEED, clientSeed, 0, game)))
        {
            return clientSeed;
        }
    }
    throw new Error(`no client seed found for ${ game }`);
};

const shoeFor = (probe: (shoe: Card[]) => boolean): string =>
    clientSeedFor('blackjack', (stream) => probe(shuffledShoe(stream)));

const codeOf = async (work: Promise<unknown>): Promise<string> =>
{
    try
    {
        await work;
        return 'ok';
    }
    catch (error)
    {
        return (error as { code?: string }).code ?? 'error';
    }
};

describe('casino fairness derivation', () =>
{
    it('hashes the seed text and derives HMAC blocks as documented', () =>
    {
        expect(serverSeedHashOf(SERVER_SEED))
            .toBe(createHash('sha256').update(SERVER_SEED, 'utf8').digest('hex'));
        const block0 = createHmac('sha256', SERVER_SEED).update('client-1:0:slots', 'utf8').digest();
        const stream = fairStreamOf(SERVER_SEED, 'client-1', 0, 'slots');
        // intBelow(2^32) returns the raw big-endian words, block after block.
        expect(stream.intBelow(0x1_0000_0000)).toBe(block0.readUInt32BE(0));
        expect(stream.intBelow(0x1_0000_0000)).toBe(block0.readUInt32BE(4));
        const again = fairStreamOf(SERVER_SEED, 'client-1', 0, 'slots');
        expect(again.intBelow(100)).toBe(block0.readUInt32BE(0) % 100);
        const otherGame = fairStreamOf(SERVER_SEED, 'client-1', 0, 'roulette');
        expect(otherGame.intBelow(0x1_0000_0000))
            .toBe(createHmac('sha256', SERVER_SEED).update('client-1:0:roulette', 'utf8').digest().readUInt32BE(0));
    });

    it('draws bounded integers and a 52-bit uniform inside their ranges', () =>
    {
        const stream = fairStreamOf(SERVER_SEED, 'range', 0, 'crash');
        for (let at = 0; at < 200; at += 1)
        {
            const value = stream.intBelow(37);
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThan(37);
        }
        const uniform = fairStreamOf(SERVER_SEED, 'range', 0, 'crash').uniform52();
        expect(uniform).toBeGreaterThanOrEqual(0);
        expect(uniform).toBeLessThan(1);
    });
});

describe('casino game maths', () =>
{
    it('slots paytable gives exact RTP 94.7091%', () =>
    {
        expect(slotRtp()).toBeCloseTo(0.947091, 6);
        expect(slotMultiplierOf([5, 5, 5])).toBe(20);
        expect(slotMultiplierOf([0, 0, 0])).toBe(3);
        expect(slotMultiplierOf([4, 1, 4])).toBe(3);
        expect(slotMultiplierOf([2, 2, 0])).toBe(2);
        expect(slotMultiplierOf([0, 1, 2])).toBe(0);
    });

    it('roulette pays standard multiples and zero takes everything but straight zero', () =>
    {
        const bet = (type: Parameters<typeof roulettePayoutOf>[0][number]['type'], number?: number) =>
            [{ type, number, amountNano: 100n }];
        expect(roulettePayoutOf(bet('straight', 7), 7)).toBe(3600n);
        expect(roulettePayoutOf(bet('straight', 0), 0)).toBe(3600n);
        expect(roulettePayoutOf(bet('red'), 1)).toBe(200n);
        expect(roulettePayoutOf(bet('black'), 2)).toBe(200n);
        expect(roulettePayoutOf(bet('even'), 0)).toBe(0n);
        expect(roulettePayoutOf(bet('low'), 18)).toBe(200n);
        expect(roulettePayoutOf(bet('high'), 19)).toBe(200n);
        expect(roulettePayoutOf(bet('dozen2'), 13)).toBe(300n);
        expect(roulettePayoutOf(bet('column1'), 34)).toBe(300n);
        expect(roulettePayoutOf(bet('column3'), 36)).toBe(300n);
        expect(rouletteMaxPayoutOf([
            { type: 'red', amountNano: 100n },
            { type: 'straight', number: 1, amountNano: 100n }
        ])).toBe(3800n);
    });

    it('crash point carries the 3% edge and the growth curve floors', () =>
    {
        expect(crashPointBpsOf(0)).toBe(10_000);
        expect(crashPointBpsOf(0.029)).toBe(10_000);
        expect(crashPointBpsOf(0.5)).toBe(19_400);
        expect(crashMultiplierBpsAt(0)).toBe(10_000);
        expect(crashMultiplierBpsAt(Math.log(2) / 0.00012)).toBe(20_000);
    });

    it('blackjack totals count aces soft then hard', () =>
    {
        const card = (rank: number): Card => ({ rank, suit: 0 });
        expect(handTotal([card(1), card(6)])).toEqual({ total: 17, soft: true });
        expect(handTotal([card(1), card(6), card(10)])).toEqual({ total: 17, soft: false });
        expect(isBlackjack([card(1), card(13)])).toBe(true);
        expect(isBlackjack([card(7), card(7), card(7)])).toBe(false);
    });
});

describe('casino state and seeds', () =>
{
    it('shows the waiting seed hash, keeps it across a client-seed change, rotates after a round', async () =>
    {
        const { fake, casino, seedsMade } = setup();
        const me = player(fake, user(1), GRAM, GRAM / 2n);
        const state = await casino.state(me);
        expect(state.available).toBe(true);
        expect(state.serverSeedHash).toBe(serverSeedHashOf(SERVER_SEED));
        expect(state).toMatchObject({
            balanceNano: GRAM.toString(), bonusNano: (GRAM / 2n).toString(),
            minBetNano: '10000000', maxBetNano: '1000000000',
            maxPayoutNano: '20000000000', clientSeed: 'client-1', nonce: 0
        });
        const changed = await casino.setClientSeed(me, { clientSeed: 'mine-2' });
        expect(changed).toEqual({
            clientSeed: 'mine-2', serverSeedHash: serverSeedHashOf(SERVER_SEED), nonce: 0
        });
        expect(await codeOf(casino.setClientSeed(me, { clientSeed: 'has:colon' })))
            .toBe('casino-client-seed');

        const spin = await casino.slots(me, { betNano: '10000000', requestId: requestId() });
        expect(spin.fairness.serverSeed).toBe(SERVER_SEED);
        expect(spin.fairness.clientSeed).toBe('mine-2');
        const rotatedHash = serverSeedHashOf(seedsMade[seedsMade.length - 1]);
        const after = await casino.state(me);
        expect(after.serverSeedHash).toBe(rotatedHash);
        expect(after.serverSeedHash).not.toBe(state.serverSeedHash);
        expect(after.nonce).toBe(0);
    });

    it('is unavailable with no house wallet, but state still answers', async () =>
    {
        const { fake, casino } = setup({ houseWallet: '' });
        const me = player(fake);
        expect((await casino.state(me)).available).toBe(false);
        expect(await codeOf(casino.slots(me, { betNano: '10000000', requestId: requestId() })))
            .toBe('casino-unavailable');
    });
});

describe('casino slots money', () =>
{
    it('stakes bonus-first and splits the payout in the stake proportion', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake, user(1), GRAM, 60_000_000n);
        // A pair of symbol 2 pays 2x: 0.1 staked (0.06 bonus + 0.04 real) pays 0.2.
        const clientSeed = clientSeedFor('slots', (stream) =>
            slotMultiplierOf([slotSymbolOf(stream), slotSymbolOf(stream), slotSymbolOf(stream)]) === 2);
        await casino.setClientSeed(me, { clientSeed });
        const spin = await casino.slots(me, { betNano: '100000000', requestId: requestId() });
        expect(spin.multiplierBps).toBe(20_000);
        expect(spin.payoutNano).toBe('200000000');
        expect(spin.bonusNano).toBe('120000000');
        expect(spin.balanceNano).toBe('1040000000');
        expect(fake.balance('house:casino')).toBe(-40_000_000n);
        expect(fake.balance('house:bonus')).toBe(-120_000_000n);
        expect(fake.ledger.reduce((total, row) => total + row.delta, 0n)).toBe(0n);
    });

    it('a pure-bonus stake can only win bonus', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake, user(1), 0n, GRAM);
        fake.addUser(me);
        const clientSeed = clientSeedFor('slots', (stream) =>
            slotMultiplierOf([slotSymbolOf(stream), slotSymbolOf(stream), slotSymbolOf(stream)]) >= 3);
        await casino.setClientSeed(me, { clientSeed });
        const spin = await casino.slots(me, { betNano: '100000000', requestId: requestId() });
        expect(spin.balanceNano).toBe('0');
        expect(BigInt(spin.bonusNano)).toBe(GRAM - 100_000_000n + BigInt(spin.payoutNano));
        expect(fake.balance('house:casino')).toBe(0n);
    });

    it('a retry answers the same round and debits once; a reused id for another bet is refused', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        const id = requestId();
        const first = await casino.slots(me, { betNano: '100000000', requestId: id });
        const balanceAfter = fake.balance(`user:${ me }`);
        const retry = await casino.slots(me, { betNano: '100000000', requestId: id });
        expect(retry.roundId).toBe(first.roundId);
        expect(retry.reels).toEqual(first.reels);
        expect(fake.balance(`user:${ me }`)).toBe(balanceAfter);
        expect(fake.rounds).toHaveLength(1);
        expect(await codeOf(casino.slots(me, { betNano: '200000000', requestId: id })))
            .toBe('casino-request');
        expect(await codeOf(casino.roulette(me, {
            bets: [{ type: 'red', amountNano: '100000000' }], requestId: id
        }))).toBe('casino-request');
        // An old webview without randomUUID sends a short word instead.
        const wordy = await casino.slots(me, { betNano: '10000000', requestId: 'casino-abc-123' });
        const wordyRetry = await casino.slots(me, { betNano: '10000000', requestId: 'casino-abc-123' });
        expect(wordyRetry.roundId).toBe(wordy.roundId);
    });

    it('refuses by size, funds, eligibility, payout cap and cover, with stable codes', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake, user(1), GRAM / 2n);
        expect(await codeOf(casino.slots(me, { betNano: '9999999', requestId: requestId() })))
            .toBe('casino-bet-too-small');
        expect(await codeOf(casino.slots(me, { betNano: '1000000001', requestId: requestId() })))
            .toBe('casino-bet-too-large');
        expect(await codeOf(casino.slots(me, { betNano: '600000000', requestId: requestId() })))
            .toBe('casino-insufficient');
        // A straight roulette bet of 1 can pay 36, past the 20 payout cap.
        const rich = player(fake, user(2), 5n * GRAM);
        expect(await codeOf(casino.roulette(rich, {
            bets: [{ type: 'straight', number: 7, amountNano: '1000000000' }], requestId: requestId()
        }))).toBe('casino-house-limit');
        for (const [id, over] of [
            [user(3), { minor: true }],
            [user(4), { suspended: true }],
            [user(5), { linked: false }]
        ] as const)
        {
            fake.addUser(id, over);
            fake.deposit(id, GRAM);
            fake.presetSeed(id);
            expect(await codeOf(casino.slots(id, { betNano: '10000000', requestId: requestId() })))
                .toBe('casino-not-eligible');
        }

        const thin = setup({ fallbackCoverNano: 100_000_000n });
        const thinPlayer = player(thin.fake);
        expect(await codeOf(thin.casino.slots(thinPlayer, { betNano: '100000000', requestId: requestId() })))
            .toBe('casino-house-limit');

        // A readable but underfunded house refuses even with fallback cover configured.
        const broke = setup({ readHouseBalance: async () => 0n });
        const brokePlayer = player(broke.fake, user(1), GRAM);
        expect(await codeOf(broke.casino.slots(brokePlayer, { betNano: '10000000', requestId: requestId() })))
            .toBe('casino-house-limit');
    });

    it('pure-bonus fixed games need no cover; blackjack extras that turn real do', async () =>
    {
        // A readable, empty house: cover is zero, yet virtual money
        // cannot touch the wallet, so bonus play runs.
        const broke = setup({ readHouseBalance: async () => 0n });
        const me = player(broke.fake, user(1), 0n, 2n * GRAM);
        const spin = await broke.casino.slots(me, { betNano: '100000000', requestId: requestId() });
        expect(spin.roundId).toBeTruthy();
        const roulette = await broke.casino.roulette(me, {
            bets: [{ type: 'straight', number: 7, amountNano: '500000000' }], requestId: requestId()
        });
        expect(roulette.roundId).toBeTruthy();
        const dealt = await broke.casino.blackjack(me, { betNano: '100000000', requestId: requestId() });
        expect(dealt.roundId).toBeTruthy();

        // Bonus exactly covers the opening stake: a split with both
        // hands doubled would stake 0.3 real and could newly owe 0.3,
        // so thin cover refuses the hand up front.
        const thin = setup({ fallbackCoverNano: 9_000_000n });
        const exposed = player(thin.fake, user(1), 5n * GRAM, 100_000_000n);
        expect(await codeOf(thin.casino.blackjack(exposed, { betNano: '100000000', requestId: requestId() })))
            .toBe('casino-house-limit');
    });

    it('bonus stakes count toward wagering, exactly like table stakes', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake, user(1), GRAM, 500_000_000n);
        await casino.slots(me, { betNano: '200000000', requestId: requestId() });
        const progress = await bonusProgress(fake.db, 'testnet', me, {
            depositGateNano: GRAM, wagerMultiplierBps: 30_000
        });
        expect(progress.grantedNano).toBe(500_000_000n);
        expect(progress.wageredNano).toBe(200_000_000n);
        expect(progress.requiredNano).toBe(1_500_000_000n);
    });
});

describe('casino roulette money', () =>
{
    it('settles a straight win at 36x total and reveals the seed', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        const clientSeed = clientSeedFor('roulette', (stream) => stream.intBelow(37) === 7);
        await casino.setClientSeed(me, { clientSeed });
        const spin = await casino.roulette(me, {
            bets: [{ type: 'straight', number: 7, amountNano: '10000000' }],
            requestId: requestId()
        });
        expect(spin).toMatchObject({ pocket: 7, color: 'red', totalBetNano: '10000000', payoutNano: '360000000' });
        expect(spin.fairness.serverSeed).toBe(SERVER_SEED);
        expect(spin.balanceNano).toBe((5n * GRAM - 10_000_000n + 360_000_000n).toString());
    });

    it('refuses malformed bet sets', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        expect(await codeOf(casino.roulette(me, { bets: [], requestId: requestId() })))
            .toBe('casino-invalid-bet');
        expect(await codeOf(casino.roulette(me, {
            bets: [{ type: 'straight', amountNano: '10000000' }], requestId: requestId()
        }))).toBe('casino-invalid-bet');
        expect(await codeOf(casino.roulette(me, {
            bets: [{ type: 'red', number: 3, amountNano: '10000000' }], requestId: requestId()
        }))).toBe('casino-invalid-bet');
        expect(await codeOf(casino.roulette(me, {
            bets: [{ type: 'red', amountNano: '9999999' }], requestId: requestId()
        }))).toBe('casino-bet-too-small');
    });
});

describe('casino blackjack', () =>
{
    it('pays blackjack 3:2 at the deal and reveals the seed', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        const clientSeed = shoeFor((shoe) =>
            isBlackjack([shoe[0], shoe[2]]) && !isBlackjack([shoe[1], shoe[3]]));
        await casino.setClientSeed(me, { clientSeed });
        const hand = await casino.blackjack(me, { betNano: '100000000', requestId: requestId() });
        expect(hand.status).toBe('settled');
        expect(hand.playerHands[0]).toMatchObject({ total: 21, status: 'blackjack', outcome: 'blackjack' });
        expect(hand.payoutNano).toBe('250000000');
        expect(hand.fairness.serverSeed).toBe(SERVER_SEED);
        expect(hand.dealer.cards[1]).not.toBeNull();
    });

    it('dealer blackjack ends the hand; both blackjacks push', async () =>
    {
        const dealer = setup();
        const me = player(dealer.fake);
        await dealer.casino.setClientSeed(me, {
            clientSeed: shoeFor((shoe) => !isBlackjack([shoe[0], shoe[2]]) && isBlackjack([shoe[1], shoe[3]]))
        });
        const lost = await dealer.casino.blackjack(me, { betNano: '100000000', requestId: requestId() });
        expect(lost).toMatchObject({ status: 'settled', payoutNano: '0' });
        expect(lost.playerHands[0].outcome).toBe('lose');

        const both = setup();
        const other = player(both.fake);
        await both.casino.setClientSeed(other, {
            clientSeed: shoeFor((shoe) => isBlackjack([shoe[0], shoe[2]]) && isBlackjack([shoe[1], shoe[3]]))
        });
        const pushed = await both.casino.blackjack(other, { betNano: '100000000', requestId: requestId() });
        expect(pushed.payoutNano).toBe('100000000');
        expect(pushed.playerHands[0].outcome).toBe('push');
    });

    it('hides the hole card while playing, busts on a hit, and an action retry applies once', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        const clientSeed = shoeFor((shoe) =>
        {
            const playerCards = [shoe[0], shoe[2]];
            return !isBlackjack(playerCards) && !isBlackjack([shoe[1], shoe[3]])
                && handTotal(playerCards).total >= 12
                && handTotal([...playerCards, shoe[4]]).total > 21;
        });
        await casino.setClientSeed(me, { clientSeed });
        const dealt = await casino.blackjack(me, { betNano: '100000000', requestId: requestId() });
        expect(dealt.status).toBe('playing');
        expect(dealt.dealer.cards[1]).toBeNull();
        expect(dealt.fairness.serverSeed).toBeNull();
        const hitId = requestId();
        const busted = await casino.blackjackAction(me, dealt.roundId, { action: 'hit', requestId: hitId });
        expect(busted.status).toBe('settled');
        expect(busted.playerHands[0]).toMatchObject({ status: 'bust', outcome: 'lose' });
        expect(busted.payoutNano).toBe('0');
        const retry = await casino.blackjackAction(me, dealt.roundId, { action: 'hit', requestId: hitId });
        expect(retry.playerHands[0].cards).toHaveLength(3);
        expect(await codeOf(casino.blackjackAction(me, dealt.roundId, { action: 'stand', requestId: requestId() })))
            .toBe('casino-round-closed');
    });

    it('dealer stands on soft 17', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        const clientSeed = shoeFor((shoe) =>
        {
            const dealerCards = [shoe[1], shoe[3]];
            const playerTotal = handTotal([shoe[0], shoe[2]]).total;
            return handTotal(dealerCards).total === 17 && handTotal(dealerCards).soft
                && playerTotal === 18;
        });
        await casino.setClientSeed(me, { clientSeed });
        const dealt = await casino.blackjack(me, { betNano: '100000000', requestId: requestId() });
        const settled = await casino.blackjackAction(me, dealt.roundId, { action: 'stand', requestId: requestId() });
        expect(settled.dealer.cards).toHaveLength(2);
        expect(settled.dealer.total).toBe(17);
        expect(settled.playerHands[0].outcome).toBe('win');
        expect(settled.payoutNano).toBe('200000000');
    });

    it('double takes a second stake bonus-first and pays the doubled hand', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake, user(1), GRAM, 50_000_000n);
        const clientSeed = shoeFor((shoe) =>
        {
            const playerCards = [shoe[0], shoe[2]];
            if (isBlackjack(playerCards) || isBlackjack([shoe[1], shoe[3]]))
            {
                return false;
            }
            const total = handTotal(playerCards).total;
            const after = handTotal([...playerCards, shoe[4]]).total;
            return total === 11 && after === 21;
        });
        await casino.setClientSeed(me, { clientSeed });
        const dealt = await casino.blackjack(me, { betNano: '100000000', requestId: requestId() });
        const doubled = await casino.blackjackAction(me, dealt.roundId, { action: 'double', requestId: requestId() });
        expect(doubled.status).toBe('settled');
        expect(doubled.playerHands[0]).toMatchObject({ betNano: '200000000', status: 'doubled', outcome: 'win' });
        expect(doubled.payoutNano).toBe('400000000');
        // Stake composition: 0.05 bonus + 0.05 real, then the double is all
        // real (bonus spent), so the 0.4 payout splits 0.05/0.2 bonus.
        expect(doubled.bonusNano).toBe('100000000');
        expect(fake.rounds[0]).toMatchObject({
            bet_nano: '200000000', bonus_bet_nano: '50000000', real_bet_nano: '150000000'
        });
    });

    it('refuses a double the balance cannot fund and a double after a hit', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake, user(1), 150_000_000n);
        const clientSeed = shoeFor((shoe) =>
            !isBlackjack([shoe[0], shoe[2]]) && !isBlackjack([shoe[1], shoe[3]])
            && handTotal([shoe[0], shoe[2]]).total <= 11
            && handTotal([shoe[0], shoe[2], shoe[4]]).total <= 21);
        await casino.setClientSeed(me, { clientSeed });
        const dealt = await casino.blackjack(me, { betNano: '100000000', requestId: requestId() });
        expect(await codeOf(casino.blackjackAction(me, dealt.roundId, { action: 'double', requestId: requestId() })))
            .toBe('casino-insufficient');
        fake.addUser(me, { suspended: true });
        expect(await codeOf(casino.blackjackAction(me, dealt.roundId, { action: 'double', requestId: requestId() })))
            .toBe('casino-not-eligible');
        fake.addUser(me);
        const hit = await casino.blackjackAction(me, dealt.roundId, { action: 'hit', requestId: requestId() });
        if (hit.status === 'playing')
        {
            expect(await codeOf(casino.blackjackAction(me, dealt.roundId, { action: 'double', requestId: requestId() })))
                .toBe('casino-action-invalid');
        }
    });

    it('splits an equal-value pair once, and split aces take one card each', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        const clientSeed = shoeFor((shoe) =>
        {
            const pair = [shoe[0], shoe[2]];
            return pair[0].rank === 8 && pair[1].rank === 8 && !isBlackjack([shoe[1], shoe[3]]);
        });
        await casino.setClientSeed(me, { clientSeed });
        const dealt = await casino.blackjack(me, { betNano: '100000000', requestId: requestId() });
        const split = await casino.blackjackAction(me, dealt.roundId, { action: 'split', requestId: requestId() });
        expect(split.playerHands).toHaveLength(2);
        expect(split.playerHands[0].cards).toHaveLength(2);
        expect(fake.rounds[0].bet_nano).toBe('200000000');
        expect(await codeOf(casino.blackjackAction(me, dealt.roundId, { action: 'split', requestId: requestId() })))
            .toBe('casino-action-invalid');

        const aces = setup();
        const other = player(aces.fake);
        await aces.casino.setClientSeed(other, {
            clientSeed: shoeFor((shoe) =>
                shoe[0].rank === 1 && shoe[2].rank === 1 && !isBlackjack([shoe[1], shoe[3]]))
        });
        const aceDealt = await aces.casino.blackjack(other, { betNano: '100000000', requestId: requestId() });
        const aceSplit = await aces.casino.blackjackAction(other, aceDealt.roundId, { action: 'split', requestId: requestId() });
        expect(aceSplit.status).toBe('settled');
        expect(aceSplit.playerHands.every((hand) => hand.cards.length === 2)).toBe(true);
        expect(aceSplit.playerHands.every((hand) => hand.outcome !== 'blackjack')).toBe(true);
    });

    it('an hour-stale hand auto-stands on the next state read, stake intact', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        const clientSeed = shoeFor((shoe) =>
            !isBlackjack([shoe[0], shoe[2]]) && !isBlackjack([shoe[1], shoe[3]])
            && handTotal([shoe[0], shoe[2]]).total === 20
            && handTotal([shoe[1], shoe[3]]).total >= 17
            && handTotal([shoe[1], shoe[3]]).total < 20);
        await casino.setClientSeed(me, { clientSeed });
        const dealt = await casino.blackjack(me, { betNano: '100000000', requestId: requestId() });
        expect(dealt.status).toBe('playing');
        fake.now += 61 * 60 * 1000;
        const state = await casino.state(me);
        expect(fake.rounds[0].status).toBe('settled');
        expect(fake.rounds[0].payout_nano).toBe('200000000');
        expect(state.balanceNano).toBe((5n * GRAM + 100_000_000n).toString());
    });

    it('an open bonus stake blocks conversion; settlement converts the finished cycle', async () =>
    {
        const { fake, casino } = setup({
            gates: { depositGateNano: GRAM, wagerMultiplierBps: 10_000 }
        });
        const me = player(fake, user(1), GRAM, 100_000_000n);
        const clientSeed = shoeFor((shoe) =>
            !isBlackjack([shoe[0], shoe[2]]) && !isBlackjack([shoe[1], shoe[3]])
            && handTotal([shoe[0], shoe[2]]).total === 20
            && handTotal([shoe[1], shoe[3]]).total >= 17
            && handTotal([shoe[1], shoe[3]]).total < 20);
        await casino.setClientSeed(me, { clientSeed });
        const dealt = await casino.blackjack(me, { betNano: '100000000', requestId: requestId() });
        const during = await casino.state(me);
        expect(during.bonusNano).toBe('0');
        expect(during.balanceNano).toBe(GRAM.toString());
        const settled = await casino.blackjackAction(me, dealt.roundId, { action: 'stand', requestId: requestId() });
        expect(settled.payoutNano).toBe('200000000');
        // The payout was all bonus, the cycle was fully wagered and the
        // deposit gate met, so it converted to withdrawable balance.
        expect(settled.bonusNano).toBe('0');
        expect(settled.balanceNano).toBe((GRAM + 200_000_000n).toString());
    });
});

describe('casino crash', () =>
{
    const crashSeedFor = (probe: (crashPointBps: number) => boolean): string =>
        clientSeedFor('crash', (stream) => probe(crashPointBpsOf(stream.uniform52())));

    it('cashes out before the crash point at the server-clock multiplier, exactly once', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        await casino.setClientSeed(me, { clientSeed: crashSeedFor((point) => point > 30_000) });
        const started = await casino.crash(me, { betNano: '100000000', requestId: requestId() });
        expect(started.status).toBe('running');
        // The client anchors its climb on the server's elapsed time, so a
        // device clock behind the server cannot freeze it at 1.00x.
        expect(started.elapsedMs).toBe(0);
        const running = await casino.crashState(me, started.roundId);
        expect(running).toMatchObject({ status: 'running', crashPointBps: null, payoutNano: '0' });
        expect(running.fairness.serverSeed).toBeNull();
        fake.now += Math.floor(Math.log(2) / 0.00012);
        const cashed = await casino.crashCashout(me, started.roundId, { requestId: requestId() });
        expect(cashed.elapsedMs).toBe(Math.floor(Math.log(2) / 0.00012));
        expect(cashed.status).toBe('cashed');
        expect(cashed.multiplierBps).toBeGreaterThanOrEqual(19_900);
        expect(cashed.multiplierBps).toBeLessThanOrEqual(20_100);
        expect(BigInt(cashed.payoutNano)).toBe((100_000_000n * BigInt(cashed.multiplierBps)) / 10_000n);
        expect(cashed.crashPointBps).toBeNull();
        expect(cashed.fairness.serverSeed).toBe(SERVER_SEED);
        const payoutRows = fake.ledger.filter((row) => row.kind === 'payout' && row.delta > 0n);
        const again = await casino.crashCashout(me, started.roundId, { requestId: requestId() });
        expect(again.payoutNano).toBe(cashed.payoutNano);
        expect(fake.ledger.filter((row) => row.kind === 'payout' && row.delta > 0n)).toHaveLength(payoutRows.length);
    });

    it('crashes when the clock passes the point, instant crashes included', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        await casino.setClientSeed(me, { clientSeed: crashSeedFor((point) => point === 10_000) });
        const started = await casino.crash(me, { betNano: '100000000', requestId: requestId() });
        const crashed = await casino.crashState(me, started.roundId);
        expect(crashed).toMatchObject({ status: 'crashed', multiplierBps: 10_000, crashPointBps: 10_000, payoutNano: '0' });
        expect(crashed.fairness.serverSeed).toBe(SERVER_SEED);
        expect(crashed.balanceNano).toBe((5n * GRAM - 100_000_000n).toString());
    });

    it('auto-cashout settles at the auto multiplier when observed', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        await casino.setClientSeed(me, { clientSeed: crashSeedFor((point) => point > 40_000) });
        const started = await casino.crash(me, {
            betNano: '100000000', requestId: requestId(), autoCashoutBps: 15_000
        });
        fake.now += Math.floor(Math.log(3) / 0.00012);
        const observed = await casino.crashState(me, started.roundId);
        expect(observed).toMatchObject({ status: 'cashed', multiplierBps: 15_000, payoutNano: '150000000' });
    });

    it('truncates the crash point to the payout cap and the cover', async () =>
    {
        const capped = setup({ maxPayoutNano: 300_000_000n });
        const me = player(capped.fake);
        await capped.casino.setClientSeed(me, { clientSeed: crashSeedFor((point) => point > 100_000) });
        const started = await capped.casino.crash(me, { betNano: '100000000', requestId: requestId() });
        expect(capped.fake.rounds[0].max_payout_nano).toBe('300000000');
        capped.fake.now += Math.floor(Math.log(10) / 0.00012);
        const crashed = await capped.casino.crashState(me, started.roundId);
        expect(crashed).toMatchObject({ status: 'crashed', crashPointBps: 30_000 });
    });

    it('a pure-bonus crash follows the natural distribution, however thin the cover', async () =>
    {
        // The production bug: 0.009 GRAM of cover truncated every crash
        // to 1.09x, bonus bets included, and looked rigged.
        const { fake, casino } = setup({ fallbackCoverNano: 9_000_000n });
        const me = player(fake, user(1), 390_000_000n, 1_600_000_000n);
        const clientSeed = crashSeedFor((point) => point > 100_000);
        await casino.setClientSeed(me, { clientSeed });
        const natural = crashPointBpsOf(fairStreamOf(SERVER_SEED, clientSeed, 0, 'crash').uniform52());
        const started = await casino.crash(me, { betNano: '100000000', requestId: requestId() });
        expect(fake.rounds[0].max_payout_nano).toBe((20n * GRAM).toString());
        expect(fake.rounds[0].detail.reservedNetNano).toBe('0');
        fake.now += Math.floor(Math.log(1_000) / 0.00012);
        const crashed = await casino.crashState(me, started.roundId);
        expect(crashed.crashPointBps).toBe(natural);
        expect(crashed.crashPointBps).toBeGreaterThan(100_000);
    });

    it('a mixed crash truncates in proportion to its real part; a real one still fits the cover', async () =>
    {
        const mixed = setup({ fallbackCoverNano: 9_000_000n });
        const mixedPlayer = player(mixed.fake, user(1), 5n * GRAM, 50_000_000n);
        await mixed.casino.setClientSeed(mixedPlayer, { clientSeed: crashSeedFor((point) => point > 100_000) });
        await mixed.casino.crash(mixedPlayer, { betNano: '100000000', requestId: requestId() });
        // Half the payout is virtual: 0.009 of cover stretches to a
        // 0.118 maximum (1.18x), not the wholly-real 0.109 (1.09x).
        expect(BigInt(mixed.fake.rounds[0].max_payout_nano)).toBeGreaterThan(109_000_000n);
        expect(BigInt(mixed.fake.rounds[0].max_payout_nano)).toBeLessThanOrEqual(118_000_001n);
        expect(BigInt(String(mixed.fake.rounds[0].detail.reservedNetNano))).toBeLessThanOrEqual(9_000_000n);

        const real = setup({ fallbackCoverNano: 9_000_000n });
        const realPlayer = player(real.fake);
        await real.casino.setClientSeed(realPlayer, { clientSeed: crashSeedFor((point) => point > 100_000) });
        const started = await real.casino.crash(realPlayer, { betNano: '100000000', requestId: requestId() });
        expect(real.fake.rounds[0].max_payout_nano).toBe('109000000');
        real.fake.now += 60_000;
        const crashed = await real.casino.crashState(realPlayer, started.roundId);
        expect(crashed.crashPointBps).toBe(10_900);
    });

    it('an open pure-bonus crash reserves no cover against other players', async () =>
    {
        const { fake, casino } = setup({ fallbackCoverNano: 500_000_000n });
        const first = player(fake, user(1), 0n, 2n * GRAM);
        await casino.setClientSeed(first, { clientSeed: crashSeedFor((point) => point > 100_000) });
        await casino.crash(first, { betNano: '100000000', requestId: requestId() });
        const report = await casino.adminReport();
        expect(report.casinoOpenExposureNano).toBe('0');
        const second = player(fake, user(2));
        const spin = await casino.slots(second, { betNano: '10000000', requestId: requestId() });
        expect(spin.roundId).toBeTruthy();
    });

    it('an abandoned crash round stops reserving cover once its point passes', async () =>
    {
        const { fake, casino } = setup({ fallbackCoverNano: 500_000_000n });
        const first = player(fake, user(1));
        await casino.setClientSeed(first, { clientSeed: crashSeedFor((point) => point <= 20_000) });
        const started = await casino.crash(first, { betNano: '100000000', requestId: requestId() });
        const second = player(fake, user(2));
        // While the crash runs its reserved exposure is the whole cover.
        expect(await codeOf(casino.slots(second, { betNano: '10000000', requestId: requestId() })))
            .toBe('casino-house-limit');
        fake.now += 60_000;
        const spin = await casino.slots(second, { betNano: '10000000', requestId: requestId() });
        expect(spin.roundId).toBeTruthy();
        expect(fake.rounds.find((round) => round.id === started.roundId)?.status).toBe('crashed');
    });

    it('a crash retry answers the same round without a second debit', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        const id = requestId();
        const first = await casino.crash(me, { betNano: '100000000', requestId: id });
        const retry = await casino.crash(me, { betNano: '100000000', requestId: id });
        expect(retry.roundId).toBe(first.roundId);
        expect(fake.rounds).toHaveLength(1);
        expect(fake.balance(`user:${ me }`)).toBe(5n * GRAM - 100_000_000n);
    });
});

describe('casino wire shapes', () =>
{
    it('every view parses against its declared schema', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake, user(1), 50n * GRAM, GRAM);
        casinoState.parse(await casino.state(me));
        casinoSlots.parse(await casino.slots(me, { betNano: '10000000', requestId: requestId() }));
        casinoRoulette.parse(await casino.roulette(me, {
            bets: [{ type: 'red', amountNano: '10000000' }], requestId: requestId()
        }));
        const dealt = await casino.blackjack(me, { betNano: '10000000', requestId: requestId() });
        casinoBlackjack.parse(dealt);
        const crash = await casino.crash(me, { betNano: '10000000', requestId: requestId() });
        casinoCrashStart.parse(crash);
        casinoCrash.parse(await casino.crashState(me, crash.roundId));
        casinoHistory.parse(await casino.history(me));
    });
});

describe('casino history and admin', () =>
{
    it('history is newest first, capped at 30, and never leaks the shoe or a live seed', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake, user(1), 50n * GRAM);
        for (let at = 0; at < 32; at += 1)
        {
            await casino.slots(me, { betNano: '10000000', requestId: requestId() });
        }
        const clientSeed = shoeFor((shoe) =>
            !isBlackjack([shoe[0], shoe[2]]) && !isBlackjack([shoe[1], shoe[3]]));
        // The waiting seed rotated with every spin; re-preset is not
        // possible, so just deal whatever hand comes and check the shape
        // only if it is still playing.
        void clientSeed;
        const dealt = await casino.blackjack(me, { betNano: '10000000', requestId: requestId() });
        const history = await casino.history(me);
        expect(history.rounds).toHaveLength(30);
        expect(history.rounds[0].roundId).toBe(dealt.roundId);
        expect(history.rounds[0].game).toBe('blackjack');
        const detail = history.rounds[0].detail as Record<string, unknown>;
        expect(detail.shoe).toBeUndefined();
        if (dealt.status === 'playing')
        {
            expect((detail.fairness as { serverSeed: string | null }).serverSeed).toBeNull();
            expect((detail.dealerCards as unknown[])[1]).toBeNull();
        }
        expect(history.rounds[1].detail.reels).toHaveLength(3);
    });

    it('admin report totals P&L, rounds, wagered, payout and open exposure', async () =>
    {
        const { fake, casino } = setup();
        const me = player(fake);
        const clientSeed = clientSeedFor('slots', (stream) =>
            slotMultiplierOf([slotSymbolOf(stream), slotSymbolOf(stream), slotSymbolOf(stream)]) === 0);
        await casino.setClientSeed(me, { clientSeed });
        await casino.slots(me, { betNano: '100000000', requestId: requestId() });
        await casino.crash(me, { betNano: '100000000', requestId: requestId() });
        const report = await casino.adminReport();
        expect(report.casinoRounds).toBe(2);
        expect(report.casinoWageredNano).toBe('200000000');
        expect(report.casinoPayoutNano).toBe('0');
        expect(report.casinoProfitNano).toBe('200000000');
        expect(report.casinoOpenRounds).toBe(1);
        expect(BigInt(report.casinoOpenExposureNano)).toBeGreaterThan(0n);
    });
});
