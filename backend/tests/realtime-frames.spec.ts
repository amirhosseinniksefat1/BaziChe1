import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';

import { isSameOrigin } from '../src/http/origin.ts';
import { admit } from '../src/realtime/admit.ts';
import { addressKey, createHandshakeLimit } from '../src/realtime/handshake-limit.ts';
import { FRAME_BUDGETS, FRAME_FLOORS, SEE_MOST, hello, nudge, parseClientFrame, presence, pulse, REALTIME_WIRE, typing } from '../src/realtime/frames.ts';

/**
 * The realtime layer's pure half: what a frame may say, and who gets to open a socket at all.
 *
 * No sockets here and no server. Everything below is a function over a string or a header, which
 * is deliberate - the parts of a realtime system that are worth testing exhaustively are exactly
 * the parts that do not need one.
 */

const request = (headers: Record<string, string>, address = '1.1.1.1') =>
    ({ headers, url: '/ws', socket: { remoteAddress: address } } as unknown as IncomingMessage);

const COOKIE = 'nura.session=abc123';

describe('same origin', () =>
{
    it('matches a host with no port against the scheme default', () =>
    {
        expect(isSameOrigin('http://example.com', 'example.com')).toBe(true);
        expect(isSameOrigin('https://example.com', 'example.com:443')).toBe(true);
        expect(isSameOrigin('wss://example.com', 'example.com:443')).toBe(true);
    });

    /**
     * The shape a real TLS deployment actually produces, and the one this test was named after.
     *
     * A browser sends `Origin: https://host` and `Host: host` - no port on either side. The implied
     * port has to come from the SCHEME for both, and the target was hardcoded to 80, so this compared
     * 443 to 80 and refused. The same-origin arm of the admission union was therefore dead in every
     * HTTPS deployment, leaving only the exact PUBLIC_ORIGIN match.
     *
     * Every https case above supplies an explicit `:443`, which is the one shape that cannot fail -
     * which is why a test titled "matches a host with no port against the scheme default" passed
     * against code that did not do that.
     *
     * One asymmetry is inherent and worth knowing rather than asserting: the Host is parsed as
     * `http://${ host }`, and `URL` NORMALISES a scheme-default port away - so `example.com:80`
     * reports `port === ''` and is indistinguishable from `example.com`. An https origin therefore
     * matches a Host of `example.com:80`. The framework's own copy builds the URL the same way and
     * behaves identically, so this is the shape of the approach rather than a divergence.
     */
    it('matches https against a host with no port, which is what a browser sends', () =>
    {
        expect(isSameOrigin('https://example.com', 'example.com')).toBe(true);
        expect(isSameOrigin('wss://example.com', 'example.com')).toBe(true);
        expect(isSameOrigin('http://example.com', 'example.com:80')).toBe(true);

        expect(isSameOrigin('http://example.com', 'example.com:443'), 'http must not match an explicit port 443').toBe(false);
    });

    it('refuses a different port, host or missing host', () =>
    {
        expect(isSameOrigin('http://example.com:3100', 'example.com:4900')).toBe(false);
        expect(isSameOrigin('http://evil.example', 'example.com')).toBe(false);
        expect(isSameOrigin('http://example.com', undefined)).toBe(false);
    });

    it('refuses the opaque origin a sandboxed frame sends', () =>
    {
        expect(isSameOrigin('null', 'example.com')).toBe(false);
    });

    it('keeps an IPv6 literal and an explicit port meaningful', () =>
    {
        expect(isSameOrigin('http://[::1]:4900', '[::1]:4900')).toBe(true);
        expect(isSameOrigin('http://[::1]:4900', '[::1]:3100')).toBe(false);
    });

    it('never throws on rubbish', () =>
    {
        expect(isSameOrigin('not a url', 'example.com')).toBe(false);
        expect(isSameOrigin('http://example.com', ':::')).toBe(false);
    });
});

describe('the handshake gate', () =>
{
    const gate = (origin: string, options: { host?: string; cookie?: string; configured?: string } = {}) =>
        admit({
            origin: options.configured ?? 'http://localhost:3100',
            secureCookies: false,
            limit: createHandshakeLimit({ max: 100 }),
            trustProxy: false
        })(origin, request({
            host: options.host ?? 'localhost:4900',
            ...(options.cookie === undefined ? {} : { cookie: options.cookie })
        }));

    it('admits the vite development case: the browser is on 3100, the api on 4900', () =>
    {
        expect(gate('http://localhost:3100', { host: 'localhost:4900', cookie: COOKIE })).toBe(true);
    });

    it('admits the built-server case, where the browser and the server share a port', () =>
    {
        // This is a browser on the built server, and it is the case a `config.origin`
        // comparison alone refuses.
        expect(gate('http://localhost:4900', { host: 'localhost:4900', cookie: COOKIE })).toBe(true);
    });

    it('refuses a foreign origin however it arrives', () =>
    {
        expect(gate('http://evil.example', { cookie: COOKIE })).toBe(false);
        expect(gate('null', { cookie: COOKIE })).toBe(false);
    });

    it('admits a cookieless handshake to the auth deadline, whatever its origin', () =>
    {
        // Inside Telegram's Mini App frame no cookie is delivered, and identity arrives as
        // the first frame's bearer token instead. A page without that token gains an
        // unidentified socket and the gateway's deadline, nothing else - there is no ambient
        // credential for a foreign origin to spend.
        expect(gate('http://localhost:4900', { host: 'localhost:4900' })).toBe(true);
        expect(gate('null', { host: 'localhost:4900' })).toBe(true);
    });

    it('reads the cookie through the http half rather than parsing one of its own', () =>
    {
        const secure = admit({
            origin: 'https://nura.games',
            secureCookies: true,
            limit: createHandshakeLimit({ max: 100 }),
            trustProxy: false
        });

        // Both names are accepted under TLS, because `readSessionToken` accepts both on purpose:
        // a server that gains TLS must not log everyone out. The point of this test is that the
        // gate calls THAT function - a second cookie parser here would be a second answer, and
        // the one that admits sockets is the one nobody would think to check.
        expect(secure('https://nura.games', request({ host: 'nura.games', cookie: '__Host-nura.session=abc' }))).toBe(true);
        expect(secure('https://nura.games', request({ host: 'nura.games', cookie: 'nura.session=abc' }))).toBe(true);
        // No session cookie at all is the cookieless case above, admitted to the deadline.
        expect(secure('https://nura.games', request({ host: 'nura.games', cookie: 'something-else=abc' }))).toBe(true);
        // A foreign origin spending a real session cookie is still refused.
        expect(secure('https://evil.example', request({ host: 'nura.games', cookie: '__Host-nura.session=abc' }))).toBe(false);
    });

    it('spends the budget per address and refuses past it, telling the monitor why', () =>
    {
        const told: (string | null)[] = [];
        const gated = admit({
            origin: 'http://localhost:3100',
            secureCookies: false,
            limit: createHandshakeLimit({ max: 2 }),
            trustProxy: false,
            told: (refusal) =>
            {
                told.push(refusal);
            }
        });
        const one = request({ host: 'localhost:4900', cookie: COOKIE }, '9.9.9.9');
        const two = request({ host: 'localhost:4900', cookie: COOKIE }, '8.8.8.8');

        expect(gated('http://localhost:4900', one)).toBe(true);
        expect(gated('http://localhost:4900', one)).toBe(true);
        expect(gated('http://localhost:4900', one)).toBe(false);

        // A different address has its own budget, which is the point of keying on one.
        expect(gated('http://localhost:4900', two)).toBe(true);
        expect(told).toEqual([null, null, 'budget', null]);
    });
});

describe('the handshake budget', () =>
{
    it('opens a fresh window once the old one has passed', () =>
    {
        let at = 1_000_000;
        const limit = createHandshakeLimit({ max: 2, windowMs: 60_000, now: () => at });

        expect(limit.take('a')).toBe(true);
        expect(limit.take('a')).toBe(true);
        expect(limit.take('a')).toBe(false);

        at += 60_000;
        expect(limit.take('a')).toBe(true);
    });

    it('counts a whole IPv6 /64 as one address, so a host cannot rotate through its own block', () =>
    {
        const limit = createHandshakeLimit({ max: 2 });

        expect(addressKey('2001:db8:aa:bb:1::1')).toBe(addressKey('2001:0db8:00aa:00bb:ffff::9'));
        expect(addressKey('::ffff:9.9.9.9')).toBe('9.9.9.9');
        expect(limit.take('2001:db8:aa:bb::1')).toBe(true);
        expect(limit.take('2001:db8:aa:bb::2')).toBe(true);
        expect(limit.take('2001:db8:aa:bb::3')).toBe(false);
        expect(limit.take('2001:db8:aa:cc::1')).toBe(true);
    });

    it('holds a bounded number of addresses however many arrive inside one window', () =>
    {
        const limit = createHandshakeLimit({ max: 1 });

        for (let index = 0; index < 5000; index += 1)
        {
            limit.take(`10.0.${ Math.floor(index / 256) }.${ index % 256 }`);
        }

        expect(limit.take('10.0.0.0')).toBe(true);
        expect(limit.take('10.0.19.135')).toBe(false);
    });

    it('trusts only the address the proxy appended, never one the client wrote', () =>
    {
        const gated = admit({
            origin: 'http://localhost:3100',
            secureCookies: false,
            limit: createHandshakeLimit({ max: 1 }),
            trustProxy: true
        });
        const forged = (lie: string) => request({ host: 'localhost:4900', cookie: COOKIE, 'x-forwarded-for': `${ lie }, 7.7.7.7` }, '10.0.0.1');

        expect(gated('http://localhost:4900', forged('1.1.1.1'))).toBe(true);
        expect(gated('http://localhost:4900', forged('2.2.2.2'))).toBe(false);
    });
});

describe('server frames', () =>
{
    it('carries the transport version in the payload, not a subprotocol', () =>
    {
        const frame = hello(1, 'alex', 1_700_000_000_000);
        expect(frame).toEqual({ v: 1, t: 'hello', n: 1, rt: REALTIME_WIRE, self: 'alex', at: 1_700_000_000_000 });
    });

    it('omits the conversation from a nudge that is not about one', () =>
    {
        expect(nudge(2, 'social', 5)).toEqual({ v: 1, t: 'nudge', n: 2, scope: 'social', at: 5 });
        expect(nudge(3, 'chat', 5, 'c-1')).toEqual({ v: 1, t: 'nudge', n: 3, scope: 'chat', id: 'c-1', at: 5 });
    });

    it('says how busy the games are in numbers, and names nobody and no table', () =>
    {
        const games = [{ game: 'ludo', status: 'available' as const, playing: 3, tables: 1 }];
        const frame = pulse(5, { games, watching: 'a-mark' });

        expect(frame).toEqual({ v: 1, t: 'pulse', n: 5, games, watching: 'a-mark' });
    });

    it('carries the notice standing as its id, its two lines and its end, and nothing when none stands', () =>
    {
        const notice = { id: 'n-1', en: 'Back at ten', fa: 'ساعت ده برمی‌گردیم', until: '2026-10-22T22:00:00.000Z' };

        expect(pulse(6, { games: [], watching: 'a-mark', notice })).toEqual({ v: 1, t: 'pulse', n: 6, games: [], watching: 'a-mark', notice });
        expect('notice' in pulse(7, { games: [], watching: 'a-mark' })).toBe(false);
    });

    it('never says anything about a message, which is the whole design', () =>
    {
        const frames = [
            hello(1, 'alex', 0),
            presence(2, true, [{ who: 'sara.k', state: 'online', since: 0 }]),
            nudge(3, 'chat', 0, 'c-1'),
            typing(4, 'sara.k', 'c-1'),
            pulse(5, { games: [{ game: 'ludo', status: 'available', playing: 3, tables: 1 }], watching: 'a-mark' })
        ];

        // `n` is a per-connection delivery ordinal for gap detection. It is NOT the e2ee `seq`,
        // which the AAD binds and this gateway cannot see - so no frame may carry one, or
        // something downstream will eventually trust it.
        for (const frame of frames)
        {
            const keys = Object.keys(frame);
            for (const forbidden of ['seq', 'epoch', 'messageId', 'clientAt', 'body', 'payload', 'text'])
            {
                expect(keys, forbidden).not.toContain(forbidden);
            }
        }
    });
});

describe('client frames', () =>
{
    it('accepts exactly the three it knows', () =>
    {
        expect(parseClientFrame('{"v":1,"t":"sync"}')).toEqual({ t: 'sync' });
        expect(parseClientFrame('{"v":1,"t":"presence","state":"away"}')).toEqual({ t: 'presence', state: 'away' });
        expect(parseClientFrame('{"v":1,"t":"typing","id":"c-1"}')).toEqual({ t: 'typing', id: 'c-1' });
    });

    it('accepts a play and a ping, and leaves the play itself to the match schema', () =>
    {
        expect(parseClientFrame('{"v":1,"t":"play","match":"m-1","key":"k-1","rev":3,"play":{"kind":"ludo","verb":"roll"}}'))
            .toEqual({ t: 'play', match: 'm-1', key: 'k-1', rev: 3, play: { kind: 'ludo', verb: 'roll' } });
        expect(parseClientFrame('{"v":1,"t":"play","match":"m-1","key":"k-1","play":{"kind":"ludo","verb":"roll"}}'))
            .toEqual({ t: 'play', match: 'm-1', key: 'k-1', play: { kind: 'ludo', verb: 'roll' } });
        expect(parseClientFrame('{"v":1,"t":"ping"}')).toEqual({ t: 'ping' });
    });

    it('refuses a play with no key, a negative revision, a play that is not an object, or a stray field', () =>
    {
        expect(parseClientFrame('{"v":1,"t":"play","match":"m-1","play":{"kind":"ludo"}}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"play","match":"m-1","key":"k","rev":-1,"play":{"kind":"ludo"}}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"play","match":"m-1","key":"k","play":[1]}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"play","match":"m-1","key":"k","play":{},"die":6}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"ping","at":1}')).toBeNull();
    });

    it('accepts the people a page shows, up to the most a frame may name, and nothing else in their place', () =>
    {
        const many = (count: number) => JSON.stringify({ v: 1, t: 'see', who: Array.from({ length: count }, (_, index) => `p-${ index }`) });

        expect(parseClientFrame('{"v":1,"t":"see","who":["sara.k","reza.t"]}')).toEqual({ t: 'see', who: ['sara.k', 'reza.t'] });
        expect(parseClientFrame('{"v":1,"t":"see","who":[]}'), 'a page that shows nobody').toEqual({ t: 'see', who: [] });
        expect(parseClientFrame(many(SEE_MOST))).toMatchObject({ t: 'see' });
        expect(parseClientFrame(many(SEE_MOST + 1))).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"see","who":["sara.k",7]}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"see","who":[""]}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"see","who":"sara.k"}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"see","who":[],"also":1}')).toBeNull();
        expect(many(SEE_MOST).length, 'a frame of the most people a page may name is refused for its size').toBeLessThan(4096);
    });

    /**
     * The gateway floors a kind it has no number for at a second, and the browser paces only by the
     * numbers it is given. A kind left out of both tables is one the browser sends as fast as it
     * likes and the gateway quietly drops, so every kind is in exactly one of them.
     */
    it('holds every kind a page sends to a floor or to a budget, never to the gateway\'s own guess', () =>
    {
        const source = readFileSync(new URL('../src/realtime/frames.ts', import.meta.url), 'utf8');
        const from = source.indexOf('const SHAPES');
        const kinds = [...source.slice(from, source.indexOf('});', from)).matchAll(/^\s+(\w+): new Set\(/gm)].map((match) => match[1]);

        expect(kinds).toContain('see');
        expect(kinds.filter((kind) => Object.hasOwn(FRAME_FLOORS, kind) === Object.hasOwn(FRAME_BUDGETS, kind)), 'held to both, or to neither').toEqual([]);
    });

    it('refuses an unknown key rather than reading the parts it recognises', () =>
    {
        expect(parseClientFrame('{"v":1,"t":"sync","extra":1}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"typing","id":"c-1","as":"sara.k"}')).toBeNull();
    });

    it('refuses a wrong version, an unknown type and a wrong value', () =>
    {
        expect(parseClientFrame('{"v":2,"t":"sync"}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"subscribe"}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"presence","state":"playing"}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"typing","id":""}')).toBeNull();
    });

    it('refuses a resume frame like any unknown verb', () =>
    {
        expect(parseClientFrame('{"v":1,"t":"resume","match":"m-1","rev":0}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"resume","match":"m-1"}')).toBeNull();
        expect(parseClientFrame('{"v":1,"t":"resume"}')).toBeNull();
    });

    it('has no frame for a team: forming one is asked over HTTP and rung, never sent on the socket', () =>
    {
        for (const kind of ['party', 'parties', 'party-invite', 'party-accept', 'party-decline', 'party-leave', 'invite', 'team'])
        {
            expect(parseClientFrame(JSON.stringify({ v: 1, t: kind })), kind).toBeNull();
            expect(parseClientFrame(JSON.stringify({ v: 1, t: kind, id: 'mina', game: 'hokm' })), kind).toBeNull();
            expect(parseClientFrame(JSON.stringify({ v: 1, t: kind, party: '3f0e3c2a-1111-4222-8333-444455556666' })), kind).toBeNull();
        }

        expect(parseClientFrame(JSON.stringify({ v: 1, t: 'sync', party: 'x' }))).toBeNull();
        expect(nudge(7, 'me', 5, 'party')).toEqual({ v: 1, t: 'nudge', n: 7, scope: 'me', id: 'party', at: 5 });
    });

    it('never throws, whatever arrives', () =>
    {
        for (const rubbish of ['', 'null', '[]', '"a string"', '{', '{"v":1}', '42', 'undefined'])
        {
            expect(parseClientFrame(rubbish)).toBeNull();
        }
    });

    /**
     * The eight cases above are all malformed JSON or wrong types, and every one of them misses the
     * way this function actually threw: a `t` that names a member of `Object.prototype`.
     *
     * The shape table was an object literal, so `SHAPES['toString']` answered with a FUNCTION rather
     * than `undefined`; the `=== undefined` guard passed and `allowed.has(key)` threw a TypeError out
     * of the one function this file promises is total. It did not even surface as itself - it left
     * `onMessage`, became a 1011 "Internal frame error", and 1011 is not terminal on the client, so a
     * legitimate client reconnected into the same crash and the designed 4400 never happened.
     *
     * Twenty-three bytes, from any signed-in socket.
     */
    it('refuses a frame kind that names something on Object.prototype', () =>
    {
        const inherited = [
            'toString', 'constructor', 'valueOf', 'hasOwnProperty', 'isPrototypeOf',
            'propertyIsEnumerable', 'toLocaleString', '__proto__',
            '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__'
        ];

        for (const kind of inherited)
        {
            expect(
                () => parseClientFrame(JSON.stringify({ v: 1, t: kind })),
                `a frame naming ${ kind } threw instead of being refused`
            ).not.toThrow();

            expect(parseClientFrame(JSON.stringify({ v: 1, t: kind }))).toBeNull();
        }
    });

    it('refuses a frame too large to be one of ours', () =>
    {
        expect(parseClientFrame(`{"v":1,"t":"typing","id":"${ 'x'.repeat(5000) }"}`)).toBeNull();
    });
});
