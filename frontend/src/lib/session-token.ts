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
 * The signed launch data Telegram handed this page, or null outside a Mini App.
 *
 * Read from `Telegram.WebApp.initData` when the bridge script is present, and from the
 * `tgWebAppData` launch parameter Telegram puts in the URL hash when it is not - which is the
 * ordinary case here, since this page loads no third-party script. The string is opaque to
 * this side: it is sent to the server exactly as received and verified there against the bot
 * token. Nothing in it is trusted, displayed, or parsed here.
 */
export function telegramInitData(): string | null
{
    if (typeof window === 'undefined')
    {
        return null;
    }

    const bridge = (window as { Telegram?: { WebApp?: { initData?: unknown } } }).Telegram?.WebApp?.initData;
    if (typeof bridge === 'string' && bridge !== '')
    {
        return bridge;
    }

    try
    {
        const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : window.location.hash;
        const data = new URLSearchParams(hash).get('tgWebAppData');
        return data === null || data === '' ? null : data;
    }
    catch
    {
        return null;
    }
}
