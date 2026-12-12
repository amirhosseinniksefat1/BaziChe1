import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { verifyTelegramInitData } from '../src/domains/identity/telegram.ts';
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
