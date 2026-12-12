import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import type { DataSource } from 'typeorm';

import { buildApp } from '../src/app.ts';
import { verifyTelegramInitData } from '../src/domains/identity/telegram.ts';
import type { ServerConfig } from '../src/env.ts';
import type { Ports } from '../src/ports.ts';
import { readSessionToken } from '../src/http/auth.ts';
import { parseClientFrame } from '../src/realtime/frames.ts';

const TOKEN = '123456:test-bot-token';
const NOW = 1_800_000_000;

const signed = (fields: Record<string, string>, token = TOKEN): string =>
{
    const checkString = Object.entries(fields)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([key, value]) => `${ key }=${ value }`)
        .join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(token).digest();
    const hash = createHmac('sha256', secret).update(checkString).digest('hex');
    const params = new URLSearchParams({ ...fields, hash });
    return params.toString();
};

const user = JSON.stringify({ id: 9_876_543_210, first_name: 'Amir', last_name: 'Sefat', username: 'amirsefat' });

describe('telegram initData verification', () =>
{
    it('accepts a launch Telegram signed, id past 32 bits intact', () =>
    {
        const verdict = verifyTelegramInitData(
            signed({ auth_date: String(NOW - 60), query_id: 'AAE1', user }),
            TOKEN,
            NOW
        );

        expect(verdict).toEqual({
            ok: true,
            user: { id: '9876543210', username: 'amirsefat', firstName: 'Amir', lastName: 'Sefat' }
        });
    });

    it('refuses a tampered user under the original hash', () =>
    {
        const launch = signed({ auth_date: String(NOW), user });
        const tampered = launch.replace('Amir', 'Mallory');

        expect(verifyTelegramInitData(tampered, TOKEN, NOW)).toEqual({ ok: false, reason: 'hash-mismatch' });
    });

    it('refuses a launch signed by another bot', () =>
    {
        const launch = signed({ auth_date: String(NOW), user }, '999999:another-bot');

        expect(verifyTelegramInitData(launch, TOKEN, NOW)).toEqual({ ok: false, reason: 'hash-mismatch' });
    });

    it('refuses a stale launch however valid its hash', () =>
    {
        const launch = signed({ auth_date: String(NOW - 3601), user });

        expect(verifyTelegramInitData(launch, TOKEN, NOW)).toEqual({ ok: false, reason: 'stale' });
    });

    it('refuses a launch with no user in it', () =>
    {
        const launch = signed({ auth_date: String(NOW), query_id: 'AAE1' });

        expect(verifyTelegramInitData(launch, TOKEN, NOW)).toEqual({ ok: false, reason: 'missing-user' });
    });

    it('refuses malformed input without throwing', () =>
    {
        for (const junk of ['', 'hash=zz', 'a', 'a=1&a=2', '%=%'])
        {
            expect(verifyTelegramInitData(junk, TOKEN, NOW).ok, junk).toBe(false);
        }
    });
});

describe('the bearer way in', () =>
{
    it('reads Authorization: Bearer ahead of any cookie', () =>
    {
        const request = new Request('http://local/api/auth/me', {
            headers: { authorization: 'Bearer token-from-telegram', cookie: '__Host-nura.session=cookie-token' }
        });

        expect(readSessionToken(request, true)).toBe('token-from-telegram');
    });

    it('still reads the cookie when no bearer token is sent', () =>
    {
        const request = new Request('http://local/api/auth/me', {
            headers: { cookie: '__Host-nura.session=cookie-token' }
        });

        expect(readSessionToken(request, true)).toBe('cookie-token');
    });

    it('parses an auth frame carrying a session token, and nothing looser', () =>
    {
        const token = 'a'.repeat(43);
        expect(parseClientFrame(JSON.stringify({ v: 1, t: 'auth', token }))).toEqual({ t: 'auth', token });
        expect(parseClientFrame(JSON.stringify({ v: 1, t: 'auth', token: 'short' }))).toBeNull();
        expect(parseClientFrame(JSON.stringify({ v: 1, t: 'auth', token, extra: 1 }))).toBeNull();
    });
});

describe('the telegram launch diagnostic beacon', () =>
{
    const silent = {
        info: () => undefined, warn: () => undefined, error: () => undefined,
        debug: () => undefined, trace: () => undefined, fatal: () => undefined,
        child: () => silent
    } as unknown as Parameters<typeof buildApp>[0]['log'];
    const config = {
        port: 0, env: 'test', databaseUrl: '', databasePoolMax: 1,
        origin: 'http://localhost:3100', chainId: '', rpcUrl: '', servePages: false
    } as unknown as ServerConfig;

    const post = (told: unknown[], body: unknown) => buildApp({
        db: { isInitialized: true, query: () => Promise.resolve([]) } as unknown as DataSource,
        config,
        log: silent,
        ports: { identity: { noteTelegramLaunch: (diagnostic: unknown) => told.push(diagnostic) } } as unknown as Ports
    }).handle(new Request('http://local/api/auth/telegram-diagnostic', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost:3100' },
        body: JSON.stringify(body)
    }));

    it('logs names and booleans whole, and answers an empty ack', async () =>
    {
        const told: unknown[] = [];
        const diagnostic = {
            hasBridge: true, hasInitData: false, exchangeAttempted: false,
            hashParams: ['tgWebAppVersion', 'tgWebAppPlatform'], searchParams: [],
            platform: 'android', version: '8.0'
        };
        const response = await post(told, diagnostic);
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({});
        expect(told).toEqual([diagnostic]);
    });

    it('refuses a value smuggled into a name, platform or version field', async () =>
    {
        const told: unknown[] = [];
        for (const body of [
            { hasBridge: true, hasInitData: false, exchangeAttempted: false,
                hashParams: ['tgWebAppData=secret'], searchParams: [] },
            { hasBridge: true, hasInitData: false, exchangeAttempted: false,
                hashParams: [], searchParams: [], platform: 'android; secret' },
            { hasBridge: true, hasInitData: false, exchangeAttempted: false,
                hashParams: [], searchParams: [], version: '8.0 secret' }
        ])
        {
            expect((await post(told, body)).status).toBeGreaterThanOrEqual(400);
        }
        expect(told).toEqual([]);
    });
});
