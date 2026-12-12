import { createHash, randomBytes } from 'node:crypto';

import { ConflictError, HttpError, UnauthorizedError } from '@azerothjs/http';
import type { DataSource } from 'typeorm';

import { rowsOf } from '../../lib/rows.ts';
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
 * Gram phase 1: link a TON wallet to the signed-in account, and read the balance.
 *
 * No money moves here. Deposits (chain -> ledger), withdrawals and betting are later
 * phases against the ledger in `gram-ledger-entry.entity.ts`, whose header is the design.
 * What this phase must get right is the binding: the address a deposit will later be
 * credited to is proved, by ton_proof, to belong to the account that linked it.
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
    houseWallet?: string;
}

interface WalletRow
{
    user_id: string;
    address: string;
    wallet_version: string;
}

const payloadHash = (payload: string): string => createHash('sha256').update(payload).digest('hex');

export function createGramService(
    db: DataSource,
    config: GramConfig,
    readWalletTgKey: WalletTgKeyReader = walletTgKeyReader(tonApiEndpoint(config.network, config.apiUrl))
)
{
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

    return {
        /** The linked wallet and the posted balance, for the wallet page. */
        async state(userId: string): Promise<GramStateView>
        {
            const wallets = await db.query(
                `select user_id, address, wallet_version from gram_wallets
                 where user_id = $1 and network = $2
                 order by created_at desc limit 1`,
                [userId, config.network]
            );
            const balances = await db.query(
                `select coalesce(sum(delta_nano), 0)::text as balance from gram_ledger
                 where network = $1 and account_key = $2 and status = 'posted'`,
                [config.network, `user:${ userId }`]
            );
            const wallet = rowsOf<WalletRow>(wallets)[0];

            return {
                network: config.network,
                ...(wallet === undefined ? {} : { wallet: view(wallet) }),
                balanceNano: rowsOf<{ balance: string }>(balances)[0]?.balance ?? '0',
                ...(houseRaw === null ? {} : { houseWallet: tonAddressFriendly(houseRaw, config.network) })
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
        }
    };
}

export type GramService = ReturnType<typeof createGramService>;
