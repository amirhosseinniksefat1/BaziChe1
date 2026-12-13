/**
 * Gram money rules, pure: what a stake may be, what the house keeps, and where
 * each kind of money sits in the ledger. No database, no chain - the services
 * beside this file do the moving, and the tests hold the arithmetic here.
 *
 * THE ACCOUNTS. `gram_ledger.account_key` names whose money a row moves:
 *
 *  - `user:<uuid>` - a player's in-game balance. The sum of its posted rows.
 *  - `pot:<betId>` - one game's stakes while it is being played. Every seat's
 *    bet pair lands here, every payout/refund/fee pair leaves from here, and
 *    after settlement the pot sums to exactly zero - a pot that does not is a
 *    bug somebody can query for, per match.
 *  - `house:rake` - the house's earnings, and ONLY its earnings: the rake off
 *    every settled pot, plus the rounding remainder that cannot be split
 *    evenly between winners. The owner's income is the sum of its posted rows
 *    on a network, nothing else mixed in.
 *  - `house` - the float: deposits owed to players and withdrawals on their
 *    way out. Deliberately separate from `house:rake`, so "what did we earn"
 *    is never entangled with "what do we owe".
 *  - `house:casino` - the house-banked casino's real-money book: real stakes
 *    land here (`user:<uuid> -> house:casino`, kind `bet`) and real payouts
 *    leave from here (kind `payout`), so its posted sum IS the casino's real
 *    profit and loss, positive when the house is ahead. Bonus stakes and
 *    bonus payouts never touch it - they move against `house:bonus`, so
 *    virtual play cannot mint or burn real Gram. See `domains/casino/`.
 *  - `bonus:<uuid>` - a player's VIRTUAL bonus balance: welcome bonus and
 *    admin bonus grants. Playable at Gram tables; withdrawable only after it
 *    converts (below). Its counterpart is `house:bonus`, which goes negative
 *    by exactly the bonus outstanding; no chain money backs it and the
 *    owner's surplus must never count it as owed.
 *
 * THE BONUS RULES, because virtual money beside real money is where books go
 * wrong. A stake debits bonus first, then real, and the bet's ledger rows
 * record how much of each seat's stake was which. At settlement the payout
 * (and the rake) split in the same bonus:real ratio as the whole pot: what
 * was won from bonus stakes comes back as bonus, what was won from real
 * stakes lands in the withdrawable balance. Two bonus-only accounts can
 * therefore never mint withdrawable Gram between them - collusion just moves
 * virtual money and burns rake - while a bonus player who beats real stakes
 * wins real Gram, which is the hook working as intended. A draw or void
 * refunds each seat exactly the mix it staked. On top of that, an account
 * that has held bonus may not withdraw at all until it has made at least
 * one posted real deposit (see withdrawals.ts): winnings wait until the
 * player has charged the account once.
 *
 * CONVERSION. Once a bonus cycle is fully wagered (bonus-funded stakes,
 * refunds excluded, reach the configured multiple of bonus granted in the
 * cycle) AND the deposit gate is met, the remaining bonus balance converts
 * into withdrawable real balance - the player's example: 2 bonus left plus
 * 6 of winnings shows 8 withdrawable. Conversion extinguishes the virtual
 * money (`bonus:<user> -> house:bonus`) and books a real claim against the
 * house float (`house -> user:<user>`), so the ledger still sums to zero
 * and the owner's surplus drops by the converted amount: converted Gram is
 * Gram the house wallet now owes. A later bonus grant starts a fresh
 * wagering cycle; the deposit gate, once met, stays met. See `bonus.ts`.
 */

export const NANO_PER_GRAM = 1_000_000_000n;

export const HOUSE_ACCOUNT = 'house';

export const RAKE_ACCOUNT = 'house:rake';

/** The virtual counterpart of every bonus balance; negative by the bonus outstanding. */
export const BONUS_HOUSE_ACCOUNT = 'house:bonus';

/** The house-banked casino's real book; its posted sum is the casino's real P&L. */
export const CASINO_ACCOUNT = 'house:casino';

export const userAccount = (userId: string): string => `user:${ userId }`;

export const bonusAccount = (userId: string): string => `bonus:${ userId }`;

export const potAccount = (betId: string): string => `pot:${ betId }`;

/** The stake tiers a Gram table may be opened for, while configuration says nothing. */
export const DEFAULT_STAKE_TIERS_GRAM = '0.1,0.5,1,2,5';

/** The rake, while configuration says nothing: 10% of the pot. */
export const DEFAULT_RAKE_BPS = 1000;

export const MAX_RAKE_BPS = 2000;

/** The welcome bonus every account gets once, while configuration says nothing. */
export const DEFAULT_WELCOME_BONUS_GRAM = '2';

/**
 * The two gates a bonus cycle must pass before the remaining bonus converts
 * to withdrawable balance and withdrawals unlock: posted real deposits
 * totalling at least this much (nanoGram), and bonus-funded stakes wagered
 * reaching this multiple of bonus granted in the cycle (basis points,
 * 30000 = 3x). Zero on either turns that gate off.
 */
export interface BonusGates
{
    depositGateNano?: bigint;
    wagerMultiplierBps?: number;
}

export const DEFAULT_DEPOSIT_GATE_NANO = 1_000_000_000n;

export const DEFAULT_WAGER_MULTIPLIER_BPS = 30_000;

/** The most one admin grant may give, nanoGram: a sanity bound on a fat finger, not a policy. */
export const MAX_GRANT_NANO = 1_000_000_000_000n;

/**
 * A Gram decimal as nanoGram, or null when it is not one. At most nine decimal
 * places - the ninth is the nano, and a tenth would be money the ledger cannot
 * hold, silently rounded by whoever parsed it next.
 */
export function gramToNano(text: string): bigint | null
{
    if (!/^[0-9]+(\.[0-9]{1,9})?$/.test(text.trim()))
    {
        return null;
    }
    const [whole, fraction = ''] = text.trim().split('.');
    return BigInt(whole) * NANO_PER_GRAM + BigInt(fraction.padEnd(9, '0') || '0');
}

/** A nanoGram amount as it crosses the wire, or null when it is not a positive integer string. */
export function nanoOf(text: string): bigint | null
{
    if (!/^[0-9]{1,19}$/.test(text))
    {
        return null;
    }
    const nano = BigInt(text);
    return nano > 0n ? nano : null;
}

/**
 * The configured tiers as nanoGram, or null when the configuration is not a
 * list of positive Gram decimals. Duplicates collapse; order is the order
 * written, which is the order a client offers them in.
 */
export function stakeTiersOf(text: string): bigint[] | null
{
    const tiers: bigint[] = [];
    for (const part of text.split(','))
    {
        const nano = gramToNano(part);
        if (nano === null || nano <= 0n)
        {
            return null;
        }
        if (!tiers.includes(nano))
        {
            tiers.push(nano);
        }
    }
    return tiers.length === 0 ? null : tiers;
}

export interface Settlement
{
    /** Every seat's stake together, nanoGram. */
    potNano: bigint;
    /** The rake: floor(pot * feeBps / 10000). */
    feeNano: bigint;
    /** What each winning seat is paid: floor((pot - fee) / winners). */
    shareNano: bigint;
    /**
     * What is left after the shares: the rounding remainder. It goes to
     * `house:rake` with the fee - the alternative, a nano or two stranded in
     * the pot account forever, is money nobody owns and books that never close.
     */
    remainderNano: bigint;
    /** fee + remainder: the whole amount the fee pair moves pot -> house:rake. */
    rakeNano: bigint;
}

/**
 * How a pot divides. Winner seats take the pot minus the rake, split evenly;
 * no winners is not this function's business (that is a full refund, decided
 * by the caller), so `winners` is at least one.
 */
export function settlementOf(amountNano: bigint, seats: number, feeBps: number, winners: number): Settlement
{
    const potNano = amountNano * BigInt(seats);
    const feeNano = (potNano * BigInt(feeBps)) / 10_000n;
    const shareNano = winners > 0 ? (potNano - feeNano) / BigInt(winners) : 0n;
    const remainderNano = potNano - feeNano - shareNano * BigInt(winners);
    return { potNano, feeNano, shareNano, remainderNano, rakeNano: feeNano + remainderNano };
}

export interface PayoutSplit extends Settlement
{
    /** How much of the pot was bonus stakes, nanoGram. */
    potBonusNano: bigint;
    /** Each winning seat's bonus part of its share, in winner order; the rest of the share is real. */
    bonusSharesNano: bigint[];
    /** The bonus part of the rake: it extinguishes virtual money into `house:bonus`. */
    rakeBonusNano: bigint;
    /** The real part of the rake: the only part that is income, into `house:rake`. */
    rakeRealNano: bigint;
}

/**
 * How a pot divides when some of its stakes were bonus: the payout and the
 * rake each split in the pot's own bonus:real ratio, so bonus money and real
 * money are conserved separately - bonus payouts plus bonus rake equal the
 * bonus stakes exactly, and likewise for real. That conservation is the
 * anti-collusion property: a pot of pure bonus pays pure bonus, and real
 * Gram only ever comes out in proportion to real Gram that went in.
 *
 * Rounding: the bonus rake floors, the bonus payout total is whatever bonus
 * is left (capped at the payout total, which only binds in nano-sized pots),
 * and the per-winner bonus parts floor with the odd nanos dealt one each to
 * the earliest winners. Every part stays within its share.
 */
export function payoutSplitOf(
    amountNano: bigint,
    seats: number,
    feeBps: number,
    winners: number,
    potBonusNano: bigint
): PayoutSplit
{
    const settled = settlementOf(amountNano, seats, feeBps, winners);
    const potBonus = potBonusNano < 0n ? 0n : potBonusNano > settled.potNano ? settled.potNano : potBonusNano;
    const payoutTotal = settled.shareNano * BigInt(winners);
    let rakeBonusNano = settled.potNano === 0n ? 0n : (settled.rakeNano * potBonus) / settled.potNano;
    let bonusPayoutTotal = potBonus - rakeBonusNano;
    if (bonusPayoutTotal > payoutTotal)
    {
        bonusPayoutTotal = payoutTotal;
        rakeBonusNano = potBonus - bonusPayoutTotal;
    }
    const base = winners > 0 ? bonusPayoutTotal / BigInt(winners) : 0n;
    let odd = winners > 0 ? bonusPayoutTotal - base * BigInt(winners) : 0n;
    const bonusSharesNano = Array.from({ length: winners }, () =>
    {
        const extra = odd > 0n && base < settled.shareNano ? 1n : 0n;
        odd -= extra;
        return base + extra;
    });
    return {
        ...settled,
        potBonusNano: potBonus,
        bonusSharesNano,
        rakeBonusNano,
        rakeRealNano: settled.rakeNano - rakeBonusNano
    };
}
