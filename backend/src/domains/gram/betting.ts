import { randomUUID } from 'node:crypto';

import type { DataSource, EntityManager } from 'typeorm';

import { rowsOf } from '../../lib/rows.ts';
import { maskOf } from '../stake/policy.ts';
import { lockTable, tableRefusal } from '../table/service.ts';
import { tonApiBalanceReader, type HouseBalanceReader } from './deposits.ts';
import { BONUS_HOUSE_ACCOUNT, bonusAccount, payoutSplitOf, potAccount, RAKE_ACCOUNT, userAccount } from './policy.ts';
import { tonAddressRaw, type TonNetwork } from './ton-proof.ts';

/**
 * Gram betting: stakes are in-game balance, so locking them is a ledger move,
 * not a chain transaction. That makes the whole start atomic in a way the NURA
 * vault never could be: one database transaction debits every seat into the
 * pot account, writes the bet, and deals the match - or, if anybody cannot
 * pay, debits nobody and un-readies exactly the seats that could not.
 *
 * ELIGIBILITY, decided conservatively: betting needs a linked TON wallet (the
 * balance's way back out; a memo deposit could fund an account with no wallet
 * linked, and that money must not become bettable with no withdrawal path),
 * an adult account, and no suspension. The same three are re-checked at debit
 * time for every seat, not only when somebody readies up - a suspension that
 * lands between ready and start must not be bet through.
 *
 * AVAILABILITY: betting requires the house wallet to be configured. The debit
 * itself is internal and needs no address, but a balance is only backed while
 * deposits have somewhere real to land; opening Gram tables against an
 * unconfigured house would be taking bets on money that cannot arrive.
 */

export interface GramBettingConfig
{
    network: TonNetwork;
    /** The house wallet's address, any spelling, or '' while none is configured. */
    houseWallet: string;
    /** The stake tiers a table may be opened for, nanoGram. */
    stakeTiersNano: readonly bigint[];
    /** The rake taken off every settled pot, basis points, 0..2000. */
    rakeBps: number;
    /** TonAPI key for the house-balance read, or '' for the public rate limit. */
    apiKey?: string;
    /** The house wallet's on-chain balance; injected so tests mock the chain. */
    readHouseBalance?: HouseBalanceReader;
    /** The clock the balance cache ages by; injected so tests can age it. */
    now?: () => number;
    note?: (event: string, fields: Record<string, unknown>, level?: 'info' | 'warn') => void;
}

export interface GramBettingHooks
{
    /**
     * Deals the match at this table inside the caller's transaction, answering
     * its id, or null when it could not be dealt - which rolls the debits back
     * with everything else. The match domain's `dealIn`.
     */
    deal(tx: EntityManager, tableId: string): Promise<string | null>;
}

export interface GramLockResult
{
    /** The bet that was opened, or null when no game started. */
    locked: string | null;
    matchId?: string;
    /** Seats un-readied because they could not be debited. */
    dropped: string[];
    /** Why nobody was debited, when that is the answer. */
    reason?: 'funds' | 'ineligible' | 'not-ready' | 'unavailable';
}

interface StandingRow
{
    id: string;
    is_minor: boolean;
    is_suspended: boolean;
    linked: boolean;
    balance: string;
    bonus: string;
}

const off = () => tableRefusal('gram-off', 'Playing for Gram is not open here.');
const notTier = () => tableRefusal('gram-stake', 'That is not a Gram stake a table can be played for.');
const notLive = () => tableRefusal('gram-pace', 'Only a live table can be played for Gram.');
const short = () => tableRefusal('gram-funds', 'There is not that much Gram in your balance.');
const ineligible = () => tableRefusal('gram-ineligible', 'Playing for Gram needs a linked TON wallet and an adult, unsuspended account.');

const eligible = (row: StandingRow) => row.linked && !row.is_minor && !row.is_suspended;

const standingSql = (where: string) => `
    select u.id, u.is_minor, u.is_suspended,
           exists (select 1 from gram_wallets w where w.user_id = u.id and w.network = $2) as linked,
           coalesce((select sum(l.delta_nano) from gram_ledger l
                      where l.network = $2 and l.account_key = 'user:' || u.id::text
                        and l.status = 'posted'), 0)::text as balance,
           coalesce((select sum(l.delta_nano) from gram_ledger l
                      where l.network = $2 and l.account_key = 'bonus:' || u.id::text
                        and l.status = 'posted'), 0)::text as bonus
      from users u
     where ${ where }`;

/** What a seat can stake: real balance plus virtual bonus, spent bonus-first. */
const playableOf = (row: StandingRow): bigint => BigInt(row.balance) + BigInt(row.bonus);

interface Pair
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
 * Idempotency keys are the caller's to make unique per bet and seat; a replay
 * meets the unique index and rolls its transaction back rather than paying
 * twice, which is the conservative direction.
 */
export async function insertLedgerPairs(tx: EntityManager, network: TonNetwork, pairs: readonly Pair[]): Promise<void>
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

/**
 * Settles the open Gram bet on a match, in the transaction that finishes it.
 *
 * Exactly once: the conditional `open -> settled|refunded` update is the gate,
 * and a second finish - a replayed action, a void after a win - finds no open
 * row and moves nothing. Winners split pot-minus-rake; the rake and the
 * rounding remainder go to the house (see `policy.ts`); no winners refunds
 * every seat its full stake. A winner seat that was not dealt in is refused
 * by throwing, which rolls the finish back: a game that cannot be settled
 * correctly stays live and retryable rather than paying the wrong people.
 *
 * BONUS STAKES: how much of each seat's stake was virtual bonus is read back
 * from the bet's own ledger rows (the debit side of each bet pair names the
 * account it came from), so no seat snapshot can disagree with the money.
 * A refund returns each seat exactly its mix. A payout splits in the pot's
 * bonus:real ratio (`payoutSplitOf`): the bonus part of a share lands back
 * in the winner's bonus balance, the real part in their withdrawable
 * balance, and the rake splits the same way - only its real part is income
 * in `house:rake`, the bonus part extinguishes into `house:bonus`. A bet
 * locked before bonus existed has one real debit row per seat and settles
 * exactly as it always did.
 */
export async function settleGramIn(
    tx: EntityManager,
    matchId: string,
    winners: readonly number[]
): Promise<{ betId: string; state: 'settled' | 'refunded' } | null>
{
    const unique = [...new Set(winners)];
    const claimed = await tx.query(
        `update gram_bets
            set state = $2, winners = $3, updated_at = now()
          where match_id = $1 and state = 'open'
          returning id, network, amount_nano::text as amount_nano, fee_bps`,
        [matchId, unique.length > 0 ? 'settled' : 'refunded', unique.length > 0 ? maskOf(unique) : null]
    );
    const bet = rowsOf<{ id: string; network: TonNetwork; amount_nano: string; fee_bps: number }>(claimed)[0];
    if (bet === undefined)
    {
        return null;
    }

    const seats = rowsOf<{ seat: number; user_id: string }>(await tx.query(
        `select seat, user_id from match_players where match_id = $1 order by seat`,
        [matchId]
    ));
    if (seats.length === 0 || unique.some((seat) => !seats.some((one) => one.seat === seat)))
    {
        throw new Error(`Gram bet ${ bet.id } cannot settle: winners do not match the dealt seats.`);
    }

    const amount = BigInt(bet.amount_nano);
    const pot = potAccount(bet.id);

    // The debit side of every bet pair: which account each seat's stake came
    // from, and how much. The pot side is the same rows seen from the pot.
    const debits = rowsOf<{ account_key: string; user_id: string | null; delta_nano: string }>(await tx.query(
        `select account_key, user_id, delta_nano::text as delta_nano from gram_ledger
          where network = $1 and reference = $2 and kind = 'bet' and status = 'posted' and delta_nano < 0`,
        [bet.network, bet.id]
    ));
    const staked = new Map<string, { bonus: bigint; real: bigint }>();
    for (const row of debits)
    {
        if (row.user_id === null)
        {
            throw new Error(`Gram bet ${ bet.id } cannot settle: a stake row names no player.`);
        }
        const held = staked.get(row.user_id) ?? { bonus: 0n, real: 0n };
        if (row.account_key === bonusAccount(row.user_id))
        {
            held.bonus += -BigInt(row.delta_nano);
        }
        else if (row.account_key === userAccount(row.user_id))
        {
            held.real += -BigInt(row.delta_nano);
        }
        else
        {
            throw new Error(`Gram bet ${ bet.id } cannot settle: a stake came from ${ row.account_key }.`);
        }
        staked.set(row.user_id, held);
    }
    const seatsOf = new Map<string, number>();
    for (const one of seats)
    {
        seatsOf.set(one.user_id, (seatsOf.get(one.user_id) ?? 0) + 1);
    }
    for (const one of seats)
    {
        const held = staked.get(one.user_id);
        if (held === undefined || held.bonus + held.real !== amount * BigInt(seatsOf.get(one.user_id) ?? 1))
        {
            throw new Error(`Gram bet ${ bet.id } cannot settle: seat ${ one.seat } did not stake the table amount.`);
        }
    }
    const potBonus = [...staked.values()].reduce((total, held) => total + held.bonus, 0n);

    if (unique.length === 0)
    {
        await insertLedgerPairs(tx, bet.network, seats.flatMap((one) =>
        {
            const held = staked.get(one.user_id) as { bonus: bigint; real: bigint };
            return [
                {
                    from: pot,
                    fromUserId: null,
                    to: bonusAccount(one.user_id),
                    toUserId: one.user_id,
                    kind: 'refund' as const,
                    amountNano: held.bonus,
                    key: `refund:${ bet.id }:${ one.seat }:bonus`,
                    reference: bet.id
                },
                {
                    from: pot,
                    fromUserId: null,
                    to: userAccount(one.user_id),
                    toUserId: one.user_id,
                    kind: 'refund' as const,
                    amountNano: held.real,
                    key: `refund:${ bet.id }:${ one.seat }:real`,
                    reference: bet.id
                }
            ];
        }));
        return { betId: bet.id, state: 'refunded' };
    }

    const settled = payoutSplitOf(amount, seats.length, bet.fee_bps, unique.length, potBonus);
    const bySeat = new Map(seats.map((one) => [one.seat, one.user_id]));
    await insertLedgerPairs(tx, bet.network, [
        ...unique.flatMap((seat, at) =>
        {
            const winner = bySeat.get(seat) as string;
            const bonusPart = settled.bonusSharesNano[at] ?? 0n;
            return [
                {
                    from: pot,
                    fromUserId: null,
                    to: bonusAccount(winner),
                    toUserId: winner,
                    kind: 'payout' as const,
                    amountNano: bonusPart,
                    key: `payout:${ bet.id }:${ seat }:bonus`,
                    reference: bet.id
                },
                {
                    from: pot,
                    fromUserId: null,
                    to: userAccount(winner),
                    toUserId: winner,
                    kind: 'payout' as const,
                    amountNano: settled.shareNano - bonusPart,
                    key: `payout:${ bet.id }:${ seat }:real`,
                    reference: bet.id
                }
            ];
        }),
        {
            from: pot,
            fromUserId: null,
            to: RAKE_ACCOUNT,
            toUserId: null,
            kind: 'fee' as const,
            amountNano: settled.rakeRealNano,
            key: `fee:${ bet.id }:real`,
            reference: bet.id
        },
        {
            from: pot,
            fromUserId: null,
            to: BONUS_HOUSE_ACCOUNT,
            toUserId: null,
            kind: 'fee' as const,
            amountNano: settled.rakeBonusNano,
            key: `fee:${ bet.id }:bonus`,
            reference: bet.id
        }
    ]);
    return { betId: bet.id, state: 'settled' };
}

/** A voided game's bet goes back whole: the refund half of settlement. */
export const refundGramIn = (tx: EntityManager, matchId: string) => settleGramIn(tx, matchId, []);

export function createGramBetting(db: DataSource, config: GramBettingConfig, hooks: GramBettingHooks)
{
    const available = config.houseWallet !== '';

    /**
     * The house wallet's on-chain balance, cached for half a minute: the
     * owner's summary decorates a page, so a slow or dead TonAPI answers the
     * last known figure (with its age shown) or nothing - never an error the
     * page has to carry, and never a wait longer than the reader's timeout.
     */
    const houseRaw = config.houseWallet === '' ? null : tonAddressRaw(config.houseWallet);
    const readBalance = config.readHouseBalance
        ?? tonApiBalanceReader(config.network, config.apiKey ?? '');
    const clock = config.now ?? (() => Date.now());
    let balanceCache: { nano: bigint; at: number } | null = null;
    const houseBalance = async (): Promise<{ nano: bigint; at: number } | null> =>
    {
        if (houseRaw === null)
        {
            return null;
        }
        if (balanceCache !== null && clock() - balanceCache.at < 30_000)
        {
            return balanceCache;
        }
        try
        {
            balanceCache = { nano: await readBalance(houseRaw), at: clock() };
        }
        catch (error)
        {
            config.note?.('gram house balance unreadable', {
                reason: error instanceof Error ? error.message : 'unknown'
            }, 'warn');
        }
        return balanceCache;
    };

    const standingOf = async (userId: string): Promise<StandingRow | undefined> =>
        rowsOf<StandingRow>(await db.query(standingSql('u.id = $1'), [userId, config.network]))[0];

    /** Eligibility and funds for one seat, as a refusal. A pre-check: the debit re-checks under lock. */
    const checkSeat = async (me: string, amountNano: bigint): Promise<void> =>
    {
        if (!available)
        {
            throw off();
        }
        const standing = await standingOf(me);
        if (standing === undefined || !eligible(standing))
        {
            throw ineligible();
        }
        if (playableOf(standing) < amountNano)
        {
            throw short();
        }
    };

    const lockIfReady = async (tableId: string): Promise<GramLockResult> =>
    {
        if (!available)
        {
            return { locked: null, dropped: [], reason: 'unavailable' };
        }
        return await db.transaction(async (tx): Promise<GramLockResult> =>
        {
            await lockTable(tx, tableId);

            const table = rowsOf<{
                game: string; seats: number; status: string; mode: string;
                amount: string; currency: string; game_on: boolean;
            }>(await tx.query(
                `select t.game, t.seats, t.status, t.mode, k.amount::text as amount, k.currency,
                        exists (select 1 from games g where g.id = t.game and g.status = 'available') as game_on
                   from tables t join table_stakes k on k.table_id = t.id
                  where t.id = $1`,
                [tableId]
            ))[0];
            if (table === undefined || table.currency !== 'gram' || table.status === 'closed'
                || table.mode !== 'live' || !table.game_on)
            {
                return { locked: null, dropped: [] };
            }

            const busy = rowsOf<{ busy: boolean }>(await tx.query(
                `select (exists (select 1 from matches m where m.table_id = $1 and m.finished_at is null)
                      or exists (select 1 from gram_bets b where b.table_id = $1 and b.state = 'open')) as busy`,
                [tableId]
            ))[0]?.busy;
            if (busy === true)
            {
                return { locked: null, dropped: [] };
            }

            const chairs = rowsOf<{ seat: number; user_id: string | null; ready: boolean }>(await tx.query(
                `select seat, user_id, ready from table_seats where table_id = $1 order by seat`,
                [tableId]
            ));
            if (chairs.length !== table.seats || chairs.some((chair) => chair.user_id === null || !chair.ready))
            {
                return { locked: null, dropped: [], reason: 'not-ready' };
            }
            const seated = chairs as { seat: number; user_id: string; ready: boolean }[];
            const amount = BigInt(table.amount);

            // One account lock per player, taken in a fixed order: two tables
            // starting at once over a shared player serialise on that player
            // instead of both reading a balance only one of them can spend,
            // and sorted order is what keeps two such starts deadlock-free.
            for (const userId of seated.map((chair) => chair.user_id).sort())
            {
                await tx.query(`select pg_advisory_xact_lock(hashtext('gram-account'), hashtext($1))`, [userId]);
            }

            const standings = rowsOf<StandingRow>(await tx.query(
                standingSql('u.id = any($1::uuid[])'),
                [seated.map((chair) => chair.user_id), config.network]
            ));
            const byUser = new Map(standings.map((row) => [row.id, row]));
            const bad = seated.filter((chair) =>
            {
                const standing = byUser.get(chair.user_id);
                return standing === undefined || !eligible(standing) || playableOf(standing) < amount;
            });
            if (bad.length > 0)
            {
                const dropped = bad.map((chair) => chair.user_id);
                await tx.query(
                    `update table_seats set ready = false where table_id = $1 and user_id = any($2::uuid[])`,
                    [tableId, dropped]
                );
                const anyIneligible = bad.some((chair) =>
                {
                    const standing = byUser.get(chair.user_id);
                    return standing === undefined || !eligible(standing);
                });
                config.note?.('gram bet not locked', {
                    tableId, dropped: dropped.length, reason: anyIneligible ? 'ineligible' : 'funds'
                }, 'warn');
                return { locked: null, dropped, reason: anyIneligible ? 'ineligible' : 'funds' };
            }

            const betId = randomUUID();
            await tx.query(
                `insert into gram_bets (id, table_id, game, network, amount_nano, fee_bps, state)
                 values ($1, $2, $3, $4, $5, $6, 'open')`,
                [betId, tableId, table.game, config.network, amount.toString(), config.rakeBps]
            );
            // Bonus first, then real: the welcome bonus is spent before the
            // player's own Gram, and the two debit rows are the record
            // settlement later splits the payout by. Zero parts write no row.
            await insertLedgerPairs(tx, config.network, seated.flatMap((chair) =>
            {
                const standing = byUser.get(chair.user_id) as StandingRow;
                const heldBonus = BigInt(standing.bonus);
                const bonusPart = heldBonus <= 0n ? 0n : heldBonus < amount ? heldBonus : amount;
                return [
                    {
                        from: bonusAccount(chair.user_id),
                        fromUserId: chair.user_id,
                        to: potAccount(betId),
                        toUserId: null,
                        kind: 'bet' as const,
                        amountNano: bonusPart,
                        key: `bet:${ betId }:${ chair.seat }:bonus`,
                        reference: betId
                    },
                    {
                        from: userAccount(chair.user_id),
                        fromUserId: chair.user_id,
                        to: potAccount(betId),
                        toUserId: null,
                        kind: 'bet' as const,
                        amountNano: amount - bonusPart,
                        key: `bet:${ betId }:${ chair.seat }:real`,
                        reference: betId
                    }
                ];
            }));

            const matchId = await hooks.deal(tx, tableId);
            if (matchId === null)
            {
                // Rolling back is the point: debits with no game must not commit.
                throw tableRefusal('gram-locking', 'The Gram stakes could not be locked for that game. Ready up and try again.');
            }
            await tx.query(
                `update gram_bets set match_id = $2, updated_at = now() where id = $1`,
                [betId, matchId]
            );
            config.note?.('gram bet locked', {
                tableId, matchId, seats: seated.length, amountNano: amount.toString(), feeBps: config.rakeBps
            });
            return { locked: betId, matchId, dropped: [] };
        });
    };

    return {
        available,
        rakeBps: config.rakeBps,
        stakeTiersNano: config.stakeTiersNano.map((tier) => tier.toString()),

        checkSeat,
        lockIfReady,

        /**
         * Whether this account may open a Gram table for `stake`: live only, a
         * configured tier only, eligible and funded. Answers the stake as the
         * nanoGram string to store, or null when no stake was asked for.
         */
        async mayOpen(me: string, stake: string | undefined, mode: string): Promise<string | null>
        {
            if (stake === undefined)
            {
                return null;
            }
            if (!available)
            {
                throw off();
            }
            if (mode !== 'live')
            {
                throw notLive();
            }
            const amount = /^[0-9]{1,19}$/.test(stake) ? BigInt(stake) : null;
            if (amount === null || !config.stakeTiersNano.includes(amount))
            {
                throw notTier();
            }
            await checkSeat(me, amount);
            return amount.toString();
        },

        /**
         * The owner's money summary: the rake total and its newest entries,
         * and whose money the house wallet is holding. Read-only; sweeping
         * the rake to a wallet is a manual act against these numbers, never
         * automatic - an auto-sweep that double-pays is worse than a balance
         * that waits.
         *
         * THE SURPLUS, because it is the number the owner acts on: what sits
         * in the house wallet on chain, minus everything already spoken for -
         * player balances, stakes locked in open pots (debited from balances
         * at lock time, so they are owed on top of them), withdrawals debited
         * but not yet sent, and deposits seen on chain but not yet posted.
         * What is left is his to take out. It is deliberately not the rake
         * total: withdrawal fees and network gas, faucet coins and any manual
         * top-up all land in the surplus and none of them is rake. Negative
         * means the house wallet holds less than the books owe - underfunded,
         * shown as a warning, never clamped to a comforting zero. Absent
         * while the on-chain balance cannot be read.
         */
        async rakeReport(): Promise<{
            network: TonNetwork;
            totalNano: string;
            playerBalancesNano: string;
            bonusBalancesNano: string;
            pendingWithdrawalsNano: string;
            openPotsNano: string;
            pendingDepositsNano: string;
            houseBalanceNano?: string;
            houseBalanceAt?: string;
            surplusNano?: string;
            entries: { amountNano: string; betId: string; game?: string; tableId?: string; matchId?: string; at: string }[];
        }>
        {
            const [sums, pending, entries, house] = await Promise.all([
                db.query(
                    `select
                        coalesce(sum(delta_nano) filter (where account_key = $2 and status = 'posted'), 0)::text as rake,
                        coalesce(sum(delta_nano) filter (where account_key like 'user:%' and status = 'posted'), 0)::text as players,
                        coalesce(sum(delta_nano) filter (where account_key like 'pot:%' and status = 'posted'), 0)::text as pots,
                        coalesce(sum(delta_nano) filter (where account_key like 'bonus:%' and status = 'posted'), 0)::text as bonus_balances,
                        coalesce(sum(delta_nano) filter (where account_key like 'bonus:%' and kind = 'bet' and status = 'posted'
                            and reference in (select id::text from gram_bets where state = 'open' and network = $1)), 0)::text as bonus_in_pots,
                        coalesce(sum(delta_nano) filter (where account_key like 'user:%' and status = 'pending'), 0)::text as pending_deposits
                       from gram_ledger
                      where network = $1`,
                    [config.network, RAKE_ACCOUNT]
                ),
                db.query(
                    `select coalesce(sum(amount_nano), 0)::text as total from gram_withdrawals
                      where network = $1 and state = 'pending'`,
                    [config.network]
                ),
                db.query(
                    `select l.delta_nano::text as amount_nano, l.reference, l.created_at,
                            b.game, b.table_id, b.match_id
                       from gram_ledger l
                       left join gram_bets b on b.id::text = l.reference
                      where l.network = $1 and l.account_key = $2 and l.status = 'posted'
                      order by l.created_at desc, l.id desc
                      limit 20`,
                    [config.network, RAKE_ACCOUNT]
                ),
                houseBalance()
            ]);
            const held = rowsOf<{
                rake: string; players: string; pots: string;
                bonus_balances: string; bonus_in_pots: string; pending_deposits: string;
            }>(sums)[0];
            const rake = BigInt(held?.rake ?? '0');
            const players = BigInt(held?.players ?? '0');
            // Only the REAL part of open pots is money owed: bonus stakes in a
            // pot are virtual, and counting them would shrink the surplus by
            // money the house wallet never held. Bonus balances likewise are
            // reported for sight, never subtracted as a debt.
            const pots = BigInt(held?.pots ?? '0') + BigInt(held?.bonus_in_pots ?? '0');
            const bonusBalances = BigInt(held?.bonus_balances ?? '0');
            const pendingDeposits = BigInt(held?.pending_deposits ?? '0');
            const pendingWithdrawals = BigInt(rowsOf<{ total: string }>(pending)[0]?.total ?? '0');
            return {
                network: config.network,
                totalNano: rake.toString(),
                playerBalancesNano: players.toString(),
                bonusBalancesNano: bonusBalances.toString(),
                pendingWithdrawalsNano: pendingWithdrawals.toString(),
                openPotsNano: pots.toString(),
                pendingDepositsNano: pendingDeposits.toString(),
                ...(house === null ? {} : {
                    houseBalanceNano: house.nano.toString(),
                    houseBalanceAt: new Date(house.at).toISOString(),
                    surplusNano: (house.nano - players - pots - pendingWithdrawals - pendingDeposits).toString()
                }),
                entries: rowsOf<{
                    amount_nano: string; reference: string; created_at: Date;
                    game: string | null; table_id: string | null; match_id: string | null;
                }>(entries).map((row) => ({
                    amountNano: row.amount_nano,
                    betId: row.reference,
                    ...(row.game === null ? {} : { game: row.game }),
                    ...(row.table_id === null ? {} : { tableId: row.table_id }),
                    ...(row.match_id === null ? {} : { matchId: row.match_id }),
                    at: new Date(row.created_at).toISOString()
                }))
            };
        }
    };
}

export type GramBetting = ReturnType<typeof createGramBetting>;
