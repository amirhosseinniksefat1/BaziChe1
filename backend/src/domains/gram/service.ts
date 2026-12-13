import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { ConflictError, HttpError, UnauthorizedError } from '@azerothjs/http';
import type { DataSource } from 'typeorm';

import { rowsOf } from '../../lib/rows.ts';
import { tonApiTransferReader, type HouseTransferReader } from './deposits.ts';
import { maybeConvertBonus } from './bonus.ts';
import { BONUS_HOUSE_ACCOUNT, bonusAccount, userAccount, type BonusGates } from './policy.ts';
import {
    tonAddressFriendly,
    tonAddressRaw,
    tonApiEndpoint,
    verifyTonProof,
    walletTgKeyReader,
    type TonNetwork,
    type TonProofInput,
    type WalletTgKeyReader
} from './ton-proof.ts';

/**
 * Gram: link a TON wallet to the signed-in account, read the balance, and credit
 * deposits that arrive at the house wallet.
 *
 * Phase 1 got the binding right: the address a deposit is credited to is proved, by
 * ton_proof, to belong to the account that linked it. Phase 2 (this file's deposit
 * half) scans the house wallet, attributes each incoming transfer by the player's
 * memo code - or, memo-less, by the linked wallet it came from - and writes the
 * double-entry pair the ledger header in `gram-ledger-entry.entity.ts` describes.
 * Withdrawals and betting are later phases against the same ledger.
 *
 * A deposit is pending on first sight and posted once the transaction is older than
 * the confirmation window. TON has no reorgs once a transaction is in a masterchain
 * block, which TonAPI indexing already implies; the window is belt-and-braces against
 * an indexer showing a transaction the chain later bounces, and it is short.
 */

/** Five minutes, like every other signature challenge here. */
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface GramConfig
{
    /** The origin the browser is really on; its host is the ton_proof domain. */
    origin: string;
    network: TonNetwork;
    /** The house wallet's address, any spelling, or '' while none is configured. */
    houseWallet: string;
    /** Chain-read endpoint override, or '' for the public one for the network. */
    apiUrl: string;
    /** TonAPI key for deposit scanning, or '' for the public rate limit. */
    apiKey?: string;
    /** Smallest deposit credited, nanoGram. Below it a transfer is dust and ignored. */
    minDepositNano?: bigint;
    /** Age a deposit transaction must reach before its pair posts. */
    confirmSeconds?: number;
    /** The Gram stake tiers on offer, nanoGram; the betting service owns the list. */
    stakeTiersNano?: readonly string[];
    /** The rake off a settled pot, basis points; the betting service owns the number. */
    rakeBps?: number;
    /**
     * The one-time welcome bonus, nanoGram, granted on the first state read
     * after it is configured - new accounts and existing ones alike, once
     * ever per network. Zero turns it off; bonus already granted stays.
     */
    welcomeBonusNano?: bigint;
    /** The bonus conversion gates: wagering multiple and qualifying deposit. */
    gates?: BonusGates;
    note?: (event: string, fields: Record<string, unknown>, level?: 'info' | 'warn') => void;
}

export interface GramWalletView
{
    address: string;
    rawAddress: string;
    walletVersion: string;
}

export interface GramStateView
{
    network: TonNetwork;
    wallet?: GramWalletView;
    balanceNano: string;
    /** Virtual bonus balance, nanoGram: playable at Gram tables, converts to balance once its cycle is wagered and the deposit gate is met. */
    bonusNano: string;
    /** Deposits seen but not yet posted, nanoGram. */
    pendingNano: string;
    houseWallet?: string;
    bettingAvailable: boolean;
    stakeTiersNano: string[];
    rakeBps: number;
}

export interface GramDepositInfoView
{
    network: TonNetwork;
    /** False while no house wallet is configured: deposits are off, nothing is shown. */
    available: boolean;
    houseWallet?: string;
    /** This account's memo. A transfer to the house carrying it credits this account. */
    memo?: string;
    minDepositNano: string;
}

export interface GramDepositSweep
{
    available: boolean;
    scanned: number;
    credited: number;
    posted: number;
    ignored: number;
}

interface WalletRow
{
    user_id: string;
    address: string;
    wallet_version: string;
}

const payloadHash = (payload: string): string => createHash('sha256').update(payload).digest('hex');

const MEMO_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const newMemo = (): string =>
    `baziche-${ [...randomBytes(12)].map((byte) => MEMO_ALPHABET[byte % MEMO_ALPHABET.length]).join('') }`;

/** What the panel reports about a connect or deposit that stopped. Mirrors the schema. */
export interface GramClientDiagnosticInput
{
    flow: 'connect' | 'deposit';
    stage: string;
    connected?: boolean | undefined;
    chain?: string | undefined;
    errorName?: string | undefined;
    errorMessage?: string | undefined;
}

/**
 * An error message with anything identifying taken out, capped for one log line.
 *
 * Wallet and kit errors happily quote the address, memo or manifest URL they choked on;
 * none of that belongs in a log a diagnostic route can be made to write. Raw and friendly
 * address spellings, deposit memos, URLs and long base64-ish runs become `[redacted]`.
 */
const scrubbed = (text: string | undefined, cap: number): string | undefined =>
{
    if (text === undefined)
    {
        return undefined;
    }
    const clean = text
        .replace(/https?:\/\/\S+/g, '[redacted]')
        .replace(/baziche-[A-Za-z0-9]+/g, '[redacted]')
        .replace(/-?\d+:[0-9a-fA-F]{32,}/g, '[redacted]')
        .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[redacted]')
        .replace(/[^\x20-\x7e]/g, ' ')
        .trim()
        .slice(0, cap);
    return clean === '' ? undefined : clean;
};

export function createGramService(
    db: DataSource,
    config: GramConfig,
    readWalletTgKey: WalletTgKeyReader = walletTgKeyReader(tonApiEndpoint(config.network, config.apiUrl)),
    readTransfers: HouseTransferReader = tonApiTransferReader(config.network, config.apiKey ?? ''),
    nowSeconds: () => number = () => Math.floor(Date.now() / 1000)
)
{
    const minDepositNano = config.minDepositNano ?? 10_000_000n;
    const confirmSeconds = config.confirmSeconds ?? 30;
    const domain = new URL(config.origin).host;
    const houseRaw = config.houseWallet === '' ? null : tonAddressRaw(config.houseWallet);

    if (config.houseWallet !== '' && houseRaw === null)
    {
        // A house address nobody can parse would send deposits nowhere; say so at boot,
        // where an operator is looking, not at the first deposit.
        throw new Error('TON_HOUSE_WALLET_ADDRESS is not a TON address.');
    }

    const view = (row: WalletRow): GramWalletView => ({
        address: tonAddressFriendly(row.address, config.network),
        rawAddress: row.address,
        walletVersion: row.wallet_version
    });

    const welcomeBonusNano = config.welcomeBonusNano ?? 0n;

    /**
     * The welcome bonus, once ever per account per network: a posted pair
     * `house:bonus -> bonus:<user>` under a unique idempotency key, so the
     * grant on first state read - a brand-new account, or an existing one
     * the day the bonus is switched on - can be attempted on every read and
     * lands exactly once. Minors and suspended accounts are skipped (the
     * insert's `where exists` is the guard, so a race with a suspension
     * cannot slip one in); if they later qualify, the next read grants it.
     * Virtual money: no chain transfer, nothing for the house wallet to hold.
     */
    const grantWelcomeBonus = async (userId: string): Promise<void> =>
    {
        if (welcomeBonusNano <= 0n)
        {
            return;
        }
        const key = `welcome-bonus:${ config.network }:${ userId }`;
        // The casts are load-bearing, not decoration: uncast, Postgres
        // cannot deduce one type for $4 - a uuid in the first branch's
        // user_id column, text by the union with the house branch's null -
        // and refuses the whole statement ("inconsistent types deduced
        // for parameter $4"), which took GET /api/gram down in production
        // the day the bonus shipped. The fake-DB tests cannot see this;
        // only a real Postgres can.
        const inserted = await db.query(
            `insert into gram_ledger
                (pair_id, network, account_key, user_id, kind, status, delta_nano, idempotency_key, reference, posted_at)
             select $1::uuid, $2, $3, $4::uuid, 'bonus', 'posted', $5::bigint, $6, 'welcome-bonus', now()
              where exists (select 1 from users u where u.id = $4::uuid and not u.is_minor and not u.is_suspended)
             union all
             select $1::uuid, $2, $7, null::uuid, 'bonus', 'posted', $8::bigint, $9, 'welcome-bonus', now()
              where exists (select 1 from users u where u.id = $4::uuid and not u.is_minor and not u.is_suspended)
             on conflict (idempotency_key) do nothing
             returning id`,
            [
                randomUUID(), config.network, bonusAccount(userId), userId,
                welcomeBonusNano.toString(), key,
                BONUS_HOUSE_ACCOUNT, (-welcomeBonusNano).toString(), `${ key }:house`
            ]
        );
        if (rowsOf(inserted).length > 0)
        {
            config.note?.('gram welcome bonus granted', {
                network: config.network, amountNano: welcomeBonusNano.toString()
            });
        }
    };

    return {
        /** The linked wallet and the posted balances, for the wallet page. Grants the welcome bonus on first read. */
        async state(userId: string): Promise<GramStateView>
        {
            // A bonus failure must never take the money display down with
            // it: the grant is a promo, the balance is the player's money.
            // Log it and serve the state without the bonus; the grant is
            // attempted again on the next read, and lands then if whatever
            // refused it has gone.
            // A finished bonus cycle converts on read, before the welcome
            // grant is attempted, so a welcome bonus landing today is never
            // swept into a conversion it was not wagered for. Same
            // resilience as the grant: a conversion failure logs and the
            // state still serves, conversion retrying on the next read.
            try
            {
                await maybeConvertBonus(db, config.network, userId, config.gates, config.note);
            }
            catch (error)
            {
                config.note?.('gram bonus conversion failed', {
                    network: config.network,
                    reason: (error as { code?: string }).code
                        ?? (error instanceof Error ? error.message.slice(0, 200) : 'unknown')
                }, 'warn');
            }
            try
            {
                await grantWelcomeBonus(userId);
            }
            catch (error)
            {
                config.note?.('gram welcome bonus failed', {
                    network: config.network,
                    reason: (error as { code?: string }).code
                        ?? (error instanceof Error ? error.message.slice(0, 200) : 'unknown')
                }, 'warn');
            }
            const wallets = await db.query(
                `select user_id, address, wallet_version from gram_wallets
                 where user_id = $1 and network = $2
                 order by created_at desc limit 1`,
                [userId, config.network]
            );
            const balances = await db.query(
                `select
                    coalesce(sum(delta_nano) filter (where account_key = $2 and status = 'posted'), 0)::text as balance,
                    coalesce(sum(delta_nano) filter (where account_key = $3 and status = 'posted'), 0)::text as bonus,
                    coalesce(sum(delta_nano) filter (where account_key = $2 and status = 'pending'), 0)::text as pending
                 from gram_ledger
                 where network = $1 and account_key in ($2, $3) and status in ('posted', 'pending')`,
                [config.network, userAccount(userId), bonusAccount(userId)]
            );
            const wallet = rowsOf<WalletRow>(wallets)[0];

            return {
                network: config.network,
                ...(wallet === undefined ? {} : { wallet: view(wallet) }),
                balanceNano: rowsOf<{ balance: string }>(balances)[0]?.balance ?? '0',
                bonusNano: rowsOf<{ bonus: string }>(balances)[0]?.bonus ?? '0',
                pendingNano: rowsOf<{ pending: string }>(balances)[0]?.pending ?? '0',
                ...(houseRaw === null ? {} : { houseWallet: tonAddressFriendly(houseRaw, config.network) }),
                bettingAvailable: houseRaw !== null,
                stakeTiersNano: [...(config.stakeTiersNano ?? ['100000000', '500000000', '1000000000', '2000000000', '5000000000'])],
                rakeBps: config.rakeBps ?? 1000
            };
        },

        /** Issues the payload the wallet signs. Bound to this account, single-use, hashed at rest. */
        async challenge(userId: string): Promise<{ payload: string; expiresAt: string }>
        {
            const payload = randomBytes(32).toString('base64url');
            const expiresAt = new Date(Date.now() + CHALLENGE_TTL_MS);

            await db.query(
                `insert into gram_proof_challenges (payload_hash, user_id, expires_at)
                 values ($1, $2, $3)`,
                [payloadHash(payload), userId, expiresAt]
            );

            return { payload, expiresAt: expiresAt.toISOString() };
        },

        /**
         * Verifies a ton_proof and links its address to this account.
         *
         * The challenge is consumed BEFORE the proof is checked, by a conditional update
         * only an unconsumed, unexpired row of this account matches: a proof is worth one
         * attempt, and replaying a captured one - even a valid one - finds it spent.
         */
        async link(userId: string, input: TonProofInput): Promise<GramStateView>
        {
            const consumed = await db.query(
                `update gram_proof_challenges set consumed_at = now()
                 where payload_hash = $1 and user_id = $2 and consumed_at is null and expires_at > now()
                 returning payload_hash`,
                [payloadHash(input.proof.payload), userId]
            );

            if (rowsOf(consumed).length === 0)
            {
                config.note?.('gram link refused', { reason: 'challenge' }, 'warn');
                throw new UnauthorizedError('That wallet proof could not be verified. Connect the wallet again.');
            }

            const verdict = await verifyTonProof(input, { domain, network: config.network }, readWalletTgKey);
            if (!verdict.ok)
            {
                config.note?.('gram link refused', { reason: verdict.reason }, 'warn');
                if (verdict.reason === 'unreachable')
                {
                    throw new HttpError(503, 'The TON network could not be reached to verify that wallet. Try again in a moment.', {
                        code: 'ton-unreachable',
                        expose: true
                    });
                }
                throw new UnauthorizedError('That wallet proof could not be verified. Connect the wallet again.');
            }

            try
            {
                await db.query(
                    `insert into gram_wallets (user_id, network, address, public_key, wallet_version, last_used_at)
                     values ($1, $2, $3, $4, $5, now())
                     on conflict (network, address) do update
                        set public_key = excluded.public_key,
                            wallet_version = excluded.wallet_version,
                            last_used_at = now()
                        where gram_wallets.user_id = excluded.user_id`,
                    [userId, config.network, verdict.address, verdict.publicKey, verdict.walletVersion]
                );
            }
            catch (error)
            {
                if ((error as { code?: string }).code !== '23505')
                {
                    throw error;
                }
                // The conditional upsert matched another account's row and wrote nothing,
                // which Postgres reports as the unique violation it is.
                config.note?.('gram link refused', { reason: 'address-linked-elsewhere' }, 'warn');
                throw new ConflictError('That wallet is already linked to another account.');
            }

            const linked = await db.query(
                `select user_id from gram_wallets where network = $1 and address = $2`,
                [config.network, verdict.address]
            );
            if (rowsOf<WalletRow>(linked)[0]?.user_id !== userId)
            {
                config.note?.('gram link refused', { reason: 'address-linked-elsewhere' }, 'warn');
                throw new ConflictError('That wallet is already linked to another account.');
            }

            config.note?.('gram wallet linked', { network: config.network, walletVersion: verdict.walletVersion });
            return this.state(userId);
        },

        /**
         * Where and how this account deposits: the house address and its own memo code,
         * created on first ask and stable after. While no house wallet is configured the
         * answer is a plain unavailable - no address, no memo, nothing to send money to.
         */
        async depositInfo(userId: string): Promise<GramDepositInfoView>
        {
            if (houseRaw === null)
            {
                return { network: config.network, available: false, minDepositNano: minDepositNano.toString() };
            }
            for (let attempt = 0; attempt < 5; attempt += 1)
            {
                await db.query(
                    `insert into gram_deposit_codes (user_id, network, code) values ($1, $2, $3)
                     on conflict do nothing`,
                    [userId, config.network, newMemo()]
                );
                const held = await db.query(
                    `select code from gram_deposit_codes where user_id = $1 and network = $2`,
                    [userId, config.network]
                );
                const code = rowsOf<{ code: string }>(held)[0]?.code;
                if (code !== undefined)
                {
                    return {
                        network: config.network,
                        available: true,
                        houseWallet: tonAddressFriendly(houseRaw, config.network),
                        memo: code,
                        minDepositNano: minDepositNano.toString()
                    };
                }
                // The insert lost to a code collision, not to this account's own row: retry.
            }
            throw new HttpError(503, 'Deposit details could not be prepared. Try again in a moment.', {
                code: 'ton-unreachable',
                expose: true
            });
        },

        /**
         * One scan of the house wallet: attribute, credit pending, post what is old
         * enough. Safe to run from the poll loop and from a player's refresh at once -
         * the ledger's unique idempotency key is what a double scan meets, and posting
         * is a conditional update only a still-pending pair matches.
         */
        async sweepDeposits(): Promise<GramDepositSweep>
        {
            if (houseRaw === null)
            {
                return { available: false, scanned: 0, credited: 0, posted: 0, ignored: 0 };
            }

            // Pairs first seen a while ago post even if their transaction has since
            // fallen out of the reader's newest page.
            const aged = await db.query(
                `update gram_ledger set status = 'posted', posted_at = now()
                 where network = $1 and kind = 'deposit' and status = 'pending'
                   and created_at < now() - ($2 || ' seconds')::interval
                 returning pair_id, user_id`,
                [config.network, String(confirmSeconds)]
            );
            let posted = new Set(rowsOf<{ pair_id: string }>(aged).map((row) => row.pair_id)).size;
            // Accounts whose deposit just posted: their bonus may now convert.
            const postedFor = new Set(
                rowsOf<{ user_id: string | null }>(aged)
                    .map((row) => row.user_id)
                    .filter((userId): userId is string => userId !== null)
            );

            const transfers = await readTransfers(houseRaw);
            let credited = 0;
            let ignored = 0;

            for (const transfer of transfers)
            {
                if (transfer.destination !== houseRaw || transfer.source === houseRaw
                    || transfer.bounced || !transfer.success || transfer.valueNano < minDepositNano)
                {
                    ignored += 1;
                    continue;
                }

                // Memo first: it names the account whoever sent it. No memo, the linked
                // wallet it came from names the account. A memo matching nobody is
                // ignored even from a linked wallet - guessing would credit wrongly.
                let userId: string | undefined;
                if (transfer.comment !== '')
                {
                    const held = await db.query(
                        `select user_id from gram_deposit_codes where network = $1 and code = $2`,
                        [config.network, transfer.comment]
                    );
                    userId = rowsOf<{ user_id: string }>(held)[0]?.user_id;
                }
                else
                {
                    const held = await db.query(
                        `select user_id from gram_wallets where network = $1 and address = $2`,
                        [config.network, transfer.source]
                    );
                    userId = rowsOf<{ user_id: string }>(held)[0]?.user_id;
                }
                if (userId === undefined)
                {
                    ignored += 1;
                    continue;
                }

                const key = `deposit:${ config.network }:${ transfer.hash }`;
                const inserted = await db.query(
                    `insert into gram_ledger
                        (pair_id, network, account_key, user_id, kind, status, delta_nano, idempotency_key, reference)
                     values
                        ($1, $2, $3, $4, 'deposit', 'pending', $5, $6, $7),
                        ($1, $2, 'house', null, 'deposit', 'pending', $8, $9, $7)
                     on conflict (idempotency_key) do nothing
                     returning id`,
                    [
                        randomUUID(), config.network, `user:${ userId }`, userId,
                        transfer.valueNano.toString(), key, transfer.hash,
                        (-transfer.valueNano).toString(), `${ key }:house`
                    ]
                );
                if (rowsOf(inserted).length > 0)
                {
                    credited += 1;
                    config.note?.('gram deposit seen', { network: config.network, amountNano: transfer.valueNano.toString() });
                }

                if (nowSeconds() - transfer.utime >= confirmSeconds)
                {
                    const done = await db.query(
                        `update gram_ledger set status = 'posted', posted_at = now()
                         where status = 'pending'
                           and pair_id = (select pair_id from gram_ledger where idempotency_key = $1)
                         returning pair_id`,
                        [key]
                    );
                    if (rowsOf(done).length > 0)
                    {
                        posted += 1;
                        postedFor.add(userId);
                        config.note?.('gram deposit posted', { network: config.network, amountNano: transfer.valueNano.toString() });
                    }
                }
            }

            // A deposit posting is one of the moments a bonus cycle can
            // complete: convert for everyone it just credited. A failure
            // here never un-posts the deposit; the player's next state
            // read retries the conversion.
            for (const userId of postedFor)
            {
                try
                {
                    await maybeConvertBonus(db, config.network, userId, config.gates, config.note);
                }
                catch (error)
                {
                    config.note?.('gram bonus conversion failed', {
                        network: config.network,
                        reason: (error as { code?: string }).code
                            ?? (error instanceof Error ? error.message.slice(0, 200) : 'unknown')
                    }, 'warn');
                }
            }

            return { available: true, scanned: transfers.length, credited, posted, ignored };
        },

        /** A player asking "has my deposit landed?": scan now, then answer with the state. */
        async checkDeposits(userId: string): Promise<GramStateView>
        {
            try
            {
                await this.sweepDeposits();
            }
            catch (error)
            {
                config.note?.('gram deposit scan failed', { reason: error instanceof Error ? error.message : 'unknown' }, 'warn');
                throw new HttpError(503, 'The TON network could not be reached to check deposits. Try again in a moment.', {
                    code: 'ton-unreachable',
                    expose: true
                });
            }
            return this.state(userId);
        },

        /**
         * One line saying where a player's connect or deposit stopped, for the log alone.
         * The schema closed flow and stage to enums; the error text is scrubbed here, so
         * the line can name the failure without carrying an address or memo with it.
         * A failure stage is said at warn, where the other refusals are.
         */
        noteClientDiagnostic(diagnostic: GramClientDiagnosticInput): void
        {
            const failed = diagnostic.stage.endsWith('-failed');
            config.note?.('gram client diagnostic', {
                flow: diagnostic.flow,
                stage: diagnostic.stage,
                ...(diagnostic.connected === undefined ? {} : { connected: diagnostic.connected }),
                ...(diagnostic.chain === undefined ? {} : { chain: diagnostic.chain }),
                ...(scrubbed(diagnostic.errorName, 64) === undefined
                    ? {}
                    : { errorName: scrubbed(diagnostic.errorName, 64) }),
                ...(scrubbed(diagnostic.errorMessage, 200) === undefined
                    ? {}
                    : { errorMessage: scrubbed(diagnostic.errorMessage, 200) })
            }, failed ? 'warn' : 'info');
        }
    };
}

export type GramService = ReturnType<typeof createGramService>;
