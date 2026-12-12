import type { DataSource, EntityManager } from 'typeorm';

import { rowsOf } from '../../lib/rows.ts';
import { tableRefusal } from '../table/service.ts';
import { insertLedgerPairs } from './betting.ts';
import type { GramSender } from './house-wallet.ts';
import { bonusAccount, HOUSE_ACCOUNT, nanoOf, userAccount } from './policy.ts';
import { tonAddressFriendly, type TonNetwork } from './ton-proof.ts';

/**
 * Withdrawals: balance back to the linked wallet, and the history that shows
 * every movement. The money order is documented on the entity; in short, the
 * debit posts immediately, the signed message's hash is stored before
 * broadcast, success needs no further ledger row, and only a definitively
 * unsent or definitively absent message is ever reversed.
 *
 * One send at a time, through an in-process queue: the house wallet has one
 * seqno, and two prepares racing it would sign two messages only one of which
 * the wallet will ever accept. The queue is also what the recovery sweep
 * sends through, so a sweep and a fresh request cannot race either.
 */

export interface GramWithdrawalsConfig
{
    network: TonNetwork;
    /** Smallest withdrawal, nanoGram. */
    minNano: bigint;
    /** The fee taken out of the amount, nanoGram. The wallet receives amount - fee. */
    feeNano: bigint;
    /**
     * The deposit gate: an account that has held bonus Gram may not withdraw
     * until its posted real deposits total this much or more (default 1 GRAM) -
     * bonus winnings wait until the player has charged the account once.
     * Zero turns the gate off.
     */
    depositGateNano?: bigint;
    /**
     * Wagering requirement, as basis points of bonus granted (30000 = 3x):
     * bonus winnings unlock only once bonus-funded stakes wagered reach this
     * multiple of all bonus ever granted (welcome + admin). Refunded stakes
     * do not count. Zero turns it off.
     */
    wagerMultiplierBps?: number;
    /**
     * The house sender, resolved lazily and memoised: deriving it is async and
     * the composition root is not. Null while no seed is configured, the seed
     * is not a mnemonic, or it derives a wallet that is not the house wallet -
     * in every case withdrawals are simply unavailable, never half-open.
     */
    sender: () => Promise<GramSender | null>;
    note?: (event: string, fields: Record<string, unknown>, level?: 'info' | 'warn') => void;
}

export interface GramWithdrawInfoView
{
    network: TonNetwork;
    available: boolean;
    minNano: string;
    feeNano: string;
    balanceNano: string;
    /** True while the deposit gate holds this account's withdrawals (bonus held, no qualifying deposit yet). */
    depositRequired: boolean;
    /** The posted real deposit that lifts the gate, nanoGram. */
    depositGateNano: string;
    /** Bonus-funded stakes wagered so far (refunds excluded), nanoGram. */
    wageredNano: string;
    /** Wagering total required to unlock withdrawals, nanoGram; 0 when none. */
    wageringRequiredNano: string;
    /** Wagering still to go, nanoGram; 0 when the requirement is met. */
    wageringRemainingNano: string;
    /** The linked wallet the money would go to, absent until one is linked. */
    destination?: { address: string; rawAddress: string };
}

export interface GramWithdrawalView
{
    id: string;
    amountNano: string;
    feeNano: string;
    receiveNano: string;
    destination: string;
    destinationRaw: string;
    state: 'pending' | 'sent' | 'failed';
    txHash?: string;
    error?: string;
    createdAt: string;
    updatedAt: string;
}

export interface GramHistoryView
{
    /**
     * Ledger movements except withdrawals: a withdrawal's debit (and any
     * reversal) is represented once, by its record in `withdrawals` below,
     * which carries the pending/sent/failed state the ledger row cannot.
     */
    entries: {
        kind: 'deposit' | 'bet' | 'payout' | 'refund' | 'fee' | 'bonus' | 'adjustment';
        /** True when the movement was virtual bonus Gram, not the withdrawable balance. */
        bonus: boolean;
        deltaNano: string;
        status: 'pending' | 'posted' | 'reversed';
        reference: string;
        createdAt: string;
    }[];
    withdrawals: GramWithdrawalView[];
}

export interface GramWithdrawalSweep
{
    sent: number;
    failed: number;
    pending: number;
}

interface WithdrawalRow
{
    id: string;
    user_id: string;
    amount_nano: string;
    fee_nano: string;
    destination: string;
    state: 'pending' | 'sent' | 'failed';
    tx_hash: string | null;
    error: string | null;
    created_at: Date;
    updated_at: Date;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * How long a broadcast-but-unconfirmed message is given before "not on chain"
 * is believed. The message itself times out at five minutes (see the sender);
 * this is that plus indexing lag, measured from when the hash was stored.
 */
const RECOVERY_MS = 10 * 60 * 1000;

const COMMENT = 'baziche-withdrawal';

export function createGramWithdrawals(db: DataSource, config: GramWithdrawalsConfig)
{
    let senderPromise: Promise<GramSender | null> | null = null;
    const sender = (): Promise<GramSender | null> =>
    {
        senderPromise ??= config.sender().then((resolved) =>
        {
            if (resolved === null)
            {
                config.note?.('gram withdrawals unavailable', { network: config.network }, 'warn');
            }
            return resolved;
        });
        return senderPromise;
    };

    let queue: Promise<unknown> = Promise.resolve();
    const serialised = <T>(work: () => Promise<T>): Promise<T> =>
    {
        const run = queue.then(work, work);
        queue = run.then(() => undefined, () => undefined);
        return run;
    };

    const view = (row: WithdrawalRow): GramWithdrawalView => ({
        id: row.id,
        amountNano: row.amount_nano,
        feeNano: row.fee_nano,
        receiveNano: (BigInt(row.amount_nano) - BigInt(row.fee_nano)).toString(),
        destination: tonAddressFriendly(row.destination, config.network),
        destinationRaw: row.destination,
        state: row.state,
        ...(row.tx_hash === null ? {} : { txHash: row.tx_hash }),
        ...(row.error === null ? {} : { error: row.error }),
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString()
    });

    const byId = async (runner: DataSource | EntityManager, id: string): Promise<WithdrawalRow | undefined> =>
        rowsOf<WithdrawalRow>(await runner.query(
            `select id, user_id, amount_nano::text as amount_nano, fee_nano::text as fee_nano,
                    destination, state, tx_hash, error, created_at, updated_at
               from gram_withdrawals where id = $1`,
            [id]
        ))[0];

    /**
     * Fails a pending withdrawal and posts the reversal pair, in one
     * transaction gated on the row still being pending. Only ever called when
     * the money provably did not leave: prepare failed before any broadcast,
     * or recovery proved the stored message absent past its timeout.
     */
    const fail = async (row: WithdrawalRow, error: string): Promise<boolean> =>
        await db.transaction(async (tx) =>
        {
            await tx.query(`select pg_advisory_xact_lock(hashtext('gram-account'), hashtext($1))`, [row.user_id]);
            const claimed = await tx.query(
                `update gram_withdrawals set state = 'failed', error = $2, updated_at = now()
                  where id = $1 and state = 'pending'
                  returning id`,
                [row.id, error]
            );
            if (rowsOf(claimed).length === 0)
            {
                return false;
            }
            await insertLedgerPairs(tx, config.network, [{
                from: HOUSE_ACCOUNT,
                fromUserId: null,
                to: userAccount(row.user_id),
                toUserId: row.user_id,
                kind: 'withdrawal',
                amountNano: BigInt(row.amount_nano),
                key: `withdrawal:${ row.id }:reversal`,
                reference: row.id
            }]);
            config.note?.('gram withdrawal failed', { id: row.id, error }, 'warn');
            return true;
        });

    /**
     * One send attempt for a pending row with no stored hash. Runs inside the
     * queue. A prepare failure reverses (nothing was broadcast); a broadcast
     * failure does not - the message may have reached the chain, and the
     * recovery sweep, not optimism, decides what happened.
     */
    const attempt = async (id: string): Promise<WithdrawalRow | undefined> =>
    {
        const row = await byId(db, id);
        if (row === undefined || row.state !== 'pending' || row.tx_hash !== null)
        {
            return row;
        }
        const house = await sender();
        if (house === null)
        {
            return row;
        }

        let prepared;
        try
        {
            prepared = await house.prepare(
                row.destination,
                BigInt(row.amount_nano) - BigInt(row.fee_nano),
                COMMENT
            );
        }
        catch (error)
        {
            config.note?.('gram withdrawal prepare failed', {
                id, reason: error instanceof Error ? error.message : 'unknown'
            }, 'warn');
            await fail(row, 'prepare-failed');
            return await byId(db, id);
        }

        const stored = await db.query(
            `update gram_withdrawals set tx_hash = $2, updated_at = now()
              where id = $1 and state = 'pending' and tx_hash is null
              returning id`,
            [id, prepared.hash]
        );
        if (rowsOf(stored).length === 0)
        {
            // Resolved under us (reversed by recovery, or sent by a sweep in
            // another process): the signed message must NOT go out now.
            config.note?.('gram withdrawal send aborted', { id }, 'warn');
            return await byId(db, id);
        }

        try
        {
            await house.broadcast(prepared);
        }
        catch (error)
        {
            config.note?.('gram withdrawal broadcast unconfirmed', {
                id, reason: error instanceof Error ? error.message : 'unknown'
            }, 'warn');
            return await byId(db, id);
        }

        await db.query(
            `update gram_withdrawals set state = 'sent', updated_at = now()
              where id = $1 and state = 'pending'`,
            [id]
        );
        config.note?.('gram withdrawal sent', { id, amountNano: row.amount_nano });
        return await byId(db, id);
    };

    const linkedWallet = async (me: string): Promise<string | undefined> =>
        rowsOf<{ address: string }>(await db.query(
            `select address from gram_wallets where user_id = $1 and network = $2
              order by created_at desc limit 1`,
            [me, config.network]
        ))[0]?.address;

    const balanceOf = async (me: string): Promise<bigint> =>
        BigInt(rowsOf<{ balance: string }>(await db.query(
            `select coalesce(sum(delta_nano), 0)::text as balance from gram_ledger
              where network = $1 and account_key = $2 and status = 'posted'`,
            [config.network, userAccount(me)]
        ))[0]?.balance ?? '0');

    const depositGateNano = config.depositGateNano ?? 1_000_000_000n;

    /**
     * Whether the deposit gate holds this account: it has been granted bonus
     * Gram (welcome or admin) and has not yet made a posted real deposit at
     * or above the gate. Bonus play is never gated - only taking money out.
     */
    const depositRequired = async (runner: DataSource | EntityManager, me: string): Promise<boolean> =>
    {
        if (depositGateNano <= 0n)
        {
            return false;
        }
        const row = rowsOf<{ bonus_held: boolean; deposited: boolean }>(await runner.query(
            `select
                exists (select 1 from gram_ledger
                         where network = $1 and account_key = $3 and kind = 'bonus'
                           and status = 'posted' and delta_nano > 0) as bonus_held,
                coalesce((select sum(delta_nano) from gram_ledger
                           where network = $1 and account_key = $2 and kind = 'deposit'
                             and status = 'posted' and delta_nano > 0), 0) >= $4 as deposited`,
            [config.network, userAccount(me), bonusAccount(me), depositGateNano.toString()]
        ))[0];
        return row?.bonus_held === true && row?.deposited !== true;
    };

    const wagerMultiplierBps = config.wagerMultiplierBps ?? 30_000;

    /**
     * Wagering progress, read off the ledger: granted is every posted bonus
     * credit (welcome and admin grants alike), wagered is bonus-funded stake
     * debits minus bonus refunds, so a drawn game cannot farm the requirement
     * risk-free. Required is the multiplier times granted, rounded up.
     */
    const wagering = async (runner: DataSource | EntityManager, me: string) =>
    {
        const row = rowsOf<{ granted: string; wagered: string }>(await runner.query(
            `select
                coalesce(sum(delta_nano) filter (where kind = 'bonus' and delta_nano > 0), 0)::text as granted,
                coalesce(-sum(delta_nano) filter (where kind = 'bet' and delta_nano < 0), 0)::text as staked,
                coalesce(sum(delta_nano) filter (where kind = 'refund' and delta_nano > 0), 0)::text as refunded
               from gram_ledger
              where network = $1 and account_key = $2 and status = 'posted'`,
            [config.network, bonusAccount(me)]
        ))[0] as unknown as { granted: string; staked: string; refunded: string } | undefined;
        const granted = BigInt(row?.granted ?? '0');
        const wageredRaw = BigInt(row?.staked ?? '0') - BigInt(row?.refunded ?? '0');
        const wagered = wageredRaw > 0n ? wageredRaw : 0n;
        const required = wagerMultiplierBps <= 0 || granted === 0n
            ? 0n
            : (granted * BigInt(wagerMultiplierBps) + 9_999n) / 10_000n;
        return { granted, wagered, required, remaining: required > wagered ? required - wagered : 0n };
    };

    return {
        async withdrawInfo(me: string): Promise<GramWithdrawInfoView>
        {
            const [house, destination, balance, gated, wager] = await Promise.all([
                sender(), linkedWallet(me), balanceOf(me), depositRequired(db, me), wagering(db, me)
            ]);
            return {
                network: config.network,
                available: house !== null,
                minNano: config.minNano.toString(),
                feeNano: config.feeNano.toString(),
                balanceNano: balance.toString(),
                depositRequired: gated,
                depositGateNano: depositGateNano.toString(),
                wageredNano: wager.wagered.toString(),
                wageringRequiredNano: wager.required.toString(),
                wageringRemainingNano: wager.remaining.toString(),
                ...(destination === undefined
                    ? {}
                    : { destination: { address: tonAddressFriendly(destination, config.network), rawAddress: destination } })
            };
        },

        /**
         * Debits the balance and sends to the linked wallet. The request id is
         * the withdrawal's id: a retry with the same id answers the same row,
         * whatever amount the retry carries, and never debits twice. Answers
         * the row as the send attempt left it - `sent`, `failed` (reversed),
         * or `pending` while the chain's verdict is still unknown.
         */
        async withdraw(me: string, input: { amountNano: string; requestId: string }): Promise<GramWithdrawalView>
        {
            const amount = nanoOf(input.amountNano);
            if (amount === null || !UUID.test(input.requestId))
            {
                throw tableRefusal('gram-amount', 'That is not a Gram amount.');
            }
            if (amount < config.minNano || amount <= config.feeNano)
            {
                throw tableRefusal('gram-withdraw-min', 'That withdrawal is below the minimum.');
            }
            if (await sender() === null)
            {
                throw tableRefusal('gram-withdraw-off', 'Gram withdrawals are not open here.');
            }

            const row = await db.transaction(async (tx): Promise<WithdrawalRow> =>
            {
                await tx.query(`select pg_advisory_xact_lock(hashtext('gram-account'), hashtext($1))`, [me]);

                const existing = await byId(tx, input.requestId);
                if (existing !== undefined)
                {
                    if (existing.user_id !== me)
                    {
                        throw tableRefusal('gram-request', 'That withdrawal request id is already used.');
                    }
                    return existing;
                }

                const standing = rowsOf<{
                    is_minor: boolean; is_suspended: boolean; destination: string | null; balance: string;
                }>(await tx.query(
                    `select u.is_minor, u.is_suspended,
                            (select w.address from gram_wallets w
                              where w.user_id = u.id and w.network = $2
                              order by w.created_at desc limit 1) as destination,
                            coalesce((select sum(l.delta_nano) from gram_ledger l
                                       where l.network = $2 and l.account_key = 'user:' || u.id::text
                                         and l.status = 'posted'), 0)::text as balance
                       from users u where u.id = $1`,
                    [me, config.network]
                ))[0];
                if (standing === undefined || standing.destination === null || standing.is_minor || standing.is_suspended)
                {
                    throw tableRefusal('gram-ineligible', 'Withdrawing Gram needs a linked TON wallet and an adult, unsuspended account.');
                }
                const wager = await wagering(tx, me);
                if (wager.remaining > 0n)
                {
                    throw tableRefusal('gram-wagering',
                        `Bonus winnings unlock after wagering ${ Number(wager.required) / 1e9 } GRAM of bonus stakes `
                        + `(${ Number(wager.remaining) / 1e9 } GRAM to go) and depositing real Gram once.`
                    );
                }
                if (await depositRequired(tx, me))
                {
                    throw tableRefusal('gram-deposit-first', 'Deposit Gram once before withdrawing: bonus winnings unlock after your first real deposit.');
                }
                if (BigInt(standing.balance) < amount)
                {
                    throw tableRefusal('gram-funds', 'There is not that much Gram in your balance.');
                }

                await tx.query(
                    `insert into gram_withdrawals
                        (id, user_id, network, amount_nano, fee_nano, destination, state)
                     values ($1, $2, $3, $4, $5, $6, 'pending')`,
                    [input.requestId, me, config.network, amount.toString(), config.feeNano.toString(), standing.destination]
                );
                await insertLedgerPairs(tx, config.network, [{
                    from: userAccount(me),
                    fromUserId: me,
                    to: HOUSE_ACCOUNT,
                    toUserId: null,
                    kind: 'withdrawal',
                    amountNano: amount,
                    key: `withdrawal:${ input.requestId }`,
                    reference: input.requestId
                }]);
                const made = await byId(tx, input.requestId);
                if (made === undefined)
                {
                    throw new Error('Gram withdrawal vanished inside its own transaction.');
                }
                return made;
            }).catch((error: unknown) =>
            {
                if ((error as { code?: string }).code === '23505')
                {
                    throw tableRefusal('gram-request', 'That withdrawal request id is already used.');
                }
                throw error;
            });

            if (row.state !== 'pending' || row.tx_hash !== null)
            {
                return view(row);
            }
            const attempted = await serialised(() => attempt(row.id));
            return view(attempted ?? row);
        },

        /**
         * Recovery, run on an interval and safe after a crash: pending rows
         * with no hash were never broadcast, so they are sent now; pending
         * rows with a hash are looked up on chain - found is `sent`, absent
         * past the recovery window is reversed, and anything unanswerable
         * stays pending and debited until it can be answered.
         */
        async sweep(): Promise<GramWithdrawalSweep>
        {
            const pending = rowsOf<WithdrawalRow>(await db.query(
                `select id, user_id, amount_nano::text as amount_nano, fee_nano::text as fee_nano,
                        destination, state, tx_hash, error, created_at, updated_at
                   from gram_withdrawals
                  where network = $1 and state = 'pending'
                  order by created_at asc
                  limit 32`,
                [config.network]
            ));
            let sent = 0;
            let failed = 0;
            let still = 0;

            for (const row of pending)
            {
                if (row.tx_hash === null)
                {
                    const after = await serialised(() => attempt(row.id));
                    if (after?.state === 'sent')
                    {
                        sent += 1;
                    }
                    else if (after?.state === 'failed')
                    {
                        failed += 1;
                    }
                    else
                    {
                        still += 1;
                    }
                    continue;
                }

                const house = await sender();
                const landed = house === null ? null : await house.landed(row.tx_hash);
                if (landed === true)
                {
                    const done = await db.query(
                        `update gram_withdrawals set state = 'sent', updated_at = now()
                          where id = $1 and state = 'pending' returning id`,
                        [row.id]
                    );
                    if (rowsOf(done).length > 0)
                    {
                        sent += 1;
                        config.note?.('gram withdrawal recovered as sent', { id: row.id });
                    }
                    else
                    {
                        still += 1;
                    }
                }
                else if (landed === false && Date.now() - new Date(row.updated_at).getTime() > RECOVERY_MS)
                {
                    if (await fail(row, 'not-landed'))
                    {
                        failed += 1;
                    }
                    else
                    {
                        still += 1;
                    }
                }
                else
                {
                    still += 1;
                    if (Date.now() - new Date(row.updated_at).getTime() > RECOVERY_MS)
                    {
                        config.note?.('gram withdrawal still unconfirmed', { id: row.id }, 'warn');
                    }
                }
            }
            return { sent, failed, pending: still };
        },

        /**
         * The wallet page's history: newest ledger movements and withdrawals.
         * Withdrawal ledger rows are excluded - the withdrawal record is the
         * one row a withdrawal gets, with its state; listing both showed
         * every withdrawal twice.
         */
        async history(me: string): Promise<GramHistoryView>
        {
            const entries = rowsOf<{
                kind: GramHistoryView['entries'][number]['kind']; delta_nano: string;
                status: GramHistoryView['entries'][number]['status']; reference: string;
                created_at: Date; bonus: boolean;
            }>(await db.query(
                `select kind, delta_nano::text as delta_nano, status, reference, created_at,
                        account_key = $3 as bonus
                   from gram_ledger
                  where network = $1 and account_key in ($2, $3) and kind <> 'withdrawal'
                  order by created_at desc, id desc
                  limit 50`,
                [config.network, userAccount(me), bonusAccount(me)]
            ));
            const withdrawals = rowsOf<WithdrawalRow>(await db.query(
                `select id, user_id, amount_nano::text as amount_nano, fee_nano::text as fee_nano,
                        destination, state, tx_hash, error, created_at, updated_at
                   from gram_withdrawals
                  where user_id = $1 and network = $2
                  order by created_at desc, id desc
                  limit 20`,
                [me, config.network]
            ));
            return {
                entries: entries.map((row) => ({
                    kind: row.kind,
                    bonus: row.bonus,
                    deltaNano: row.delta_nano,
                    status: row.status,
                    reference: row.reference,
                    createdAt: new Date(row.created_at).toISOString()
                })),
                withdrawals: withdrawals.map(view)
            };
        }
    };
}

export type GramWithdrawals = ReturnType<typeof createGramWithdrawals>;
