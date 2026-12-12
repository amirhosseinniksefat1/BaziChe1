import { createHash } from 'node:crypto';

import { BadRequestError, ConflictError, HttpError, UnauthorizedError } from '@azerothjs/http';
import type { DataSource } from 'typeorm';

import type { Principal } from '../../http/auth.ts';
import type { GrantedRole } from '../admin/roles.ts';
import { hashToken, isAddress, mintNonce, mintToken, normalizeAddress } from '../../lib/crypto.ts';
import { firstRow, rowsOf } from '../../lib/rows.ts';
import { Avatar } from '../../entities/avatar.entity.ts';
import { SiweNonce } from '../../entities/siwe-nonce.entity.ts';
import { Suspension } from '../../entities/suspension.entity.ts';
import { User } from '../../entities/user.entity.ts';
import { AVATAR_MAX_BYTES, avatarHashOf, avatarUrl, sniffAvatar } from './avatar.ts';
import { candidatesFor, checkHandle, handleFromAddress, normalizeHandle } from './handle.ts';
import { signInText, verifySignature } from './signature.ts';
import { verifyTelegramInitData } from './telegram.ts';
import { PROFILE_LOOKS, chosenIn, type ProfileLooks } from '../shop/looks.ts';

/** Five minutes. A signature older than this is refused however valid it is. */
const NONCE_TTL_MS = 5 * 60 * 1000;


/** How many suffixed handles to try before giving up and telling the caller to pick another. */
const HANDLE_ATTEMPTS = 8;

export interface IdentityConfig
{
    /** The origin the browser is really on. Configuration, never a request header. */
    origin: string;
    chainId: string;
    rpcUrl: string;
    sessionTtlSeconds: number;
    vault: string;

    /** The Telegram bot token initData is verified against. Empty: Telegram sign-in is off. */
    telegramBotToken: string;

    /**
     * A line for the server's log, as `services.ts` notes its own. Telegram sign-in outcomes
     * are said here - reason codes only, never initData, a hash, or a Telegram id - because
     * the client swallows the refusal and the request log alone cannot tell an unconfigured
     * bot from a launch signed by another one.
     */
    note?: (event: string, fields: Record<string, unknown>, level?: 'info' | 'warn') => void;
}

interface UserRow
{
    id: string;
    handle: string;
    display_name: string;
    bio: string;
    hue: number;
    is_minor: boolean;
    is_suspended: boolean;
}

export interface ProfileRow extends UserRow, ProfileLooks
{
    avatar: string | null;

    created_at: Date;

    /** The most recently used linked wallet. */
    address: string | null;

    staff_role: GrantedRole | null;
}

export interface SignedIn
{
    token: string;
    principal: Principal;
}

export interface WalletProof
{
    attested: 'wallet' | 'contract';
    address: string;
    message: string;
    signature: string;
}

export function createIdentityService(db: DataSource, config: IdentityConfig)
{
    const domain = new URL(config.origin).host;

    /**
     * Inserts a user under the first handle that is free.
     *
     * The loop is the whole point. `select` to see if a handle is taken and then `insert` is a
     * race with a window: two requests can both see it free. Instead every attempt INSERTs and
     * lets the unique index decide, and only a genuine unique violation (23505) moves to the next
     * candidate. Anything else is a real error and is rethrown rather than being retried away.
     */
    const insertUser = async (
        wanted: string,
        displayName: string,
        hue: number
    ): Promise<UserRow> =>
    {
        for (let attempt = 0; attempt < HANDLE_ATTEMPTS; attempt += 1)
        {
            const candidate = candidatesFor(wanted, attempt, Math.random);
            try
            {
                const inserted = await db.query(
                    `insert into users (handle, display_name, hue)
                     values ($1, $2, $3)
                     returning id, handle, display_name, bio, hue, is_minor, is_suspended`,
                    [candidate, displayName, hue]
                );
                return rowsOf<UserRow>(inserted)[0];
            }
            catch (error)
            {
                if ((error as { code?: string }).code !== '23505')
                {
                    throw error;
                }
            }
        }
        throw new ConflictError('That name is taken. Try another.');
    };

    const principalOf = (row: UserRow, sessionId: string, guest: boolean): Principal => ({
        userId: row.id,
        handle: row.handle,
        isMinor: row.is_minor,
        sessionId,
        ...(guest ? { guest: true } : {})
    });

    /** Mints a session row and returns the bearer token, which is never stored anywhere. */
    const openSession = async (userId: string, userAgent: string, guest: boolean): Promise<{ token: string; sessionId: string }> =>
    {
        const token = mintToken();
        const inserted = await db.query(
            `insert into sessions (user_id, token_hash, expires_at, user_agent, guest)
             values ($1, $2, now() + ($3 || ' seconds')::interval, $4, $5)
             returning id`,
            [userId, hashToken(token), String(config.sessionTtlSeconds), userAgent.slice(0, 256), guest]
        );
        return { token, sessionId: rowsOf<{ id: string }>(inserted)[0].id };
    };

    return {
        /**
         * Resolves the caller from a bearer token.
         *
         * One query, and every condition is in it: the session must exist, not be revoked, not
         * have expired, and its user must not be suspended. Checking those in JavaScript instead
         * means four ways to forget one.
         *
         * A session in use slides: at most once an hour, the same write that notes it was used
         * moves its end to a whole lifetime from now. Thirty days is how long somebody may stay
         * AWAY, not how long they may play; a fixed end signed a daily player out mid-game once a
         * month, and the browser they came back on had forgotten their chat keys.
         */
        async principalFor(token: string): Promise<Principal | null>
        {
            const rows = await db.query(
                `with found as (
                     select u.id, u.handle, u.display_name, u.bio, u.hue, u.is_minor,
                            u.is_suspended, s.id as session_id, s.guest
                     from sessions s
                     join users u on u.id = s.user_id
                     where s.token_hash = $1
                       and s.revoked_at is null
                       and s.expires_at > now()
                       and u.is_suspended = false
                 ),
                 touched as (
                     update sessions
                        set last_used_at = now(),
                            expires_at = greatest(expires_at, now() + ($2 || ' seconds')::interval)
                      where id = (select session_id from found)
                        and (last_used_at is null or last_used_at < now() - interval '1 hour')
                 )
                 select id, handle, display_name, bio, hue, is_minor, is_suspended, session_id, guest from found`,
                [hashToken(token), String(config.sessionTtlSeconds)]
            );

            const found = firstRow<UserRow & { session_id: string; guest: boolean }>(rows);
            if (found === null)
            {
                return null;
            }

            return principalOf(found, found.session_id, found.guest === true);
        },

        /**
         * Issues a challenge for an address.
         *
         * The message is built and STORED here, so verification compares against the exact bytes
         * that were offered rather than rebuilding them and hoping every field agrees.
         */
        async challenge(rawAddress: string, deviceId?: string): Promise<{ nonce: string; message: string; expiresAt: string }>
        {
            const address = normalizeAddress(rawAddress);
            if (!isAddress(address))
            {
                throw new BadRequestError('That is not an Ethereum address.');
            }

            const nonce = mintNonce();
            const issuedAt = new Date();
            const expiresAt = new Date(issuedAt.getTime() + NONCE_TTL_MS);

            const message = signInText(domain, nonce, deviceId);

            await db.getRepository(SiweNonce).insert({ nonce, address, message, issuedAt, expiresAt });

            return { nonce, message, expiresAt: expiresAt.toISOString() };
        },

        /**
         * Verifies a signature and opens a session.
         *
         * The order is deliberate: burn the nonce FIRST, then verify. Burning is a conditional
         * UPDATE that only matches an unconsumed, unexpired row, so two requests replaying one
         * signature race in the database and exactly one wins. Verifying first would leave a
         * window where both passed and both got a session.
         */
        async signInWithWallet(input: {
            address: string;
            nonce: string;
            signature: string;
            providerRdns?: string;
            userAgent: string;

            /** Signed by a guest key the browser holds, which keeps this session off chain. */
            guest?: boolean;
        }): Promise<SignedIn & { proof: WalletProof; created: boolean }>
        {
            const address = normalizeAddress(input.address);
            if (!isAddress(address))
            {
                throw new BadRequestError('That is not an Ethereum address.');
            }

            const burned = await db.query(
                `update siwe_nonces
                 set consumed_at = now()
                 where nonce = $1
                   and address = $2
                   and consumed_at is null
                   and expires_at > now()
                 returning message`,
                [input.nonce, address]
            );

            const challenge = firstRow<{ message: string }>(burned);
            if (challenge === null)
            {
                // One message for every failure here on purpose: expired, already used, wrong
                // address and never issued are all "ask for a new one", and telling them apart
                // only helps someone probing which nonces exist.
                throw new UnauthorizedError('That sign-in request expired. Try again.');
            }

            const verdict = await verifySignature({
                address,
                message: challenge.message,
                signature: input.signature,
                rpcUrl: config.rpcUrl,
                chainId: config.chainId === '' ? undefined : Number(config.chainId)
            });

            if (!verdict.ok)
            {
                throw verdict.reason === 'unreachable-chain'
                    ? new BadRequestError('We could not reach the network to check that signature. Try again in a moment.')
                    : new UnauthorizedError('That signature did not match the address.');
            }

            const existing = await db.query(
                `select u.id, u.handle, u.display_name, u.bio, u.hue, u.is_minor, u.is_suspended
                 from wallets w join users u on u.id = w.user_id
                 where w.address = $1`,
                [address]
            );

            let user = rowsOf<UserRow>(existing)[0];
            const created = user === undefined;
            if (user === undefined)
            {
                const hue = Number.parseInt(address.slice(2, 8), 16) % 360;
                user = await insertUser(handleFromAddress(address), `${ address.slice(0, 6) }…${ address.slice(-4) }`, hue);

                await db.query(
                    `insert into wallets (user_id, address, chain_id, provider_rdns, attestation, last_used_at)
                     values ($1, $2, $3, $4, $5, now())`,
                    [user.id, address, config.chainId, (input.providerRdns ?? '').slice(0, 128), verdict.attestation]
                );
            }
            else
            {
                if (user.is_suspended)
                {
                    const held = await db.getRepository(Suspension).findOneBy({ userId: user.id });

                    throw new HttpError(403, 'This account is suspended.', {
                        code: 'suspended',
                        details: {
                            ...(held === null ? {} : { category: held.category }),
                            ...(held === null || held.until === null ? {} : { until: held.until.toISOString() }),
                            ...(isAddress(config.vault) ? { vault: config.vault } : {})
                        }
                    });
                }

                await db.query('update wallets set last_used_at = now() where address = $1', [address]);
            }

            const guest = input.guest === true;
            const { token, sessionId } = await openSession(user.id, input.userAgent, guest);
            return {
                token,
                principal: principalOf(user, sessionId, guest),
                proof: { attested: verdict.attestation, address, message: challenge.message, signature: input.signature },
                created
            };
        },

        /**
         * Verifies a Telegram Mini App launch and opens a session for that Telegram account.
         *
         * The session is a GUEST session, deliberately: guest is this codebase's word for a
         * session with no wallet behind it, and everything on chain is refused for one
         * (`offChain`). A Telegram account has proved who it is, not that it holds a wallet,
         * so it plays free tables exactly as a guest does and nothing can offer it a stake.
         * The account itself is no guest - it is named, persistent, and the same Telegram id
         * returns to it - only the session carries the flag, as a wallet account's guest
         * session does.
         */
        async signInWithTelegram(input: { initData: string; userAgent: string }): Promise<SignedIn & { created: boolean }>
        {
            if (config.telegramBotToken === '')
            {
                config.note?.('telegram sign-in refused', { reason: 'unconfigured' }, 'warn');
                throw new HttpError(503, 'Telegram sign-in is not configured here.', { code: 'telegram-unconfigured', expose: true });
            }

            const verdict = verifyTelegramInitData(input.initData, config.telegramBotToken);
            if (!verdict.ok)
            {
                config.note?.('telegram sign-in refused', { reason: verdict.reason }, 'warn');
                // One message for every failure, as the wallet route does: which check refused
                // is only useful to somebody forging launches.
                throw new UnauthorizedError('That Telegram sign-in could not be verified. Reopen the game from the bot.');
            }

            const telegram = verdict.user;
            const existing = await db.query(
                `select u.id, u.handle, u.display_name, u.bio, u.hue, u.is_minor, u.is_suspended
                 from telegram_accounts t join users u on u.id = t.user_id
                 where t.telegram_id = $1`,
                [telegram.id]
            );

            let user = rowsOf<UserRow>(existing)[0];
            const created = user === undefined;
            if (user === undefined)
            {
                const wanted = telegram.username !== undefined && checkHandle(telegram.username) === null
                    ? normalizeHandle(telegram.username)
                    : `tg${ telegram.id.slice(-8) }`;
                const displayName = [telegram.firstName, telegram.lastName]
                    .filter((part) => part !== undefined && part !== '')
                    .join(' ')
                    .slice(0, 40);
                const hue = Number(BigInt(telegram.id) % 360n);
                user = await insertUser(wanted, displayName, hue);

                try
                {
                    await db.query(
                        `insert into telegram_accounts (user_id, telegram_id, username, last_used_at)
                         values ($1, $2, $3, now())`,
                        [user.id, telegram.id, telegram.username ?? '']
                    );
                }
                catch (error)
                {
                    if ((error as { code?: string }).code !== '23505')
                    {
                        throw error;
                    }

                    // Two first launches at once: the unique index picked the other one, and
                    // this sign-in belongs to that account.
                    const raced = await db.query(
                        `select u.id, u.handle, u.display_name, u.bio, u.hue, u.is_minor, u.is_suspended
                         from telegram_accounts t join users u on u.id = t.user_id
                         where t.telegram_id = $1`,
                        [telegram.id]
                    );
                    user = rowsOf<UserRow>(raced)[0];
                }
            }

            if (user.is_suspended)
            {
                config.note?.('telegram sign-in refused', { reason: 'suspended' }, 'warn');
                const held = await db.getRepository(Suspension).findOneBy({ userId: user.id });

                throw new HttpError(403, 'This account is suspended.', {
                    code: 'suspended',
                    details: {
                        ...(held === null ? {} : { category: held.category }),
                        ...(held === null || held.until === null ? {} : { until: held.until.toISOString() }),
                        ...(isAddress(config.vault) ? { vault: config.vault } : {})
                    }
                });
            }

            await db.query(
                'update telegram_accounts set username = $2, last_used_at = now() where telegram_id = $1',
                [telegram.id, telegram.username ?? '']
            );

            const { token, sessionId } = await openSession(user.id, input.userAgent, true);
            config.note?.('telegram sign-in succeeded', { created });
            return { token, principal: principalOf(user, sessionId, true), created };
        },

        /**
         * One line saying what a Mini App launch looked like from inside the page.
         *
         * The schema has already closed every field to booleans, parameter names and short
         * enums, so this can log the diagnostic whole: there is no value in it to leak. A
         * launch with no initData is the interesting one - it is a launch that can never
         * sign in - so it is said at warn, where the sign-in refusals are.
         */
        noteTelegramLaunch(diagnostic: {
            hasBridge: boolean;
            hasInitData: boolean;
            exchangeAttempted: boolean;
            hashParams: string[];
            searchParams: string[];
            platform?: string | undefined;
            version?: string | undefined;
        })
        {
            config.note?.('telegram launch diagnostic', { ...diagnostic },
                diagnostic.hasInitData ? 'info' : 'warn');
        },

        /** Every live session id for an account, so the gateway can close each one by code. */
        /**
         * Which of these sessions are still usable, in ONE query.
         *
         * The realtime sweep asks about every bound connection at once. A per-connection check
         * would be a query per socket per sweep, which is how a presence system becomes the
         * database's busiest reader for an answer that is almost always "yes".
         */
        async aliveSessions(sessionIds: readonly string[]): Promise<Set<string>>
        {
            if (sessionIds.length === 0)
            {
                return new Set();
            }
            const rows = await db.query(
                `select s.id
                 from sessions s
                 join users u on u.id = s.user_id
                 where s.id = any($1::uuid[])
                   and s.revoked_at is null
                   and s.expires_at > now()
                   and u.is_suspended = false`,
                [[...sessionIds]]
            );
            return new Set(rowsOf<{ id: string }>(rows).map((row) => row.id));
        },

        /**
         * Whether a token names a session that was ENDED - signed out everywhere, its device revoked,
         * the staff signing the person out - rather than one that ran out or never was. The browser
         * holding it throws its chat keys away on this answer alone, so a session that only expired
         * says nothing, and the same person signing back in reads what they read before.
         */
        async endedFor(token: string): Promise<'revoked' | null>
        {
            const rows = await db.query('select 1 from sessions where token_hash = $1 and revoked_at is not null limit 1', [hashToken(token)]);

            return rowsOf(rows).length > 0 ? 'revoked' : null;
        },

        /** Ends this session only. Other devices stay signed in. */
        async signOut(sessionId: string)
        {
            await db.query('update sessions set revoked_at = now() where id = $1 and revoked_at is null', [sessionId]);
        },

        /**
         * Ends every session for this account, including the one making the request, and answers
         * with the ids it ended.
         *
         * It used to answer with a COUNT and throw the ids away, so the caller asked `sessionsOf`
         * for them afterwards - and `sessionsOf` filters `revoked_at is null`, which this statement
         * had just made false for every one of them. It therefore returned an empty array, every
         * time, and `sessionsRevoked([])` closed no sockets at all. Signing out everywhere revoked
         * the rows and left every browser connected, which is the feature not working.
         *
         * The ids come from the same statement that revokes them, so there is no window in which a
         * new session could appear between the write and the read.
         */
        async signOutEverywhere(userId: string): Promise<string[]>
        {
            const rows = await db.query(
                'update sessions set revoked_at = now() where user_id = $1 and revoked_at is null returning id',
                [userId]
            );
            return rowsOf<{ id: string }>(rows).map((row) => row.id);
        },

        /**
         * The account behind a principal, for `GET /api/auth/me`.
         *
         * The wallet comes along because the UI shows it - on the profile and in settings - and
         * a second round trip for one column that is already on the join path is a round trip
         * spent on nothing. Most recently used wins, so an account with two linked wallets
         * shows the one it just signed in with.
         */
        async profileFor(userId: string)
        {
            const row = await db.getRepository(User).createQueryBuilder('u')
                .select('u.id', 'id')
                .addSelect('u.handle', 'handle')
                .addSelect('u.display_name', 'display_name')
                .addSelect('u.bio', 'bio')
                .addSelect('u.avatar', 'avatar')
                .addSelect('u.hue', 'hue')
                .addSelect('u.is_minor', 'is_minor')
                .addSelect('u.is_suspended', 'is_suspended')
                .addSelect('u.created_at', 'created_at')
                .addSelect('(select w.address from wallets w where w.user_id = u.id order by w.last_used_at desc nulls last limit 1)', 'address')
                .addSelect('(select m.role from staff_members m where m.user_id = u.id)', 'staff_role')
                .addSelect(chosenIn('u', PROFILE_LOOKS.deco), 'deco')
                .addSelect(chosenIn('u', PROFILE_LOOKS.nameplate), 'nameplate')
                .addSelect(chosenIn('u', PROFILE_LOOKS.theme), 'theme')
                .addSelect(chosenIn('u', PROFILE_LOOKS.effect), 'effect')
                .where('u.id = :userId', { userId })
                .getRawOne<ProfileRow>();
            return row ?? null;
        },

        async uploadAvatar(data: string)
        {
            const bytes = Buffer.from(data, 'base64');
            if (bytes.length === 0 || bytes.length > AVATAR_MAX_BYTES)
            {
                throw new BadRequestError('A picture is at most 64 KB.');
            }

            const type = sniffAvatar(bytes);
            if (type === null)
            {
                throw new BadRequestError('A picture is a WebP, JPEG or PNG image.');
            }

            const hash = createHash('sha256').update(bytes).digest('hex');
            await db.getRepository(Avatar).createQueryBuilder()
                .insert()
                .into(Avatar)
                .values({ hash, type, bytes })
                .orIgnore()
                .execute();

            return avatarUrl(config.origin, hash, type);
        },

        async avatar(hash: string): Promise<{ type: string; bytes: Uint8Array } | null>
        {
            return db.getRepository(Avatar).findOne({ select: { type: true, bytes: true }, where: { hash } });
        },

        /**
         * Writes the display name and the bio.
         *
         * `update` then re-READ through `profileFor` rather than `returning *`: that is the one
         * query that joins the wallet address in, and a second composition here would be a second
         * chance to disagree with it.
         */
        async setProfile(userId: string, input: { displayName: string; bio: string; avatar?: string | undefined })
        {
            let avatar: string | null | undefined;
            if (input.avatar !== undefined && input.avatar !== '')
            {
                const hash = avatarHashOf(config.origin, input.avatar);
                if (hash === null || !(await db.getRepository(Avatar).existsBy({ hash })))
                {
                    throw new BadRequestError('That picture was not uploaded here.');
                }
                avatar = input.avatar;
            }
            else if (input.avatar === '')
            {
                avatar = null;
            }

            await db.getRepository(User).update(
                { id: userId },
                { displayName: input.displayName, bio: input.bio, ...(avatar === undefined ? {} : { avatar }), updatedAt: new Date() }
            );

            const row = await this.profileFor(userId);
            if (row === null)
            {
                throw new UnauthorizedError('Sign in to continue.');
            }
            return row;
        },

        /** Renames an account. The unique index arbitrates, exactly as it does at creation. */
        async claimHandle(userId: string, wanted: string)
        {
            const refusal = checkHandle(wanted);
            if (refusal !== null)
            {
                throw new BadRequestError(
                    refusal === 'reserved'
                        ? 'That name is reserved. Try another.'
                        : 'A name is 2-32 letters or digits, and may contain . _ - inside.'
                );
            }

            const handle = normalizeHandle(wanted);
            try
            {
                const rows = await db.query(
                    'update users set handle = $1, updated_at = now() where id = $2 returning handle',
                    [handle, userId]
                );

                const renamed = firstRow<{ handle: string }>(rows);
                if (renamed === null)
                {
                    throw new UnauthorizedError('Sign in to continue.');
                }
                return renamed.handle;
            }
            catch (error)
            {
                if ((error as { code?: string }).code === '23505')
                {
                    throw new ConflictError('That name is taken.');
                }
                throw error;
            }
        }
    };
}
