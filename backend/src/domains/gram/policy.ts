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
 */

export const NANO_PER_GRAM = 1_000_000_000n;

export const HOUSE_ACCOUNT = 'house';

export const RAKE_ACCOUNT = 'house:rake';

export const userAccount = (userId: string): string => `user:${ userId }`;

export const potAccount = (betId: string): string => `pot:${ betId }`;

/** The stake tiers a Gram table may be opened for, while configuration says nothing. */
export const DEFAULT_STAKE_TIERS_GRAM = '0.1,0.5,1,2,5';

/** The rake, while configuration says nothing: 10% of the pot. */
export const DEFAULT_RAKE_BPS = 1000;

export const MAX_RAKE_BPS = 2000;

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
