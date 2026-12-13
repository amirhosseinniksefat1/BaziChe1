import type { FairStream } from './fair.ts';

/**
 * The four house-banked games, pure: given the fair stream (see
 * `fair.ts`) each answers its outcome, and the service beside this file
 * does the money. Every payout named here is the TOTAL returned to the
 * player, stake included, as a multiple of the stake; the service floors
 * it to nanoGram.
 *
 * EDGES, stated plainly:
 *  - Slots: exact RTP 94.7091% (computed over every reel combination in
 *    the tests), house edge 5.2909%.
 *  - Roulette: European single zero, standard payouts, RTP 36/37 =
 *    97.297%, edge 2.703% on every bet type offered.
 *  - Blackjack: dealer stands on all 17s, blackjack pays 3:2, double on
 *    any first two cards (including after a split), one split of an
 *    equal-value pair, split aces take one card each, no insurance, no
 *    surrender, dealer peeks for blackjack. About 99.5% RTP under basic
 *    strategy (the standard figure for these rules; not computed here).
 *  - Crash: crash point `floor(9700 / (1 - u))` bps for u uniform in
 *    [0, 1), floored at 10000 (1.00x), so 3% of rounds crash instantly
 *    at 1.00x and cashing out at m (before the crash point) wins with
 *    probability 0.97 / m: RTP 97%, edge 3%, before the payout-cap
 *    truncation documented in the service.
 */

// ---------------------------------------------------------------- slots

/** Symbol ids 0..5, rarest last. The same weights on every reel. */
export const SLOT_WEIGHTS = [28, 25, 20, 14, 8, 5] as const;

export const SLOT_WEIGHT_TOTAL = SLOT_WEIGHTS.reduce((total, weight) => total + weight, 0);

/** Total return for exactly two of a symbol, by symbol: 1x is the stake back. */
export const SLOT_PAIR_MULTIPLIERS = [1, 1, 2, 2, 3, 5] as const;

/** Total return for three of a symbol, by symbol. The top prize is 20x. */
export const SLOT_THREE_MULTIPLIERS = [3, 5, 8, 13, 18, 20] as const;

export const SLOT_MAX_MULTIPLIER = Math.max(...SLOT_THREE_MULTIPLIERS);

/** One reel: a weighted draw, cumulative weights in symbol order. */
export function slotSymbolOf(stream: FairStream): number
{
    let draw = stream.intBelow(SLOT_WEIGHT_TOTAL);
    for (let symbol = 0; symbol < SLOT_WEIGHTS.length; symbol += 1)
    {
        if (draw < SLOT_WEIGHTS[symbol])
        {
            return symbol;
        }
        draw -= SLOT_WEIGHTS[symbol];
    }
    return SLOT_WEIGHTS.length - 1;
}

/** The multiplier three stopped reels pay, total return over stake. */
export function slotMultiplierOf(reels: readonly [number, number, number]): number
{
    const [a, b, c] = reels;
    if (a === b && b === c)
    {
        return SLOT_THREE_MULTIPLIERS[a];
    }
    if (a === b)
    {
        return SLOT_PAIR_MULTIPLIERS[a];
    }
    if (b === c)
    {
        return SLOT_PAIR_MULTIPLIERS[b];
    }
    if (a === c)
    {
        return SLOT_PAIR_MULTIPLIERS[a];
    }
    return 0;
}

/** Exact RTP over every weighted combination: what the tests hold. */
export function slotRtp(): number
{
    let rtp = 0;
    for (let a = 0; a < 6; a += 1)
    {
        for (let b = 0; b < 6; b += 1)
        {
            for (let c = 0; c < 6; c += 1)
            {
                const probability = (SLOT_WEIGHTS[a] * SLOT_WEIGHTS[b] * SLOT_WEIGHTS[c])
                    / (SLOT_WEIGHT_TOTAL ** 3);
                rtp += probability * slotMultiplierOf([a, b, c]);
            }
        }
    }
    return rtp;
}

// ------------------------------------------------------------- roulette

export type RouletteBetType =
    | 'red' | 'black' | 'odd' | 'even' | 'low' | 'high'
    | 'dozen1' | 'dozen2' | 'dozen3'
    | 'column1' | 'column2' | 'column3'
    | 'straight';

export interface RouletteBet
{
    type: RouletteBetType;
    /** The pocket backed, for `straight` only. */
    number?: number;
    amountNano: bigint;
}

export const ROULETTE_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export const rouletteColorOf = (pocket: number): 'red' | 'black' | 'green' =>
    pocket === 0 ? 'green' : ROULETTE_RED.has(pocket) ? 'red' : 'black';

/**
 * Total return multiple for a winning bet of each type, stake included:
 * even-money bets 2x, dozens and columns 3x, straight 36x. Zero loses
 * every bet except a straight bet on zero itself - no la partage.
 */
export const ROULETTE_MULTIPLIERS: Record<RouletteBetType, number> = {
    red: 2, black: 2, odd: 2, even: 2, low: 2, high: 2,
    dozen1: 3, dozen2: 3, dozen3: 3,
    column1: 3, column2: 3, column3: 3,
    straight: 36
};

/** Whether one bet wins on one pocket. Columns: column1 is 1,4,...,34. */
export function rouletteWins(bet: RouletteBet, pocket: number): boolean
{
    switch (bet.type)
    {
        case 'straight': return bet.number === pocket;
        case 'red': return ROULETTE_RED.has(pocket);
        case 'black': return pocket !== 0 && !ROULETTE_RED.has(pocket);
        case 'odd': return pocket % 2 === 1;
        case 'even': return pocket !== 0 && pocket % 2 === 0;
        case 'low': return pocket >= 1 && pocket <= 18;
        case 'high': return pocket >= 19 && pocket <= 36;
        case 'dozen1': return pocket >= 1 && pocket <= 12;
        case 'dozen2': return pocket >= 13 && pocket <= 24;
        case 'dozen3': return pocket >= 25 && pocket <= 36;
        case 'column1': return pocket !== 0 && pocket % 3 === 1;
        case 'column2': return pocket !== 0 && pocket % 3 === 2;
        case 'column3': return pocket !== 0 && pocket % 3 === 0;
    }
}

/** Total returned for a set of bets on one pocket, nanoGram. */
export function roulettePayoutOf(bets: readonly RouletteBet[], pocket: number): bigint
{
    return bets.reduce(
        (total, bet) => total + (rouletteWins(bet, pocket)
            ? bet.amountNano * BigInt(ROULETTE_MULTIPLIERS[bet.type])
            : 0n),
        0n
    );
}

/** The most a set of bets can return, over all 37 pockets: the cover check. */
export function rouletteMaxPayoutOf(bets: readonly RouletteBet[]): bigint
{
    let most = 0n;
    for (let pocket = 0; pocket <= 36; pocket += 1)
    {
        const payout = roulettePayoutOf(bets, pocket);
        if (payout > most)
        {
            most = payout;
        }
    }
    return most;
}

// ------------------------------------------------------------ blackjack

/** Rank 1 (ace) to 13 (king); suit 0..3. */
export interface Card
{
    rank: number;
    suit: number;
}

/**
 * A fresh 52-card shoe, shuffled without replacement by Fisher-Yates on
 * the fair stream: for i from 51 down to 1, swap card i with card
 * `intBelow(i + 1)`. The unshuffled deck is index 0..51 with
 * `rank = index % 13 + 1` and `suit = floor(index / 13)`. Cards are then
 * dealt from the front: player, dealer up-card, player, dealer hole,
 * then every draw in the order it is taken.
 */
export function shuffledShoe(stream: FairStream): Card[]
{
    const shoe: Card[] = Array.from({ length: 52 }, (_, index) => ({
        rank: (index % 13) + 1,
        suit: Math.floor(index / 13)
    }));
    for (let i = shoe.length - 1; i > 0; i -= 1)
    {
        const j = stream.intBelow(i + 1);
        [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
    }
    return shoe;
}

export const cardValue = (card: Card): number => card.rank === 1 ? 11 : Math.min(card.rank, 10);

/** A hand's best total and whether an ace still counts as 11 in it. */
export function handTotal(cards: readonly Card[]): { total: number; soft: boolean }
{
    let total = cards.reduce((sum, card) => sum + cardValue(card), 0);
    let aces = cards.filter((card) => card.rank === 1).length;
    while (total > 21 && aces > 0)
    {
        total -= 10;
        aces -= 1;
    }
    return { total, soft: aces > 0 };
}

export const isBlackjack = (cards: readonly Card[]): boolean =>
    cards.length === 2 && handTotal(cards).total === 21;

/** Equal-value pair: any two 10-value cards may split, as may two aces. */
export const isPair = (cards: readonly Card[]): boolean =>
    cards.length === 2 && cardValue(cards[0]) === cardValue(cards[1]);

// ---------------------------------------------------------------- crash

/** The multiplier's log growth per millisecond: multiplier(t) = exp(0.00012 * t). */
export const CRASH_GROWTH_PER_MS = 0.00012;

/** The house edge in the crash formula, basis points of the fair point kept back. */
export const CRASH_EDGE_BPS = 300;

/**
 * The crash point in multiplier basis points (10000 = 1.00x) for a
 * uniform u in [0, 1): `max(10000, floor(9700 / (1 - u)))`. The 9700 is
 * the 3% edge; u below 0.03 crashes instantly at 1.00x. The service caps
 * the result so the payout cap and the house cover hold, which truncates
 * the far tail for large bets and is documented there.
 */
export function crashPointBpsOf(u: number): number
{
    if (!(u >= 0 && u < 1))
    {
        throw new Error(`crash uniform ${ u } is outside [0, 1).`);
    }
    return Math.max(10_000, Math.floor((10_000 - CRASH_EDGE_BPS) / (1 - u)));
}

/** The multiplier basis points at an elapsed time, floored: what a cashout then pays. */
export const crashMultiplierBpsAt = (elapsedMs: number): number =>
    elapsedMs <= 0 ? 10_000 : Math.floor(Math.exp(CRASH_GROWTH_PER_MS * elapsedMs) * 10_000);
