import { forget, remember } from './storage.ts';

/**
 * The session token this browser holds itself, for the frame where the cookie never arrives.
 *
 * Inside Telegram's Mini App the session cookie is set and then not delivered back, so the
 * server also answers sign-in with the token in the body and this browser keeps it here,
 * sending it as `Authorization: Bearer` and as the first realtime frame. It is the same token
 * the cookie carries - one session, two ways of presenting it - and it is dropped on sign-out
 * with everything else the session held.
 */
const KEY = 'nura.session-token';

/**
 * The launch data for THIS tab, and the launch an explicit sign-out ended.
 *
 * sessionStorage, never localStorage: initData is a signed credential with an hour to live,
 * and the tab is exactly its lifetime. It is kept at all because the first navigation inside
 * the app - and the full page load a sign-out performs - can take the launch parameters out
 * of the address before the session store has read them, which left a signed-out Mini App
 * staring at the wallet page with no way back in but a guest key.
 */
const INIT_DATA_KEY = 'nura.telegram-init-data';
const SIGNED_OUT_KEY = 'nura.telegram-signed-out';

/** Which account a Telegram exchange last established here, so a launch is not re-exchanged. */
const TELEGRAM_ACCOUNT_KEY = 'nura.telegram-account';

export function sessionToken(): string | null
{
    try
    {
        const held = localStorage.getItem(KEY);
        return held === null || held === '' ? null : held;
    }
    catch
    {
        return null;
    }
}

export function keepSessionToken(token: string | undefined)
{
    if (token !== undefined && token !== '')
    {
        remember(KEY, token);
    }
}

export function forgetSessionToken()
{
    forget(KEY);
}

const tab = {
    read(key: string): string | null
    {
        try
        {
            const held = sessionStorage.getItem(key);
            return held === null || held === '' ? null : held;
        }
        catch
        {
            return null;
        }
    },

    write(key: string, value: string)
    {
        try
        {
            sessionStorage.setItem(key, value);
        }
        catch
        {
            // A browser that refuses storage still has the address this launch arrived on.
        }
    },

    drop(key: string)
    {
        try
        {
            sessionStorage.removeItem(key);
        }
        catch
        {
            return;
        }
    }
};

/**
 * The `tgWebAppData` value inside one address part, however the router has dressed it.
 *
 * Telegram puts the launch parameters in the hash as a plain query string, but a hash-router
 * shape (`#/app?tgWebAppData=...`), a search string, or parameters before it all have to read
 * the same: find the parameter wherever a `?`, `&` or `#` introduces it and let
 * URLSearchParams do the one decode Telegram's encoding asks for. The value it returns is the
 * raw initData query string, byte for byte what the server verifies.
 */
function launchDataIn(part: string): string | null
{
    const at = part.indexOf('tgWebAppData=');
    if (at === -1 || (at > 0 && !'?&#'.includes(part[at - 1])))
    {
        return null;
    }

    try
    {
        const data = new URLSearchParams(part.slice(at)).get('tgWebAppData');
        return data === null || data === '' ? null : data;
    }
    catch
    {
        return null;
    }
}

export interface TelegramLaunchSources
{
    bridge?: unknown;
    hash?: string;
    search?: string;
}

/** The signed launch data in these sources, or null when none of them carries it. */
export function extractTelegramInitData(sources: TelegramLaunchSources): string | null
{
    if (typeof sources.bridge === 'string' && sources.bridge !== '')
    {
        return sources.bridge;
    }

    return launchDataIn(sources.hash ?? '') ?? launchDataIn(sources.search ?? '');
}

/**
 * Whether cached launch data is still worth sending. The server refuses anything over an
 * hour old; a copy kept past that only earns a refusal, so it is dropped here instead.
 * `auth_date` is read for its age alone - nothing in initData is trusted on this side.
 */
function fresh(initData: string): boolean
{
    const authDate = Number(new URLSearchParams(initData).get('auth_date'));
    return Number.isInteger(authDate) && authDate > 0
        && Date.now() / 1000 - authDate < 55 * 60;
}

/**
 * Captures this launch's initData before anything can navigate it away, and answers it.
 *
 * Called at the top of the entry module, ahead of the router: the address a Mini App opens
 * on is the only place Telegram writes the launch parameters, and a route change, a redirect
 * through a guard, or the page load after sign-out can each replace that address. A launch
 * found in the address replaces the tab's copy - reopening the Mini App is a new launch, and
 * it must sign in again even after an explicit sign-out in the same tab. With nothing in the
 * address, the tab's copy is what remains.
 */
export function captureTelegramInitData(): string | null
{
    if (typeof window === 'undefined')
    {
        return null;
    }

    const bridge = (window as { Telegram?: { WebApp?: { initData?: unknown } } }).Telegram?.WebApp?.initData;
    const launched = extractTelegramInitData({
        bridge,
        hash: window.location.hash,
        search: window.location.search
    });

    if (launched !== null)
    {
        tab.write(INIT_DATA_KEY, launched);
        return launched;
    }

    const kept = tab.read(INIT_DATA_KEY);
    if (kept !== null && !fresh(kept))
    {
        tab.drop(INIT_DATA_KEY);
        tab.drop(SIGNED_OUT_KEY);
        return null;
    }
    return kept;
}

/**
 * The launch data a sign-in may spend, or null outside a Mini App - and null for the launch
 * an explicit sign-out in this tab already ended, so signing out inside Telegram sticks
 * until the Mini App is reopened and Telegram issues a fresh launch.
 */
export function telegramInitData(): string | null
{
    const initData = captureTelegramInitData();
    return initData === null || initData === tab.read(SIGNED_OUT_KEY) ? null : initData;
}

/** Remembers that this launch was signed out of on purpose; see `telegramInitData`. */
export function noteTelegramSignOut()
{
    const initData = captureTelegramInitData();
    if (initData !== null)
    {
        tab.write(SIGNED_OUT_KEY, initData);
    }
}

/** The account the last Telegram exchange established in this browser, if any. */
export function telegramAccountId(): string | null
{
    try
    {
        const held = localStorage.getItem(TELEGRAM_ACCOUNT_KEY);
        return held === null || held === '' ? null : held;
    }
    catch
    {
        return null;
    }
}

export function keepTelegramAccountId(accountId: string)
{
    remember(TELEGRAM_ACCOUNT_KEY, accountId);
}
