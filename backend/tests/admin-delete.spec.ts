import { describe, expect, it } from 'vitest';

import type { DataSource, EntityManager } from 'typeorm';

import { createPeopleService } from '../src/domains/admin/people.ts';

const OWNER = '00000000-0000-4000-8000-000000000009';
const PLAYER = '00000000-0000-4000-8000-000000000001';

interface Held
{
    real_balance: string;
    pending: boolean;
    open_bet: boolean;
    live_escrow: boolean;
    telegram_owner: boolean;
}

const CLEAR: Held = { real_balance: '0', pending: false, open_bet: false, live_escrow: false, telegram_owner: false };

/** The smallest database the people service can tell from Postgres, by statement shape. */
const fakeDb = (held: Held, bonus = '0') =>
{
    const actions: Record<string, unknown>[] = [];
    const statements: string[] = [];
    let deleted = false;

    const chain = () =>
    {
        const self: Record<string, unknown> = {};
        for (const name of ['select', 'addSelect', 'setParameter', 'where', 'setLock'])
        {
            self[name] = () => self;
        }
        self.getOne = async () => ({ id: PLAYER });
        self.getRawOne = async () => ({
            id: PLAYER,
            handle: 'player',
            display_name: 'Player',
            hue: 1,
            avatar: null,
            created_at: new Date(),
            is_minor: false,
            is_suspended: false,
            address: null,
            staff_role: null,
            owner: false,
            ranked: false,
            reports: 0,
            bio: '',
            last_seen_at: null,
            allow_stranger_messages: true,
            show_online: true
        });
        return self;
    };

    const query = async (sql: string): Promise<unknown> =>
    {
        statements.push(sql);
        if (sql.includes('as telegram_owner'))
        {
            return [held];
        }
        if (sql.includes('from sessions'))
        {
            return [{ id: 'session-1' }];
        }
        if (sql.includes('group by network'))
        {
            return bonus === '0' ? [] : [{ network: 'testnet', bonus }];
        }
        return [];
    };

    const tx = {
        query,
        getRepository: (entity: { name: string }) => entity.name === 'StaffAction'
            ? { insert: async (row: Record<string, unknown>) => { actions.push(row); } }
            : {
                createQueryBuilder: chain,
                delete: async () =>
                {
                    deleted = true;
                    return { affected: 1 };
                }
            }
    } as unknown as EntityManager;

    const db = {
        manager: tx,
        query,
        transaction: async <T>(work: (manager: EntityManager) => Promise<T>): Promise<T> => work(tx)
    } as unknown as DataSource;

    return {
        db,
        actions,
        statements,
        get deleted() { return deleted; }
    };
};

const serviceOf = (fake: ReturnType<typeof fakeDb>) =>
    createPeopleService(fake.db, () => [], () => [], 'https://example.com', '12345');

const actor = { id: OWNER, handle: 'owner', role: 'owner' as const };

describe('admin account deletion', () =>
{
    it('deletes a clear account, extinguishes its bonus, and logs who and why', async () =>
    {
        const fake = fakeDb(CLEAR, '2000000000');
        const gone = await serviceOf(fake).remove(actor, 'player', 'asked to be removed');

        expect(gone).toEqual({ id: PLAYER, handle: 'player', sessions: ['session-1'] });
        expect(fake.deleted).toBe(true);
        expect(fake.actions).toHaveLength(1);
        expect(fake.actions[0]).toMatchObject({ kind: 'delete', personHandle: 'player', reason: 'asked to be removed' });
        // The bonus extinguish pair and the settled-escrow-seat cleanup ran.
        expect(fake.statements.some((sql) => sql.includes("'account-deleted'"))).toBe(true);
        expect(fake.statements.some((sql) => sql.includes('delete from escrow_seats'))).toBe(true);
    });

    it.each([
        [{ ...CLEAR, real_balance: '390000000' }, 'staff-delete-balance'],
        [{ ...CLEAR, pending: true }, 'staff-delete-pending'],
        [{ ...CLEAR, open_bet: true }, 'staff-delete-bet'],
        [{ ...CLEAR, live_escrow: true }, 'staff-delete-escrow'],
        [{ ...CLEAR, telegram_owner: true }, 'staff-owner']
    ])('refuses with %s held, deleting nothing', async (held, code) =>
    {
        const fake = fakeDb(held as Held);
        await expect(serviceOf(fake).remove(actor, 'player', 'cleanup'))
            .rejects.toMatchObject({ code });
        expect(fake.deleted).toBe(false);
        expect(fake.actions).toHaveLength(0);
    });

    it('refuses the actor deleting their own account', async () =>
    {
        const fake = fakeDb(CLEAR);
        await expect(serviceOf(fake).remove({ id: PLAYER, handle: 'player', role: 'owner' }, 'player', 'cleanup'))
            .rejects.toMatchObject({ code: 'staff-self' });
        expect(fake.deleted).toBe(false);
    });
});
