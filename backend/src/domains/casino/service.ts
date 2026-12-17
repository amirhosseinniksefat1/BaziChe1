import { randomUUID } from 'node:crypto';

import { HttpError } from '@azerothjs/http';
import type { DataSource, EntityManager } from 'typeorm';

import { rowsOf } from '../../lib/rows.ts';
import { convertBonusIn, maybeConvertBonus } from '../gram/bonus.ts';
import { tonApiBalanceReader, type HouseBalanceReader } from '../gram/deposits.ts';
import { insertLedgerPairs } from '../gram/ledger.ts';
import {
    BONUS_HOUSE_ACCOUNT, bonusAccount, CASINO_ACCOUNT, nanoOf, RAKE_ACCOUNT, userAccount,
    type BonusGates
} from '../gram/policy.ts';
import { tonAddressRaw, type TonNetwork } from '../gram/ton-proof.ts';
import { CLIENT_SEED_PATTERN, fairStreamOf, newClientSeed, newServerSeed, serverSeedHashOf } from './fair.ts';
import {
    cardValue, crashMultiplierBpsAt, crashPointBpsOf, CRASH_GROWTH_PER_MS, handTotal, isBlackjack,
    isPair, rouletteColorOf, rouletteMaxPayoutOf, roulettePayoutOf, shuffledShoe, SLOT_MAX_MULTIPLIER,
    slotMultiplierOf, slotSymbolOf, type Card, type RouletteBet, type RouletteBetType
} from './games.ts';
import { CASINO_REFUSALS, type CasinoRefusal } from './refusals.ts';

/**
 * The house-banked casino: slots, roulette, blackjack and crash against
 * the Gram in-game balance, bonus-first like a Gram table.
 *
 * MONEY. A stake debits bonus first, then real, and the round row records
 * the composition. The real part moves `user:<uuid> -> house:casino`,
 * the bonus part `bonus:<uuid> -> house:bonus`, both kind `bet` with the
 * round id as reference - so bonus-funded casino stakes count toward the
 * wagering requirement exactly like table stakes (`bonus.ts` counts
 * `bet` debits on the bonus account), and an open casino round blocks
 * bonus conversion like an open table bet. A payout splits in the
 * stake's bonus:real proportion (floored on the bonus side, the odd nano
 * to real): `house:bonus -> bonus:<uuid>` and
 * `house:casino -> user:<uuid>`, kind `payout`. A pure-bonus stake can
 * therefore only ever win bonus, and `house:casino`'s posted sum is the
 * casino's real P&L with no virtual money mixed in. After settlement the
 * player's bonus converts if its cycle is complete, as at a table.
 *
 * EXACTLY ONCE. A bet's `requestId` is unique per user and network: a
 * retry answers the round already made and debits nothing; the same id
 * offered for a different game or stake is refused (`casino-request`).
 * Blackjack actions carry their own request ids, remembered on the
 * round; a repeated action id answers the current state unapplied.
 * Settlement is a conditional status update beside unique ledger keys,
 * so a crash cashout racing the crash, or two sweeps racing each other,
 * pays once. One advisory lock serialises casino bet creation house-wide
 * (the cover check below is a house-wide sum) and one per account
 * serialises a player's money, always taken in that order.
 *
 * HOUSE COVER. A bet is refused (`casino-house-limit`) when its maximum
 * possible payout exceeds the payout cap, or when its maximum REAL net
 * payout exceeds the cover. Only the real-funded share of a payout is a
 * claim on the house wallet: the bonus-funded share is virtual, paid
 * from `house:bonus`, and needs no cover at all - a pure-bonus bet is
 * never refused or truncated for cover (the payout cap still bounds the
 * total), and a mixed bet draws cover only in proportion to its real
 * part. The real net is the real share of the maximum payout (the
 * payout split of `payOut`, floored on the bonus side) minus the real
 * stake already in hand.
 * Cover is the owner's surplus as the rake report computes it - house
 * wallet on chain minus player balances, real stakes in open pots,
 * pending withdrawals and pending deposits - minus the reserved net
 * exposure of every open casino round, whose worst cases are already
 * spoken for. The on-chain balance is cached for 30 seconds, as in the
 * rake report. When the chain cannot be read at all, cover falls back
 * to `CASINO_FALLBACK_COVER_GRAM` (default 5) plus any positive ledger
 * profit already booked (`house:casino + house:rake`, floored at zero),
 * minus open exposure: an operator-chosen risk budget for a TonAPI
 * outage, not proof of funds, and the reason a first-ever bet can be
 * taken before the ledger holds any profit. A readable but negative
 * surplus is NOT papered over by the fallback: an underfunded house
 * takes no real casino bets (pure-bonus play, which cannot touch the
 * wallet, still runs). Crash is the one game whose maximum is not
 * fixed by its rules, so instead of refusing, its crash point is
 * truncated so the real net payout fits the cover - never below the
 * natural distribution for a pure-bonus bet, whose only bound is the
 * payout cap. Each open round records the real net exposure it
 * reserved (`reservedNetNano` in its detail; blackjack reserves the
 * worst split-and-double composition up front), and cover and the
 * admin report subtract exactly that, never the virtual share.
 *
 * ELIGIBILITY AND AVAILABILITY mirror Gram betting: a linked TON
 * wallet, an adult account, no suspension, re-checked under lock at
 * debit time; and no house wallet configured means no casino, because a
 * balance is only backed while deposits have somewhere real to land.
 * Open rounds still settle while unavailable or ineligible - money
 * already staked is never stranded by a later refusal to take new bets.
 *
 * STALE ROUNDS. A blackjack hand untouched for an hour auto-stands
 * (every hand still playing stands, the dealer plays out) on the next
 * casino state or history read, or when an action arrives after the
 * hour, which then answers the settled state. The stake is never eaten
 * by abandonment. Crash rounds settle themselves by the clock on any
 * read that observes them. A new bet also sweeps the whole house first,
 * so an abandoned round stops reserving cover once its clock runs out
 * even if its owner never returns.
 */

export const DEFAULT_CASINO_MIN_BET_NANO = 10_000_000n;
export const DEFAULT_CASINO_MAX_BET_NANO = 1_000_000_000n;
export const DEFAULT_CASINO_MAX_PAYOUT_NANO = 20_000_000_000n;
export const DEFAULT_CASINO_FALLBACK_COVER_NANO = 5_000_000_000n;

/** A blackjack hand untouched this long auto-stands on the next read. */
export const BLACKJACK_STALE_MS = 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const casinoRefusal = (word: CasinoRefusal, message: string) =>
    new HttpError(CASINO_REFUSALS[word], message, { code: word });

const unavailable = () => casinoRefusal('casino-unavailable', 'The casino is not open here.');
const notEligible = () => casinoRefusal('casino-not-eligible', 'Playing in the casino needs a linked TON wallet and an adult, unsuspended account.');
const tooSmall = () => casinoRefusal('casino-bet-too-small', 'That bet is below the casino minimum.');
const tooLarge = () => casinoRefusal('casino-bet-too-large', 'That bet is above the casino maximum.');
const insufficient = () => casinoRefusal('casino-insufficient', 'There is not that much Gram in your balance.');
const houseLimit = () => casinoRefusal('casino-house-limit', 'The house cannot cover that bet right now. Try a smaller one.');
const invalidBet = () => casinoRefusal('casino-invalid-bet', 'That is not a bet this game takes.');
const requestReused = () => casinoRefusal('casino-request', 'That request id is already used for a different bet.');
const roundNotFound = () => casinoRefusal('casino-round-not-found', 'No such casino round.');
const roundClosed = () => casinoRefusal('casino-round-closed', 'That round is already settled.');
const actionInvalid = () => casinoRefusal('casino-action-invalid', 'That move is not open on this hand.');

export interface CasinoConfig
{
    network: TonNetwork;
    /** The house wallet's address, any spelling, or '' while none is configured. */
    houseWallet: string;
    /** TonAPI key for the house-balance read, or '' for the public rate limit. */
    apiKey?: string;
    /** The house wallet's on-chain balance; injected so tests mock the chain. */
    readHouseBalance?: HouseBalanceReader;
    minBetNano?: bigint;
    maxBetNano?: bigint;
    maxPayoutNano?: bigint;
    /** Cover assumed while the chain cannot be read; see the header. */
    fallbackCoverNano?: bigint;
    gates?: BonusGates;
    /** The clock crash timing and staleness run on; injected so tests can move it. */
    now?: () => number;
    /** Fresh server seeds; injected so tests can deal known shoes. */
    makeSeed?: () => string;
    note?: (event: string, fields: Record<string, unknown>, level?: 'info' | 'warn') => void;
}

export interface FairnessView
{
    serverSeedHash: string;
    serverSeed: string | null;
    clientSeed: string;
    nonce: number;
}

export interface CasinoStateView
{
    available: boolean;
    balanceNano: string;
    bonusNano: string;
    minBetNano: string;
    maxBetNano: string;
    maxPayoutNano: string;
    serverSeedHash: string;
    clientSeed: string;
    nonce: number;
}

export interface SlotsView
{
    roundId: string;
    reels: [number, number, number];
    multiplierBps: number;
    payoutNano: string;
    balanceNano: string;
    bonusNano: string;
    fairness: FairnessView & { serverSeed: string };
}

export interface RouletteView
{
    roundId: string;
    pocket: number;
    color: 'red' | 'black' | 'green';
    totalBetNano: string;
    payoutNano: string;
    balanceNano: string;
    bonusNano: string;
    fairness: FairnessView & { serverSeed: string };
}

export interface BlackjackHandView
{
    cards: Card[];
    total: number;
    soft: boolean;
    betNano: string;
    status: 'playing' | 'stood' | 'bust' | 'blackjack' | 'doubled';
    outcome?: 'win' | 'lose' | 'push' | 'blackjack';
}

export interface BlackjackView
{
    roundId: string;
    status: 'playing' | 'settled';
    playerHands: BlackjackHandView[];
    activeHand: number;
    dealer: { cards: (Card | null)[]; total: number };
    payoutNano: string;
    balanceNano: string;
    bonusNano: string;
    fairness: FairnessView;
}

export interface CrashStartView
{
    roundId: string;
    status: 'running' | 'cashed' | 'crashed';
    startedAtMs: number;
    /** Server-clock milliseconds since the round started, at answer time.
     *  The client anchors its climb on this, never on startedAtMs against
     *  its own clock - a phone clock seconds behind the server pinned the
     *  display at 1.00x while the round was already past 1.50x. */
    elapsedMs: number;
    growthPerMs: number;
    serverSeedHash: string;
    clientSeed: string;
    nonce: number;
    balanceNano: string;
    bonusNano: string;
}

export interface CrashView
{
    roundId: string;
    status: 'running' | 'cashed' | 'crashed';
    multiplierBps: number;
    crashPointBps: number | null;
    payoutNano: string;
    startedAtMs: number;
    elapsedMs: number;
    growthPerMs: number;
    fairness: FairnessView;
    balanceNano: string;
    bonusNano: string;
}

export interface CasinoHistoryDetailView
{
    reels?: number[];
    multiplierBps?: number;
    pocket?: number;
    color?: 'red' | 'black' | 'green';
    bets?: { type: string; number?: number; amountNano: string }[];
    playerHands?: BlackjackHandView[];
    dealerCards?: (Card | null)[];
    dealerTotal?: number;
    startedAtMs?: number;
    crashPointBps?: number | null;
    autoCashoutBps?: number | null;
    cashedMultiplierBps?: number;
    fairness?: FairnessView;
}

export interface CasinoHistoryView
{
    rounds: {
        roundId: string;
        game: 'slots' | 'roulette' | 'blackjack' | 'crash';
        betNano: string;
        payoutNano: string;
        status: 'settled' | 'playing' | 'running' | 'cashed' | 'crashed';
        createdAt: string;
        detail: CasinoHistoryDetailView;
    }[];
}

export interface CasinoAdminView
{
    casinoProfitNano: string;
    casinoRounds: number;
    casinoWageredNano: string;
    casinoPayoutNano: string;
    casinoOpenRounds: number;
    casinoOpenExposureNano: string;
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

interface RoundRow
{
    id: string;
    user_id: string;
    network: TonNetwork;
    game: 'slots' | 'roulette' | 'blackjack' | 'crash';
    status: 'settled' | 'playing' | 'running' | 'cashed' | 'crashed';
    request_id: string;
    bet_nano: string;
    bonus_bet_nano: string;
    real_bet_nano: string;
    payout_nano: string;
    max_payout_nano: string;
    server_seed: string;
    server_seed_hash: string;
    client_seed: string;
    nonce: number;
    detail: Record<string, unknown>;
    created_at: Date;
}

interface BlackjackHandState
{
    cards: Card[];
    betNano: string;
    bonusBetNano: string;
    realBetNano: string;
    status: BlackjackHandView['status'];
    outcome?: BlackjackHandView['outcome'];
    doubled?: boolean;
    fromSplit?: boolean;
    splitAces?: boolean;
}

interface BlackjackDetail
{
    shoe: Card[];
    nextCard: number;
    playerHands: BlackjackHandState[];
    dealerCards: Card[];
    activeHand: number;
    splitDone: boolean;
    initialBetNano: string;
    reservedNetNano?: string;
    actions: { requestId: string; action: string }[];
    lastActionAtMs: number;
}

interface CrashDetail
{
    startedAtMs: number;
    crashPointBps: number;
    autoCashoutBps: number | null;
    cashedMultiplierBps?: number;
    initialBetNano: string;
    reservedNetNano?: string;
}

const standingSql = `
    select u.id, u.is_minor, u.is_suspended,
           exists (select 1 from gram_wallets w where w.user_id = u.id and w.network = $2) as linked,
           coalesce((select sum(l.delta_nano) from gram_ledger l
                      where l.network = $2 and l.account_key = 'user:' || u.id::text
                        and l.status = 'posted'), 0)::text as balance,
           coalesce((select sum(l.delta_nano) from gram_ledger l
                      where l.network = $2 and l.account_key = 'bonus:' || u.id::text
                        and l.status = 'posted'), 0)::text as bonus
      from users u
     where u.id = $1::uuid`;

const roundColumns = `id, user_id, network, game, status, request_id,
    bet_nano::text as bet_nano, bonus_bet_nano::text as bonus_bet_nano,
    real_bet_nano::text as real_bet_nano, payout_nano::text as payout_nano,
    max_payout_nano::text as max_payout_nano, server_seed, server_seed_hash,
    client_seed, nonce, detail, created_at`;

export function createCasino(db: DataSource, config: CasinoConfig)
{
    const minBetNano = config.minBetNano ?? DEFAULT_CASINO_MIN_BET_NANO;
    const maxBetNano = config.maxBetNano ?? DEFAULT_CASINO_MAX_BET_NANO;
    const maxPayoutNano = config.maxPayoutNano ?? DEFAULT_CASINO_MAX_PAYOUT_NANO;
    const fallbackCoverNano = config.fallbackCoverNano ?? DEFAULT_CASINO_FALLBACK_COVER_NANO;
    const clock = config.now ?? (() => Date.now());
    const makeSeed = config.makeSeed ?? newServerSeed;
    const houseRaw = config.houseWallet === '' ? null : tonAddressRaw(config.houseWallet);
    const available = houseRaw !== null;

    const readBalance = config.readHouseBalance
        ?? tonApiBalanceReader(config.network, config.apiKey ?? '');
    let balanceCache: { nano: bigint; at: number } | null = null;
    const houseBalance = async (): Promise<bigint | null> =>
    {
        if (houseRaw === null)
        {
            return null;
        }
        if (balanceCache !== null && clock() - balanceCache.at < 30_000)
        {
            return balanceCache.nano;
        }
        try
        {
            balanceCache = { nano: await readBalance(houseRaw), at: clock() };
        }
        catch (error)
        {
            config.note?.('casino house balance unreadable', {
                reason: error instanceof Error ? error.message : 'unknown'
            }, 'warn');
        }
        return balanceCache?.nano ?? null;
    };

    const lockHouse = async (tx: EntityManager) =>
    {
        await tx.query(`select pg_advisory_xact_lock(hashtext('casino-house'), hashtext($1))`, [config.network]);
    };

    const lockAccount = async (tx: EntityManager, userId: string) =>
    {
        await tx.query(`select pg_advisory_xact_lock(hashtext('gram-account'), hashtext($1))`, [userId]);
    };

    const balancesOf = async (runner: DataSource | EntityManager, userId: string) =>
    {
        const row = rowsOf<{ balance: string; bonus: string }>(await runner.query(
            `select
                coalesce(sum(delta_nano) filter (where account_key = $2 and status = 'posted'), 0)::text as balance,
                coalesce(sum(delta_nano) filter (where account_key = $3 and status = 'posted'), 0)::text as bonus
               from gram_ledger
              where network = $1 and account_key in ($2, $3) and status = 'posted'`,
            [config.network, userAccount(userId), bonusAccount(userId)]
        ))[0];
        return { balanceNano: row?.balance ?? '0', bonusNano: row?.bonus ?? '0' };
    };

    const roundByRequest = async (runner: DataSource | EntityManager, userId: string, requestId: string) =>
        rowsOf<RoundRow>(await runner.query(
            `select ${ roundColumns } from casino_rounds
              where user_id = $1::uuid and network = $2 and request_id = $3`,
            [userId, config.network, requestId]
        ))[0];

    const roundById = async (runner: DataSource | EntityManager, userId: string, roundId: string) =>
        rowsOf<RoundRow>(await runner.query(
            `select ${ roundColumns } from casino_rounds
              where id = $1::uuid and user_id = $2::uuid and network = $3`,
            [roundId, userId, config.network]
        ))[0];

    const fairnessOf = (round: RoundRow, revealed: boolean): FairnessView => ({
        serverSeedHash: round.server_seed_hash,
        serverSeed: revealed ? round.server_seed : null,
        clientSeed: round.client_seed,
        nonce: round.nonce
    });

    /** The player's waiting seed pair, made on first sight. Caller holds the account lock. */
    const ensureSeed = async (tx: EntityManager, userId: string) =>
    {
        await tx.query(
            `insert into casino_seeds (user_id, network, server_seed, client_seed, nonce, updated_at)
             values ($1::uuid, $2, $3, $4, 0, now())
             on conflict (user_id, network) do nothing`,
            [userId, config.network, makeSeed(), newClientSeed()]
        );
        const row = rowsOf<{ server_seed: string; client_seed: string; nonce: number }>(await tx.query(
            `select server_seed, client_seed, nonce from casino_seeds
              where user_id = $1::uuid and network = $2`,
            [userId, config.network]
        ))[0];
        if (row === undefined)
        {
            throw new Error('Casino seed row vanished inside its own transaction.');
        }
        return row;
    };

    /**
     * Takes the waiting seed for a round and rotates a fresh one in its
     * place, in the caller's transaction: the revealed seed of a settled
     * round is never the seed of a later one.
     */
    const consumeSeed = async (tx: EntityManager, userId: string) =>
    {
        const held = await ensureSeed(tx, userId);
        await tx.query(
            `update casino_seeds set server_seed = $3, nonce = 0, updated_at = now()
              where user_id = $1::uuid and network = $2`,
            [userId, config.network, makeSeed()]
        );
        return { serverSeed: held.server_seed, clientSeed: held.client_seed, nonce: held.nonce };
    };

    /**
     * The cover a new bet may draw on, net of open exposure, computed
     * inside the bet transaction under the house lock. `chainBalance` was
     * read (and cached) before the transaction so no lock is held across
     * a network call. See the header for the fallback rule.
     */
    const coverOf = async (tx: EntityManager, chainBalance: bigint | null): Promise<bigint> =>
    {
        const row = rowsOf<{
            players: string; pots: string; bonus_in_pots: string; pending_deposits: string;
            pending_withdrawals: string; open_exposure: string; casino_profit: string; rake: string;
        }>(await tx.query(
            `select
                coalesce(sum(delta_nano) filter (where account_key like 'user:%' and status = 'posted'), 0)::text as players,
                coalesce(sum(delta_nano) filter (where account_key like 'pot:%' and status = 'posted'), 0)::text as pots,
                coalesce(sum(delta_nano) filter (where account_key like 'bonus:%' and kind = 'bet' and status = 'posted'
                    and reference in (select id::text from gram_bets where state = 'open' and network = $1)), 0)::text as bonus_in_pots,
                coalesce(sum(delta_nano) filter (where account_key like 'user:%' and status = 'pending'), 0)::text as pending_deposits,
                coalesce((select sum(amount_nano) from gram_withdrawals
                           where network = $1 and state = 'pending'), 0)::text as pending_withdrawals,
                coalesce((select sum(coalesce((detail->>'reservedNetNano')::bigint,
                        case when bet_nano > 0
                             then max_payout_nano - (max_payout_nano * bonus_bet_nano / bet_nano) - real_bet_nano
                             else 0 end))
                           from casino_rounds
                           where network = $1 and status in ('playing', 'running')), 0)::text as open_exposure,
                coalesce(sum(delta_nano) filter (where account_key = $2 and status = 'posted'), 0)::text as casino_profit,
                coalesce(sum(delta_nano) filter (where account_key = $3 and status = 'posted'), 0)::text as rake
               from gram_ledger
              where network = $1`,
            [config.network, CASINO_ACCOUNT, RAKE_ACCOUNT]
        ))[0];
        const openExposure = BigInt(row?.open_exposure ?? '0');
        if (chainBalance !== null)
        {
            const realPots = BigInt(row?.pots ?? '0') + BigInt(row?.bonus_in_pots ?? '0');
            const surplus = chainBalance
                - BigInt(row?.players ?? '0')
                - realPots
                - BigInt(row?.pending_withdrawals ?? '0')
                - BigInt(row?.pending_deposits ?? '0');
            return surplus - openExposure;
        }
        const booked = BigInt(row?.casino_profit ?? '0') + BigInt(row?.rake ?? '0');
        return fallbackCoverNano + (booked > 0n ? booked : 0n) - openExposure;
    };

    /** Bonus-first composition of a stake against the standing balances. */
    const compositionOf = (standing: StandingRow, amount: bigint) =>
    {
        const bonusHeld = BigInt(standing.bonus);
        const bonusPart = bonusHeld <= 0n ? 0n : bonusHeld < amount ? bonusHeld : amount;
        return { bonusPart, realPart: amount - bonusPart };
    };

    /** Debits a stake (or a blackjack extra) bonus-first. Keys are unique per tag. */
    const debitStake = async (
        tx: EntityManager,
        userId: string,
        roundId: string,
        tag: string,
        bonusPart: bigint,
        realPart: bigint
    ) =>
    {
        await insertLedgerPairs(tx, config.network, [
            {
                from: bonusAccount(userId),
                fromUserId: userId,
                to: BONUS_HOUSE_ACCOUNT,
                toUserId: null,
                kind: 'bet' as const,
                amountNano: bonusPart,
                key: `casino-bet:${ roundId }:${ tag }:bonus`,
                reference: roundId
            },
            {
                from: userAccount(userId),
                fromUserId: userId,
                to: CASINO_ACCOUNT,
                toUserId: null,
                kind: 'bet' as const,
                amountNano: realPart,
                key: `casino-bet:${ roundId }:${ tag }:real`,
                reference: roundId
            }
        ]);
    };

    /**
     * Pays a settled round in its stake's bonus:real proportion and
     * converts a finished bonus cycle. The caller has already won the
     * conditional status update (or is creating a born-settled round), so
     * this runs exactly once per round; the ledger keys refuse a replay.
     */
    const payOut = async (tx: EntityManager, round: RoundRow, payout: bigint) =>
    {
        const bet = BigInt(round.bet_nano);
        const bonusBet = BigInt(round.bonus_bet_nano);
        const bonusPart = bet === 0n ? 0n : (payout * bonusBet) / bet;
        await insertLedgerPairs(tx, config.network, [
            {
                from: BONUS_HOUSE_ACCOUNT,
                fromUserId: null,
                to: bonusAccount(round.user_id),
                toUserId: round.user_id,
                kind: 'payout' as const,
                amountNano: bonusPart,
                key: `casino-payout:${ round.id }:bonus`,
                reference: round.id
            },
            {
                from: CASINO_ACCOUNT,
                fromUserId: null,
                to: userAccount(round.user_id),
                toUserId: round.user_id,
                kind: 'payout' as const,
                amountNano: payout - bonusPart,
                key: `casino-payout:${ round.id }:real`,
                reference: round.id
            }
        ]);
        await convertBonusIn(tx, config.network, round.user_id, config.gates, config.note);
    };

    /**
     * Settles an open round exactly once: the conditional status update
     * is the gate, the payout pairs ride beside it. Answers false when
     * somebody else settled it first, in which case nothing moved here.
     */
    const settleOpen = async (
        tx: EntityManager,
        round: RoundRow,
        status: 'settled' | 'cashed' | 'crashed',
        payout: bigint,
        detail: Record<string, unknown>
    ): Promise<boolean> =>
    {
        const claimed = rowsOf<{ id: string }>(await tx.query(
            `update casino_rounds
                set status = $2, payout_nano = $3::bigint, detail = $4::jsonb,
                    settled_at = now(), updated_at = now()
              where id = $1::uuid and status in ('playing', 'running')
              returning id`,
            [round.id, status, payout.toString(), JSON.stringify(detail)]
        ));
        if (claimed.length === 0)
        {
            return false;
        }
        await payOut(tx, round, payout);
        config.note?.('casino round settled', {
            network: config.network, game: round.game, status,
            betNano: round.bet_nano, payoutNano: payout.toString()
        });
        return true;
    };

    const insertRound = async (tx: EntityManager, round: RoundRow) =>
    {
        await tx.query(
            `insert into casino_rounds
                (id, user_id, network, game, status, request_id, bet_nano, bonus_bet_nano,
                 real_bet_nano, payout_nano, max_payout_nano, server_seed, server_seed_hash,
                 client_seed, nonce, detail, settled_at, updated_at)
             values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::bigint, $8::bigint,
                     $9::bigint, $10::bigint, $11::bigint, $12, $13, $14, $15, $16::jsonb,
                     ${ round.status === 'settled' ? 'now()' : 'null' }, now())`,
            [
                round.id, round.user_id, round.network, round.game, round.status, round.request_id,
                round.bet_nano, round.bonus_bet_nano, round.real_bet_nano, round.payout_nano,
                round.max_payout_nano, round.server_seed, round.server_seed_hash,
                round.client_seed, round.nonce, JSON.stringify(round.detail)
            ]
        );
    };

    /**
     * The shared opening of every bet, inside the caller's transaction
     * under both locks: the idempotent-retry answer, availability,
     * eligibility, funds and cover, in that order. Answers the existing
     * round when this request already made one, or the standing and
     * cover the new round may be built against.
     */
    const openBet = async (
        tx: EntityManager,
        userId: string,
        requestId: string,
        game: RoundRow['game'],
        bet: bigint,
        chainBalance: bigint | null
    ): Promise<{ existing: RoundRow } | { standing: StandingRow; cover: bigint }> =>
    {
        const existing = await roundByRequest(tx, userId, requestId);
        if (existing !== undefined)
        {
            const initial = BigInt(String(
                (existing.detail as { initialBetNano?: string }).initialBetNano ?? existing.bet_nano
            ));
            if (existing.game !== game || initial !== bet)
            {
                throw requestReused();
            }
            return { existing };
        }
        if (!available)
        {
            throw unavailable();
        }
        const standing = rowsOf<StandingRow>(await tx.query(standingSql, [userId, config.network]))[0];
        if (standing === undefined || !standing.linked || standing.is_minor || standing.is_suspended)
        {
            throw notEligible();
        }
        if (BigInt(standing.balance) + BigInt(standing.bonus) < bet)
        {
            throw insufficient();
        }
        return { standing, cover: await coverOf(tx, chainBalance) };
    };

    const checkBetSize = (bet: bigint) =>
    {
        if (bet < minBetNano)
        {
            throw tooSmall();
        }
        if (bet > maxBetNano)
        {
            throw tooLarge();
        }
    };

    const betOf = (text: string): bigint =>
    {
        const bet = nanoOf(text);
        if (bet === null)
        {
            throw invalidBet();
        }
        checkBetSize(bet);
        return bet;
    };

    const requestOf = (requestId: string): string =>
    {
        // A uuid from any modern client; an old webview without
        // randomUUID sends a short word instead, and either is a fine
        // idempotency key as long as it is bounded and unambiguous.
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(requestId))
        {
            throw invalidBet();
        }
        return requestId;
    };

    /**
     * The most real Gram a payout can newly owe the house wallet: the
     * real share of `payout` under the stake's bonus:real split (the
     * same flooring `payOut` applies), minus the real stake in hand.
     * Zero for a pure-bonus stake, however large the payout.
     */
    const realNetOf = (bet: bigint, bonusPart: bigint, realPart: bigint, payout: bigint): bigint =>
        bet === 0n ? 0n : payout - (payout * bonusPart) / bet - realPart;

    /**
     * Blackjack's worst real net over every way the hand can grow: no
     * extra stake (blackjack pays 2.5x), one extra (double or split,
     * 4x), split and one double (6x), split and both doubled (8x).
     * Extra stakes debit bonus-first from whatever bonus remains, so a
     * hand opened pure-bonus can still grow real exposure once the
     * bonus runs out - reserved here, up front.
     */
    const blackjackReservedNet = (standing: StandingRow, bet: bigint, bonusPart: bigint, realPart: bigint): bigint =>
    {
        const bonusLeft = BigInt(standing.bonus) - bonusPart;
        let worst = 0n;
        for (const [extra, maxPayout] of [
            [0n, (bet * 5n) / 2n], [bet, bet * 4n], [bet * 2n, bet * 6n], [bet * 3n, bet * 8n]
        ] as const)
        {
            const extraBonus = bonusLeft <= 0n ? 0n : bonusLeft < extra ? bonusLeft : extra;
            const net = realNetOf(
                bet + extra, bonusPart + extraBonus, realPart + (extra - extraBonus), maxPayout
            );
            if (net > worst)
            {
                worst = net;
            }
        }
        return worst;
    };

    /** Refuses when a fixed-maximum game could pay past the cap or the real cover. */
    const checkMaxPayout = (maxPayout: bigint, reservedNet: bigint, cover: bigint) =>
    {
        if (maxPayout > maxPayoutNano || reservedNet > cover)
        {
            throw houseLimit();
        }
    };

    // ------------------------------------------------------------ views

    const slotsView = async (runner: DataSource | EntityManager, round: RoundRow): Promise<SlotsView> =>
    {
        const detail = round.detail as { reels: [number, number, number]; multiplierBps: number };
        return {
            roundId: round.id,
            reels: detail.reels,
            multiplierBps: detail.multiplierBps,
            payoutNano: round.payout_nano,
            ...await balancesOf(runner, round.user_id),
            fairness: { ...fairnessOf(round, true), serverSeed: round.server_seed }
        };
    };

    const rouletteView = async (runner: DataSource | EntityManager, round: RoundRow): Promise<RouletteView> =>
    {
        const detail = round.detail as { pocket: number; color: 'red' | 'black' | 'green' };
        return {
            roundId: round.id,
            pocket: detail.pocket,
            color: detail.color,
            totalBetNano: round.bet_nano,
            payoutNano: round.payout_nano,
            ...await balancesOf(runner, round.user_id),
            fairness: { ...fairnessOf(round, true), serverSeed: round.server_seed }
        };
    };

    const blackjackView = async (runner: DataSource | EntityManager, round: RoundRow): Promise<BlackjackView> =>
    {
        const detail = round.detail as unknown as BlackjackDetail;
        const settled = round.status === 'settled';
        const dealerCards: (Card | null)[] = settled
            ? detail.dealerCards
            : [detail.dealerCards[0], null];
        return {
            roundId: round.id,
            status: settled ? 'settled' : 'playing',
            playerHands: detail.playerHands.map((hand) =>
            {
                const { total, soft } = handTotal(hand.cards);
                return {
                    cards: hand.cards,
                    total,
                    soft,
                    betNano: hand.betNano,
                    status: hand.status,
                    ...(hand.outcome === undefined ? {} : { outcome: hand.outcome })
                };
            }),
            activeHand: Math.min(detail.activeHand, detail.playerHands.length - 1),
            dealer: {
                cards: dealerCards,
                total: settled
                    ? handTotal(detail.dealerCards).total
                    : cardValue(detail.dealerCards[0])
            },
            payoutNano: round.payout_nano,
            ...await balancesOf(runner, round.user_id),
            fairness: fairnessOf(round, settled)
        };
    };

    const crashView = async (runner: DataSource | EntityManager, round: RoundRow): Promise<CrashView> =>
    {
        const detail = round.detail as unknown as CrashDetail;
        const finished = round.status !== 'running';
        const multiplierBps = round.status === 'crashed'
            ? detail.crashPointBps
            : round.status === 'cashed'
                ? detail.cashedMultiplierBps ?? 10_000
                : Math.min(crashMultiplierBpsAt(clock() - detail.startedAtMs), detail.crashPointBps);
        return {
            roundId: round.id,
            status: round.status as CrashView['status'],
            multiplierBps,
            crashPointBps: round.status === 'crashed' ? detail.crashPointBps : null,
            payoutNano: round.payout_nano,
            startedAtMs: detail.startedAtMs,
            elapsedMs: Math.max(0, clock() - detail.startedAtMs),
            growthPerMs: CRASH_GROWTH_PER_MS,
            fairness: fairnessOf(round, finished),
            ...await balancesOf(runner, round.user_id)
        };
    };

    // ------------------------------------------------- blackjack engine

    const drawCard = (detail: BlackjackDetail): Card =>
    {
        const card = detail.shoe[detail.nextCard];
        detail.nextCard += 1;
        return card;
    };

    /**
     * Plays the dealer out and settles every hand, answering the total
     * payout. The dealer draws only while a hand can still win, stands
     * on all 17s, and a two-card 21 after a split is an ordinary 21.
     */
    const finishBlackjack = (detail: BlackjackDetail): bigint =>
    {
        const anyLive = detail.playerHands.some((hand) => hand.status !== 'bust');
        if (anyLive && !detail.playerHands.every((hand) => hand.status === 'blackjack'))
        {
            while (handTotal(detail.dealerCards).total < 17)
            {
                detail.dealerCards.push(drawCard(detail));
            }
        }
        const dealer = handTotal(detail.dealerCards);
        const dealerBlackjack = isBlackjack(detail.dealerCards);
        let payout = 0n;
        for (const hand of detail.playerHands)
        {
            const bet = BigInt(hand.betNano);
            const total = handTotal(hand.cards).total;
            if (hand.status === 'bust' || total > 21)
            {
                hand.status = 'bust';
                hand.outcome = 'lose';
            }
            else if (hand.status === 'blackjack' && !dealerBlackjack)
            {
                hand.outcome = 'blackjack';
                payout += bet + (bet * 3n) / 2n;
            }
            else if (dealerBlackjack)
            {
                hand.outcome = hand.status === 'blackjack' ? 'push' : 'lose';
                payout += hand.outcome === 'push' ? bet : 0n;
            }
            else if (dealer.total > 21 || total > dealer.total)
            {
                hand.outcome = 'win';
                payout += bet * 2n;
            }
            else if (total === dealer.total)
            {
                hand.outcome = 'push';
                payout += bet;
            }
            else
            {
                hand.outcome = 'lose';
            }
        }
        return payout;
    };

    /** Moves play to the next unfinished hand; true when none is left. */
    const advanceHand = (detail: BlackjackDetail): boolean =>
    {
        while (detail.activeHand < detail.playerHands.length
            && detail.playerHands[detail.activeHand].status !== 'playing')
        {
            detail.activeHand += 1;
        }
        return detail.activeHand >= detail.playerHands.length;
    };

    const settleBlackjack = async (tx: EntityManager, round: RoundRow, detail: BlackjackDetail) =>
    {
        const payout = finishBlackjack(detail);
        await settleOpen(tx, round, 'settled', payout, detail as unknown as Record<string, unknown>);
        const fresh = await roundById(tx, round.user_id, round.id);
        return fresh ?? { ...round, status: 'settled' as const, payout_nano: payout.toString(), detail: detail as unknown as Record<string, unknown> };
    };

    // ----------------------------------------------------- crash engine

    /**
     * Observes a running crash round at the server clock and settles it
     * when the clock says so: an auto-cashout strictly below the crash
     * point pays at the auto multiplier once reached, reaching the crash
     * point crashes, and a manual cashout pays the current multiplier.
     * Cashing at exactly the crash point loses - the multiplier must be
     * strictly below it. Caller holds the account lock.
     */
    const observeCrash = async (
        tx: EntityManager,
        round: RoundRow,
        cashout: boolean
    ): Promise<RoundRow> =>
    {
        if (round.status !== 'running')
        {
            return round;
        }
        const detail = round.detail as unknown as CrashDetail;
        const elapsed = clock() - detail.startedAtMs;
        const currentBps = crashMultiplierBpsAt(elapsed);
        const bet = BigInt(round.bet_nano);
        const maxPayout = BigInt(round.max_payout_nano);
        const paidAt = (bps: number): bigint =>
        {
            const payout = (bet * BigInt(bps)) / 10_000n;
            return payout > maxPayout ? maxPayout : payout;
        };
        if (detail.autoCashoutBps !== null
            && detail.autoCashoutBps < detail.crashPointBps
            && currentBps >= detail.autoCashoutBps)
        {
            detail.cashedMultiplierBps = detail.autoCashoutBps;
            await settleOpen(tx, round, 'cashed', paidAt(detail.autoCashoutBps),
                detail as unknown as Record<string, unknown>);
        }
        else if (currentBps >= detail.crashPointBps)
        {
            await settleOpen(tx, round, 'crashed', 0n, detail as unknown as Record<string, unknown>);
        }
        else if (cashout)
        {
            detail.cashedMultiplierBps = currentBps;
            await settleOpen(tx, round, 'cashed', paidAt(currentBps),
                detail as unknown as Record<string, unknown>);
        }
        else
        {
            return round;
        }
        return await roundById(tx, round.user_id, round.id) ?? round;
    };

    /**
     * Settles whatever the clock has finished among the given open
     * rounds: crash rounds past their point or auto-cashout, blackjack
     * hands stale for an hour (auto-stood, never forfeited). Each round
     * settles in its own transaction under its owner's account lock, so
     * a sweep racing the owner's own cashout or action pays once.
     */
    const sweepOpen = async (open: readonly RoundRow[]): Promise<void> =>
    {
        for (const round of open)
        {
            const crashDue = round.game === 'crash' && ((): boolean =>
            {
                const detail = round.detail as unknown as CrashDetail;
                const currentBps = crashMultiplierBpsAt(clock() - detail.startedAtMs);
                return currentBps >= detail.crashPointBps
                    || (detail.autoCashoutBps !== null
                        && detail.autoCashoutBps < detail.crashPointBps
                        && currentBps >= detail.autoCashoutBps);
            })();
            const staleBlackjack = round.game === 'blackjack'
                && clock() - (round.detail as unknown as BlackjackDetail).lastActionAtMs >= BLACKJACK_STALE_MS;
            if (!crashDue && !staleBlackjack)
            {
                continue;
            }
            await db.transaction(async (tx) =>
            {
                await lockAccount(tx, round.user_id);
                const fresh = await roundById(tx, round.user_id, round.id);
                if (fresh === undefined || (fresh.status !== 'playing' && fresh.status !== 'running'))
                {
                    return;
                }
                if (fresh.game === 'crash')
                {
                    await observeCrash(tx, fresh, false);
                }
                else
                {
                    const detail = fresh.detail as unknown as BlackjackDetail;
                    if (clock() - detail.lastActionAtMs < BLACKJACK_STALE_MS)
                    {
                        return;
                    }
                    for (const hand of detail.playerHands)
                    {
                        if (hand.status === 'playing')
                        {
                            hand.status = 'stood';
                        }
                    }
                    detail.activeHand = detail.playerHands.length;
                    await settleBlackjack(tx, fresh, detail);
                }
            });
        }
    };

    /** The sweep a state or history read runs for its reader. */
    const sweepUser = async (userId: string): Promise<void> =>
    {
        const open = rowsOf<RoundRow>(await db.query(
            `select ${ roundColumns } from casino_rounds
              where user_id = $1::uuid and network = $2 and status in ('playing', 'running')
              order by created_at`,
            [userId, config.network]
        ));
        await sweepOpen(open);
    };

    /**
     * The sweep a new bet runs house-wide before its cover check: an
     * abandoned crash or blackjack round must not reserve cover forever
     * just because its owner never came back to observe it.
     */
    const sweepHouse = async (): Promise<void> =>
    {
        const open = rowsOf<RoundRow>(await db.query(
            `select ${ roundColumns } from casino_rounds
              where network = $1 and status in ('playing', 'running')
              order by created_at
              limit 100`,
            [config.network]
        ));
        await sweepOpen(open);
    };

    /** A history detail: the outcome in the open, never the shoe or an unrevealed seed. */
    const historyDetail = (round: RoundRow): CasinoHistoryDetailView =>
    {
        const finished = round.status === 'settled' || round.status === 'cashed' || round.status === 'crashed';
        const fairness = fairnessOf(round, finished);
        if (round.game === 'slots')
        {
            const detail = round.detail as { reels: number[]; multiplierBps: number };
            return { reels: detail.reels, multiplierBps: detail.multiplierBps, fairness };
        }
        if (round.game === 'roulette')
        {
            const detail = round.detail as {
                pocket: number; color: 'red' | 'black' | 'green';
                bets: { type: string; number?: number; amountNano: string }[];
            };
            return { pocket: detail.pocket, color: detail.color, bets: detail.bets, fairness };
        }
        if (round.game === 'blackjack')
        {
            const detail = round.detail as unknown as BlackjackDetail;
            return {
                playerHands: detail.playerHands.map((hand) => ({
                    cards: hand.cards,
                    total: handTotal(hand.cards).total,
                    soft: handTotal(hand.cards).soft,
                    betNano: hand.betNano,
                    status: hand.status,
                    ...(hand.outcome === undefined ? {} : { outcome: hand.outcome })
                })),
                dealerCards: finished ? detail.dealerCards : [detail.dealerCards[0], null],
                dealerTotal: finished ? handTotal(detail.dealerCards).total : cardValue(detail.dealerCards[0]),
                fairness
            };
        }
        const detail = round.detail as unknown as CrashDetail;
        return {
            startedAtMs: detail.startedAtMs,
            crashPointBps: round.status === 'crashed' ? detail.crashPointBps : null,
            autoCashoutBps: detail.autoCashoutBps,
            ...(detail.cashedMultiplierBps === undefined
                ? {}
                : { cashedMultiplierBps: detail.cashedMultiplierBps }),
            fairness
        };
    };

    return {
        available,

        async state(userId: string): Promise<CasinoStateView>
        {
            await sweepUser(userId);
            try
            {
                await maybeConvertBonus(db, config.network, userId, config.gates, config.note);
            }
            catch (error)
            {
                config.note?.('casino bonus conversion failed', {
                    network: config.network,
                    reason: error instanceof Error ? error.message.slice(0, 200) : 'unknown'
                }, 'warn');
            }
            return await db.transaction(async (tx) =>
            {
                await lockAccount(tx, userId);
                const seed = await ensureSeed(tx, userId);
                return {
                    available,
                    ...await balancesOf(tx, userId),
                    minBetNano: minBetNano.toString(),
                    maxBetNano: maxBetNano.toString(),
                    maxPayoutNano: maxPayoutNano.toString(),
                    serverSeedHash: serverSeedHashOf(seed.server_seed),
                    clientSeed: seed.client_seed,
                    nonce: seed.nonce
                };
            });
        },

        async setClientSeed(userId: string, input: { clientSeed: string })
        {
            const { clientSeed } = input;
            if (!CLIENT_SEED_PATTERN.test(clientSeed))
            {
                throw casinoRefusal('casino-client-seed', 'A client seed is 1 to 64 letters, digits, dashes or underscores.');
            }
            return await db.transaction(async (tx) =>
            {
                await lockAccount(tx, userId);
                const seed = await ensureSeed(tx, userId);
                await tx.query(
                    `update casino_seeds set client_seed = $3, updated_at = now()
                      where user_id = $1::uuid and network = $2`,
                    [userId, config.network, clientSeed]
                );
                return {
                    clientSeed,
                    serverSeedHash: serverSeedHashOf(seed.server_seed),
                    nonce: seed.nonce
                };
            });
        },

        async slots(userId: string, input: { betNano: string; requestId: string }): Promise<SlotsView>
        {
            const bet = betOf(input.betNano);
            const requestId = requestOf(input.requestId);
            await sweepHouse();
            const chainBalance = await houseBalance();
            return await db.transaction(async (tx) =>
            {
                await lockHouse(tx);
                await lockAccount(tx, userId);
                const opened = await openBet(tx, userId, requestId, 'slots', bet, chainBalance);
                if ('existing' in opened)
                {
                    return await slotsView(tx, opened.existing);
                }
                const maxPayout = bet * BigInt(SLOT_MAX_MULTIPLIER);
                const { bonusPart, realPart } = compositionOf(opened.standing, bet);
                checkMaxPayout(maxPayout, realNetOf(bet, bonusPart, realPart, maxPayout), opened.cover);
                const seed = await consumeSeed(tx, userId);
                const stream = fairStreamOf(seed.serverSeed, seed.clientSeed, seed.nonce, 'slots');
                const reels: [number, number, number] = [
                    slotSymbolOf(stream), slotSymbolOf(stream), slotSymbolOf(stream)
                ];
                const multiplier = slotMultiplierOf(reels);
                const payout = bet * BigInt(multiplier);
                const round: RoundRow = {
                    id: randomUUID(), user_id: userId, network: config.network, game: 'slots',
                    status: 'settled', request_id: requestId, bet_nano: bet.toString(),
                    bonus_bet_nano: bonusPart.toString(), real_bet_nano: realPart.toString(),
                    payout_nano: payout.toString(), max_payout_nano: maxPayout.toString(),
                    server_seed: seed.serverSeed, server_seed_hash: serverSeedHashOf(seed.serverSeed),
                    client_seed: seed.clientSeed, nonce: seed.nonce,
                    detail: {
                        reels, multiplierBps: multiplier * 10_000, initialBetNano: bet.toString(),
                        reservedNetNano: realNetOf(bet, bonusPart, realPart, maxPayout).toString()
                    },
                    created_at: new Date(clock())
                };
                await insertRound(tx, round);
                await debitStake(tx, userId, round.id, 'stake', bonusPart, realPart);
                await payOut(tx, round, payout);
                return await slotsView(tx, round);
            });
        },

        async roulette(
            userId: string,
            input: { bets: { type: RouletteBetType; number?: number; amountNano: string }[]; requestId: string }
        ): Promise<RouletteView>
        {
            const requestId = requestOf(input.requestId);
            if (!Array.isArray(input.bets) || input.bets.length === 0 || input.bets.length > 20)
            {
                throw invalidBet();
            }
            const bets: RouletteBet[] = input.bets.map((one) =>
            {
                const amount = nanoOf(one.amountNano);
                if (amount === null)
                {
                    throw invalidBet();
                }
                if (amount < minBetNano)
                {
                    throw tooSmall();
                }
                if (one.type === 'straight')
                {
                    if (one.number === undefined || !Number.isInteger(one.number)
                        || one.number < 0 || one.number > 36)
                    {
                        throw invalidBet();
                    }
                }
                else if (one.number !== undefined)
                {
                    throw invalidBet();
                }
                return { type: one.type, number: one.number, amountNano: amount };
            });
            const totalBet = bets.reduce((total, bet) => total + bet.amountNano, 0n);
            checkBetSize(totalBet);
            await sweepHouse();
            const chainBalance = await houseBalance();
            return await db.transaction(async (tx) =>
            {
                await lockHouse(tx);
                await lockAccount(tx, userId);
                const opened = await openBet(tx, userId, requestId, 'roulette', totalBet, chainBalance);
                if ('existing' in opened)
                {
                    return await rouletteView(tx, opened.existing);
                }
                const maxPayout = rouletteMaxPayoutOf(bets);
                const { bonusPart, realPart } = compositionOf(opened.standing, totalBet);
                checkMaxPayout(maxPayout, realNetOf(totalBet, bonusPart, realPart, maxPayout), opened.cover);
                const seed = await consumeSeed(tx, userId);
                const stream = fairStreamOf(seed.serverSeed, seed.clientSeed, seed.nonce, 'roulette');
                const pocket = stream.intBelow(37);
                const payout = roulettePayoutOf(bets, pocket);
                const round: RoundRow = {
                    id: randomUUID(), user_id: userId, network: config.network, game: 'roulette',
                    status: 'settled', request_id: requestId, bet_nano: totalBet.toString(),
                    bonus_bet_nano: bonusPart.toString(), real_bet_nano: realPart.toString(),
                    payout_nano: payout.toString(), max_payout_nano: maxPayout.toString(),
                    server_seed: seed.serverSeed, server_seed_hash: serverSeedHashOf(seed.serverSeed),
                    client_seed: seed.clientSeed, nonce: seed.nonce,
                    detail: {
                        pocket,
                        color: rouletteColorOf(pocket),
                        bets: bets.map((bet) => ({
                            type: bet.type,
                            ...(bet.number === undefined ? {} : { number: bet.number }),
                            amountNano: bet.amountNano.toString()
                        })),
                        initialBetNano: totalBet.toString(),
                        reservedNetNano: realNetOf(totalBet, bonusPart, realPart, maxPayout).toString()
                    },
                    created_at: new Date(clock())
                };
                await insertRound(tx, round);
                await debitStake(tx, userId, round.id, 'stake', bonusPart, realPart);
                await payOut(tx, round, payout);
                return await rouletteView(tx, round);
            });
        },

        async blackjack(userId: string, input: { betNano: string; requestId: string }): Promise<BlackjackView>
        {
            const bet = betOf(input.betNano);
            const requestId = requestOf(input.requestId);
            await sweepHouse();
            const chainBalance = await houseBalance();
            return await db.transaction(async (tx) =>
            {
                await lockHouse(tx);
                await lockAccount(tx, userId);
                const opened = await openBet(tx, userId, requestId, 'blackjack', bet, chainBalance);
                if ('existing' in opened)
                {
                    return await blackjackView(tx, opened.existing);
                }
                // The worst case is a split with both hands doubled and won:
                // eight times the opening stake returned. Reserved up front,
                // so a double or split later needs no fresh cover check.
                const maxPayout = bet * 8n;
                const { bonusPart, realPart } = compositionOf(opened.standing, bet);
                const reservedNet = blackjackReservedNet(opened.standing, bet, bonusPart, realPart);
                checkMaxPayout(maxPayout, reservedNet, opened.cover);
                const seed = await consumeSeed(tx, userId);
                const stream = fairStreamOf(seed.serverSeed, seed.clientSeed, seed.nonce, 'blackjack');
                const shoe = shuffledShoe(stream);
                const detail: BlackjackDetail = {
                    shoe,
                    nextCard: 4,
                    playerHands: [{
                        cards: [shoe[0], shoe[2]],
                        betNano: bet.toString(),
                        bonusBetNano: bonusPart.toString(),
                        realBetNano: realPart.toString(),
                        status: 'playing'
                    }],
                    dealerCards: [shoe[1], shoe[3]],
                    activeHand: 0,
                    splitDone: false,
                    initialBetNano: bet.toString(),
                    reservedNetNano: reservedNet.toString(),
                    actions: [],
                    lastActionAtMs: clock()
                };
                const playerBlackjack = isBlackjack(detail.playerHands[0].cards);
                const dealerBlackjack = isBlackjack(detail.dealerCards);
                if (playerBlackjack)
                {
                    detail.playerHands[0].status = 'blackjack';
                }
                const round: RoundRow = {
                    id: randomUUID(), user_id: userId, network: config.network, game: 'blackjack',
                    status: 'playing', request_id: requestId, bet_nano: bet.toString(),
                    bonus_bet_nano: bonusPart.toString(), real_bet_nano: realPart.toString(),
                    payout_nano: '0', max_payout_nano: maxPayout.toString(),
                    server_seed: seed.serverSeed, server_seed_hash: serverSeedHashOf(seed.serverSeed),
                    client_seed: seed.clientSeed, nonce: seed.nonce,
                    detail: detail as unknown as Record<string, unknown>,
                    created_at: new Date(clock())
                };
                await insertRound(tx, round);
                await debitStake(tx, userId, round.id, 'stake', bonusPart, realPart);
                if (playerBlackjack || dealerBlackjack)
                {
                    // The dealer peeks: a blackjack on either side ends the
                    // hand before any player decision.
                    const settled = await settleBlackjack(tx, round, detail);
                    return await blackjackView(tx, settled);
                }
                return await blackjackView(tx, round);
            });
        },

        async blackjackAction(
            userId: string,
            roundId: string,
            input: { action: 'hit' | 'stand' | 'double' | 'split'; requestId: string }
        ): Promise<BlackjackView>
        {
            const requestId = requestOf(input.requestId);
            if (!UUID.test(roundId))
            {
                throw roundNotFound();
            }
            return await db.transaction(async (tx) =>
            {
                await lockAccount(tx, userId);
                const round = await roundById(tx, userId, roundId);
                if (round === undefined || round.game !== 'blackjack')
                {
                    throw roundNotFound();
                }
                const detail = round.detail as unknown as BlackjackDetail;
                const repeated = detail.actions.find((one) => one.requestId === requestId);
                if (repeated !== undefined)
                {
                    if (repeated.action !== input.action)
                    {
                        throw requestReused();
                    }
                    return await blackjackView(tx, round);
                }
                if (round.status !== 'playing')
                {
                    throw roundClosed();
                }
                if (clock() - detail.lastActionAtMs >= BLACKJACK_STALE_MS)
                {
                    for (const hand of detail.playerHands)
                    {
                        if (hand.status === 'playing')
                        {
                            hand.status = 'stood';
                        }
                    }
                    detail.activeHand = detail.playerHands.length;
                    const settled = await settleBlackjack(tx, round, detail);
                    return await blackjackView(tx, settled);
                }
                const hand = detail.playerHands[detail.activeHand];
                if (hand === undefined || hand.status !== 'playing')
                {
                    throw actionInvalid();
                }
                const standing = rowsOf<StandingRow>(await tx.query(standingSql, [userId, config.network]))[0];
                if (standing === undefined)
                {
                    throw notEligible();
                }
                const extraStake = async (tag: string, amount: bigint) =>
                {
                    // Finishing a hand is always allowed; adding money to
                    // it re-checks eligibility at debit time, as a table
                    // stake does.
                    if (!standing.linked || standing.is_minor || standing.is_suspended)
                    {
                        throw notEligible();
                    }
                    if (BigInt(standing.balance) + BigInt(standing.bonus) < amount)
                    {
                        throw insufficient();
                    }
                    const { bonusPart, realPart } = compositionOf(standing, amount);
                    await debitStake(tx, userId, round.id, tag, bonusPart, realPart);
                    return { bonusPart, realPart };
                };
                const growRound = async (bonusPart: bigint, realPart: bigint) =>
                {
                    round.bet_nano = (BigInt(round.bet_nano) + bonusPart + realPart).toString();
                    round.bonus_bet_nano = (BigInt(round.bonus_bet_nano) + bonusPart).toString();
                    round.real_bet_nano = (BigInt(round.real_bet_nano) + realPart).toString();
                    await tx.query(
                        `update casino_rounds
                            set bet_nano = $2::bigint, bonus_bet_nano = $3::bigint,
                                real_bet_nano = $4::bigint, updated_at = now()
                          where id = $1::uuid and status = 'playing'`,
                        [round.id, round.bet_nano, round.bonus_bet_nano, round.real_bet_nano]
                    );
                };

                if (input.action === 'hit')
                {
                    hand.cards.push(drawCard(detail));
                    const total = handTotal(hand.cards).total;
                    if (total > 21)
                    {
                        hand.status = 'bust';
                    }
                    else if (total === 21)
                    {
                        hand.status = 'stood';
                    }
                }
                else if (input.action === 'stand')
                {
                    hand.status = 'stood';
                }
                else if (input.action === 'double')
                {
                    if (hand.cards.length !== 2 || hand.splitAces === true)
                    {
                        throw actionInvalid();
                    }
                    const amount = BigInt(hand.betNano);
                    const { bonusPart, realPart } = await extraStake(`double-${ detail.activeHand }`, amount);
                    hand.betNano = (amount * 2n).toString();
                    hand.bonusBetNano = (BigInt(hand.bonusBetNano) + bonusPart).toString();
                    hand.realBetNano = (BigInt(hand.realBetNano) + realPart).toString();
                    hand.doubled = true;
                    await growRound(bonusPart, realPart);
                    hand.cards.push(drawCard(detail));
                    hand.status = handTotal(hand.cards).total > 21 ? 'bust' : 'doubled';
                }
                else
                {
                    if (detail.splitDone || detail.playerHands.length !== 1 || !isPair(hand.cards))
                    {
                        throw actionInvalid();
                    }
                    const amount = BigInt(hand.betNano);
                    const { bonusPart, realPart } = await extraStake('split', amount);
                    await growRound(bonusPart, realPart);
                    const aces = hand.cards[0].rank === 1;
                    const first: BlackjackHandState = {
                        cards: [hand.cards[0]],
                        betNano: hand.betNano,
                        bonusBetNano: hand.bonusBetNano,
                        realBetNano: hand.realBetNano,
                        status: 'playing',
                        fromSplit: true,
                        ...(aces ? { splitAces: true } : {})
                    };
                    const second: BlackjackHandState = {
                        cards: [hand.cards[1]],
                        betNano: amount.toString(),
                        bonusBetNano: bonusPart.toString(),
                        realBetNano: realPart.toString(),
                        status: 'playing',
                        fromSplit: true,
                        ...(aces ? { splitAces: true } : {})
                    };
                    first.cards.push(drawCard(detail));
                    second.cards.push(drawCard(detail));
                    for (const split of [first, second])
                    {
                        if (aces || handTotal(split.cards).total === 21)
                        {
                            split.status = 'stood';
                        }
                    }
                    detail.playerHands = [first, second];
                    detail.splitDone = true;
                    detail.activeHand = 0;
                }

                detail.actions.push({ requestId, action: input.action });
                detail.lastActionAtMs = clock();
                if (advanceHand(detail))
                {
                    const settled = await settleBlackjack(tx, round, detail);
                    return await blackjackView(tx, settled);
                }
                await tx.query(
                    `update casino_rounds set detail = $2::jsonb, updated_at = now()
                      where id = $1::uuid and status = 'playing'`,
                    [round.id, JSON.stringify(detail)]
                );
                round.detail = detail as unknown as Record<string, unknown>;
                return await blackjackView(tx, round);
            });
        },

        async crash(
            userId: string,
            input: { betNano: string; requestId: string; autoCashoutBps?: number | null }
        ): Promise<CrashStartView>
        {
            const bet = betOf(input.betNano);
            const requestId = requestOf(input.requestId);
            const autoCashoutBps = input.autoCashoutBps ?? null;
            if (autoCashoutBps !== null
                && (!Number.isInteger(autoCashoutBps) || autoCashoutBps < 10_000 || autoCashoutBps > 100_000_000))
            {
                throw invalidBet();
            }
            await sweepHouse();
            const chainBalance = await houseBalance();
            return await db.transaction(async (tx) =>
            {
                await lockHouse(tx);
                await lockAccount(tx, userId);
                const opened = await openBet(tx, userId, requestId, 'crash', bet, chainBalance);
                if ('existing' in opened)
                {
                    const detail = opened.existing.detail as unknown as CrashDetail;
                    return {
                        roundId: opened.existing.id,
                        status: opened.existing.status as CrashStartView['status'],
                        startedAtMs: detail.startedAtMs,
                        elapsedMs: Math.max(0, clock() - detail.startedAtMs),
                        growthPerMs: CRASH_GROWTH_PER_MS,
                        serverSeedHash: opened.existing.server_seed_hash,
                        clientSeed: opened.existing.client_seed,
                        nonce: opened.existing.nonce,
                        ...await balancesOf(tx, userId)
                    };
                }
                const { bonusPart, realPart } = compositionOf(opened.standing, bet);
                if (realPart > 0n && opened.cover <= 0n)
                {
                    throw houseLimit();
                }
                // The crash point is truncated so the most REAL Gram this
                // round can newly owe fits the cover. A pure-bonus bet
                // owes the wallet nothing, so its point follows the
                // natural distribution up to the payout cap alone; a
                // mixed bet truncates in proportion to its real part.
                let maxPayout = maxPayoutNano;
                if (realPart > 0n)
                {
                    maxPayout = ((opened.cover + realPart) * bet) / realPart;
                    while (realNetOf(bet, bonusPart, realPart, maxPayout + 1n) <= opened.cover)
                    {
                        maxPayout += 1n;
                    }
                    while (realNetOf(bet, bonusPart, realPart, maxPayout) > opened.cover)
                    {
                        maxPayout -= 1n;
                    }
                    if (maxPayout > maxPayoutNano)
                    {
                        maxPayout = maxPayoutNano;
                    }
                }
                const reservedNet = realNetOf(bet, bonusPart, realPart, maxPayout);
                const maxCrashBps = Number((maxPayout * 10_000n) / bet);
                const seed = await consumeSeed(tx, userId);
                const stream = fairStreamOf(seed.serverSeed, seed.clientSeed, seed.nonce, 'crash');
                const crashPointBps = Math.min(crashPointBpsOf(stream.uniform52()), maxCrashBps);
                const detail: CrashDetail = {
                    startedAtMs: clock(),
                    crashPointBps,
                    autoCashoutBps,
                    initialBetNano: bet.toString(),
                    reservedNetNano: reservedNet.toString()
                };
                const round: RoundRow = {
                    id: randomUUID(), user_id: userId, network: config.network, game: 'crash',
                    status: 'running', request_id: requestId, bet_nano: bet.toString(),
                    bonus_bet_nano: bonusPart.toString(), real_bet_nano: realPart.toString(),
                    payout_nano: '0', max_payout_nano: maxPayout.toString(),
                    server_seed: seed.serverSeed, server_seed_hash: serverSeedHashOf(seed.serverSeed),
                    client_seed: seed.clientSeed, nonce: seed.nonce,
                    detail: detail as unknown as Record<string, unknown>,
                    created_at: new Date(clock())
                };
                await insertRound(tx, round);
                await debitStake(tx, userId, round.id, 'stake', bonusPart, realPart);
                return {
                    roundId: round.id,
                    status: 'running' as const,
                    startedAtMs: detail.startedAtMs,
                    elapsedMs: Math.max(0, clock() - detail.startedAtMs),
                    growthPerMs: CRASH_GROWTH_PER_MS,
                    serverSeedHash: round.server_seed_hash,
                    clientSeed: round.client_seed,
                    nonce: round.nonce,
                    ...await balancesOf(tx, userId)
                };
            });
        },

        async crashState(userId: string, roundId: string): Promise<CrashView>
        {
            if (!UUID.test(roundId))
            {
                throw roundNotFound();
            }
            return await db.transaction(async (tx) =>
            {
                await lockAccount(tx, userId);
                const round = await roundById(tx, userId, roundId);
                if (round === undefined || round.game !== 'crash')
                {
                    throw roundNotFound();
                }
                return await crashView(tx, await observeCrash(tx, round, false));
            });
        },

        async crashCashout(userId: string, roundId: string, input: { requestId: string }): Promise<CrashView>
        {
            requestOf(input.requestId);
            if (!UUID.test(roundId))
            {
                throw roundNotFound();
            }
            return await db.transaction(async (tx) =>
            {
                await lockAccount(tx, userId);
                const round = await roundById(tx, userId, roundId);
                if (round === undefined || round.game !== 'crash')
                {
                    throw roundNotFound();
                }
                // Cashing out a finished round answers its final state: the
                // retry is safe whether or not it carries the same id.
                return await crashView(tx, await observeCrash(tx, round, true));
            });
        },

        async history(userId: string): Promise<CasinoHistoryView>
        {
            await sweepUser(userId);
            const rounds = rowsOf<RoundRow>(await db.query(
                `select ${ roundColumns } from casino_rounds
                  where user_id = $1::uuid and network = $2
                  order by created_at desc, id desc
                  limit 30`,
                [userId, config.network]
            ));
            return {
                rounds: rounds.map((round) => ({
                    roundId: round.id,
                    game: round.game,
                    betNano: round.bet_nano,
                    payoutNano: round.payout_nano,
                    status: round.status,
                    createdAt: new Date(round.created_at).toISOString(),
                    detail: historyDetail(round)
                }))
            };
        },

        /** The owner's casino totals, merged into the Admin Money rake report. */
        async adminReport(): Promise<CasinoAdminView>
        {
            await sweepHouse();
            const row = rowsOf<{
                profit: string; rounds: string; wagered: string; payout: string;
                open_rounds: string; open_exposure: string;
            }>(await db.query(
                `select
                    coalesce((select sum(delta_nano) from gram_ledger
                               where network = $1 and account_key = $2 and status = 'posted'), 0)::text as profit,
                    count(*)::text as rounds,
                    coalesce(sum(bet_nano), 0)::text as wagered,
                    coalesce(sum(payout_nano), 0)::text as payout,
                    count(*) filter (where status in ('playing', 'running'))::text as open_rounds,
                    coalesce(sum(coalesce((detail->>'reservedNetNano')::bigint,
                            case when bet_nano > 0
                                 then max_payout_nano - (max_payout_nano * bonus_bet_nano / bet_nano) - real_bet_nano
                                 else 0 end))
                        filter (where status in ('playing', 'running')), 0)::text as open_exposure
                   from casino_rounds
                  where network = $1`,
                [config.network, CASINO_ACCOUNT]
            ))[0];
            return {
                casinoProfitNano: row?.profit ?? '0',
                casinoRounds: Number(row?.rounds ?? '0'),
                casinoWageredNano: row?.wagered ?? '0',
                casinoPayoutNano: row?.payout ?? '0',
                casinoOpenRounds: Number(row?.open_rounds ?? '0'),
                casinoOpenExposureNano: row?.open_exposure ?? '0'
            };
        }
    };
}

export type Casino = ReturnType<typeof createCasino>;
