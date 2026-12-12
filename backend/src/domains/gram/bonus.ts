import type { DataSource } from 'typeorm';

import { rowsOf } from '../../lib/rows.ts';
import { record, staffRefusal, type Actor } from '../admin/staff.ts';
import { tableRefusal } from '../table/service.ts';
import { insertLedgerPairs } from './betting.ts';
import {
    BONUS_HOUSE_ACCOUNT,
    bonusAccount,
    HOUSE_ACCOUNT,
    MAX_GRANT_NANO,
    nanoOf,
    userAccount
} from './policy.ts';
import type { TonNetwork } from './ton-proof.ts';

/**
 * An admin giving a player free Gram to play with.
 *
 * Two kinds, and the difference is the whole point of the label in the panel:
 *
 *  - `bonus` (the default): virtual Gram into the player's bonus balance,
 *    playable at Gram tables and never withdrawable itself - the same money
 *    as the welcome bonus, against `house:bonus`. It costs the house wallet
 *    nothing on chain; what it can win from real stakes is real, by the
 *    settlement split in `policy.ts`.
 *  - `real`: withdrawable balance against the house float, a claim on Gram
 *    the house wallet actually holds. The owner's surplus drops by the
 *    amount, exactly as if the player had deposited it.
 *
 * Idempotent by the client's request id: the ledger key is
 * `admin-grant:<requestId>`, a retry answers the grant already made, and a
 * request id reused for a different person, amount or kind is refused
 * rather than silently answering the first grant. Every grant is also a
 * staff-log entry (`gram-grant`) with the admin, the player, the amount and
 * the reason, written in the same transaction as the money.
 */

export interface GramGrantInput
{
    handle: string;
    amountNano: string;
    kind: 'bonus' | 'real';
    requestId: string;
    reason: string;
}

export interface GramGrantView
{
    handle: string;
    amountNano: string;
    kind: 'bonus' | 'real';
    /** The player's balances after the grant, nanoGram. */
    balanceNano: string;
    bonusNano: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createGramGrants(
    db: DataSource,
    config: {
        network: TonNetwork;
        note?: (event: string, fields: Record<string, unknown>, level?: 'info' | 'warn') => void;
    }
)
{
    return {
        async grant(actor: Actor, input: GramGrantInput): Promise<GramGrantView>
        {
            const amount = nanoOf(input.amountNano);
            if (amount === null || amount > MAX_GRANT_NANO || !UUID.test(input.requestId))
            {
                throw tableRefusal('gram-amount', 'That is not a Gram amount a grant can be.');
            }
            const key = `admin-grant:${ input.requestId }`;

            return await db.transaction(async (tx): Promise<GramGrantView> =>
            {
                // One lock per request id, so two retries racing each other
                // serialise and the second answers the first's grant.
                await tx.query(`select pg_advisory_xact_lock(hashtext('gram-grant'), hashtext($1))`, [input.requestId]);

                const target = rowsOf<{ id: string; handle: string }>(await tx.query(
                    `select id, handle::text as handle from users where handle = $1`,
                    [input.handle]
                ))[0];
                if (target === undefined)
                {
                    throw staffRefusal('staff-nobody', 'No one by that name.');
                }

                const account = input.kind === 'bonus' ? bonusAccount(target.id) : userAccount(target.id);
                // The recipient side of the pair carries the `:to` key; the
                // bare key is the house side, negative and somebody else's.
                const existing = rowsOf<{ account_key: string; delta_nano: string; kind: string }>(await tx.query(
                    `select account_key, delta_nano::text as delta_nano, kind from gram_ledger
                      where network = $1 and idempotency_key = $2`,
                    [config.network, `${ key }:to`]
                ))[0];
                if (existing !== undefined)
                {
                    const sameKind = input.kind === 'bonus' ? existing.kind === 'bonus' : existing.kind === 'adjustment';
                    if (existing.account_key !== account || BigInt(existing.delta_nano) !== amount || !sameKind)
                    {
                        throw tableRefusal('gram-request', 'That grant request id is already used for a different grant.');
                    }
                }
                else
                {
                    await insertLedgerPairs(tx, config.network, [{
                        from: input.kind === 'bonus' ? BONUS_HOUSE_ACCOUNT : HOUSE_ACCOUNT,
                        fromUserId: null,
                        to: account,
                        toUserId: target.id,
                        kind: input.kind === 'bonus' ? 'bonus' : 'adjustment',
                        amountNano: amount,
                        key,
                        reference: `admin-grant:${ actor.id }`
                    }]);
                    await record(tx, actor, {
                        kind: 'gram-grant',
                        person: { id: target.id, handle: target.handle },
                        reason: input.reason,
                        details: {
                            amountNano: amount.toString(),
                            grantKind: input.kind,
                            network: config.network,
                            requestId: input.requestId
                        }
                    });
                    config.note?.('gram admin grant', {
                        network: config.network, kind: input.kind, amountNano: amount.toString()
                    });
                }

                const balances = rowsOf<{ balance: string; bonus: string }>(await tx.query(
                    `select
                        coalesce(sum(delta_nano) filter (where account_key = $2 and status = 'posted'), 0)::text as balance,
                        coalesce(sum(delta_nano) filter (where account_key = $3 and status = 'posted'), 0)::text as bonus
                       from gram_ledger
                      where network = $1 and account_key in ($2, $3) and status = 'posted'`,
                    [config.network, userAccount(target.id), bonusAccount(target.id)]
                ))[0];
                return {
                    handle: target.handle,
                    amountNano: amount.toString(),
                    kind: input.kind,
                    balanceNano: balances?.balance ?? '0',
                    bonusNano: balances?.bonus ?? '0'
                };
            });
        }
    };
}

export type GramGrants = ReturnType<typeof createGramGrants>;
