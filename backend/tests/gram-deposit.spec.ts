import { describe, expect, it } from 'vitest';

import type { DataSource } from 'typeorm';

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
        if (sql.includes('insert into gram_ledger'))
        {
            if (ledger.some((row) => row.key === String(params[5])))
            {
                return [];
            }
            ledger.push(
                {
                    pairId: String(params[0]), accountKey: String(params[2]),
                    userId: String(params[3]), status: 'pending',
                    delta: BigInt(String(params[4])), key: String(params[5]), createdAt: clock
                },
                {
                    pairId: String(params[0]), accountKey: 'house', userId: null,
                    status: 'pending', delta: BigInt(String(params[7])),
                    key: String(params[8]), createdAt: clock
                }
            );
            return [{ id: 'row-1' }, { id: 'row-2' }];
        }
        if (sql.includes('update gram_ledger') && sql.includes('created_at <'))
        {
            const done: { pair_id: string }[] = [];
            for (const row of ledger)
            {
                if (row.status === 'pending' && clock - row.createdAt > Number(params[1]))
                {
                    row.status = 'posted';
                    done.push({ pair_id: row.pairId });
                }
            }
            return done;
        }
        if (sql.includes('update gram_ledger'))
        {
            const pair = ledger.find((row) => row.key === String(params[0]))?.pairId;
            const done: { pair_id: string }[] = [];
            for (const row of ledger)
            {
                if (row.pairId === pair && row.status === 'pending')
                {
                    row.status = 'posted';
                    done.push({ pair_id: row.pairId });
                }
            }
            return done;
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
        db: { query } as unknown as DataSource,
        ledger,
        setClock: (seconds: number) => { clock = seconds; }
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
