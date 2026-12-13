import { describe, expect, it } from 'vitest';

import type { DataSource, EntityManager } from 'typeorm';

import { createGramBetting, refundGramIn, settleGramIn } from '../src/domains/gram/betting.ts';
import { payoutSplitOf, settlementOf, stakeTiersOf } from '../src/domains/gram/policy.ts';

const HOUSE = `0:${ 'aa'.repeat(32) }`;
const TABLE = '11111111-1111-4111-8111-111111111111';
const MATCH = '22222222-2222-4222-8222-222222222222';
const user = (n: number) => `00000000-0000-4000-8000-00000000000${ n }`;

interface LedgerRow
{
    accountKey: string;
    userId: string | null;
    kind: string;
    status: string;
    delta: bigint;
    key: string;
    reference: string;
    createdAt: Date;
}

interface BetRow
{
    id: string;
    tableId: string;
    matchId: string | null;
    game: string;
    amount: bigint;
    feeBps: number;
    state: string;
    winners: number | null;
}

/** The smallest database the betting service can tell from Postgres, by statement shape. */
const fakeDb = () =>
{
    const users = new Map<string, { minor: boolean; suspended: boolean; linked: boolean }>();
    let ledger: LedgerRow[] = [];
    let bets: BetRow[] = [];
    let chairs: { seat: number; user_id: string | null; ready: boolean }[] = [];
    let players: { seat: number; user_id: string }[] = [];
    let withdrawals: { amount: bigint; state: string }[] = [];
    let table = { game: 'chess', seats: 2, status: 'open', mode: 'live', amount: '500000000', currency: 'gram', game_on: true };
    let liveMatch = false;

    const balance = (id: string) => ledger
        .filter((row) => row.accountKey === `user:${ id }` && row.status === 'posted')
        .reduce((total, row) => total + row.delta, 0n);

    const bonusBalance = (id: string) => ledger
        .filter((row) => row.accountKey === `bonus:${ id }` && row.status === 'posted')
        .reduce((total, row) => total + row.delta, 0n);

    const standing = (id: string) =>
    {
        const held = users.get(id);
        return held === undefined ? undefined : {
            id,
            is_minor: held.minor,
            is_suspended: held.suspended,
            linked: held.linked,
            balance: balance(id).toString(),
            bonus: bonusBalance(id).toString()
        };
    };

    const query = async (sql: string, params: unknown[] = []): Promise<unknown> =>
    {
        if (sql.includes('pg_advisory_xact_lock'))
        {
            return [];
        }
        if (sql.includes('from tables t join table_stakes'))
        {
            return [table];
        }
        if (sql.includes('as busy'))
        {
            return [{ busy: liveMatch || bets.some((bet) => bet.state === 'open') }];
        }
        if (sql.includes('from table_seats'))
        {
            return chairs.map((chair) => ({ ...chair }));
        }
        if (sql.includes('update table_seats set ready = false'))
        {
            const dropped = params[1] as string[];
            chairs = chairs.map((chair) =>
                chair.user_id !== null && dropped.includes(chair.user_id) ? { ...chair, ready: false } : chair);
            return [];
        }
        if (sql.includes('from users u'))
        {
            const ids = Array.isArray(params[0]) ? params[0] as string[] : [String(params[0])];
            return ids.map(standing).filter((row) => row !== undefined);
        }
        if (sql.includes('insert into gram_bets'))
        {
            bets.push({
                id: String(params[0]), tableId: String(params[1]), matchId: null,
                game: String(params[2]), amount: BigInt(String(params[4])),
                feeBps: Number(params[5]), state: 'open', winners: null
            });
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
                    reference: String(params[at + 7]),
                    createdAt: new Date()
                });
            }
            return [];
        }
        if (sql.includes('update gram_bets set match_id'))
        {
            const bet = bets.find((one) => one.id === String(params[0]));
            if (bet !== undefined)
            {
                bet.matchId = String(params[1]);
            }
            return [];
        }
        if (sql.includes('update gram_bets') && sql.includes("state = 'open'"))
        {
            const bet = bets.find((one) => one.matchId === String(params[0]) && one.state === 'open');
            if (bet === undefined)
            {
                return [];
            }
            bet.state = String(params[1]);
            bet.winners = params[2] === null ? null : Number(params[2]);
            return [{ id: bet.id, network: 'testnet', amount_nano: bet.amount.toString(), fee_bps: bet.feeBps }];
        }
        if (sql.includes('from match_players'))
        {
            return players.map((one) => ({ ...one }));
        }
        if (sql.includes("reference like 'bonus-convert:%'"))
        {
            return ledger
                .filter((row) => row.accountKey === 'house:bonus' && row.userId === String(params[2])
                    && row.kind === 'adjustment' && row.reference.startsWith('bonus-convert:'))
                .map((row) => ({ reference: row.reference }));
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
                bonus_balance: bonusBalance(String(params[2]).replace('bonus:', '')).toString(),
                deposited_total: total(String(params[1]), 'deposit', 1n),
                open_bonus_bet: rows.some((row) => row.accountKey === String(params[2])
                    && row.kind === 'bet' && row.delta < 0n
                    && bets.some((bet) => bet.id === row.reference && bet.state === 'open'))
            }];
        }
        if (sql.includes("kind = 'bet'") && sql.includes('delta_nano < 0'))
        {
            return ledger
                .filter((row) => row.kind === 'bet' && row.reference === String(params[1]) && row.delta < 0n)
                .map((row) => ({ account_key: row.accountKey, user_id: row.userId, delta_nano: row.delta.toString() }));
        }
        if (sql.includes('as players'))
        {
            const sum = (match: (row: LedgerRow) => boolean) => ledger
                .filter(match)
                .reduce((total, row) => total + row.delta, 0n)
                .toString();
            return [{
                rake: sum((row) => row.accountKey === String(params[1]) && row.status === 'posted'),
                players: sum((row) => row.accountKey.startsWith('user:') && row.status === 'posted'),
                pots: sum((row) => row.accountKey.startsWith('pot:') && row.status === 'posted'),
                bonus_balances: sum((row) => row.accountKey.startsWith('bonus:') && row.status === 'posted'),
                bonus_in_pots: sum((row) => row.accountKey.startsWith('bonus:') && row.kind === 'bet'
                    && bets.some((bet) => bet.id === row.reference && bet.state === 'open')),
                pending_deposits: sum((row) => row.accountKey.startsWith('user:') && row.status === 'pending')
            }];
        }
        if (sql.includes('from gram_withdrawals'))
        {
            const total = withdrawals
                .filter((row) => row.state === 'pending')
                .reduce((sum, row) => sum + row.amount, 0n);
            return [{ total: total.toString() }];
        }
        if (sql.includes('sum(delta_nano)') && sql.includes('house:rake') === false && sql.includes('account_key = $2'))
        {
            const total = ledger
                .filter((row) => row.accountKey === String(params[1]) && row.status === 'posted')
                .reduce((sum, row) => sum + row.delta, 0n);
            return [{ total: total.toString() }];
        }
        if (sql.includes('left join gram_bets'))
        {
            return ledger
                .filter((row) => row.accountKey === String(params[1]) && row.status === 'posted')
                .map((row) =>
                {
                    const bet = bets.find((one) => one.id === row.reference);
                    return {
                        amount_nano: row.delta.toString(),
                        reference: row.reference,
                        created_at: row.createdAt,
                        game: bet?.game ?? null,
                        table_id: bet?.tableId ?? null,
                        match_id: bet?.matchId ?? null
                    };
                });
        }
        throw new Error(`unexpected query: ${ sql }`);
    };

    const db = {
        query,
        transaction: async <T>(work: (tx: EntityManager) => Promise<T>): Promise<T> =>
        {
            const snapshot = structuredClone({ ledger, bets, chairs, players });
            try
            {
                return await work({ query } as unknown as EntityManager);
            }
            catch (error)
            {
                ledger = snapshot.ledger;
                bets = snapshot.bets;
                chairs = snapshot.chairs;
                players = snapshot.players;
                throw error;
            }
        }
    } as unknown as DataSource;

    return {
        db,
        users,
        get ledger() { return ledger; },
        get bets() { return bets; },
        get chairs() { return chairs; },
        balance,
        bonusBalance,
        seedBonus(id: string, nano: bigint)
        {
            ledger.push({
                accountKey: `bonus:${ id }`, userId: id, kind: 'bonus', status: 'posted',
                delta: nano, key: `seed-bonus:${ id }:${ ledger.length }`, reference: 'welcome-bonus', createdAt: new Date()
            });
            ledger.push({
                accountKey: 'house:bonus', userId: null, kind: 'bonus', status: 'posted',
                delta: -nano, key: `seed-bonus:${ id }:${ ledger.length }:house`, reference: 'welcome-bonus', createdAt: new Date()
            });
        },
        seed(id: string, nano: bigint, over: Partial<{ minor: boolean; suspended: boolean; linked: boolean }> = {})
        {
            users.set(id, { minor: false, suspended: false, linked: true, ...over });
            if (nano !== 0n)
            {
                ledger.push({
                    accountKey: `user:${ id }`, userId: id, kind: 'deposit', status: 'posted',
                    delta: nano, key: `seed:${ id }`, reference: 'seed', createdAt: new Date()
                });
            }
        },
        seat(ids: (string | null)[], ready = true)
        {
            chairs = ids.map((id, seat) => ({ seat, user_id: id, ready: id !== null && ready }));
            table = { ...table, seats: ids.length };
        },
        setTable(over: Partial<typeof table>)
        {
            table = { ...table, ...over };
        },
        deal()
        {
            players = chairs
                .filter((chair) => chair.user_id !== null)
                .map((chair) => ({ seat: chair.seat, user_id: chair.user_id as string }));
            liveMatch = true;
            return MATCH;
        },
        accountSum(accountKey: string)
        {
            return ledger
                .filter((row) => row.accountKey === accountKey && row.status === 'posted')
                .reduce((total, row) => total + row.delta, 0n);
        },
        seedRow(accountKey: string, delta: bigint, status = 'posted', kind = 'adjustment')
        {
            ledger.push({
                accountKey, userId: null, kind, status, delta,
                key: `seed-row:${ ledger.length }`, reference: 'seed', createdAt: new Date()
            });
        },
        seedWithdrawal(amount: bigint, state = 'pending')
        {
            withdrawals.push({ amount, state });
        }
    };
};

const setup = (
    houseWallet = HOUSE,
    over: Partial<{ readHouseBalance: (raw: string) => Promise<bigint>; now: () => number }> = {}
) =>
{
    const fake = fakeDb();
    const betting = createGramBetting(fake.db, {
        network: 'testnet',
        houseWallet,
        stakeTiersNano: stakeTiersOf('0.1,0.5,1,2,5') as bigint[],
        rakeBps: 1000,
        // No test reaches the chain: the balance is unreadable unless a test
        // hands over a reader of its own.
        readHouseBalance: async () =>
        {
            throw new Error('no chain in tests');
        },
        ...over
    }, { deal: async () => fake.deal() });
    const tx = { query: fake.db.query } as unknown as EntityManager;
    return { fake, betting, tx };
};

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

describe('gram betting policy', () =>
{
    it('splits a pot into rake, shares and a remainder that closes the pot', () =>
    {
        const settled = settlementOf(100_000_001n, 4, 1000, 3);
        expect(settled.potNano).toBe(400_000_004n);
        expect(settled.feeNano).toBe(40_000_000n);
        expect(settled.shareNano).toBe(120_000_001n);
        expect(settled.remainderNano).toBe(1n);
        expect(settled.rakeNano).toBe(40_000_001n);
        expect(settled.shareNano * 3n + settled.rakeNano).toBe(settled.potNano);
    });

    it('refuses a stake that is not a tier, a turn-based table, and an unconfigured house', async () =>
    {
        const { fake, betting } = setup();
        fake.seed(user(1), 5_000_000_000n);
        expect(await betting.mayOpen(user(1), '500000000', 'live')).toBe('500000000');
        expect(await codeOf(betting.mayOpen(user(1), '300000000', 'live'))).toBe('gram-stake');
        expect(await codeOf(betting.mayOpen(user(1), '500000000', 'turns'))).toBe('gram-pace');

        const off = setup('');
        off.fake.seed(user(1), 5_000_000_000n);
        expect(await codeOf(off.betting.mayOpen(user(1), '500000000', 'live'))).toBe('gram-off');
    });

    it('refuses a minor, a suspended account and an account with no linked wallet', async () =>
    {
        const { fake, betting } = setup();
        fake.seed(user(1), 5_000_000_000n, { minor: true });
        fake.seed(user(2), 5_000_000_000n, { suspended: true });
        fake.seed(user(3), 5_000_000_000n, { linked: false });
        for (const id of [user(1), user(2), user(3)])
        {
            expect(await codeOf(betting.checkSeat(id, 500_000_000n))).toBe('gram-ineligible');
        }
    });
});

describe('gram bet locking', () =>
{
    it('debits every seat into the pot and deals, in one go', async () =>
    {
        const { fake, betting } = setup();
        fake.seed(user(1), 1_000_000_000n);
        fake.seed(user(2), 1_000_000_000n);
        fake.seat([user(1), user(2)]);

        const locked = await betting.lockIfReady(TABLE);
        expect(locked.locked).not.toBeNull();
        expect(locked.matchId).toBe(MATCH);
        expect(fake.balance(user(1))).toBe(500_000_000n);
        expect(fake.balance(user(2))).toBe(500_000_000n);
        expect(fake.accountSum(`pot:${ locked.locked }`)).toBe(1_000_000_000n);
        expect(fake.bets[0]).toMatchObject({ state: 'open', matchId: MATCH, feeBps: 1000 });
    });

    it('debits nobody and un-readies the short seat when one cannot pay', async () =>
    {
        const { fake, betting } = setup();
        fake.seed(user(1), 1_000_000_000n);
        fake.seed(user(2), 100_000_000n);
        fake.seat([user(1), user(2)]);

        const locked = await betting.lockIfReady(TABLE);
        expect(locked).toMatchObject({ locked: null, dropped: [user(2)], reason: 'funds' });
        expect(fake.balance(user(1))).toBe(1_000_000_000n);
        expect(fake.balance(user(2))).toBe(100_000_000n);
        expect(fake.bets).toHaveLength(0);
        expect(fake.ledger.filter((row) => row.kind === 'bet')).toHaveLength(0);
        expect(fake.chairs.map((chair) => chair.ready)).toEqual([true, false]);
    });

    it('un-readies a minor instead of debiting them', async () =>
    {
        const { fake, betting } = setup();
        fake.seed(user(1), 1_000_000_000n);
        fake.seed(user(2), 1_000_000_000n, { minor: true });
        fake.seat([user(1), user(2)]);

        const locked = await betting.lockIfReady(TABLE);
        expect(locked).toMatchObject({ locked: null, dropped: [user(2)], reason: 'ineligible' });
        expect(fake.ledger.filter((row) => row.kind === 'bet')).toHaveLength(0);
    });

    it('does nothing while a chair is empty or not ready', async () =>
    {
        const { fake, betting } = setup();
        fake.seed(user(1), 1_000_000_000n);
        fake.seat([user(1), null]);
        expect(await betting.lockIfReady(TABLE)).toMatchObject({ locked: null, reason: 'not-ready' });
    });
});

describe('gram settlement', () =>
{
    const headsUp = async () =>
    {
        const made = setup();
        made.fake.seed(user(1), 1_000_000_000n);
        made.fake.seed(user(2), 1_000_000_000n);
        made.fake.seat([user(1), user(2)]);
        const locked = await made.betting.lockIfReady(TABLE);
        return { ...made, betId: locked.locked as string };
    };

    it('pays the winner pot minus rake, and the rake to house:rake alone', async () =>
    {
        const { fake, tx, betId } = await headsUp();
        expect(await settleGramIn(tx, MATCH, [0])).toEqual({ betId, state: 'settled' });

        expect(fake.balance(user(1))).toBe(1_400_000_000n);
        expect(fake.balance(user(2))).toBe(500_000_000n);
        expect(fake.accountSum(`pot:${ betId }`)).toBe(0n);
        expect(fake.accountSum('house:rake')).toBe(100_000_000n);
        // The float is untouched by a settlement: earnings never mix with money owed.
        expect(fake.accountSum('house')).toBe(0n);
        expect(fake.ledger.filter((row) => row.accountKey === 'house')).toHaveLength(0);
    });

    it('settles exactly once: a second finish moves nothing', async () =>
    {
        const { fake, tx } = await headsUp();
        await settleGramIn(tx, MATCH, [0]);
        const before = fake.ledger.length;
        expect(await settleGramIn(tx, MATCH, [1])).toBeNull();
        expect(await refundGramIn(tx, MATCH)).toBeNull();
        expect(fake.ledger).toHaveLength(before);
        expect(fake.balance(user(1))).toBe(1_400_000_000n);
    });

    it('splits a team win between the winning seats', async () =>
    {
        const { fake, betting, tx } = setup();
        for (const n of [1, 2, 3, 4])
        {
            fake.seed(user(n), 2_000_000_000n);
        }
        fake.seat([user(1), user(2), user(3), user(4)]);
        fake.setTable({ amount: '1000000000' });
        const locked = await betting.lockIfReady(TABLE);

        await settleGramIn(tx, MATCH, [0, 2]);
        // Pot 4, rake 0.4, each winner 1.8 on top of the 1 left after the debit.
        expect(fake.balance(user(1))).toBe(2_800_000_000n);
        expect(fake.balance(user(3))).toBe(2_800_000_000n);
        expect(fake.balance(user(2))).toBe(1_000_000_000n);
        expect(fake.accountSum('house:rake')).toBe(400_000_000n);
        expect(fake.accountSum(`pot:${ locked.locked }`)).toBe(0n);
    });

    it('sends the rounding remainder to house:rake with the fee', async () =>
    {
        const { fake, betting, tx } = setup();
        for (const n of [1, 2, 3, 4])
        {
            fake.seed(user(n), 1_000_000_000n);
        }
        fake.seat([user(1), user(2), user(3), user(4)]);
        fake.setTable({ amount: '100000001' });
        await betting.lockIfReady(TABLE);

        await settleGramIn(tx, MATCH, [0, 1, 2]);
        expect(fake.accountSum('house:rake')).toBe(40_000_001n);
        expect(fake.balance(user(1))).toBe(1_000_000_000n - 100_000_001n + 120_000_001n);
    });

    it('refunds every seat in full when nobody won, and on a void', async () =>
    {
        const drawn = await headsUp();
        expect(await settleGramIn(drawn.tx, MATCH, [])).toMatchObject({ state: 'refunded' });
        expect(drawn.fake.balance(user(1))).toBe(1_000_000_000n);
        expect(drawn.fake.balance(user(2))).toBe(1_000_000_000n);
        expect(drawn.fake.accountSum('house:rake')).toBe(0n);

        const voided = await headsUp();
        expect(await refundGramIn(voided.tx, MATCH)).toMatchObject({ state: 'refunded' });
        expect(voided.fake.balance(user(1))).toBe(1_000_000_000n);
        expect(voided.fake.accountSum(`pot:${ voided.betId }`)).toBe(0n);
    });

    it('reports the rake total and its entries, separate from the float', async () =>
    {
        const { betting, tx } = await headsUp();
        await settleGramIn(tx, MATCH, [1]);
        const report = await betting.rakeReport();
        expect(report.network).toBe('testnet');
        expect(report.totalNano).toBe('100000000');
        expect(report.entries).toHaveLength(1);
        expect(report.entries[0]).toMatchObject({ amountNano: '100000000', game: 'chess', matchId: MATCH });
    });
});

describe('gram owner money summary', () =>
{
    it('splits the house wallet into owed, committed and the owner surplus', async () =>
    {
        const { fake, betting } = setup(HOUSE, { readHouseBalance: async () => 2_000_000_000n });
        fake.seed(user(1), 500_000_000n);
        fake.seed(user(2), 300_000_000n);
        fake.seedRow('house:rake', 100_000_000n, 'posted', 'fee');
        // A game being played: stakes already debited from balances, still owed.
        fake.seedRow('pot:open-bet', 200_000_000n, 'posted', 'bet');
        // A deposit on chain but not yet posted, and a withdrawal debited but
        // not yet sent; a sent one is already gone from the wallet.
        fake.seedRow(`user:${ user(1) }`, 50_000_000n, 'pending', 'deposit');
        fake.seedWithdrawal(110_000_000n);
        fake.seedWithdrawal(90_000_000n, 'sent');

        const report = await betting.rakeReport();
        expect(report.totalNano).toBe('100000000');
        expect(report.playerBalancesNano).toBe('800000000');
        expect(report.openPotsNano).toBe('200000000');
        expect(report.pendingDepositsNano).toBe('50000000');
        expect(report.pendingWithdrawalsNano).toBe('110000000');
        expect(report.houseBalanceNano).toBe('2000000000');
        // 2.0 in the wallet, 0.8 + 0.2 + 0.05 + 0.11 spoken for: 0.84 is his.
        expect(report.surplusNano).toBe('840000000');
    });

    it('shows a negative surplus when the house holds less than it owes', async () =>
    {
        const { fake, betting } = setup(HOUSE, { readHouseBalance: async () => 399_000_000n });
        fake.seed(user(1), 390_000_000n);
        fake.seedWithdrawal(110_000_000n);
        const report = await betting.rakeReport();
        expect(report.surplusNano).toBe('-101000000');
    });

    it('answers the books without a surplus while the chain cannot be read', async () =>
    {
        const { fake, betting } = setup();
        fake.seed(user(1), 500_000_000n);
        const report = await betting.rakeReport();
        expect(report.playerBalancesNano).toBe('500000000');
        expect(report.houseBalanceNano).toBeUndefined();
        expect(report.surplusNano).toBeUndefined();
    });

    it('caches the house balance and falls back to the stale figure', async () =>
    {
        let clock = 1_000_000;
        let reads = 0;
        let chainDown = false;
        const { betting } = setup(HOUSE, {
            now: () => clock,
            readHouseBalance: async () =>
            {
                reads += 1;
                if (chainDown)
                {
                    throw new Error('tonapi down');
                }
                return 700_000_000n;
            }
        });
        expect((await betting.rakeReport()).houseBalanceNano).toBe('700000000');
        clock += 10_000;
        expect((await betting.rakeReport()).houseBalanceNano).toBe('700000000');
        expect(reads).toBe(1);

        clock += 60_000;
        chainDown = true;
        const stale = await betting.rakeReport();
        expect(reads).toBe(2);
        expect(stale.houseBalanceNano).toBe('700000000');
        expect(stale.houseBalanceAt).toBe(new Date(1_000_000).toISOString());
    });
});

describe('gram bonus betting', () =>
{
    it('splits payout and rake in the pot bonus:real ratio, conserving both', () =>
    {
        // Heads-up 0.5 each, one stake all bonus: pot 1, half bonus.
        const split = payoutSplitOf(500_000_000n, 2, 1000, 1, 500_000_000n);
        expect(split.shareNano).toBe(900_000_000n);
        expect(split.bonusSharesNano).toEqual([450_000_000n]);
        expect(split.rakeBonusNano).toBe(50_000_000n);
        expect(split.rakeRealNano).toBe(50_000_000n);
        // Pure bonus pot: pure bonus out, no real rake.
        const pure = payoutSplitOf(100_000_000n, 2, 1000, 1, 200_000_000n);
        expect(pure.bonusSharesNano).toEqual([180_000_000n]);
        expect(pure.rakeRealNano).toBe(0n);
        expect(pure.rakeBonusNano).toBe(20_000_000n);
        // Team win, odd nanos: bonus parts sum to the bonus payout exactly.
        const team = payoutSplitOf(100_000_001n, 4, 1000, 3, 123_456_789n);
        const bonusOut = team.bonusSharesNano.reduce((a, b) => a + b, 0n) + team.rakeBonusNano;
        expect(bonusOut).toBe(123_456_789n);
        expect(team.bonusSharesNano.every((part) => part <= team.shareNano)).toBe(true);
        expect(team.rakeBonusNano + team.rakeRealNano).toBe(team.rakeNano);
    });

    it('stakes bonus first: a bonus-only player can play, and wins only bonus from a bonus pot', async () =>
    {
        const { fake, betting, tx } = setup();
        fake.seed(user(1), 0n);
        fake.seed(user(2), 0n);
        fake.seedBonus(user(1), 2_000_000_000n);
        fake.seedBonus(user(2), 2_000_000_000n);
        fake.seat([user(1), user(2)]);
        fake.setTable({ amount: '100000000' });

        const locked = await betting.lockIfReady(TABLE);
        expect(locked.locked).not.toBeNull();
        expect(fake.bonusBalance(user(1))).toBe(1_900_000_000n);
        expect(fake.balance(user(1))).toBe(0n);

        await settleGramIn(tx, MATCH, [0]);
        // Pot 0.2 all bonus, rake 0.02, winner takes 0.18 - all of it bonus.
        // No withdrawable Gram was minted between two bonus accounts.
        expect(fake.bonusBalance(user(1))).toBe(2_080_000_000n);
        expect(fake.balance(user(1))).toBe(0n);
        expect(fake.bonusBalance(user(2))).toBe(1_900_000_000n);
        expect(fake.accountSum('house:rake')).toBe(0n);
        expect(fake.accountSum('house:bonus')).toBe(-3_980_000_000n);
        expect(fake.accountSum(`pot:${ locked.locked }`)).toBe(0n);
    });

    it('pays real winnings in proportion to the real stakes beaten', async () =>
    {
        const { fake, betting, tx } = setup();
        fake.seed(user(1), 0n);
        fake.seedBonus(user(1), 2_000_000_000n);
        fake.seed(user(2), 1_000_000_000n);
        fake.seat([user(1), user(2)]);
        fake.setTable({ amount: '100000000' });
        await betting.lockIfReady(TABLE);

        await settleGramIn(tx, MATCH, [0]);
        // Pot 0.2 half bonus: share 0.18 splits 0.09 bonus / 0.09 real,
        // rake 0.02 splits 0.01 / 0.01.
        expect(fake.bonusBalance(user(1))).toBe(1_990_000_000n);
        expect(fake.balance(user(1))).toBe(90_000_000n);
        expect(fake.balance(user(2))).toBe(900_000_000n);
        expect(fake.accountSum('house:rake')).toBe(10_000_000n);
        expect(fake.accountSum('house:bonus')).toBe(-1_990_000_000n);
    });

    it('debits a mixed stake bonus-first and refunds the exact mix on a draw', async () =>
    {
        const { fake, betting, tx } = setup();
        fake.seed(user(1), 1_000_000_000n);
        fake.seedBonus(user(1), 300_000_000n);
        fake.seed(user(2), 1_000_000_000n);
        fake.seat([user(1), user(2)]);
        await betting.lockIfReady(TABLE);
        // Stake 0.5: 0.3 bonus + 0.2 real from user 1.
        expect(fake.bonusBalance(user(1))).toBe(0n);
        expect(fake.balance(user(1))).toBe(800_000_000n);

        await settleGramIn(tx, MATCH, []);
        expect(fake.bonusBalance(user(1))).toBe(300_000_000n);
        expect(fake.balance(user(1))).toBe(1_000_000_000n);
        expect(fake.balance(user(2))).toBe(1_000_000_000n);
        expect(fake.accountSum('house:rake')).toBe(0n);
    });

    it('splits a team win between winning seats in the pot ratio', async () =>
    {
        const { fake, betting, tx } = setup();
        for (const n of [1, 2, 3, 4])
        {
            fake.seed(user(n), 0n);
            fake.seedBonus(user(n), 2_000_000_000n);
        }
        fake.seed(user(2), 0n);
        fake.seat([user(1), user(2), user(3), user(4)]);
        fake.setTable({ amount: '100000000' });
        await betting.lockIfReady(TABLE);
        await settleGramIn(tx, MATCH, [0, 2]);
        // Pot 0.4 all bonus, rake 0.04, each winner 0.18 bonus.
        expect(fake.bonusBalance(user(1))).toBe(2_080_000_000n);
        expect(fake.bonusBalance(user(3))).toBe(2_080_000_000n);
        expect(fake.balance(user(1))).toBe(0n);
        expect(fake.accountSum('house:rake')).toBe(0n);
    });

    it('refuses a seat whose bonus plus real does not cover the stake', async () =>
    {
        const { fake, betting } = setup();
        fake.seed(user(1), 100_000_000n);
        fake.seedBonus(user(1), 100_000_000n);
        expect(await codeOf(betting.checkSeat(user(1), 500_000_000n))).toBe('gram-funds');
        await betting.checkSeat(user(1), 200_000_000n);
    });

    it('reports bonus outstanding apart from money owed, and real pots only in the surplus', async () =>
    {
        const { fake, betting } = setup(HOUSE, { readHouseBalance: async () => 1_000_000_000n });
        fake.seed(user(1), 500_000_000n);
        fake.seedBonus(user(1), 2_000_000_000n);
        fake.seed(user(2), 0n);
        fake.seedBonus(user(2), 2_000_000_000n);
        fake.seat([user(1), user(2)]);
        fake.setTable({ amount: '100000000' });
        await betting.lockIfReady(TABLE);

        const report = await betting.rakeReport();
        // Both stakes were bonus: nothing real is locked, bonus outstanding
        // is 3.8 in balances, and the surplus is untouched by virtual money.
        expect(report.openPotsNano).toBe('0');
        expect(report.bonusBalancesNano).toBe('3800000000');
        expect(report.playerBalancesNano).toBe('500000000');
        expect(report.surplusNano).toBe('500000000');
    });

    it('converts a finished bonus cycle at settlement, and the surplus drops by it', async () =>
    {
        const { fake, betting, tx } = setup(HOUSE, { readHouseBalance: async () => 10_000_000_000n });
        fake.seed(user(1), 1_000_000_000n);
        fake.seedBonus(user(1), 2_000_000_000n);
        // 5.9 of the 6 GRAM wagering already done in earlier games.
        fake.seedRow(`bonus:${ user(1) }`, -5_900_000_000n, 'posted', 'bet');
        fake.seedRow(`bonus:${ user(1) }`, 5_900_000_000n, 'posted', 'payout');
        fake.seed(user(2), 0n);
        fake.seedBonus(user(2), 2_000_000_000n);
        fake.seat([user(1), user(2)]);
        fake.setTable({ amount: '100000000' });
        await betting.lockIfReady(TABLE);

        const before = await betting.rakeReport();
        expect(before.playerBalancesNano).toBe('1000000000');
        expect(before.surplusNano).toBe('9000000000');

        await settleGramIn(tx, MATCH, [0]);
        // Winner's bonus was 2.08 after the 0.18 bonus payout; wagering hit
        // 6 and the 1 GRAM deposit is in, so it converted at settlement.
        expect(fake.bonusBalance(user(1))).toBe(0n);
        expect(fake.balance(user(1))).toBe(3_080_000_000n);
        expect(fake.bonusBalance(user(2))).toBe(1_900_000_000n);
        expect(fake.accountSum('house:bonus')).toBe(-1_900_000_000n);
        expect(fake.accountSum('house')).toBe(-2_080_000_000n);

        const after = await betting.rakeReport();
        expect(after.playerBalancesNano).toBe('3080000000');
        expect(after.bonusBalancesNano).toBe('1900000000');
        // The surplus fell by exactly the converted amount: converted Gram
        // is Gram the house wallet now owes.
        expect(after.surplusNano).toBe('6920000000');
    });
});
