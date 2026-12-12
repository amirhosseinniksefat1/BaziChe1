import { describe, it, expect, beforeEach } from 'vitest';

import {
    captureTelegramInitData,
    describeTelegramLaunch,
    dismissTelegramSplash,
    extractTelegramInitData,
    looksLikeTelegramLaunch,
    noteTelegramSignOut,
    readyTelegramWebApp,
    telegramInitData,
    telegramParamNames
} from '../src/lib/session-token.ts';

const now = Math.floor(Date.now() / 1000);
const launch = (queryId: string) =>
    `auth_date=${ now }&query_id=${ queryId }&user=%7B%22id%22%3A42%7D&hash=${ 'a'.repeat(64) }`;
const carried = (initData: string) => `tgWebAppData=${ encodeURIComponent(initData) }`;

describe('finding the launch data Telegram handed the page', () =>
{
    it('reads the plain hash Telegram writes', () =>
    {
        const initData = launch('one');
        expect(extractTelegramInitData({ hash: `#${ carried(initData) }&tgWebAppVersion=8.0` }))
            .toBe(initData);
    });

    it('reads a hash-router address and parameters before it', () =>
    {
        const initData = launch('two');
        expect(extractTelegramInitData({ hash: `#/app?next=%2Fapp&${ carried(initData) }` }))
            .toBe(initData);
        expect(extractTelegramInitData({ hash: `#tgWebAppVersion=8.0&${ carried(initData) }` }))
            .toBe(initData);
    });

    it('reads the search string, and the bridge ahead of the address', () =>
    {
        const initData = launch('three');
        expect(extractTelegramInitData({ search: `?${ carried(initData) }` })).toBe(initData);
        expect(extractTelegramInitData({ bridge: initData, hash: `#${ carried(launch('other')) }` }))
            .toBe(initData);
    });

    it('finds nothing where Telegram wrote nothing', () =>
    {
        expect(extractTelegramInitData({})).toBeNull();
        expect(extractTelegramInitData({ hash: '#/app', search: '?next=/app' })).toBeNull();
        expect(extractTelegramInitData({ hash: `#x${ carried(launch('four')) }` })).toBeNull();
        expect(extractTelegramInitData({ bridge: '', hash: '' })).toBeNull();
    });
});

describe('keeping the launch for the tab', () =>
{
    beforeEach(() =>
    {
        sessionStorage.clear();
        localStorage.clear();
        window.history.replaceState(null, '', '/');
    });

    it('survives the navigation that takes it out of the address', () =>
    {
        const initData = launch('kept');
        window.history.replaceState(null, '', `/#${ carried(initData) }`);
        expect(captureTelegramInitData()).toBe(initData);

        window.history.replaceState(null, '', '/sign-in');
        expect(telegramInitData()).toBe(initData);
    });

    it('a sign-out ends this launch, and a reopened Mini App is a new one', () =>
    {
        const first = launch('first');
        window.history.replaceState(null, '', `/#${ carried(first) }`);
        expect(telegramInitData()).toBe(first);

        noteTelegramSignOut();
        window.history.replaceState(null, '', '/sign-in');
        expect(telegramInitData()).toBeNull();

        const reopened = launch('reopened');
        window.history.replaceState(null, '', `/#${ carried(reopened) }`);
        expect(telegramInitData()).toBe(reopened);
    });
});

describe('describing a launch for the diagnostic beacon', () =>
{
    it('names parameters without their values, and buckets strangers as other', () =>
    {
        expect(telegramParamNames('#tgWebAppVersion=8.0&tgWebAppData=secret&next=/app'))
            .toEqual(['tgWebAppVersion', 'tgWebAppData', 'other']);
        expect(telegramParamNames('#/app')).toEqual([]);
    });

    it('tells a bridge with no user data from no launch at all', () =>
    {
        const empty = describeTelegramLaunch({
            bridge: { initData: '', platform: 'android', version: '8.0' },
            hash: '#tgWebAppVersion=8.0&tgWebAppPlatform=android'
        });
        expect(empty).toEqual({
            hasBridge: true,
            hasInitData: false,
            hashParams: ['tgWebAppVersion', 'tgWebAppPlatform'],
            searchParams: [],
            platform: 'android',
            version: '8.0'
        });
        expect(looksLikeTelegramLaunch(empty)).toBe(true);

        const none = describeTelegramLaunch({ hash: '#/app', search: '?next=/app' });
        expect(none.hasBridge).toBe(false);
        expect(looksLikeTelegramLaunch(none)).toBe(false);
    });

    it('closes platform and version to what may be logged', () =>
    {
        const described = describeTelegramLaunch({
            bridge: { initData: launch('diag'), platform: 'not a platform', version: '8.0; rm' },
            capturedNames: { hash: ['tgWebAppData', 'injected-name'], search: 'nope' }
        });
        expect(described.hasInitData).toBe(true);
        expect(described.platform).toBe('unknown');
        expect(described.version).toBeUndefined();
        expect(described.hashParams).toEqual(['tgWebAppData']);
        expect(described.searchParams).toEqual([]);
    });
});

describe('the launch splash', () =>
{
    beforeEach(() =>
    {
        sessionStorage.clear();
        localStorage.clear();
        window.history.replaceState(null, '', '/');
        document.documentElement.classList.remove('tg-launch');
        document.getElementById('tg-splash')?.remove();
        delete (window as { __bazicheDismissSplash?: unknown }).__bazicheDismissSplash;
        delete (window as { Telegram?: unknown }).Telegram;
    });

    it('comes down through the inline dismissal index.html left behind', () =>
    {
        let dismissed = 0;
        (window as { __bazicheDismissSplash?: () => void }).__bazicheDismissSplash = () =>
        {
            dismissed += 1;
        };

        dismissTelegramSplash();
        expect(dismissed).toBe(1);
    });

    it('comes down directly when the inline script never ran, and twice is fine', () =>
    {
        document.documentElement.classList.add('tg-launch');
        const splash = document.createElement('div');
        splash.id = 'tg-splash';
        document.body.append(splash);

        dismissTelegramSplash();
        dismissTelegramSplash();

        expect(document.documentElement.classList.contains('tg-launch')).toBe(false);
        expect(document.getElementById('tg-splash')).toBeNull();
    });

    it('announces ready and expands only for a page carrying a launch', () =>
    {
        const calls: string[] = [];
        (window as { Telegram?: unknown }).Telegram = {
            WebApp: {
                ready: () => calls.push('ready'),
                expand: () => calls.push('expand')
            }
        };

        // The bridge alone is every browser; without launch data nothing is asked.
        readyTelegramWebApp();
        expect(calls).toEqual([]);

        window.history.replaceState(null, '', `/#${ carried(launch('splash')) }`);
        readyTelegramWebApp();
        expect(calls).toEqual(['ready', 'expand']);
    });
});
