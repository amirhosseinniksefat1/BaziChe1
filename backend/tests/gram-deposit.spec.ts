import { describe, expect, it } from 'vitest';

import type { DataSource, EntityManager } from 'typeorm';

import { parseTonApiBalance, parseTonApiTransaction, type IncomingTransfer } from '../src/domains/gram/deposits.ts';
import { createGramService } from '../src/domains/gram/service.ts';

const HOUSE = `0:${ 'aa'.repeat(32) }`;
const LINKED = `0:${ 'bb'.repeat(32) }`;
const STRANGER = `0:${ 'cc'.repeat(32) }`;
const NOW = 1_800_000_000;

interface LedgerRow
{
    pairId: string;
    accountKey: string;
    userId: string | null;
    kind: string;
    reference: string;
    status: string;
    delta: bigint;
    key: string;
    createdAt: number;
}

/** The smallest database the deposit scanner can tell from Postgres, by statement shape. */
const fakeDb = () =>
{
    const codes = new Map<string, { userId: string; code: string }>();
    const ledger: LedgerRow[] = [];
    let clock = NOW;

    const query = async (sql: string, params: unknown[] = []): Promise<unknown> =>
    {
        if (sql.includes('insert into gram_deposit_codes'))
        {
            const key = `${ String(params[0]) }:${ String(params[1]) }`;
            if (!codes.has(key) && ![...codes.values()].some((row) => row.code === String(params[2])))
            {
                codes.set(key, { userId: String(params[0]), code: String(params[2]) });
            }
            return [];
        }
        if (sql.includes('select code from gram_deposit_codes'))
        {
            const held = codes.get(`${ String(params[0]) }:${ String(params[1]) }`);
            return held === undefined ? [] : [{ code: held.code }];
        }
        if (sql.includes('select user_id from gram_deposit_codes'))
        {
            const held = [...codes.values()].find((row) => row.code === String(params[1]));
            return held === undefined ? [] : [{ user_id: held.userId }];
        }
        if (sql.includes('select user_id from gram_wallets'))
        {
            return String(params[1]) === LINKED ? [{ user_id: 'user-1' }] : [];
        }
        if (sql.includes('from gram_wallets'))
        {
            return [];
        }
        if (sql.includes('insert into gram_ledger') && sql.includes("'posted', $"))
        {
            for (let at = 0; at < params.length; at += 8)
            {
                const key = String(params[at + 6]);
                if (ledger.some((row) => row.key === key))
                {
                    throw Object.assign(new Error('unique'), { code: '23505' });
                }
                ledger.push({
                    pairId: String(params[at]), accountKey: String(params[at + 2]),
                    userId: params[at + 3] === null ? null : String(params[at + 3]),
                    kind: String(params[at + 4]), reference: String(params[at + 7]),
                    status: 'posted', delta: BigInt(String(params[at + 5])),
                    key, createdAt: clock
                });
            }
            return [];
        }
        if (sql.includes('insert into gram_ledger'))
        {
            if (ledger.some((row) => row.key === String(params[5])))
            {
                return [];
            }
            ledger.push(
                {
                    pairId: String(params[0]), accountKey: String(params[2]),
                    userId: String(params[3]), kind: 'deposit', reference: String(params[6]),
                    status: 'pending',
                    delta: BigInt(String(params[4])), key: String(params[5]), createdAt: clock
                },
                {
                    pairId: String(params[0]), accountKey: 'house', userId: null,
                    kind: 'deposit', reference: String(params[6]),
                    status: 'pending', delta: BigInt(String(params[7])),
                    key: String(params[8]), createdAt: clock
                }
            );
            return [{ id: 'row-1' }, { id: 'row-2' }];
        }
        if (sql.includes('update gram_ledger') && sql.includes('created_at <'))
        {
            const done: { pair_id: string; user_id: string | null }[] = [];
            for (const row of ledger)
            {
                if (row.status === 'pending' && clock - row.createdAt > Number(params[1]))
                {
                    row.status = 'posted';
                    done.push({ pair_id: row.pairId, user_id: row.userId });
                }
            }
            return done;
        }
        if (sql.includes('update gram_ledger'))
        {
            const pair = ledger.find((row) => row.key === String(params[0]))?.pairId;
            const done: { pair_id: string; user_id: string | null }[] = [];
            for (const row of ledger)
            {
                if (row.pairId === pair && row.status === 'pending')
                {
                    row.status = 'posted';
                    done.push({ pair_id: row.pairId, user_id: row.userId });
                }
            }
            return done;
        }
        if (sql.includes('pg_advisory_xact_lock'))
        {
            return [];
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
                bonus_balance: rows
                    .filter((row) => row.accountKey === String(params[2]))
                    .reduce((sum, row) => sum + row.delta, 0n)
                    .toString(),
                deposited_total: total(String(params[1]), 'deposit', 1n),
                open_bonus_bet: false
            }];
        }
        if (sql.includes('from gram_ledger'))
        {
            const mine = ledger.filter((row) => row.accountKey === String(params[1]));
            const sum = (status: string) => mine
                .filter((row) => row.status === status)
                .reduce((total, row) => total + row.delta, 0n)
                .toString();
            return [{ balance: sum('posted'), pending: sum('pending') }];
        }
        throw new Error(`unexpected query: ${ sql }`);
    };

    return {
        db: {
            query,
            transaction: async <T>(work: (tx: EntityManager) => Promise<T>): Promise<T> =>
                await work({ query } as unknown as EntityManager)
        } as unknown as DataSource,
        ledger,
        setClock: (seconds: number) => { clock = seconds; },
        seedRow(accountKey: string, userId: string, kind: string, delta: bigint)
        {
            ledger.push({
                pairId: `seed-${ ledger.length }`, accountKey, userId, kind,
                reference: 'seed', status: 'posted', delta,
                key: `seed-row:${ ledger.length }`, createdAt: clock
            });
        }
    };
};

const transfer = (over: Partial<IncomingTransfer> = {}): IncomingTransfer => ({
    hash: 'hash-1',
    utime: NOW - 120,
    source: STRANGER,
    destination: HOUSE,
    valueNano: 500_000_000n,
    comment: '',
    bounced: false,
    success: true,
    ...over
});

const setup = (houseWallet = HOUSE) =>
{
    const fake = fakeDb();
    let transfers: IncomingTransfer[] = [];
    let now = NOW;
    const gram = createGramService(fake.db, {
        origin: 'https://example.com',
        network: 'testnet',
        houseWallet,
        apiUrl: '',
        minDepositNano: 10_000_000n,
        confirmSeconds: 30
    }, () => Promise.reject(new Error('not wallet-tg')), () => Promise.resolve(transfers), () => now);
    return {
        ...fake,
        gram,
        setTransfers: (next: IncomingTransfer[]) => { transfers = next; },
        setNow: (seconds: number) => { now = seconds; fake.setClock(seconds); }
    };
};

describe('gram deposits', () =>
{
    it('gives each account a stable memo and the house address', async () =>
    {
        const { gram } = setup();
        const first = await gram.depositInfo('user-1');
        const again = await gram.depositInfo('user-1');
        const other = await gram.depositInfo('user-2');
        expect(first.available).toBe(true);
        expect(first.memo).toMatch(/^baziche-[A-Z0-9]{12}$/);
        expect(again.memo).toBe(first.memo);
        expect(other.memo).not.toBe(first.memo);
        expect(first.houseWallet).toMatch(/^[A-Za-z0-9_-]{48}$/);
        expect(first.minDepositNano).toBe('10000000');
    });

    it('is unavailable, with no address or memo, while no house wallet is set', async () =>
    {
        const { gram } = setup('');
        expect(await gram.depositInfo('user-1')).toEqual({
            network: 'testnet', available: false, minDepositNano: '10000000'
        });
        expect(await gram.sweepDeposits()).toEqual({
            available: false, scanned: 0, credited: 0, posted: 0, ignored: 0
        });
    });

    it('credits a memo deposit once, however often the scan runs', async () =>
    {
        const { gram, ledger, setTransfers } = setup();
        const { memo } = await gram.depositInfo('user-1');
        setTransfers([transfer({ comment: memo })]);

        expect(await gram.sweepDeposits()).toMatchObject({ credited: 1, posted: 1 });
        expect(await gram.sweepDeposits()).toMatchObject({ credited: 0, posted: 0 });
        expect(ledger).toHaveLength(2);
        expect(ledger.reduce((total, row) => total + row.delta, 0n)).toBe(0n);
        expect((await gram.state('user-1')).balanceNano).toBe('500000000');
    });

    it('credits a memo-less deposit from the linked wallet', async () =>
    {
        const { gram, setTransfers } = setup();
        setTransfers([transfer({ source: LINKED })]);
        expect(await gram.sweepDeposits()).toMatchObject({ credited: 1, posted: 1 });
        expect((await gram.state('user-1')).balanceNano).toBe('500000000');
    });

    it('ignores a wrong memo, dust, bounces, failures and strangers', async () =>
    {
        const { gram, ledger, setTransfers } = setup();
        await gram.depositInfo('user-1');
        setTransfers([
            transfer({ hash: 'a', source: LINKED, comment: 'baziche-WRONGWRONG1' }),
            transfer({ hash: 'b', source: LINKED, valueNano: 1_000_000n }),
            transfer({ hash: 'c', source: LINKED, bounced: true }),
            transfer({ hash: 'd', source: LINKED, success: false }),
            transfer({ hash: 'e', source: STRANGER }),
            transfer({ hash: 'f', source: LINKED, destination: STRANGER })
        ]);
        expect(await gram.sweepDeposits()).toMatchObject({ credited: 0, ignored: 6 });
        expect(ledger).toHaveLength(0);
    });

    it('holds a fresh deposit pending, then posts it when it is old enough', async () =>
    {
        const { gram, setTransfers, setNow } = setup();
        const { memo } = await gram.depositInfo('user-1');
        setTransfers([transfer({ comment: memo, utime: NOW - 5 })]);

        expect(await gram.sweepDeposits()).toMatchObject({ credited: 1, posted: 0 });
        const held = await gram.state('user-1');
        expect(held.balanceNano).toBe('0');
        expect(held.pendingNano).toBe('500000000');

        setNow(NOW + 60);
        expect(await gram.sweepDeposits()).toMatchObject({ credited: 0, posted: 1 });
        const posted = await gram.state('user-1');
        expect(posted.balanceNano).toBe('500000000');
        expect(posted.pendingNano).toBe('0');
    });

    it('converts a finished bonus cycle when the qualifying deposit posts', async () =>
    {
        const me = '00000000-0000-4000-8000-000000000001';
        const { gram, ledger, seedRow, setTransfers } = setup();
        const { memo } = await gram.depositInfo(me);
        seedRow(`bonus:${ me }`, me, 'bonus', 2_000_000_000n);
        seedRow(`bonus:${ me }`, me, 'bet', -6_000_000_000n);
        seedRow(`bonus:${ me }`, me, 'payout', 6_000_000_000n);
        setTransfers([transfer({ comment: memo, valueNano: 1_000_000_000n })]);

        expect(await gram.sweepDeposits()).toMatchObject({ credited: 1, posted: 1 });
        const sum = (account: string) => ledger
            .filter((row) => row.accountKey === account && row.status === 'posted')
            .reduce((total, row) => total + row.delta, 0n);
        expect(sum(`bonus:${ me }`)).toBe(0n);
        // The 1 GRAM deposit plus the 2 GRAM converted bonus.
        expect(sum(`user:${ me }`)).toBe(3_000_000_000n);
        expect((await gram.state(me)).balanceNano).toBe('3000000000');
    });

    it('checkDeposits scans and answers with the refreshed state', async () =>
    {
        const { gram, setTransfers } = setup();
        setTransfers([transfer({ source: LINKED })]);
        expect((await gram.checkDeposits('user-1')).balanceNano).toBe('500000000');
    });
});

describe('tonapi transaction parsing', () =>
{
    it('reads value, comment and raw addresses from an in_msg', () =>
    {
        const parsed = parseTonApiTransaction({
            hash: 'abc',
            utime: NOW,
            success: true,
            in_msg: {
                source: { address: LINKED },
                destination: { address: HOUSE },
                value: 500_000_000,
                decoded_op_name: 'text_comment',
                decoded_body: { text: ' baziche-ABCDEFGHJKMN ' }
            }
        });
        expect(parsed).toMatchObject({
            hash: 'abc', source: LINKED, destination: HOUSE,
            valueNano: 500_000_000n, comment: 'baziche-ABCDEFGHJKMN', bounced: false
        });
    });

    it('drops malformed transactions instead of guessing', () =>
    {
        expect(parseTonApiTransaction({ hash: 'x', utime: NOW })).toBeNull();
        expect(parseTonApiTransaction({
            hash: 'x', utime: NOW,
            in_msg: { source: { address: 'nope' }, destination: { address: HOUSE }, value: 1 }
        })).toBeNull();
        expect(parseTonApiTransaction({
            hash: 'x', utime: NOW,
            in_msg: { source: { address: LINKED }, destination: { address: HOUSE }, value: '1.5' }
        })).toBeNull();
    });

    it('reads a house balance exactly, and refuses one a JSON number already rounded', () =>
    {
        expect(parseTonApiBalance({ balance: 399_000_000 })).toBe(399_000_000n);
        expect(parseTonApiBalance({ balance: '123456789012345678' })).toBe(123456789012345678n);
        expect(parseTonApiBalance({ balance: 2 ** 60 })).toBeNull();
        expect(parseTonApiBalance({ balance: -1 })).toBeNull();
        expect(parseTonApiBalance({})).toBeNull();
        expect(parseTonApiBalance(null)).toBeNull();
    });
});
