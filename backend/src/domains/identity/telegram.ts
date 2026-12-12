import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Telegram Mini App sign-in data (`initData`), verified the way Telegram documents it.
 *
 * The Mini App hands the page a signed query string. `initDataUnsafe` is the same data parsed
 * and unchecked, so it is never read here: the raw string arrives, every field but `hash` is
 * sorted into `key=value` lines, and the HMAC of that string - keyed by the HMAC of the bot
 * token under the literal `WebAppData` - must equal `hash`. Only then is the `user` field
 * somebody's identity rather than somebody's claim.
 *
 * The bot token never leaves the server. It is the key to the whole scheme: anyone holding it
 * can mint valid initData for any Telegram user.
 */

/** One hour. The hash proves Telegram issued the data; `auth_date` proves it issued it lately. */
export const TELEGRAM_INIT_DATA_MAX_AGE_SECONDS = 60 * 60;

/** A minute of clock skew is forgiven; a launch dated further into the future is not a launch. */
const FUTURE_SKEW_SECONDS = 60;

export interface TelegramUser
{
    /** Telegram's numeric id, as text: ids run past 32 bits and a number would round them. */
    id: string;
    username?: string;
    firstName: string;
    lastName?: string;
}

export type TelegramVerdict =
    | { ok: true; user: TelegramUser }
    | { ok: false; reason: 'malformed' | 'hash-mismatch' | 'stale' | 'missing-user' };

/**
 * Verifies raw initData against the bot token. Total: every refusal is a value, never a throw,
 * because the input is whatever a client chose to send.
 */
export function verifyTelegramInitData(
    initData: string,
    botToken: string,
    nowSeconds: number = Math.floor(Date.now() / 1000)
): TelegramVerdict
{
    if (initData === '' || initData.length > 8192 || botToken === '')
    {
        return { ok: false, reason: 'malformed' };
    }

    const fields = new Map<string, string>();

    for (const pair of initData.split('&'))
    {
        const at = pair.indexOf('=');
        if (at <= 0)
        {
            return { ok: false, reason: 'malformed' };
        }

        let key: string;
        let value: string;
        try
        {
            key = decodeURIComponent(pair.slice(0, at));
            value = decodeURIComponent(pair.slice(at + 1));
        }
        catch
        {
            return { ok: false, reason: 'malformed' };
        }

        // A repeated key is never legitimate, and keeping either copy is guessing which one
        // Telegram signed.
        if (fields.has(key))
        {
            return { ok: false, reason: 'malformed' };
        }
        fields.set(key, value);
    }

    const hash = fields.get('hash');
    if (hash === undefined || !/^[0-9a-f]{64}$/i.test(hash))
    {
        return { ok: false, reason: 'malformed' };
    }
    fields.delete('hash');

    // Every remaining field is signed, including ones this version does not know (`signature`
    // arrived that way): excluding an unrecognised field breaks verification the day Telegram
    // adds the next one.
    const checkString = [...fields.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([key, value]) => `${ key }=${ value }`)
        .join('\n');

    const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const expected = createHmac('sha256', secret).update(checkString).digest();
    const given = Buffer.from(hash, 'hex');

    if (given.length !== expected.length || !timingSafeEqual(given, expected))
    {
        return { ok: false, reason: 'hash-mismatch' };
    }

    const authDate = Number(fields.get('auth_date'));
    if (!Number.isInteger(authDate) || authDate <= 0
        || nowSeconds - authDate > TELEGRAM_INIT_DATA_MAX_AGE_SECONDS
        || authDate - nowSeconds > FUTURE_SKEW_SECONDS)
    {
        return { ok: false, reason: 'stale' };
    }

    const rawUser = fields.get('user');
    if (rawUser === undefined)
    {
        return { ok: false, reason: 'missing-user' };
    }

    let parsed: unknown;
    try
    {
        parsed = JSON.parse(rawUser);
    }
    catch
    {
        return { ok: false, reason: 'missing-user' };
    }

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    {
        return { ok: false, reason: 'missing-user' };
    }

    const user = parsed as Record<string, unknown>;
    const id = user.id;

    // A JSON number that is not a safe integer has already lost digits to rounding; an id that
    // cannot be read exactly cannot name an account.
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0)
    {
        return { ok: false, reason: 'missing-user' };
    }

    const text = (value: unknown, most: number): string | undefined =>
        typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, most) : undefined;

    return {
        ok: true,
        user: {
            id: String(id),
            username: text(user.username, 64),
            firstName: text(user.first_name, 64) ?? 'Player',
            lastName: text(user.last_name, 64)
        }
    };
}
