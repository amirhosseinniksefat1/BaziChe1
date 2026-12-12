/**
 * Gram amounts, exactly.
 *
 * A Gram balance crosses the wire as nanoGram in a decimal string because a JSON
 * number would round it, and the same is true on this side of the wire: every
 * figure here is bigint arithmetic on that string, never a `Number`. The one
 * place a number is allowed is a percentage (rake basis points), which is small
 * by construction. Formatting is a string, so a locale that wants its own digits
 * gets them from the caller wrapping the whole figure, not from a float that
 * already lost the ninth decimal place.
 *
 * No `@ton/core`, no `Buffer`: this module is imported by the create form, the
 * lobby and the table rows, all of which must stay light and WebView-safe.
 */

export const NANO_PER_GRAM = 1_000_000_000n;

const latin = (text: string) => text
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06F0))
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.');

/**
 * A nanoGram string (or bigint) as the Gram figure a person reads: whole part,
 * then the fraction with trailing zeros dropped. `0` stays `0`, one nano is
 * `0.000000001`, and a negative ledger delta keeps its sign. Anything that is
 * not an integer string is shown as `0` rather than thrown over - a balance
 * line must never take a page down with it.
 */
export function gramOf(nano: string | bigint): string
{
    let value: bigint;

    if (typeof nano === 'bigint')
    {
        value = nano;
    }
    else if (/^-?[0-9]+$/.test(nano.trim()))
    {
        value = BigInt(nano.trim());
    }
    else
    {
        return '0';
    }

    const sign = value < 0n ? '-' : '';
    const held = value < 0n ? -value : value;
    const whole = held / NANO_PER_GRAM;
    const fraction = (held % NANO_PER_GRAM).toString().padStart(9, '0').replace(/0+$/, '');

    return fraction === '' ? `${ sign }${ whole }` : `${ sign }${ whole }.${ fraction }`;
}

/**
 * What somebody typed as nanoGram, or null when it is not an amount: at most
 * nine decimal places (the tenth is money the ledger cannot hold), no sign, no
 * exponent, and strictly positive. Persian and Arabic digits and the Arabic
 * decimal mark read the same as Latin ones, as they do for NURA.
 */
export function parseGram(text: string): bigint | null
{
    const found = /^([0-9]{1,12})(?:\.([0-9]{1,9}))?$/.exec(latin(text.trim()));

    if (found === null)
    {
        return null;
    }

    const nano = BigInt(found[1]) * NANO_PER_GRAM + BigInt((found[2] ?? '').padEnd(9, '0') || '0');

    return nano > 0n ? nano : null;
}

/** A nanoGram wire string as a bigint, or null when it is not one. Signed, for ledger deltas. */
export function nanoOf(text: string | undefined): bigint | null
{
    if (text === undefined || !/^-?[0-9]{1,24}$/.test(text.trim()))
    {
        return null;
    }

    return BigInt(text.trim());
}

export interface GramPot
{
    /** Every seat's stake together. */
    potNano: bigint;
    /** The rake taken out of the pot: floor(pot * rakeBps / 10000), as the ledger settles it. */
    feeNano: bigint;
    /** What each winning seat takes: floor((pot - fee) / winners). */
    shareNano: bigint;
}

/**
 * How a Gram pot divides, mirroring the server's settlement arithmetic exactly
 * (floor at each step, remainder to the house with the rake) so the figure a
 * player is promised in the lobby is the figure the ledger pays.
 */
export function gramPotOf(stakeNano: string | bigint, seats: number, rakeBps: number, winners = 1): GramPot
{
    const stake = typeof stakeNano === 'bigint' ? stakeNano : (nanoOf(stakeNano) ?? 0n);
    const potNano = stake * BigInt(Math.max(0, seats));
    const feeNano = (potNano * BigInt(Math.max(0, Math.min(10_000, rakeBps)))) / 10_000n;
    const shareNano = winners > 0 ? (potNano - feeNano) / BigInt(winners) : 0n;

    return { potNano, feeNano, shareNano };
}

/** Rake basis points as the percentage a person reads: 1000 is `10`, 250 is `2.5`. */
export function rakePercent(rakeBps: number): string
{
    const whole = Math.floor(rakeBps / 100);
    const fraction = rakeBps % 100;

    if (fraction === 0)
    {
        return String(whole);
    }

    return `${ whole }.${ String(fraction).padStart(2, '0').replace(/0$/, '') }`;
}

/** Whether a balance covers a stake. Both nanoGram strings; an unreadable one covers nothing. */
export function coversGram(balanceNano: string | undefined, stakeNano: string | undefined): boolean
{
    const balance = nanoOf(balanceNano);
    const stake = nanoOf(stakeNano);

    return balance !== null && stake !== null && balance >= stake;
}

/** A TON address shortened for a line of text: `UQAb…xYz9`. The full one belongs in a title or a copy button. */
export function shortGramAddress(address: string | undefined): string
{
    if (address === undefined || address === '')
    {
        return '';
    }

    return address.length <= 12 ? address : `${ address.slice(0, 6) }…${ address.slice(-4) }`;
}
