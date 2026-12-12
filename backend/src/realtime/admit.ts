import type { IncomingMessage } from 'node:http';

import { readSessionToken } from '../http/auth.ts';
import { isOurs } from '../http/origin.ts';
import type { HandshakeLimit } from './handshake-limit.ts';

export interface AdmitOptions
{
    /** `PUBLIC_ORIGIN`: the origin the browser is really on. Configuration, never a header. */
    origin: string;

    secureCookies: boolean;
    limit: HandshakeLimit;
    trustProxy: boolean;

    /** Told what the gate decided: why it refused, or null for an upgrade it let through. */
    told?(refusal: 'origin' | 'budget' | 'cookie' | null): void;
}

/**
 * The handshake gate. Synchronous, because the framework's is.
 *
 * `verifyOrigin` is typed `=> boolean` and consumed directly, so an `async` gate would return a
 * truthy Promise and admit everyone. TypeScript refuses to let that be written here, and this
 * function stays synchronous so it stays that way.
 *
 * It cannot look a session up - that needs the database - so it checks only what the handshake
 * carries. A session cookie present is the ordinary browser's way in. No cookie is the Telegram
 * Mini App's: inside that frame the cookie is never delivered, and the framework writes no
 * `Sec-WebSocket-Protocol` back, so a token offered as a subprotocol would fail the handshake in
 * the browser - the client instead sends its session token as the first frame (`auth`), and the
 * gateway holds the socket unidentified, saying nothing, until that frame names a live session
 * or the deadline closes it 4401. Whether either credential names a live session is settled
 * after the 101.
 *
 * Three refusals, in cost order:
 *
 * 1. The origin union. `isSameOrigin` alone breaks the QA run, where the browser is on
 *    `localhost:4900` and `PUBLIC_ORIGIN` is `localhost:3100`; `config.origin` alone breaks it
 *    the other way, where the browser and the server share `:4900`. Both are ordinary
 *    deployments, so the gate is the union and is no weaker than the framework's default.
 * 2. A missing or opaque Origin is refused for a cookie handshake. The origin check exists
 *    because a cookie is ambient - another site can spend it - while a token in a frame is
 *    not: a page that does not hold the token gains an unidentified socket and a deadline,
 *    nothing else. So a cookieless handshake is admitted to the deadline whatever its Origin.
 * 3. The handshake budget, which is the only meter an upgraded request ever passes.
 */
export function admit(options: AdmitOptions): (origin: string | null, request: IncomingMessage) => boolean
{
    const decided = (refusal: 'origin' | 'budget' | 'cookie' | null) =>
    {
        options.told?.(refusal);
        return refusal === null;
    };

    return (origin, request) =>
    {
        const address = clientAddress(request, options.trustProxy);
        if (!options.limit.take(address))
        {
            return decided('budget');
        }

        if (readSessionToken(toWebRequest(request), options.secureCookies) === null)
        {
            // No ambient credential to protect: identity, if any, arrives in the first frame.
            return decided(null);
        }

        if (origin === null || origin === 'null' || !isOurs(origin, request.headers.host, options.origin))
        {
            return decided('origin');
        }

        return decided(null);
    };
}

/**
 * The address a handshake is budgeted against.
 *
 * `trustProxy` mirrors `apiRateLimit`'s production rule. Behind a proxy without it the whole
 * fleet keys on the proxy and the budget becomes one global bucket; in front of one WITH it,
 * anybody can set the header and own somebody else's bucket.
 */
function clientAddress(request: IncomingMessage, trustProxy: boolean)
{
    if (trustProxy)
    {
        const forwarded = request.headers['x-forwarded-for'];
        const joined = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
        const address = joined?.split(',').at(-1)?.trim();
        if (address !== undefined && address !== '')
        {
            return address;
        }
    }
    return request.socket.remoteAddress ?? 'unknown';
}

/**
 * The cookie header as something `readSessionToken` can read.
 *
 * A `Request` rather than a hand-rolled cookie parse, so the socket path and the HTTP path agree
 * about which cookie name is in force - `__Host-nura.session` under TLS and `nura.session`
 * without it. Two parsers would be two answers.
 */
export function toWebRequest(request: IncomingMessage)
{
    const headers = new Headers();
    const cookie = request.headers.cookie;
    if (cookie !== undefined)
    {
        headers.set('cookie', cookie);
    }
    const authorization = request.headers.authorization;
    if (authorization !== undefined)
    {
        headers.set('authorization', authorization);
    }
    return new Request(`http://${ request.headers.host ?? 'local' }${ request.url ?? '/ws' }`, { headers });
}
