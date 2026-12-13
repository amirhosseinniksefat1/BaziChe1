import { loadConfig, num, oneOf, str, type ConfigVar } from '@azerothjs/http';

import { DEV_ORIGIN } from './dev-origin.ts';

/**
 * A feature's key: the name must be written, and written empty it turns the feature off. The
 * framework reads an empty value as an absent one, so the empty string here is what lets `NAME=`
 * through; that the name is written at all is asked by `unwritten`.
 */
const optional = (name: string, options: { secret?: boolean } = {}): ConfigVar<string> =>
    ({ name, parse: (raw) => raw, defaultValue: '', ...(options.secret === true ? { secret: true } : {}) });

const unwritten = (shape: Record<string, ConfigVar<unknown>>) =>
    Object.values(shape)
        .filter((variable) => variable.defaultValue === '' && process.env[variable.name] === undefined
            // TELEGRAM_BOT_TOKEN may be absent outright, not merely written empty: it arrived
            // after deployments were already running with the names before it, and a boot that
            // refuses until an operator adds a name is an outage for a feature nobody enabled.
            // The TON names arrived the same way, after the same deployments.
            && variable.name !== 'TELEGRAM_BOT_TOKEN'
            && variable.name !== 'ADMIN_TELEGRAM_ID'
            && !variable.name.startsWith('TON_')
            && !variable.name.startsWith('GRAM_')
            && !variable.name.startsWith('CASINO_'))
        .map((variable) => `  - ${ variable.name } is required and missing (write it empty to leave its feature off)`);

export const SECRET_LEAST = 32;

const MODES = ['development', 'production', 'test'] as const;

const THIS_MACHINE = new Set(['localhost', '127.0.0.1', '[::1]']);

const originOf = (text: string) =>
{
    try
    {
        return new URL(text);
    }
    catch
    {
        return null;
    }
};

/** What is wrong with the metrics token, in any mode: written, it is at least as long as a session secret, because it is one. */
export const metricsRefused = (token: string) =>
    (token === '' || token.length >= SECRET_LEAST
        ? []
        : [`METRICS_TOKEN is ${ token.length } characters long, and needs at least ${ SECRET_LEAST }, such as the output of 'openssl rand -hex 32', or written empty to leave /api/metrics off.`]);

export function unsafeForProduction(secret: string, origin: string)
{
    const refused: string[] = [];
    const parsed = originOf(origin);

    if (secret.length < SECRET_LEAST)
    {
        refused.push(`SESSION_SECRET is ${ secret.length } characters long, and production needs at least ${ SECRET_LEAST }, such as the output of 'openssl rand -hex 32'.`);
    }

    if (parsed === null || parsed.origin !== origin)
    {
        refused.push('PUBLIC_ORIGIN has to be an origin and nothing more, such as https://play.example.com, with no path and no slash at the end.');
    }
    else if (parsed.protocol !== 'https:' && !THIS_MACHINE.has(parsed.hostname))
    {
        refused.push('PUBLIC_ORIGIN has to be https in production: over http the session cookie cannot be marked Secure.');
    }

    return refused;
}

/**
 * What this process is configured with: every name in `.env.example`, each written, none with a
 * value in the code. A feature's keys may be written empty, which turns the feature off. The mode
 * is the command's: `azeroth dev` says development, vitest says test, and anything else is
 * production. What differs between development and production follows from it.
 */
export function loadServerConfig()
{
    const env = loadConfig({ env: oneOf('NODE_ENV', MODES, { default: 'production' }) }).env;

    const shape = {
            /**
             * The address the server binds. A server on the machine nginx runs on listens on
             * 127.0.0.1, so nothing reaches it past the proxy; a container's 127.0.0.1 is its own,
             * so the image binds 0.0.0.0 and the port is published to the proxy alone.
             */
            host: str('HOST'),
            port: num('PORT'),

            databaseUrl: str('DATABASE_URL', { secret: true }),
            databasePoolMax: num('DATABASE_POOL_MAX'),

            /**
             * Signs session cookies and realtime tickets. `serializeCookie` has no `signed` option
             * and the framework ships no keyring, so this is ours to hold. A deployment that does
             * not set it must fail to boot: a default would be a published secret.
             */
            secret: str('SESSION_SECRET', { secret: true }),

            /**
             * The origin the browser actually uses. It is the SIWE `domain`/`URI`, the WebSocket
             * origin check and the cookie's site. It is NOT derived from a request header - a
             * header is attacker-controlled and this value decides what a signature means. In
             * development the browser is on the dev server, so it is `DEV_ORIGIN` whatever is
             * written here.
             */
            origin: str('PUBLIC_ORIGIN'),

            /** The chain, DECIMAL EIP-155: what a wallet row records and what a contract wallet is checked on. */
            chainId: optional('NURA_CHAIN_ID'),

            /**
             * A JSON-RPC url, for the ERC-1271 call that verifies a smart-contract wallet. Without
             * one, only key-holding wallets can sign in - which is most of them, but not a Safe.
             */
            rpcUrl: optional('NURA_RPC_URL'),

            profileRegistry: optional('NURA_PROFILE_ADDRESS'),
            profileLens: optional('NURA_PROFILE_LENS_ADDRESS'),

            vaultAddress: optional('NURA_VAULT_ADDRESS'),
            refereeKey: optional('NURA_REFEREE_KEY', { secret: true }),

            /** `ArcadeShop`, where looks are paid for; its seller is the key above. */
            shopAddress: optional('NURA_SHOP_ADDRESS'),

            /** `ArcadeTips`, through which a watcher gives NURA to a player; no key of this server's is needed. */
            tipsAddress: optional('NURA_TIPS_ADDRESS'),

            /** `ArcadeMarkets`, where positions on games are held; its operator is the key above. */
            marketsAddress: optional('NURA_MARKETS_ADDRESS'),

            /**
             * `ArcadeLooks` and `ArcadeAchievements`, where owned looks and legendary achievements
             * are minted as soulbound tokens, and the key that mints them: its own, never the
             * referee's, so a backfill of thousands of mints never stands in front of a payout.
             * Nothing is minted until all three are set beside the RPC and the chain.
             */
            looksAddress: optional('NURA_LOOKS_ADDRESS'),
            achievementsAddress: optional('NURA_ACHIEVEMENTS_ADDRESS'),
            minterKey: optional('NURA_MINTER_KEY', { secret: true }),

            /**
             * The key of a wallet of its own that pays the gas of a write to somebody's Nura Profile
             * when their wallet holds none, through the forwarder the profile proxy trusts. Never
             * the referee's or the minter's. Nothing is paid for while it is empty.
             */
            sponsorKey: optional('NURA_SPONSOR_KEY', { secret: true }),
            rewardsKey: optional('NURA_REWARDS_KEY', { secret: true }),

            /** The explorer's Etherscan-compatible api, where a wallet's NFT transfers are read. */
            explorerApi: optional('NURA_EXPLORER_API'),

            adminWallet: optional('ADMIN_WALLET_ADDRESS'),

            /**
             * Requests per minute per address, for `/api` and `/ws`.
             *
             * A number rather than a constant because the responsive matrix pulls six hundred pages
             * as fast as it can from ONE address - that is abusive traffic by any honest measure, and
             * the limiter is right to refuse it. A load run raises this deliberately instead of the
             * product shipping a limit shaped around a test.
             */
            apiRateMax: num('API_RATE_MAX'),

            /**
             * The bearer token a monitor outside sends for `GET /api/metrics`. Written empty, the
             * endpoint is off, and nobody can tell it from an address nothing is served at.
             */
            metricsToken: optional('METRICS_TOKEN', { secret: true }),

            /**
             * The Telegram bot whose Mini App this is. Its token verifies the signed
             * `initData` a Mini App launch carries, and nothing else reads it. Written empty -
             * or not written at all, see `unwritten` - Telegram sign-in is off and every other
             * way in works as before.
             */
            telegramBotToken: optional('TELEGRAM_BOT_TOKEN', { secret: true }),

            /**
             * Gram, the TON blockchain's coin, and the in-game balance it funds. The network
             * is 'testnet' (the default while written empty) or 'mainnet'; a proof from the
             * other network is refused, so test money and real money never meet in one
             * ledger. The house wallet is where deposits land and withdrawals leave from.
             * Written empty, linking a wallet still works, no deposit address is shown,
             * and Gram betting is off: a balance is only backed while deposits can land.
             * The api url reads the chain (a WalletTg key today, deposit detection later);
             * empty takes the public endpoint for the network.
             */
            tonNetwork: optional('TON_NETWORK'),
            tonHouseWallet: optional('TON_HOUSE_WALLET_ADDRESS'),
            tonApiUrl: optional('TON_API_URL'),

            /**
             * Deposit scanning. The poll is seconds between house-wallet scans (empty
             * takes 15, 0 turns the loop off and leaves the player's refresh); the
             * minimum is the smallest deposit credited, in whole Gram as a decimal
             * (empty takes 0.01, below it a transfer is dust); the confirmation window
             * is how old a deposit transaction must be before it posts (empty takes 30).
             * The API key raises TonAPI's rate limits; empty uses the public limit.
             */
            tonDepositPollSeconds: optional('TON_DEPOSIT_POLL_SECONDS'),
            tonDepositMinGram: optional('TON_DEPOSIT_MIN_GRAM'),
            tonDepositConfirmSeconds: optional('TON_DEPOSIT_CONFIRM_SECONDS'),
            tonApiKey: optional('TON_API_KEY', { secret: true }),

            /**
             * Withdrawals and betting, against the same ledger. The mnemonic is
             * the house wallet's seed phrase - a HOT key, held only so the
             * server can sign withdrawals; written empty, withdrawals are off
             * and deposits/betting still work. Its derived address must equal
             * TON_HOUSE_WALLET_ADDRESS or withdrawals stay off. The version is
             * the house wallet's contract (v5r1, v4 or v3r2; empty is v5r1).
             * The rake wallet is where the owner intends to sweep earnings by
             * hand; nothing sends to it automatically.
             */
            tonHouseWalletMnemonic: optional('TON_HOUSE_WALLET_MNEMONIC', { secret: true }),
            tonHouseWalletVersion: optional('TON_HOUSE_WALLET_VERSION'),
            tonRakeWallet: optional('TON_RAKE_WALLET_ADDRESS'),

            /**
             * Gram betting numbers. Tiers are the stakes a table may be opened
             * for, comma-separated Gram decimals (empty takes 0.1,0.5,1,2,5);
             * the rake is basis points off every settled pot (empty takes
             * 1000, the 10% decided for the house, and 2000 is the most this
             * server will take). Withdrawal minimum and fee are Gram decimals
             * (empty takes 0.1 and 0.01); the fee comes out of the amount.
             * The welcome bonus is virtual Gram every account gets once per
             * network (empty takes 2, 0 turns it off): playable at Gram
             * tables, converting to withdrawable balance once its wagering
             * cycle completes and the deposit gate is met. The deposit gate
             * is the cumulative posted real deposits an account that has
             * held bonus must make before it may withdraw or convert
             * (empty takes 1 GRAM; 0 turns the gate off).
             */
            gramStakeTiers: optional('GRAM_STAKE_TIERS'),
            gramRakeBps: optional('GRAM_RAKE_BPS'),
            gramWithdrawMin: optional('GRAM_WITHDRAW_MIN'),
            gramWithdrawFee: optional('GRAM_WITHDRAW_FEE'),
            gramWelcomeBonus: optional('GRAM_WELCOME_BONUS'),
            gramWithdrawDepositGate: optional('GRAM_WITHDRAW_DEPOSIT_GATE'),
            gramWithdrawDepositMin: optional('GRAM_WITHDRAW_DEPOSIT_MIN'),
            gramRatingBand: optional('GRAM_RATING_BAND'),
            gramBonusWagerMultiplier: optional('GRAM_BONUS_WAGER_MULTIPLIER'),

            /**
             * The house-banked casino (slots, roulette, blackjack, crash)
             * against the same Gram balance, bonus-first. All Gram
             * decimals, all optional: the smallest and largest bet a
             * round may open for (empty takes 0.01 and 1), the most one
             * round may pay out (empty takes 20; a bet whose maximum
             * payout passes it is refused, and crash points truncate to
             * it), and the cover assumed while the house wallet's chain
             * balance cannot be read (empty takes 5; see the casino
             * service header for the cover rule). The casino itself is
             * open only while a house wallet is configured, like Gram
             * betting; these numbers never switch it on alone.
             */
            casinoMinBet: optional('CASINO_MIN_BET_GRAM'),
            casinoMaxBet: optional('CASINO_MAX_BET_GRAM'),
            casinoMaxPayout: optional('CASINO_MAX_PAYOUT_GRAM'),
            casinoFallbackCover: optional('CASINO_FALLBACK_COVER_GRAM'),

            /**
             * The owner's Telegram id. A Telegram Mini App session is a guest
             * session with no wallet to be the admin wallet with, so this
             * names the one Telegram account that IS the owner: his profile
             * draws the admin shield, the admin panel opens for him, and the
             * owner-only Gram rake report answers him. Empty, only the admin
             * wallet is the owner.
             */
            adminTelegramId: optional('ADMIN_TELEGRAM_ID')
    };

    const missing = unwritten(shape);
    let config;

    try
    {
        config = loadConfig(shape);
    }
    catch (error)
    {
        const said = [error instanceof Error ? error.message : String(error), ...missing].join('\n');

        throw new Error(`${ said }\nSet them in the root .env: .env.example says what each one is.`, { cause: error });
    }

    if (missing.length > 0)
    {
        throw new Error(`Configuration is invalid:\n${ missing.join('\n') }\nSet them in the root .env: .env.example says what each one is.`);
    }

    const invalid = metricsRefused(config.metricsToken);

    if (!['', 'testnet', 'mainnet'].includes(config.tonNetwork))
    {
        invalid.push(`TON_NETWORK is '${ config.tonNetwork }', and has to be testnet, mainnet, or written empty for testnet.`);
    }

    for (const [name, value] of [
        ['TON_DEPOSIT_POLL_SECONDS', config.tonDepositPollSeconds],
        ['TON_DEPOSIT_CONFIRM_SECONDS', config.tonDepositConfirmSeconds]
    ] as const)
    {
        if (value !== '' && !/^[0-9]+$/.test(value))
        {
            invalid.push(`${ name } is '${ value }', and has to be a whole number of seconds or written empty.`);
        }
    }

    if (config.tonDepositMinGram !== '' && !/^[0-9]+(\.[0-9]{1,9})?$/.test(config.tonDepositMinGram))
    {
        invalid.push(`TON_DEPOSIT_MIN_GRAM is '${ config.tonDepositMinGram }', and has to be a Gram amount like 0.01 or written empty.`);
    }

    if (!['', 'v5r1', 'v4', 'v3r2'].includes(config.tonHouseWalletVersion))
    {
        invalid.push(`TON_HOUSE_WALLET_VERSION is '${ config.tonHouseWalletVersion }', and has to be v5r1, v4, v3r2, or written empty for v5r1.`);
    }

    if (config.gramStakeTiers !== ''
        && !config.gramStakeTiers.split(',').every((tier) => /^[0-9]+(\.[0-9]{1,9})?$/.test(tier.trim()) && Number(tier) > 0))
    {
        invalid.push(`GRAM_STAKE_TIERS is '${ config.gramStakeTiers }', and has to be comma-separated Gram amounts like 0.1,0.5,1,2,5 or written empty.`);
    }

    if (config.gramRakeBps !== '' && (!/^[0-9]+$/.test(config.gramRakeBps) || Number(config.gramRakeBps) > 2000))
    {
        invalid.push(`GRAM_RAKE_BPS is '${ config.gramRakeBps }', and has to be a whole number of basis points from 0 to 2000, or written empty for 1000.`);
    }

    for (const [name, value] of [
        ['GRAM_WITHDRAW_MIN', config.gramWithdrawMin],
        ['GRAM_WITHDRAW_FEE', config.gramWithdrawFee],
        ['GRAM_WELCOME_BONUS', config.gramWelcomeBonus],
        ['GRAM_WITHDRAW_DEPOSIT_GATE', config.gramWithdrawDepositGate],
        ['GRAM_WITHDRAW_DEPOSIT_MIN', config.gramWithdrawDepositMin],
        ['GRAM_BONUS_WAGER_MULTIPLIER', config.gramBonusWagerMultiplier],
        ['CASINO_MIN_BET_GRAM', config.casinoMinBet],
        ['CASINO_MAX_BET_GRAM', config.casinoMaxBet],
        ['CASINO_MAX_PAYOUT_GRAM', config.casinoMaxPayout],
        ['CASINO_FALLBACK_COVER_GRAM', config.casinoFallbackCover]
    ] as const)
    {
        if (value !== '' && !/^[0-9]+(\.[0-9]{1,9})?$/.test(value))
        {
            invalid.push(`${ name } is '${ value }', and has to be a Gram amount like 0.1 or written empty.`);
        }
    }

    if (config.casinoMinBet !== '' && config.casinoMaxBet !== ''
        && Number(config.casinoMinBet) > Number(config.casinoMaxBet))
    {
        invalid.push('CASINO_MIN_BET_GRAM is above CASINO_MAX_BET_GRAM, so no casino bet could ever be taken.');
    }

    if (config.gramRatingBand !== '' && (!/^[0-9]+$/.test(config.gramRatingBand) || Number(config.gramRatingBand) > 2000))
    {
        invalid.push(`GRAM_RATING_BAND is '${ config.gramRatingBand }', and has to be a whole number of rating points from 0 to 2000, or written empty for 200.`);
    }

    if (config.adminTelegramId !== '' && !/^[0-9]+$/.test(config.adminTelegramId))
    {
        invalid.push('ADMIN_TELEGRAM_ID has to be a Telegram numeric id or written empty.');
    }

    if (invalid.length > 0)
    {
        throw new Error(`Configuration is invalid: ${ invalid.join(' ') }`);
    }

    if (env === 'production')
    {
        const refused = unsafeForProduction(config.secret, config.origin);

        if (refused.length > 0)
        {
            throw new Error(`The root .env is not safe to run in production. ${ refused.join(' ') }`);
        }
    }

    return Object.assign(config, {
        env,
        servePages: env === 'production',
        ...(env === 'development' ? { origin: DEV_ORIGIN } : {})
    });
}

export type ServerConfig = ReturnType<typeof loadServerConfig>;
