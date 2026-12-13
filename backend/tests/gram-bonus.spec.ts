import { describe, expect, it } from 'vitest';

import type { DataSource, EntityManager } from 'typeorm';

import { may } from '../src/domains/admin/roles.ts';
import { createGramGrants } from '../src/domains/gram/bonus.ts';
import { createGramService } from '../src/domains/gram/service.ts';

const ME = '00000000-0000-4000-8000-000000000001';
const ADMIN = '00000000-0000-4000-8000-000000000009';
const REQUEST = '44444444-4444-4444-8444-444444444444';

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

/** The smallest database the bonus services can tell from Postgres, by statement shape. */
const fakeDb = () =>
{
    const users = new Map<string, { handle: string; minor: boolean; suspended: boolean }>();
    let ledger: LedgerRow[] = [];
    const actions: Record<string, unknown>[] = [];

    const sum = (accountKey: string, status = 'posted') => ledger
        .filter((row) => row.accountKey === accountKey && row.status === status)
        .reduce((total, row) => total + row.delta, 0n);

    const query = async (sql: string, params: unknown[] = []): Promise<unknown> =>
    {
        if (sql.includes('pg_advisory_xact_lock'))
        {
            return [];
        }
        if (sql.includes('insert into gram_ledger') && sql.includes('union all'))
        {
            // The welcome grant: both rows, only for an adult unsuspended
            // account, and only while its idempotency key is unused.
            const user = users.get(String(params[3]));
            if (user === undefined || user.minor || user.suspended
                || ledger.some((row) => row.key === String(params[5])))
            {
                return [];
            }
            ledger.push(
                {
                    accountKey: String(params[2]), userId: String(params[3]), kind: 'bonus',
                    status: 'posted', delta: BigInt(String(params[4])),
                    key: String(params[5]), reference: 'welcome-bonus'
                },
                {
                    accountKey: String(params[6]), userId: null, kind: 'bonus',
                    status: 'posted', delta: BigInt(String(params[7])),
                    key: String(params[8]), reference: 'welcome-bonus'
                }
            );
            return [{ id: 'welcome' }];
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
        if (sql.includes('from users where handle'))
        {
            const held = [...users.entries()].find(([, user]) => user.handle === String(params[0]));
            return held === undefined ? [] : [{ id: held[0], handle: held[1].handle }];
        }
        if (sql.includes('idempotency_key = $2'))
        {
            const held = ledger.find((row) => row.key === String(params[1]));
            return held === undefined
                ? []
                : [{ account_key: held.accountKey, delta_nano: held.delta.toString(), kind: held.kind }];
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
                bonus_balance: sum(String(params[2])).toString(),
                deposited_total: total(String(params[1]), 'deposit', 1n),
                open_bonus_bet: false
            }];
        }
        if (sql.includes('from gram_wallets'))
        {
            return [];
        }
        if (sql.includes('from gram_ledger'))
        {
            return [{
                balance: sum(String(params[1])).toString(),
                bonus: sum(String(params[2])).toString(),
                pending: sum(String(params[1]), 'pending').toString()
            }];
        }
        throw new Error(`unexpected query: ${ sql }`);
    };

    const tx = {
        query,
        getRepository: () => ({
            insert: async (row: Record<string, unknown>) =>
            {
                actions.push(row);
            }
        })
    } as unknown as EntityManager;

    const db = {
        query,
        transaction: async <T>(work: (manager: EntityManager) => Promise<T>): Promise<T> =>
        {
            const snapshot = structuredClone({ ledger });
            const actionsBefore = actions.length;
            try
            {
                return await work(tx);
            }
            catch (error)
            {
                ledger = snapshot.ledger;
                actions.length = actionsBefore;
                throw error;
            }
        }
    } as unknown as DataSource;

    return {
        db,
        users,
        actions,
        get ledger() { return ledger; },
        sum,
        seed(over: Partial<{ handle: string; minor: boolean; suspended: boolean }> = {})
        {
            users.set(ME, { handle: 'player', minor: false, suspended: false, ...over });
        },
        seedRow(accountKey: string, kind: string, delta: bigint, reference = 'seed')
        {
            ledger.push({
                accountKey, userId: accountKey.includes(':') ? accountKey.split(':')[1] : null,
                kind, status: 'posted', delta, key: `seed-row:${ ledger.length }`, reference
            });
        }
    };
};

const gramOf = (fake: ReturnType<typeof fakeDb>, welcomeBonusNano: bigint) => createGramService(fake.db, {
    origin: 'https://example.com',
    network: 'testnet',
    houseWallet: '',
    apiUrl: '',
    welcomeBonusNano
}, () => Promise.reject(new Error('not wallet-tg')));

describe('gram welcome bonus', () =>
{
    it('grants 2 bonus GRAM on first state read, exactly once', async () =>
    {
        const fake = fakeDb();
        fake.seed();
        const gram = gramOf(fake, 2_000_000_000n);

        const first = await gram.state(ME);
        expect(first.bonusNano).toBe('2000000000');
        expect(first.balanceNano).toBe('0');

        const again = await gram.state(ME);
        expect(again.bonusNano).toBe('2000000000');
        expect(fake.ledger.filter((row) => row.kind === 'bonus')).toHaveLength(2);
        expect(fake.sum('house:bonus')).toBe(-2_000_000_000n);
    });

    it('backfills an existing account with a balance, without touching it', async () =>
    {
        const fake = fakeDb();
        fake.seed();
        fake.ledger.push({
            accountKey: `user:${ ME }`, userId: ME, kind: 'deposit', status: 'posted',
            delta: 390_000_000n, key: 'seed-deposit', reference: 'seed'
        });
        const state = await gramOf(fake, 2_000_000_000n).state(ME);
        expect(state.balanceNano).toBe('390000000');
        expect(state.bonusNano).toBe('2000000000');
    });

    it('serves the balance even when the bonus grant itself fails', async () =>
    {
        // Production, the day the bonus shipped: Postgres refused the
        // grant insert and GET /api/gram 500ed, so the Wallet showed no
        // balance at all. A promo failure must never hide the money.
        const fake = fakeDb();
        fake.seed();
        fake.ledger.push({
            accountKey: `user:${ ME }`, userId: ME, kind: 'deposit', status: 'posted',
            delta: 390_000_000n, key: 'seed-deposit', reference: 'seed'
        });
        const notes: string[] = [];
        const broken = {
            query: async (sql: string, params: unknown[] = []) =>
            {
                if (sql.includes('union all'))
                {
                    throw Object.assign(new Error('inconsistent types deduced for parameter $4'), { code: '42P08' });
                }
                return (fake.db as unknown as { query: (s: string, p: unknown[]) => Promise<unknown> }).query(sql, params);
            }
        } as unknown as DataSource;
        const gram = createGramService(broken, {
            origin: 'https://example.com',
            network: 'testnet',
            houseWallet: '',
            apiUrl: '',
            welcomeBonusNano: 2_000_000_000n,
            note: (event) => notes.push(event)
        }, () => Promise.reject(new Error('not wallet-tg')));

        const state = await gram.state(ME);
        expect(state.balanceNano).toBe('390000000');
        expect(state.bonusNano).toBe('0');
        expect(notes).toContain('gram welcome bonus failed');
    });

    it('casts the grant parameters Postgres cannot type by itself', async () =>
    {
        // The uncast $4 is what Postgres refused (see above); a fake DB
        // cannot reproduce that, so hold the statement's shape instead.
        const fake = fakeDb();
        fake.seed();
        const seen: string[] = [];
        const spying = {
            query: async (sql: string, params: unknown[] = []) =>
            {
                seen.push(sql);
                return (fake.db as unknown as { query: (s: string, p: unknown[]) => Promise<unknown> }).query(sql, params);
            }
        } as unknown as DataSource;
        const gram = createGramService(spying, {
            origin: 'https://example.com',
            network: 'testnet',
            houseWallet: '',
            apiUrl: '',
            welcomeBonusNano: 2_000_000_000n
        }, () => Promise.reject(new Error('not wallet-tg')));

        await gram.state(ME);
        const grant = seen.find((sql) => sql.includes('union all')) ?? '';
        expect(grant).toContain('$4::uuid');
        expect(grant).toContain('null::uuid');
        expect(grant).toContain('$5::bigint');
        expect(grant).toContain('$8::bigint');
    });

    it('grants nothing to a minor or a suspended account, and nothing while turned off', async () =>
    {
        const minor = fakeDb();
        minor.seed({ minor: true });
        expect((await gramOf(minor, 2_000_000_000n).state(ME)).bonusNano).toBe('0');
        expect(minor.ledger).toHaveLength(0);

        const suspended = fakeDb();
        suspended.seed({ suspended: true });
        expect((await gramOf(suspended, 2_000_000_000n).state(ME)).bonusNano).toBe('0');

        const off = fakeDb();
        off.seed();
        expect((await gramOf(off, 0n).state(ME)).bonusNano).toBe('0');
        expect(off.ledger).toHaveLength(0);
    });
});

describe('gram admin grants', () =>
{
    const actor = { id: ADMIN, handle: 'owner', role: 'admin' as const };

    it('gives bonus Gram by default shape: virtual, audited, idempotent', async () =>
    {
        const fake = fakeDb();
        fake.seed();
        const grants = createGramGrants(fake.db, { network: 'testnet' });

        const given = await grants.grant(actor, {
            handle: 'player', amountNano: '2000000000', kind: 'bonus',
            requestId: REQUEST, reason: 'welcome gift'
        });
        expect(given).toMatchObject({ handle: 'player', kind: 'bonus', bonusNano: '2000000000', balanceNano: '0' });
        expect(fake.sum('house:bonus')).toBe(-2_000_000_000n);
        expect(fake.actions).toHaveLength(1);
        expect(fake.actions[0]).toMatchObject({
            kind: 'gram-grant', staffId: ADMIN, personId: ME, reason: 'welcome gift'
        });
        expect((fake.actions[0].details as Record<string, string>).grantKind).toBe('bonus');

        // The same request again answers the same grant and gives nothing more.
        const again = await grants.grant(actor, {
            handle: 'player', amountNano: '2000000000', kind: 'bonus',
            requestId: REQUEST, reason: 'welcome gift'
        });
        expect(again.bonusNano).toBe('2000000000');
        expect(fake.actions).toHaveLength(1);

        // The same request id for a different grant is refused.
        await expect(grants.grant(actor, {
            handle: 'player', amountNano: '1000000000', kind: 'bonus',
            requestId: REQUEST, reason: 'another'
        })).rejects.toMatchObject({ code: 'gram-request' });
    });

    it('gives real Gram against the house float when asked', async () =>
    {
        const fake = fakeDb();
        fake.seed();
        const grants = createGramGrants(fake.db, { network: 'testnet' });
        const given = await grants.grant(actor, {
            handle: 'player', amountNano: '500000000', kind: 'real',
            requestId: REQUEST, reason: 'compensation'
        });
        expect(given).toMatchObject({ kind: 'real', balanceNano: '500000000', bonusNano: '0' });
        expect(fake.sum('house')).toBe(-500_000_000n);
        expect(fake.ledger.find((row) => row.accountKey === `user:${ ME }`)?.kind).toBe('adjustment');
        expect(fake.ledger.find((row) => row.accountKey === `user:${ ME }`)?.reference)
            .toBe(`admin-grant:${ ADMIN }`);
    });

    it('refuses an unknown player and a nonsensical amount', async () =>
    {
        const fake = fakeDb();
        fake.seed();
        const grants = createGramGrants(fake.db, { network: 'testnet' });
        await expect(grants.grant(actor, {
            handle: 'nobody', amountNano: '100000000', kind: 'bonus',
            requestId: REQUEST, reason: 'gift'
        })).rejects.toMatchObject({ code: 'staff-nobody' });
        await expect(grants.grant(actor, {
            handle: 'player', amountNano: '0', kind: 'bonus',
            requestId: REQUEST, reason: 'gift'
        })).rejects.toMatchObject({ code: 'gram-amount' });
        expect(fake.ledger).toHaveLength(0);
    });

    it('is behind the money ability: moderators and players may not', () =>
    {
        expect(may('admin', 'money')).toBe(true);
        expect(may('owner', 'money')).toBe(true);
        expect(may('moderator', 'money')).toBe(false);
        expect(may(null, 'money')).toBe(false);
    });
});

describe('gram bonus conversion', () =>
{
    const actor = { id: ADMIN, handle: 'owner', role: 'admin' as const };

    /** A finished cycle: 2 bonus granted, 6 wagered, 2 bonus left, 6 real won, 1 deposited. */
    const finished = (fake: ReturnType<typeof fakeDb>) =>
    {
        fake.seed();
        fake.seedRow(`user:${ ME }`, 'deposit', 1_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'bonus', 2_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'bet', -6_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'payout', 6_000_000_000n);
        fake.seedRow(`user:${ ME }`, 'payout', 6_000_000_000n);
    };

    it('converts the remaining bonus once wagering and the deposit gate are met', async () =>
    {
        const fake = fakeDb();
        finished(fake);
        const gram = gramOf(fake, 0n);

        const state = await gram.state(ME);
        // 1 deposited + 6 won + 2 converted bonus, all withdrawable now.
        expect(state.balanceNano).toBe('9000000000');
        expect(state.bonusNano).toBe('0');
        // The virtual money extinguished and a real claim booked: the
        // conversion pairs sum to zero and house:bonus stops owing it.
        expect(fake.sum(`bonus:${ ME }`)).toBe(0n);
        expect(fake.sum('house:bonus')).toBe(2_000_000_000n);
        expect(fake.sum('house')).toBe(-2_000_000_000n);
        const conversion = fake.ledger.filter((row) => row.reference.startsWith('bonus-convert'));
        expect(conversion).toHaveLength(4);
        expect(conversion.reduce((total, row) => total + row.delta, 0n)).toBe(0n);

        // Idempotent: reading again converts nothing more.
        const again = await gram.state(ME);
        expect(again.balanceNano).toBe('9000000000');
        expect(fake.ledger.filter((row) => row.reference.startsWith('bonus-convert'))).toHaveLength(4);
    });

    it('does not convert before the wagering or the deposit gate is met', async () =>
    {
        const shortWager = fakeDb();
        shortWager.seed();
        shortWager.seedRow(`user:${ ME }`, 'deposit', 1_000_000_000n);
        shortWager.seedRow(`bonus:${ ME }`, 'bonus', 2_000_000_000n);
        shortWager.seedRow(`bonus:${ ME }`, 'bet', -5_900_000_000n);
        shortWager.seedRow(`bonus:${ ME }`, 'payout', 5_900_000_000n);
        const wagerState = await gramOf(shortWager, 0n).state(ME);
        expect(wagerState.bonusNano).toBe('2000000000');
        expect(wagerState.balanceNano).toBe('1000000000');

        const shortDeposit = fakeDb();
        shortDeposit.seed();
        shortDeposit.seedRow(`user:${ ME }`, 'deposit', 500_000_000n);
        shortDeposit.seedRow(`bonus:${ ME }`, 'bonus', 2_000_000_000n);
        shortDeposit.seedRow(`bonus:${ ME }`, 'bet', -6_000_000_000n);
        shortDeposit.seedRow(`bonus:${ ME }`, 'payout', 6_000_000_000n);
        const gram = gramOf(shortDeposit, 0n);
        expect((await gram.state(ME)).bonusNano).toBe('2000000000');

        // The deposit that reaches 1 GRAM total lets the next read convert.
        shortDeposit.seedRow(`user:${ ME }`, 'deposit', 500_000_000n);
        const converted = await gram.state(ME);
        expect(converted.bonusNano).toBe('0');
        expect(converted.balanceNano).toBe('3000000000');
    });

    it('starts a fresh wagering cycle for a grant after conversion', async () =>
    {
        const fake = fakeDb();
        finished(fake);
        const gram = gramOf(fake, 0n);
        await gram.state(ME);

        const grants = createGramGrants(fake.db, { network: 'testnet' });
        const given = await grants.grant(actor, {
            handle: 'player', amountNano: '1000000000', kind: 'bonus',
            requestId: REQUEST, reason: 'second gift'
        });
        expect(given.bonusNano).toBe('1000000000');

        // The new bonus does not convert on the old cycle's wagering.
        expect((await gram.state(ME)).bonusNano).toBe('1000000000');

        // Wager the new cycle's 3x and it converts; the deposit gate,
        // already met, stays met.
        fake.seedRow(`bonus:${ ME }`, 'bet', -3_000_000_000n);
        fake.seedRow(`bonus:${ ME }`, 'payout', 3_000_000_000n);
        const state = await gram.state(ME);
        expect(state.bonusNano).toBe('0');
        expect(state.balanceNano).toBe('10000000000');
    });

    it('converts a finished cycle before a grant lands, never sweeping the grant in', async () =>
    {
        const fake = fakeDb();
        finished(fake);
        const grants = createGramGrants(fake.db, { network: 'testnet' });
        const given = await grants.grant(actor, {
            handle: 'player', amountNano: '1000000000', kind: 'bonus',
            requestId: REQUEST, reason: 'another gift'
        });
        // Old 2 converted, new 1 still bonus.
        expect(given.balanceNano).toBe('9000000000');
        expect(given.bonusNano).toBe('1000000000');
    });
});
