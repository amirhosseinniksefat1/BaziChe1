import type { DataSource, EntityManager } from 'typeorm';

import { rowsOf } from '../../lib/rows.ts';
import { record, staffRefusal, type Actor } from '../admin/staff.ts';
import { tableRefusal } from '../table/service.ts';
import { insertLedgerPairs } from './ledger.ts';
import {
    BONUS_HOUSE_ACCOUNT,
    bonusAccount,
    DEFAULT_DEPOSIT_GATE_NANO,
    DEFAULT_WAGER_MULTIPLIER_BPS,
    HOUSE_ACCOUNT,
    MAX_GRANT_NANO,
    nanoOf,
    userAccount,
    type BonusGates
} from './policy.ts';
import type { TonNetwork } from './ton-proof.ts';

/**
 * An admin giving a player free Gram to play with.
 *
 * Two kinds, and the difference is the whole point of the label in the panel:
 *
 *  - `bonus` (the default): virtual Gram into the player's bonus balance,
 *    playable at Gram tables - the same money as the welcome bonus, against
 *    `house:bonus`. It costs the house wallet nothing on chain until it
 *    converts (below); what it wins from real stakes is real, by the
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

/**
 * A player's bonus cycle, read off the ledger.
 *
 * A cycle runs from one conversion to the next. The conversion's
 * `house:bonus` row carries the cycle's closing totals in its reference
 * (`bonus-convert:<grantedTotal>:<wageredTotal>`, lifetime nanoGram at that
 * moment), so the current cycle is the lifetime totals minus the largest
 * such baseline - exact, with no dependence on row timestamps, which a
 * transaction that started earlier but committed later would defeat.
 * Granted is every posted bonus credit in the cycle (welcome and admin
 * alike); wagered is bonus-funded stake debits minus bonus refunds, so a
 * drawn game cannot farm the requirement risk-free.
 */
export interface BonusProgress
{
    /** Bonus granted in the current cycle, nanoGram. */
    grantedNano: bigint;
    /** Bonus-funded stakes wagered in the current cycle, refunds excluded. */
    wageredNano: bigint;
    /** Wagering total the cycle requires; 0 when no cycle is running. */
    requiredNano: bigint;
    /** Wagering still to go; 0 when the requirement is met. */
    remainingNano: bigint;
    /** The virtual bonus balance right now. */
    bonusNano: bigint;
    /** Posted real deposits, lifetime. */
    depositedNano: bigint;
    /** True while the deposit gate holds: bonus held, qualifying deposit not yet made. */
    depositRequired: boolean;
    /** True while bonus stakes sit in a game still being played. */
    openBonusBet: boolean;
    /** Conversions already made on this network; the next cycle's number. */
    conversions: number;
    /** Lifetime totals, for the next conversion's baseline. */
    grantedTotalNano: bigint;
    wageredTotalNano: bigint;
}

export async function bonusProgress(
    runner: DataSource | EntityManager,
    network: TonNetwork,
    userId: string,
    gates: BonusGates = {}
): Promise<BonusProgress>
{
    const depositGateNano = gates.depositGateNano ?? DEFAULT_DEPOSIT_GATE_NANO;
    const wagerMultiplierBps = gates.wagerMultiplierBps ?? DEFAULT_WAGER_MULTIPLIER_BPS;
    // Sequential, not Promise.all: inside a transaction both queries share
    // one connection, and concurrent queries on it are not a thing to rely on.
    const totals = await runner.query(
        `select
            coalesce(sum(delta_nano) filter (where account_key = $3 and kind = 'bonus' and delta_nano > 0), 0)::text as granted_total,
            coalesce(-sum(delta_nano) filter (where account_key = $3 and kind = 'bet' and delta_nano < 0), 0)::text as staked_total,
            coalesce(sum(delta_nano) filter (where account_key = $3 and kind = 'refund' and delta_nano > 0), 0)::text as refunded_total,
            coalesce(sum(delta_nano) filter (where account_key = $3), 0)::text as bonus_balance,
            coalesce(sum(delta_nano) filter (where account_key = $2 and kind = 'deposit' and delta_nano > 0), 0)::text as deposited_total,
            exists (select 1 from gram_ledger open_bet
                     where open_bet.network = $1 and open_bet.account_key = $3
                       and open_bet.kind = 'bet' and open_bet.status = 'posted' and open_bet.delta_nano < 0
                       and (open_bet.reference in (select id::text from gram_bets
                                                   where state = 'open' and network = $1)
                            or open_bet.reference in (select id::text from casino_rounds
                                                       where status in ('playing', 'running')
                                                         and network = $1))) as open_bonus_bet
           from gram_ledger
          where network = $1 and account_key in ($2, $3) and status = 'posted'`,
        [network, userAccount(userId), bonusAccount(userId)]
    );
    const baselines = await runner.query(
        `select reference from gram_ledger
          where network = $1 and account_key = $2 and user_id = $3::uuid
            and kind = 'adjustment' and status = 'posted'
            and reference like 'bonus-convert:%'`,
        [network, BONUS_HOUSE_ACCOUNT, userId]
    );
    const held = rowsOf<{
        granted_total: string; staked_total: string; refunded_total: string;
        bonus_balance: string; deposited_total: string; open_bonus_bet: boolean;
    }>(totals)[0];
    const grantedTotal = BigInt(held?.granted_total ?? '0');
    const wageredTotalRaw = BigInt(held?.staked_total ?? '0') - BigInt(held?.refunded_total ?? '0');
    const wageredTotal = wageredTotalRaw > 0n ? wageredTotalRaw : 0n;

    let baselineGranted = 0n;
    let baselineWagered = 0n;
    let conversions = 0;
    for (const row of rowsOf<{ reference: string }>(baselines))
    {
        const parts = row.reference.split(':');
        if (parts.length === 3 && /^[0-9]+$/.test(parts[1]) && /^[0-9]+$/.test(parts[2]))
        {
            conversions += 1;
            if (BigInt(parts[1]) > baselineGranted)
            {
                baselineGranted = BigInt(parts[1]);
            }
            if (BigInt(parts[2]) > baselineWagered)
            {
                baselineWagered = BigInt(parts[2]);
            }
        }
    }

    const granted = grantedTotal > baselineGranted ? grantedTotal - baselineGranted : 0n;
    const wageredRaw = wageredTotal - baselineWagered;
    const wagered = wageredRaw > 0n ? wageredRaw : 0n;
    const required = wagerMultiplierBps <= 0 || granted === 0n
        ? 0n
        : (granted * BigInt(wagerMultiplierBps) + 9_999n) / 10_000n;
    const deposited = BigInt(held?.deposited_total ?? '0');
    return {
        grantedNano: granted,
        wageredNano: wagered,
        requiredNano: required,
        remainingNano: required > wagered ? required - wagered : 0n,
        bonusNano: BigInt(held?.bonus_balance ?? '0'),
        depositedNano: deposited,
        depositRequired: depositGateNano > 0n && grantedTotal > 0n && deposited < depositGateNano,
        openBonusBet: held?.open_bonus_bet === true,
        conversions,
        grantedTotalNano: grantedTotal,
        wageredTotalNano: wageredTotal
    };
}

/**
 * Converts the remaining bonus balance into withdrawable real balance when
 * both gates are met, inside the caller's transaction. Answers the amount
 * converted, 0 when a gate still holds, a bonus stake is still in a live
 * game (its refund would un-wager the requirement after the money turned
 * real), or there is no bonus left to convert.
 *
 * Two pairs, so the books stay honest: the virtual money extinguishes
 * (`bonus:<user> -> house:bonus`, carrying the cycle baseline in its
 * reference) and a real claim is booked against the house float
 * (`house -> user:<user>`). The ledger sums to zero, `house:bonus` stops
 * owing the converted amount, and the owner's surplus drops by it - from
 * here the house wallet owes this Gram like any deposit.
 *
 * Idempotent under the account lock: a second run finds a zero bonus
 * balance (or a fresh cycle whose wagering is unmet) and moves nothing.
 * The idempotency key names the cycle and its closing totals, so a replay
 * of the same conversion meets the unique index instead of paying twice.
 */
export async function convertBonusIn(
    tx: EntityManager,
    network: TonNetwork,
    userId: string,
    gates: BonusGates = {},
    note?: (event: string, fields: Record<string, unknown>, level?: 'info' | 'warn') => void
): Promise<bigint>
{
    await tx.query(`select pg_advisory_xact_lock(hashtext('gram-account'), hashtext($1))`, [userId]);
    const progress = await bonusProgress(tx, network, userId, gates);
    if (progress.bonusNano <= 0n || progress.remainingNano > 0n
        || progress.depositRequired || progress.openBonusBet)
    {
        return 0n;
    }
    const amount = progress.bonusNano;
    const key = `bonus-convert:${ network }:${ userId }:${ progress.conversions + 1 }`
        + `:${ progress.grantedTotalNano }:${ progress.wageredTotalNano }`;
    await insertLedgerPairs(tx, network, [
        {
            from: bonusAccount(userId),
            fromUserId: userId,
            to: BONUS_HOUSE_ACCOUNT,
            toUserId: userId,
            kind: 'adjustment',
            amountNano: amount,
            key: `${ key }:extinguish`,
            reference: `bonus-convert:${ progress.grantedTotalNano }:${ progress.wageredTotalNano }`
        },
        {
            from: HOUSE_ACCOUNT,
            fromUserId: null,
            to: userAccount(userId),
            toUserId: userId,
            kind: 'adjustment',
            amountNano: amount,
            key: `${ key }:credit`,
            reference: 'bonus-convert'
        }
    ]);
    note?.('gram bonus converted', { network, amountNano: amount.toString() });
    return amount;
}

/** `convertBonusIn` in its own transaction, for reads and sweeps. */
export async function maybeConvertBonus(
    db: DataSource,
    network: TonNetwork,
    userId: string,
    gates: BonusGates = {},
    note?: (event: string, fields: Record<string, unknown>, level?: 'info' | 'warn') => void
): Promise<bigint>
{
    return await db.transaction(async (tx) => await convertBonusIn(tx, network, userId, gates, note));
}

export function createGramGrants(
    db: DataSource,
    config: {
        network: TonNetwork;
        /** The bonus gates, so a grant can convert a finished cycle before starting the next. */
        gates?: BonusGates;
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
                    // A finished cycle converts before the new grant lands,
                    // so the grant starts a fresh wagering cycle instead of
                    // being swept into the old one's conversion. A retry of
                    // an existing grant skips this: it gives nothing new,
                    // and the player's next state read converts if due.
                    await convertBonusIn(tx, config.network, target.id, config.gates, config.note);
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
