import { randomUUID } from 'node:crypto';

import type { EntityManager } from 'typeorm';

import type { TonNetwork } from './ton-proof.ts';

/**
 * Writing ledger pairs: the one way money moves in `gram_ledger`.
 * Every movement is a pair of posted rows sharing a `pair_id`, deltas
 * summing to zero - see the entity header for the model.
 */

export interface LedgerPair
{
    from: string;
    fromUserId: string | null;
    to: string;
    toUserId: string | null;
    kind: 'bet' | 'payout' | 'refund' | 'fee' | 'withdrawal' | 'bonus' | 'adjustment';
    amountNano: bigint;
    key: string;
    reference: string;
}

/**
 * Ledger pairs, posted, in the caller's transaction. Zero amounts are skipped:
 * the ledger refuses a zero delta, and a zero movement is not a movement.
 * Idempotency keys are the caller's to make unique per movement; a replay
 * meets the unique index and rolls its transaction back rather than paying
 * twice, which is the conservative direction.
 */
export async function insertLedgerPairs(tx: EntityManager, network: TonNetwork, pairs: readonly LedgerPair[]): Promise<void>
{
    const moving = pairs.filter((pair) => pair.amountNano > 0n);
    if (moving.length === 0)
    {
        return;
    }
    const values: string[] = [];
    const params: unknown[] = [];
    for (const pair of moving)
    {
        const pairId = randomUUID();
        for (const side of [
            { account: pair.from, userId: pair.fromUserId, delta: -pair.amountNano, key: pair.key },
            { account: pair.to, userId: pair.toUserId, delta: pair.amountNano, key: `${ pair.key }:to` }
        ])
        {
            const at = params.length;
            values.push(`($${ at + 1 }, $${ at + 2 }, $${ at + 3 }, $${ at + 4 }, $${ at + 5 }, 'posted', $${ at + 6 }, $${ at + 7 }, $${ at + 8 }, now())`);
            params.push(pairId, network, side.account, side.userId, pair.kind, side.delta.toString(), side.key, pair.reference);
        }
    }
    await tx.query(
        `insert into gram_ledger
            (pair_id, network, account_key, user_id, kind, status, delta_nano, idempotency_key, reference, posted_at)
         values ${ values.join(', ') }`,
        params
    );
}
