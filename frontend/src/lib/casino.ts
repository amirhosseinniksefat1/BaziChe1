import { nanoOf } from './gram.ts';
import { sent } from './read-again.ts';
import { sessionToken } from './session-token.ts';
import type { MessageKey } from '../locales/en.ts';

/**
 * House-banked casino: the wire contract and the pure arithmetic the pages share.
 *
 * This module is imported only by the lazy casino route chunks (and the Games
 * page card's link), never by the shell, so none of it rides the initial
 * bundle. Amounts cross the wire as nanoGram decimal strings and stay bigint
 * here, exactly as in `lib/gram.ts`; multipliers are basis points where
 * 10000 is 1.00x. No Buffer-dependent library is involved anywhere.
 *
 * The calls go through plain fetch rather than the typed client in `api.ts`:
 * the casino routes are not in the backend's typed surface yet, and this
 * keeps the frontend buildable against the agreed contract alone. The
 * session token is attached the same way `api.ts` attaches it, because
 * inside Telegram's frame the cookie never comes back.
 */

export type CasinoGame = 'slots' | 'roulette' | 'blackjack' | 'crash';

export interface CasinoState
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

export interface CasinoFairness
{
    serverSeedHash: string;
    /** Revealed once the round is settled; null while it can still change. */
    serverSeed: string | null;
    clientSeed: string;
    nonce: number;
}

export interface SlotsResult
{
    roundId: string;
    reels: [number, number, number];
    multiplierBps: number;
    payoutNano: string;
    balanceNano: string;
    bonusNano: string;
    fairness: CasinoFairness;
}

export type RouletteBetType =
    | 'red' | 'black' | 'odd' | 'even' | 'low' | 'high'
    | 'dozen1' | 'dozen2' | 'dozen3'
    | 'column1' | 'column2' | 'column3'
    | 'straight';

export interface RouletteBet
{
    type: RouletteBetType;
    number?: number;
    amountNano: string;
}

export type RouletteColor = 'red' | 'black' | 'green';

export interface RouletteResult
{
    roundId: string;
    pocket: number;
    color: RouletteColor;
    totalBetNano: string;
    payoutNano: string;
    balanceNano: string;
    bonusNano: string;
    fairness: CasinoFairness;
}

export interface PlayingCard
{
    /** 1 is the ace, 11..13 are jack, queen, king. */
    rank: number;
    /** 0..3, in spades, hearts, diamonds, clubs order. */
    suit: number;
}

export interface BlackjackHand
{
    cards: PlayingCard[];
    total: number;
    soft: boolean;
    betNano: string;
    status: string;
    outcome?: string;
}

export interface BlackjackResult
{
    roundId: string;
    status: 'playing' | 'settled';
    playerHands: BlackjackHand[];
    activeHand: number;
    dealer: { cards: Array<PlayingCard | null>; total: number };
    payoutNano?: string;
    balanceNano: string;
    bonusNano: string;
    fairness: CasinoFairness;
}

export type BlackjackAction = 'hit' | 'stand' | 'double' | 'split';

export interface CrashStart
{
    roundId: string;
    status: 'running';
    startedAtMs: number;
    /** Server-clock ms since the round started, at answer time. Optional
     *  only so an older server still renders; see CrashDisplayClock. */
    elapsedMs?: number;
    growthPerMs: number;
    serverSeedHash: string;
    clientSeed: string;
    nonce: number;
    balanceNano: string;
    bonusNano: string;
}

export interface CrashState
{
    roundId: string;
    status: 'running' | 'cashed' | 'crashed';
    multiplierBps: number;
    crashPointBps: number | null;
    payoutNano: string;
    startedAtMs: number;
    elapsedMs?: number;
    growthPerMs: number;
    fairness: CasinoFairness;
    balanceNano: string;
    bonusNano: string;
}

export interface CasinoHistoryRound
{
    roundId: string;
    game: string;
    betNano: string;
    payoutNano: string;
    status: string;
    createdAt: string;
    detail?: unknown;
}

/** A refusal the server named, kept apart from a plain network failure. */
export class CasinoRefusal extends Error
{
    readonly code: string;

    constructor(code: string)
    {
        super(code);
        this.name = 'CasinoRefusal';
        this.code = code;
    }
}

const REFUSALS: Record<string, MessageKey> = {
    'casino-unavailable': 'casino.refused.unavailable',
    'casino-bet-too-small': 'casino.refused.betTooSmall',
    'casino-bet-too-large': 'casino.refused.betTooLarge',
    'casino-insufficient': 'casino.refused.insufficient',
    'casino-house-limit': 'casino.refused.houseLimit',
    'casino-not-eligible': 'casino.refused.notEligible',
    'casino-invalid-bet': 'casino.refused.invalidBet',
    'casino-round-closed': 'casino.refused.roundClosed',
    'casino-action-invalid': 'casino.refused.actionInvalid',
    'casino-client-seed': 'casino.refused.clientSeed'
};

/** The sentence for a failed casino call: the named refusal, or the generic fallback. */
export function casinoRefusalKey(error: unknown): MessageKey
{
    const code = error instanceof CasinoRefusal ? error.code
        : typeof error === 'string' ? error : null;
    return code === null ? 'casino.refused.generic' : REFUSALS[code] ?? 'casino.refused.generic';
}

export function casinoRequestId(): string
{
    return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `casino-${ Date.now().toString(36) }-${ Math.floor(Math.random() * 1e9).toString(36) }`;
}

const codeOf = (body: unknown): string | null =>
{
    if (body === null || typeof body !== 'object')
    {
        return null;
    }
    const held = body as { code?: unknown; error?: unknown };
    if (typeof held.code === 'string')
    {
        return held.code;
    }
    if (typeof held.error === 'string')
    {
        return held.error;
    }
    if (held.error !== null && typeof held.error === 'object')
    {
        const inner = (held.error as { code?: unknown }).code;
        return typeof inner === 'string' ? inner : null;
    }
    return null;
};

async function call<T>(path: string, input?: unknown): Promise<T>
{
    const token = sessionToken();
    const request = new Request(`/api/casino${ path }`, {
        method: input === undefined ? 'GET' : 'POST',
        credentials: 'same-origin',
        headers: {
            ...(input === undefined ? {} : { 'content-type': 'application/json' }),
            ...(token === null ? {} : { authorization: `Bearer ${ token }` })
        },
        ...(input === undefined ? {} : { body: JSON.stringify(input) })
    });
    const response = await sent(request, 15_000);
    const body: unknown = await response.json().catch(() => null);

    if (!response.ok)
    {
        throw new CasinoRefusal(codeOf(body) ?? `http-${ response.status }`);
    }
    return body as T;
}

export const casinoApi = {
    state: () => call<CasinoState>('/state'),
    clientSeed: (clientSeed: string) =>
        call<{ clientSeed: string; serverSeedHash: string; nonce: number }>('/client-seed', { clientSeed }),
    slots: (betNano: string, requestId: string) => call<SlotsResult>('/slots', { betNano, requestId }),
    roulette: (bets: RouletteBet[], requestId: string) => call<RouletteResult>('/roulette', { bets, requestId }),
    blackjackDeal: (betNano: string, requestId: string) => call<BlackjackResult>('/blackjack', { betNano, requestId }),
    blackjackAction: (roundId: string, action: BlackjackAction, requestId: string) =>
        call<BlackjackResult>(`/blackjack/${ encodeURIComponent(roundId) }/action`, { action, requestId }),
    crashStart: (betNano: string, requestId: string, autoCashoutBps?: number) =>
        call<CrashStart>('/crash', { betNano, requestId, ...(autoCashoutBps === undefined ? {} : { autoCashoutBps }) }),
    crashState: (roundId: string) => call<CrashState>(`/crash/${ encodeURIComponent(roundId) }`),
    crashCashout: (roundId: string, requestId: string) =>
        call<CrashState>(`/crash/${ encodeURIComponent(roundId) }/cashout`, { requestId }),
    history: () => call<{ rounds: CasinoHistoryRound[] }>('/history')
};

/** The quick bet tiers, nanoGram each: 0.01 / 0.05 / 0.1 / 0.5 / 1 GRAM. */
export const BET_TIERS_NANO: readonly string[] = [
    '10000000', '50000000', '100000000', '500000000', '1000000000'
];

/**
 * Why this bet cannot be placed, as a refusal code, or null when it can.
 * Mirrors the server's limits so the button can say so before the round trip;
 * the server still has the last word.
 */
export function betProblem(
    betNano: bigint | null,
    state: Pick<CasinoState, 'minBetNano' | 'maxBetNano' | 'balanceNano' | 'bonusNano'> | null
): string | null
{
    if (betNano === null || betNano <= 0n)
    {
        return 'casino-bet-too-small';
    }
    if (state === null)
    {
        return null;
    }
    if (betNano < (nanoOf(state.minBetNano) ?? 0n))
    {
        return 'casino-bet-too-small';
    }
    if (betNano > (nanoOf(state.maxBetNano) ?? betNano))
    {
        return 'casino-bet-too-large';
    }
    const playable = (nanoOf(state.balanceNano) ?? 0n) + (nanoOf(state.bonusNano) ?? 0n);
    return betNano > playable ? 'casino-insufficient' : null;
}

/** Basis points as the multiplier a person reads: 10000 is `1.00×`, 25000 is `2.50×`. */
export function multiplierText(bps: number): string
{
    if (!Number.isFinite(bps) || bps < 0)
    {
        return '0.00×';
    }
    return `${ (bps / 10_000).toFixed(2) }×`;
}

/**
 * The crash multiplier `elapsedMs` into a round growing at `growthPerMs`:
 * exp(growth * t), in basis points, floored the way a payout would be.
 * The display only - the server's status decides whether the round is alive.
 */
export function crashMultiplierBps(growthPerMs: number, elapsedMs: number): number
{
    if (!Number.isFinite(growthPerMs) || growthPerMs <= 0 || elapsedMs <= 0)
    {
        return 10_000;
    }
    return Math.floor(10_000 * Math.exp(growthPerMs * elapsedMs));
}

/**
 * The crash climb as the player sees it, anchored on the server's own
 * elapsed time instead of comparing clocks.
 *
 * The first version painted exp(growth * (Date.now() - startedAtMs)):
 * startedAtMs is on the server clock, so a phone clock a few seconds
 * behind the server kept the difference negative and the display sat at
 * 1.00x for seconds while the round was already past 1.50x, then jumped
 * straight to the settled number. Here every answer carries the
 * server's elapsedMs; the page anchors that against a local monotonic
 * reading (performance.now) and interpolates between polls with the
 * same growth formula the server settles on. Poll answers resync the
 * anchor, easing the correction in so the number never jumps and never
 * goes backwards. Display only - settlement stays the server's word.
 */
export class CrashDisplayClock
{
    private growthPerMs: number;
    private anchorElapsedMs = 0;
    private anchorLocalMs = 0;
    private correctionMs = 0;
    private floorBps = 10_000;
    private capBps: number | null = null;

    constructor(growthPerMs: number)
    {
        this.growthPerMs = growthPerMs;
    }

    /** Start a round: server elapsed at answer time, local reading at receipt. */
    anchor(serverElapsedMs: number, localNowMs: number, capBps?: number): void
    {
        this.anchorElapsedMs = Math.max(0, serverElapsedMs);
        this.anchorLocalMs = localNowMs;
        this.correctionMs = 0;
        this.floorBps = 10_000;
        this.capBps = capBps !== undefined && capBps > 10_000 ? capBps : null;
    }

    /**
     * A poll answer landed: the server says the round is this old. The
     * difference from what is on screen is eased in over the next
     * moments rather than snapped, and clamped so even a stale answer
     * (seconds of network lag) can only slow the climb, never reverse
     * or freeze it.
     */
    resync(serverElapsedMs: number, localNowMs: number): void
    {
        const shown = this.elapsedAt(localNowMs);
        const error = Math.max(0, serverElapsedMs) - shown;
        this.anchorElapsedMs = shown;
        this.anchorLocalMs = localNowMs;
        this.correctionMs = Math.max(-300, Math.min(1_000, error));
    }

    elapsedAt(localNowMs: number): number
    {
        const since = Math.max(0, localNowMs - this.anchorLocalMs);
        // The correction ramps in linearly over 400ms; with the -300ms
        // clamp its slope is at worst -0.75, so elapsed always advances
        // at at least a quarter of real time and never runs backwards.
        const eased = this.correctionMs * Math.min(1, since / 400);
        return Math.max(0, this.anchorElapsedMs + since + eased);
    }

    bpsAt(localNowMs: number): number
    {
        let bps = crashMultiplierBps(this.growthPerMs, this.elapsedAt(localNowMs));
        if (this.capBps !== null)
        {
            bps = Math.min(bps, this.capBps);
        }
        this.floorBps = Math.max(this.floorBps, bps);
        return this.floorBps;
    }
}

/**
 * Server elapsed for an answer, falling back to the multiplier it
 * carries when an older server sends no elapsedMs (ln(bps/10000) is
 * growth * elapsed by construction).
 */
export function crashElapsedOf(
    answer: { elapsedMs?: number; multiplierBps?: number; growthPerMs: number }
): number
{
    if (answer.elapsedMs !== undefined && Number.isFinite(answer.elapsedMs))
    {
        return Math.max(0, answer.elapsedMs);
    }
    if (answer.multiplierBps !== undefined && answer.multiplierBps > 10_000
        && answer.growthPerMs > 0)
    {
        return Math.log(answer.multiplierBps / 10_000) / answer.growthPerMs;
    }
    return 0;
}

/** The red pockets of a single-zero wheel; 0 is green and everything else black. */
export const ROULETTE_REDS: ReadonlySet<number> = new Set([
    1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36
]);

/** Pocket order around a European wheel, starting at zero. */
export const ROULETTE_WHEEL: readonly number[] = [
    0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
    5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26
];

export function rouletteColor(pocket: number): RouletteColor
{
    if (pocket === 0)
    {
        return 'green';
    }
    return ROULETTE_REDS.has(pocket) ? 'red' : 'black';
}

/** Which dozen (1..3) a pocket sits in, or 0 for zero itself. */
export function dozenOf(pocket: number): number
{
    return pocket >= 1 && pocket <= 36 ? Math.ceil(pocket / 12) : 0;
}

/** Which column (1..3) a pocket sits in on the board, or 0 for zero itself. */
export function columnOf(pocket: number): number
{
    return pocket >= 1 && pocket <= 36 ? ((pocket - 1) % 3) + 1 : 0;
}

/** Whether one placed bet wins on this pocket. Zero loses every outside bet. */
export function rouletteBetWins(bet: Pick<RouletteBet, 'type' | 'number'>, pocket: number): boolean
{
    switch (bet.type)
    {
        case 'straight': return bet.number === pocket;
        case 'red': return rouletteColor(pocket) === 'red';
        case 'black': return rouletteColor(pocket) === 'black';
        case 'odd': return pocket !== 0 && pocket % 2 === 1;
        case 'even': return pocket !== 0 && pocket % 2 === 0;
        case 'low': return pocket >= 1 && pocket <= 18;
        case 'high': return pocket >= 19 && pocket <= 36;
        case 'dozen1': return dozenOf(pocket) === 1;
        case 'dozen2': return dozenOf(pocket) === 2;
        case 'dozen3': return dozenOf(pocket) === 3;
        case 'column1': return columnOf(pocket) === 1;
        case 'column2': return columnOf(pocket) === 2;
        case 'column3': return columnOf(pocket) === 3;
    }
}

/** Total return on a winning roulette bet, basis points of the stake (stake included). */
export function rouletteReturnBps(type: RouletteBetType): number
{
    if (type === 'straight')
    {
        return 360_000;
    }
    if (type.startsWith('dozen') || type.startsWith('column'))
    {
        return 30_000;
    }
    return 20_000;
}

/** Placed bets with the same spot merged, in first-placed order. */
export function mergeRouletteBets(bets: readonly RouletteBet[]): RouletteBet[]
{
    const merged = new Map<string, RouletteBet>();
    for (const bet of bets)
    {
        const key = `${ bet.type }:${ bet.number ?? '' }`;
        const held = merged.get(key);
        if (held === undefined)
        {
            merged.set(key, { ...bet });
        }
        else
        {
            held.amountNano = ((nanoOf(held.amountNano) ?? 0n) + (nanoOf(bet.amountNano) ?? 0n)).toString();
        }
    }
    return [...merged.values()];
}

export function totalBetNano(bets: readonly RouletteBet[]): bigint
{
    return bets.reduce((sum, bet) => sum + (nanoOf(bet.amountNano) ?? 0n), 0n);
}

/**
 * The slot symbols, lowest to highest, and what a pair and three of a kind
 * return (basis points of the bet, stake included). This table is the
 * display mirror of the server's paytable and must be kept in step with it.
 */
export const SLOT_SYMBOLS: readonly { id: number; nameKey: MessageKey; pairBps: number; threeBps: number }[] = [
    { id: 0, nameKey: 'casino.slots.symbol.cherry', pairBps: 10_000, threeBps: 30_000 },
    { id: 1, nameKey: 'casino.slots.symbol.lemon', pairBps: 10_000, threeBps: 50_000 },
    { id: 2, nameKey: 'casino.slots.symbol.bell', pairBps: 20_000, threeBps: 80_000 },
    { id: 3, nameKey: 'casino.slots.symbol.diamond', pairBps: 20_000, threeBps: 130_000 },
    { id: 4, nameKey: 'casino.slots.symbol.bar', pairBps: 30_000, threeBps: 180_000 },
    { id: 5, nameKey: 'casino.slots.symbol.seven', pairBps: 50_000, threeBps: 200_000 }
];

export const RANK_LABELS: readonly string[] = [
    '', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'
];

/** Suit glyphs in wire order: spades, hearts, diamonds, clubs. Text, not emoji. */
export const SUIT_GLYPHS: readonly string[] = ['♠', '♥', '♦', '♣'];

export const isRedSuit = (suit: number): boolean => suit === 1 || suit === 2;

/** Whether a blackjack hand may split: exactly two cards of equal value (any two ten-value cards split). */
export function canSplit(hand: BlackjackHand | undefined): boolean
{
    const value = (rank: number) => Math.min(rank, 10);
    return hand !== undefined && hand.cards.length === 2
        && value(hand.cards[0].rank) === value(hand.cards[1].rank);
}
