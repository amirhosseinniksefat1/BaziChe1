import { forget, remember } from './storage.ts';
import {
    captureTelegramInitData,
    extractTelegramInitData,
    INIT_DATA_KEY,
    LAUNCH_PARAMS_KEY,
    SIGNED_OUT_KEY,
    tab
} from './telegram-capture.ts';

// Re-exported so existing callers and tests keep one import site; the definitions live
// in telegram-capture.ts, which the entry module can afford to import statically.
export { captureTelegramInitData, extractTelegramInitData };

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

/** The parameter names Telegram writes, and the one bucket everything else falls into. */
const TELEGRAM_PARAM_NAMES = new Set([
    'tgWebAppData', 'tgWebAppVersion', 'tgWebAppPlatform', 'tgWebAppThemeParams',
    'tgWebAppStartParam', 'tgWebAppShowSettings', 'tgWebAppBotInline', 'tgWebAppFullscreen'
]);

const TELEGRAM_PLATFORMS = new Set(['android', 'ios', 'macos', 'tdesktop', 'web', 'weba', 'webk']);

/**
 * The parameter names in one address part, closed to the Telegram vocabulary.
 *
 * Names alone, and a name Telegram did not write is reported as `other` rather than
 * itself: the beacon this feeds is logged whole on the server, and an address is not a
 * place to let a stranger write into that log.
 */
export function telegramParamNames(part: string): string[]
{
    const names: string[] = [];
    for (const segment of part.split(/[?&#]/))
    {
        const at = segment.indexOf('=');
        if (at <= 0)
        {
            continue;
        }
        const raw = segment.slice(0, at);
        const name = TELEGRAM_PARAM_NAMES.has(raw) ? raw : 'other';
        if (!names.includes(name) && names.length < 12)
        {
            names.push(name);
        }
    }
    return names;
}

export interface TelegramLaunchDiagnostic
{
    hasBridge: boolean;
    hasInitData: boolean;
    hashParams: string[];
    searchParams: string[];
    platform?: string;
    version?: string;
}

export interface TelegramLaunchSources2
{
    bridge?: { initData?: unknown; platform?: unknown; version?: unknown } | undefined;
    hash?: string;
    search?: string;
    capturedNames?: { hash?: unknown; search?: unknown } | undefined;
    cachedInitData?: string | null;
}

const closedNames = (value: unknown): string[] =>
    Array.isArray(value)
        ? [...new Set(value.filter((name): name is string =>
            typeof name === 'string' && (TELEGRAM_PARAM_NAMES.has(name) || name === 'other')))].slice(0, 12)
        : [];

/**
 * What this launch looks like, in the only terms the diagnostic beacon may say.
 *
 * Pure over its sources so the shapes are testable: bridge present with empty initData
 * (a launch that carries no user), parameters in the address with no bridge (the bridge
 * script did not run), and nothing at all (not a Mini App launch, or an old bundle).
 */
export function describeTelegramLaunch(sources: TelegramLaunchSources2): TelegramLaunchDiagnostic
{
    const bridge = sources.bridge;
    const hashParams = [...new Set([
        ...telegramParamNames(sources.hash ?? ''),
        ...closedNames(sources.capturedNames?.hash)
    ])].slice(0, 12);
    const searchParams = [...new Set([
        ...telegramParamNames(sources.search ?? ''),
        ...closedNames(sources.capturedNames?.search)
    ])].slice(0, 12);
    const platform = typeof bridge?.platform === 'string'
        ? (TELEGRAM_PLATFORMS.has(bridge.platform) ? bridge.platform : 'unknown')
        : undefined;
    const version = typeof bridge?.version === 'string' && /^[0-9]+(\.[0-9]+)*$/.test(bridge.version)
        ? bridge.version.slice(0, 16)
        : undefined;

    return {
        hasBridge: bridge !== undefined && bridge !== null,
        hasInitData: extractTelegramInitData({
            bridge: bridge?.initData,
            hash: sources.hash,
            search: sources.search
        }) !== null || (sources.cachedInitData !== null && sources.cachedInitData !== undefined
            && sources.cachedInitData !== ''),
        hashParams,
        searchParams,
        ...(platform === undefined ? {} : { platform }),
        ...(version === undefined ? {} : { version })
    };
}

/** Whether this page shows any sign of being a Mini App launch at all. */
export function looksLikeTelegramLaunch(diagnostic: TelegramLaunchDiagnostic): boolean
{
    return diagnostic.hasBridge || diagnostic.hasInitData
        || [...diagnostic.hashParams, ...diagnostic.searchParams]
            .some((name) => name.startsWith('tgWebApp'));
}

/** This launch as the page can currently see it, captured names and tab cache included. */
export function telegramLaunchDiagnostic(): TelegramLaunchDiagnostic
{
    if (typeof window === 'undefined')
    {
        return { hasBridge: false, hasInitData: false, hashParams: [], searchParams: [] };
    }

    let capturedNames: TelegramLaunchSources2['capturedNames'];
    try
    {
        const raw = tab.read(LAUNCH_PARAMS_KEY);
        capturedNames = raw === null ? undefined : JSON.parse(raw) as TelegramLaunchSources2['capturedNames'];
    }
    catch
    {
        capturedNames = undefined;
    }

    return describeTelegramLaunch({
        bridge: (window as { Telegram?: { WebApp?: TelegramLaunchSources2['bridge'] } }).Telegram?.WebApp,
        hash: window.location.hash,
        search: window.location.search,
        capturedNames,
        cachedInitData: tab.read(INIT_DATA_KEY)
    });
}
