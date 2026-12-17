import { array, boolean, enumOf, literal, number, object, record, string as text, union, type Infer, type StringOptions } from '@azerothjs/schema';
import { ACTION_KINDS, CLEAR_PARTS, GRANTED_ROLES, MATCH_LISTS, MINTER_CONTRACT_STATES, MINTER_OPERATIONS, MINTER_STATES, NOTICE_HOURS, NOTICE_MAX, PEOPLE_LISTS, REPORT_LISTS, REPORT_OUTCOMES, REPORT_STATUSES, SALE_HOURS, STAFF_ROLES, STUCK_KINDS, SUSPEND_CATEGORIES, SUSPEND_DAYS, CAMPAIGN_MOST, CAMPAIGN_MOVES, MILESTONE_MOST, MILESTONES_MOST, REWARD_LISTS, REWARD_MOVES, SEASON_NAME_MOST } from './domains/admin/roles.ts';
import { RARITY_IDS } from './domains/achieve/rarity.ts';
import { PARTY_ENDS, PARTY_STAGES } from './domains/party/rules.ts';
import { CALL_ENDINGS, CALL_KINDS, CALL_STATES } from './domains/call/rules.ts';
import { SHOP_COLLECTIONS, SLOT_IDS } from './domains/shop/catalogue.ts';
import { DONATE_MAY, DONATION_STATES } from './domains/donate/policy.ts';
import { CAMPAIGN_STATES, INVITE_FLAGS, REWARD_KINDS, REWARD_STATES, VISITOR_SHAPE } from './domains/invite/policy.ts';
import { MARKET_MAY, MARKET_STATES, POSITION_STATES } from './domains/market/policy.ts';
import { ORDER_STATES, OWNED_VIA, SHOP_ITEM_STATUSES, SHOP_MAY } from './domains/shop/policy.ts';
import { CHECK_FAMILIES, CHECK_KINDS, CHECK_LISTS, CHECK_RESOLUTIONS } from './domains/reconcile/kinds.ts';
import { VARIANTS } from './domains/match/sides.ts';
import { BREAK_DAYS, ELIGIBILITIES, ESCROW_STATES } from './domains/stake/policy.ts';
import { REASONS } from './domains/match/chess/state.ts';
import { CLOCKS } from './domains/table/clocks.ts';
import { PARTNERS } from './domains/table/teams.ts';
import { VOICE_SCOPES } from './domains/table/voices.ts';
import { FIRST_MEMBERS_MOST, GROUP_EVENTS, GROUP_REPORT_STATES, GROUP_RIGHTS, GROUP_ROLES } from './domains/group/roles.ts';
import { CHANNEL_BIO_MOST, CHANNEL_NAME_MOST, CHANNEL_POST_KINDS, CHANNEL_PRIVACY, CHANNEL_ROLES, CHANNEL_TEXT_MOST, POLL_ANSWER_MOST, POLL_ANSWERS_MOST, POLL_QUESTION_MOST } from './domains/channel/rules.ts';
import { FILE_ALBUM_LEAST, FILE_ALBUM_MOST, FILE_AS } from './domains/chat/files.ts';
import { MEDIA_KINDS } from './domains/chat/pages.ts';
import { ALERT_KINDS, ALERT_LEVELS, FAMILIES, QUEUES, WORKERS } from './ops/measures.ts';

const NUL = String.fromCharCode(0);

const NUL_FREE = new RegExp(`^[^${ NUL }]*$`);

const SAYS_SOMETHING = new RegExp(`^[^${ NUL }]*[^\\s${ NUL }][^${ NUL }]*$`);

const string = (options: StringOptions = {}) => text({ pattern: NUL_FREE, ...options });

const said = () => string({ min: 3, max: 500, pattern: SAYS_SOMETHING });

/**
 * The wire shape, declared once.
 *
 * CLIENT-SAFE: this file may import `@azerothjs/schema` and nothing else. The browser's
 * `frontend/src/api.ts` re-exports the types below, so anything reachable from here lands in
 * the web typecheck program - which has no `experimentalDecorators` and would reject an entity.
 *
 * A new field starts here. The server validates against it on the way out and the browser's
 * type is inferred from the same declaration, so the two halves cannot disagree.
 */

export const serverInfo = object({
    /** The end-to-end wire version the client must speak. Bump it and old clients stop. */
    wire: string(),
    env: string()
});

export type ServerInfo = Infer<typeof serverInfo>;

/** Bilingual reference content. The UI reads it through `locale.text()`. */
export const localizedText = object({
    en: string(),
    fa: string()
});

export const gameStatus = enumOf(['available', 'coming-soon', 'disabled']);

export const tableRules = object({
    seats: array(number()),
    modes: array(string()),

    /** Empty means the game has no score target - true of poker and ludo, not a missing value. */
    targets: array(number()),
    stakes: enumOf(['none', 'play-money']),
    partners: enumOf(PARTNERS),
    hasCube: boolean(),
    hasBlinds: boolean(),

    /** The time controls a live table is offered (`table/clocks.ts`). Empty means the game has none. */
    clocks: array(enumOf(CLOCKS))
});

/**
 * A game as the server defines it.
 *
 * No `anchor`, `rotation`, `table` or `set`: those are 3D scene geometry for the landing page's
 * market, they change only when a Blender script changes, and that route is `render: 'static'` -
 * it must paint with no JavaScript and no server. The client merges this row with its own
 * geometry by id.
 */
export const gameSummary = object({
    id: string(),
    slug: string(),
    nameKey: string(),
    blurbKey: string(),
    categoryKey: string(),
    category: enumOf(['cards', 'board']),
    minPlayers: number(),
    maxPlayers: number(),
    status: gameStatus,
    rules: tableRules
});

export type GameSummary = Infer<typeof gameSummary>;

export const gameList = object({ games: array(gameSummary) });

export type GameList = Infer<typeof gameList>;

export const achievementTier = enumOf(['bronze', 'silver', 'gold', 'platinum', 'diamond']);

export type AchievementTier = Infer<typeof achievementTier>;

export const achievementRarity = enumOf(RARITY_IDS);

export type AchievementRarity = Infer<typeof achievementRarity>;

/**
 * What a page says of something its owner holds on NuraChain as a soulbound token: on its way, or
 * there, with the transaction that minted it for the explorer's link (docs/design/2026-11-02-nft-design.md).
 */
export const nftMark = object({
    state: enumOf(['minting', 'minted']),
    hash: string().optional()
});

export const earnedAchievement = object({
    id: string(),
    name: localizedText,
    blurb: localizedText,
    icon: string(),
    tier: achievementTier,
    rarity: achievementRarity,
    holders: number(),
    game: string().optional(),
    earnedAt: string(),

    /** A legendary achievement minted, or being minted, into its earner's wallet. */
    nft: nftMark.optional()
});

export type EarnedAchievement = Infer<typeof earnedAchievement>;

/**
 * A person's record at one game, and every number in it is something that happened.
 *
 * This is the shape that replaces the level, the skill band and the reliability score - all three
 * deleted because a seeded RNG produced them. Nothing here is derived from a coin flip: `rating`
 * moves only when a match this server arbitrated was really won, and the rest are counts.
 */
export const playerRecord = object({
    game: string(),
    rating: number(),
    peak: number(),
    played: number(),
    won: number(),
    drawn: number(),
    abandoned: number(),
    streak: number(),
    bestStreak: number(),

    /**
     * What this person did at this game, named by the engine that ran it.
     *
     * `captures`, `rolls` and `tokensHome` were three required numbers here, which is ludo's
     * vocabulary on a shape every game shares - a card game would have had to send three zeroes
     * that mean nothing. An open record instead, because the reader is a profile that DISPLAYS
     * them: nothing on either side decides anything by one, so a counter this client has no word
     * for renders as nothing rather than as its own name, the rule `lib/lines.ts` already follows.
     */
    tallies: record(number()),

    xp: number()
});

export type PlayerRecord = Infer<typeof playerRecord>;

/**
 * How much somebody has played, and what that pile is called.
 *
 * `xp` is the sum of the per-game totals and is never stored as its own column - a second copy of a
 * derivable fact is the mistake `tables.status` exists to avoid. `level`, `into` and `span` are
 * computed from it by `domains/match/levels.ts` and travel together because a bar needs all three
 * and no two of them can produce the third.
 *
 * A level unlocks NOTHING. There is no inventory, no balance and nothing that grants one, and a
 * level that implied otherwise would be the same class of claim as the provably-fair badge - a
 * promise shipped ahead of its mechanism. It says how much somebody has played, which is true.
 */
export const progress = object({
    xp: number(),
    level: number(),
    into: number(),
    span: number()
});

export type Progress = Infer<typeof progress>;

export const achievementFamily = object({
    id: string(),
    game: string().optional(),
    icon: string(),
    name: localizedText,
    have: number(),
    earned: number(),
    total: number(),
    tier: achievementTier.optional(),
    next: object({
        step: number(),
        need: number(),
        tier: achievementTier,
        blurb: localizedText
    }).optional()
});

export type AchievementFamily = Infer<typeof achievementFamily>;

export const achievementScope = object({
    game: string().optional(),
    earned: number(),
    total: number()
});

export const achievementSummary = object({
    scopes: array(achievementScope),
    families: array(achievementFamily),
    recent: array(earnedAchievement)
});

export type AchievementSummary = Infer<typeof achievementSummary>;

export const achievementRung = object({
    step: number(),
    need: number(),
    tier: achievementTier,
    rarity: achievementRarity,
    holders: number(),
    name: localizedText,
    blurb: localizedText,
    earnedAt: string().optional()
});

export const achievementLadder = object({
    family: achievementFamily,
    rungs: array(achievementRung)
});

export type AchievementLadder = Infer<typeof achievementLadder>;

export const ladderQuery = object({ game: string({ max: 32 }).optional() });

export const personRecord = object({
    handle: string(),
    progress,
    games: array(playerRecord),
    achievements: achievementSummary
});

export type PersonRecord = Infer<typeof personRecord>;

export const matchHistoryEntry = object({
    id: string(),
    game: string(),
    finishedAt: string(),
    result: enumOf(['won', 'drawn', 'lost', 'abandoned', 'void']),
    ratingBefore: number().optional(),
    ratingAfter: number().optional(),

    /** Everybody who played, by handle, in seat order. */
    players: array(string())
});

export type MatchHistoryEntry = Infer<typeof matchHistoryEntry>;

export const matchHistory = object({
    matches: array(matchHistoryEntry),
    cursor: string().optional()
});

export type MatchHistory = Infer<typeof matchHistory>;

/**
 * How busy a game is, right now, counted rather than simulated.
 *
 * `catalogue.store.ts` drifted these two numbers on a seeded RNG because no table had ever been
 * opened, and the rule written beside them was that they go the moment the server answers with real
 * counts. This is that answer.
 */


export const gameLive = object({
    game: string(),
    status: gameStatus,
    playing: number(),
    tables: number()
});

export const siteNotice = object({ id: string(), en: string(), fa: string(), until: string() });

export type SiteNotice = Infer<typeof siteNotice>;

export const liveCounts = object({ games: array(gameLive), notice: siteNotice.optional() });

export type LiveCounts = Infer<typeof liveCounts>;

export interface Pulse
{
    games: LiveCounts['games'];
    watching: string;
    notice?: SiteNotice;
}

/* -------------------------------------------------------------------------- identity */

/**
 * The signed-in account, as the browser sees it.
 *
 * Every account signed a challenge with a wallet key, which is the only way an identity exists.
 */
export const account = object({
    id: string(),
    handle: string(),
    displayName: string(),
    bio: string(),
    avatar: string().optional(),
    hue: number(),
    isMinor: boolean(),
    joinedAt: string().optional(),

    /**
     * The wallet this account signs in with. Absent only while the link is being written - the
     * UI renders it as "no wallet linked" rather than assuming.
     */
    address: string().optional(),
    staff: enumOf(STAFF_ROLES).optional(),

    /** Present while the shop is open here, so every door to it is drawn without asking. */

    /** The reader's own profile looks, as everybody else is shown them; absent for Classic. */
    deco: string().optional(),
    nameplate: string().optional(),
    theme: string().optional(),
    effect: string().optional(),

    /**
     * True while this SESSION signed in with a guest key the browser holds. Everything on chain is
     * off for it, and the settings offer the key's export instead of the vault.
     */
    guest: literal(true).optional()
});

export type Account = Infer<typeof account>;

/** The current session, or nothing. A signed-out browser is not an error. */
export const sessionState = object({
    account: account.optional(),

    /**
     * The session token itself, for a client that cannot rely on the cookie being delivered -
     * inside Telegram's Mini App frame it is not. The browser keeps it and sends it back as
     * `Authorization: Bearer`, and as the first realtime frame. It is the same token the
     * cookie carries, never a second credential.
     */
    token: string().optional(),

    /**
     * Said only when the cookie the browser sent named a session that was ENDED, rather than one
     * that ran out: signed out everywhere, its device revoked, or the staff signing the person out.
     * The browser throws its chat keys away on this alone. A session that ran out says nothing, and
     * the same person signing back in reads what they read before.
     */
    ended: enumOf(['revoked']).optional()
});

export type SessionState = Infer<typeof sessionState>;

export const challengeInput = object({ address: string(), device: string({ max: 22 }).optional() });

/**
 * The exact bytes to sign. The client renders them for the wallet and never composes its own -
 * every field is a claim the server relies on when it verifies.
 */
export const challenge = object({
    nonce: string(),
    message: string(),
    expiresAt: string()
});

export type Challenge = Infer<typeof challenge>;

/** The raw signed string a Telegram Mini App launch carries. Verified on the server, never parsed for trust on the client. */
export const telegramSignIn = object({
    initData: string({ max: 8192 })
});

/**
 * What a Mini App launch looked like from inside the page, for the server log alone.
 *
 * Booleans, parameter NAMES and two short enums - never a value: no initData, no hash, no
 * user id, no token crosses this route. It exists because a launch that never reaches the
 * sign-in route leaves no trace at all, and "no telegram line in the log" cannot tell a
 * launch with no user data from a page that never ran the new bundle. The name and platform
 * vocabularies are closed so the log line cannot be made to say anything else.
 */
const telegramParamName = enumOf([
    'tgWebAppData', 'tgWebAppVersion', 'tgWebAppPlatform', 'tgWebAppThemeParams',
    'tgWebAppStartParam', 'tgWebAppShowSettings', 'tgWebAppBotInline', 'tgWebAppFullscreen',
    'other'
]);

export const telegramLaunchDiagnostic = object({
    hasBridge: boolean(),
    hasInitData: boolean(),
    exchangeAttempted: boolean(),
    hashParams: array(telegramParamName, { max: 12 }),
    searchParams: array(telegramParamName, { max: 12 }),
    platform: enumOf(['android', 'ios', 'macos', 'tdesktop', 'web', 'weba', 'webk', 'unknown']).optional(),
    version: string({ max: 16, pattern: /^[0-9]+(\.[0-9]+)*$/ }).optional()
});

export type TelegramLaunchDiagnostic = Infer<typeof telegramLaunchDiagnostic>;

export const telegramDiagnosticAck = object({});

/**
 * Gram: the TON wallet a player links, and the in-game balance it will fund.
 *
 * The balance is nanoGram as a decimal string, the way every amount here crosses the wire:
 * a JSON number would round it. The address shown is the friendly spelling; the raw one
 * rides beside it because that is what a deposit memo and an explorer agree on.
 */
export const gramState = object({
    network: enumOf(['testnet', 'mainnet']),

    /** The linked wallet, absent until a ton_proof links one. */
    wallet: object({
        address: string(),
        rawAddress: string(),
        walletVersion: string()
    }).optional(),

    /** Posted ledger balance, nanoGram. This is the withdrawable money. */
    balanceNano: string(),

    /** Virtual bonus balance, nanoGram: playable at Gram tables; converts to balance once its cycle is wagered and the deposit gate is met. */
    bonusNano: string(),

    /** Deposits seen on chain but not yet posted, nanoGram. */
    pendingNano: string(),

    /** Where deposits will be sent, absent while no house wallet is configured. */
    houseWallet: string().optional(),

    /** Whether Gram tables may be opened: a house wallet is configured to back balances. */
    bettingAvailable: boolean(),

    /** The stakes a Gram table may be opened for, nanoGram each, in offer order. */
    stakeTiersNano: array(string()),

    /** The house's cut of a settled pot, basis points. */
    rakeBps: number()
});

export type GramState = Infer<typeof gramState>;

/** A single-use payload for the wallet to sign inside its ton_proof. */
export const gramChallenge = object({
    payload: string(),
    expiresAt: string()
});

export type GramChallenge = Infer<typeof gramChallenge>;

/**
 * How this account deposits: the house address and the memo that attributes a transfer
 * to it. `available` is false while no house wallet is configured, and then neither
 * address nor memo is present - there is nowhere safe to send money.
 */
export const gramDepositInfo = object({
    network: enumOf(['testnet', 'mainnet']),
    available: boolean(),
    houseWallet: string().optional(),
    memo: string().optional(),
    minDepositNano: string()
});

export type GramDepositInfo = Infer<typeof gramDepositInfo>;

/**
 * What TON Connect hands the page on connect, forwarded whole for the server to verify.
 * Nothing in it is trusted: the proof's domain, timestamp, payload and signature, the
 * address the stateInit derives, and the key inside that stateInit are all checked there.
 */
export const gramLinkInput = object({
    address: string({ max: 128 }),
    network: string({ max: 16, pattern: /^-?[0-9]+$/ }),
    publicKey: string({ max: 64, pattern: /^[0-9a-fA-F]{64}$/ }).optional(),
    proof: object({
        timestamp: number(),
        domain: object({
            lengthBytes: number(),
            value: string({ max: 128 })
        }),
        signature: string({ max: 256 }),
        payload: string({ max: 128 }),
        stateInit: string({ max: 8192 })
    })
});

export type GramLinkInput = Infer<typeof gramLinkInput>;

/**
 * What the Gram panel was doing when a connect or deposit stopped, for the server log
 * alone. A wallet prompt that never appears leaves no other trace: the toast is generic
 * by design and the browser console is on the player's phone. Flow and stage are closed
 * vocabularies; the error name and message are the one free text allowed, length-capped
 * here and scrubbed of addresses, memos and URLs again on the server before logging -
 * a diagnostic must never become a way to write an address into the log.
 */
export const gramClientDiagnostic = object({
    flow: enumOf(['connect', 'deposit']),
    stage: enumOf([
        'click', 'kit-loaded', 'kit-failed', 'restored', 'modal-opened', 'modal-closed',
        'connected-account-check', 'send-started', 'send-sent', 'send-failed', 'connect-failed'
    ]),
    connected: boolean().optional(),
    chain: enumOf(['-239', '-3', 'other']).optional(),
    errorName: string({ max: 64 }).optional(),
    errorMessage: string({ max: 200 }).optional()
});

export type GramClientDiagnostic = Infer<typeof gramClientDiagnostic>;

export const gramDiagnosticAck = object({});

/**
 * Withdrawing: where the money would go and what it costs. `available` is false
 * while no house signing key is configured (or it does not derive the house
 * wallet); then no withdrawal is accepted, whatever the balance says.
 */
export const gramWithdrawInfo = object({
    network: enumOf(['testnet', 'mainnet']),
    available: boolean(),
    minNano: string(),
    feeNano: string(),
    balanceNano: string(),

    /**
     * The deposit gate: this account has held bonus Gram and has not yet made
     * a qualifying real deposit, so withdrawals are refused until it does.
     * Bonus play is never gated.
     */
    depositRequired: boolean(),

    /** The posted real deposit that lifts the gate, nanoGram. */
    depositGateNano: string(),

    /** Wagering progress: bonus-funded stakes wagered, total required, and still to go (nanoGram). */
    wageredNano: string(),
    wageringRequiredNano: string(),
    wageringRemainingNano: string(),
    destination: object({ address: string(), rawAddress: string() }).optional()
});

export type GramWithdrawInfo = Infer<typeof gramWithdrawInfo>;

/**
 * A withdrawal request. `requestId` is the client's uuid for this withdrawal:
 * sending it again answers the same withdrawal instead of debiting twice, so a
 * retry after a lost response is safe. The fee comes out of `amountNano`.
 */
export const gramWithdrawInput = object({
    amountNano: string({ max: 24, pattern: /^[0-9]+$/ }),
    requestId: string({ max: 36, pattern: /^[0-9a-fA-F-]{36}$/ })
});

export type GramWithdrawInput = Infer<typeof gramWithdrawInput>;

export const gramWithdrawal = object({
    id: string(),
    amountNano: string(),
    feeNano: string(),
    receiveNano: string(),
    destination: string(),
    destinationRaw: string(),
    state: enumOf(['pending', 'sent', 'failed']),
    txHash: string().optional(),
    error: string().optional(),
    createdAt: string(),
    updatedAt: string()
});

export type GramWithdrawal = Infer<typeof gramWithdrawal>;

/**
 * The wallet page's history: ledger movements newest first, and withdrawals
 * beside them. Withdrawals appear only as withdrawal records (with their
 * state), never also as ledger entries, so each shows exactly once.
 */
export const gramHistory = object({
    entries: array(object({
        kind: enumOf(['deposit', 'bet', 'payout', 'refund', 'fee', 'bonus', 'adjustment', 'bonus-convert']),

        /** True when the movement was virtual bonus Gram, not the withdrawable balance. */
        bonus: boolean(),
        deltaNano: string(),
        status: enumOf(['pending', 'posted', 'reversed']),
        reference: string(),
        createdAt: string()
    })),
    withdrawals: array(gramWithdrawal)
});

export type GramHistory = Infer<typeof gramHistory>;

/**
 * The owner's Gram money summary: the posted rake total on the ledger's
 * `house:rake` account for the configured network, the newest entries that
 * built it, and whose money the house wallet is holding - player balances,
 * stakes in open pots, withdrawals on their way out, deposits not yet posted.
 * `houseBalanceNano` is the wallet's on-chain balance (cached, with
 * `houseBalanceAt` saying when it was read) and `surplusNano` is what is left
 * of it once everything owed is taken out: the owner's to withdraw, negative
 * when the house is underfunded. Both are absent while the chain cannot be
 * read. Owner-only; `rakeWallet` is the configured sweep destination, shown
 * for the manual sweep and never sent to automatically.
 */
export const adminGramRake = object({
    network: enumOf(['testnet', 'mainnet']),
    totalNano: string(),
    playerBalancesNano: string(),

    /** Virtual bonus outstanding in players' bonus balances. Not owed in chain Gram; shown for sight. */
    bonusBalancesNano: string(),
    pendingWithdrawalsNano: string(),
    openPotsNano: string(),
    pendingDepositsNano: string(),
    houseBalanceNano: string().optional(),
    houseBalanceAt: string().optional(),
    surplusNano: string().optional(),
    rakeWallet: string().optional(),

    /** House-banked casino totals: `house:casino` real P&L (positive is house profit), rounds, wagered, paid out, and open rounds with their reserved net exposure. Optional so older answers still parse. */
    casinoProfitNano: string().optional(),
    casinoRounds: number().optional(),
    casinoWageredNano: string().optional(),
    casinoPayoutNano: string().optional(),
    casinoOpenRounds: number().optional(),
    casinoOpenExposureNano: string().optional(),
    entries: array(object({
        amountNano: string(),
        betId: string(),
        game: string().optional(),
        tableId: string().optional(),
        matchId: string().optional(),
        at: string()
    }))
});

export type AdminGramRake = Infer<typeof adminGramRake>;

/**
 * An admin giving a player free Gram. `bonus` is virtual - playable, and
 * converts to withdrawable balance once its wagering cycle completes and
 * the deposit gate is met; `real` is withdrawable balance the house wallet
 * backs from the start.
 * `requestId` is the client's uuid for this grant: sending it again answers
 * the same grant instead of giving twice.
 */
export const adminGramGrantInput = object({
    handle: string({ trim: true, min: 2, max: 32 }),
    amountNano: string({ max: 24, pattern: /^[0-9]+$/ }),
    kind: enumOf(['bonus', 'real']),
    requestId: string({ max: 36, pattern: /^[0-9a-fA-F-]{36}$/ }),
    reason: string({ trim: true, min: 3, max: 200 })
});

export type AdminGramGrantInput = Infer<typeof adminGramGrantInput>;

export const adminGramGrant = object({
    handle: string(),
    amountNano: string(),
    kind: enumOf(['bonus', 'real']),

    /** The player's withdrawable and bonus balances after the grant, nanoGram. */
    balanceNano: string(),
    bonusNano: string()
});

export type AdminGramGrant = Infer<typeof adminGramGrant>;

/**
 * The house-banked casino: slots, roulette, blackjack and crash against
 * the Gram balance, bonus-first. Amounts are nanoGram decimal strings;
 * multipliers are basis points, 10000 = 1.00x, and every payout is the
 * total returned, stake included. A bet's `requestId` is the client's
 * uuid for that bet: sending it again answers the same round instead of
 * debiting twice.
 *
 * Fairness: `serverSeedHash` in the state is the SHA-256 of the next
 * round's server seed (its UTF-8 hex text), shown before play. A round
 * consumes that seed, a fresh one replaces it, and the consumed seed is
 * revealed in `fairness.serverSeed` once the round settles - for
 * blackjack and crash it is null while the round is open. The round's
 * randomness is HMAC-SHA256 keyed with the seed over
 * `clientSeed:nonce:game` (further blocks append `:1`, `:2`, ...),
 * integers rejection-sampled from big-endian words. The nonce counts
 * rounds dealt from the seed; per-round rotation keeps it at 0.
 */
export const casinoState = object({
    /** False while no house wallet is configured: the casino is closed. */
    available: boolean(),
    balanceNano: string(),
    bonusNano: string(),
    minBetNano: string(),
    maxBetNano: string(),
    maxPayoutNano: string(),
    serverSeedHash: string(),
    clientSeed: string(),
    nonce: number({ int: true, min: 0 })
});

export type CasinoState = Infer<typeof casinoState>;

export const casinoClientSeedInput = object({
    clientSeed: string({ min: 1, max: 64, pattern: /^[A-Za-z0-9_-]+$/ })
});

export type CasinoClientSeedInput = Infer<typeof casinoClientSeedInput>;

export const casinoClientSeed = object({
    clientSeed: string(),
    serverSeedHash: string(),
    nonce: number({ int: true, min: 0 })
});

export type CasinoClientSeed = Infer<typeof casinoClientSeed>;

const casinoFairness = object({
    serverSeedHash: string(),
    serverSeed: string().nullable(),
    clientSeed: string(),
    nonce: number({ int: true, min: 0 })
});

const casinoRevealedFairness = object({
    serverSeedHash: string(),
    serverSeed: string(),
    clientSeed: string(),
    nonce: number({ int: true, min: 0 })
});

const casinoBetInput = object({
    betNano: string({ max: 24, pattern: /^[0-9]+$/ }),
    requestId: string({ min: 1, max: 64, pattern: /^[A-Za-z0-9_-]+$/ })
});

export const casinoSlotsInput = casinoBetInput;

export type CasinoSlotsInput = Infer<typeof casinoSlotsInput>;

/**
 * Slots: three reels of symbols 0..5 (weights 28,25,20,14,8,5 on every
 * reel). Exactly two of a symbol returns 1,1,2,2,3,5x by symbol; three
 * returns 3,5,8,13,18,20x. Exact RTP 94.7091%.
 */
export const casinoSlots = object({
    roundId: string(),
    reels: array(number({ int: true, min: 0, max: 5 }), { min: 3, max: 3 }),
    multiplierBps: number({ int: true, min: 0 }),
    payoutNano: string(),
    balanceNano: string(),
    bonusNano: string(),
    fairness: casinoRevealedFairness
});

export type CasinoSlots = Infer<typeof casinoSlots>;

export const casinoRouletteInput = object({
    bets: array(object({
        type: enumOf([
            'red', 'black', 'odd', 'even', 'low', 'high',
            'dozen1', 'dozen2', 'dozen3',
            'column1', 'column2', 'column3',
            'straight'
        ]),
        number: number({ int: true, min: 0, max: 36 }).optional(),
        amountNano: string({ max: 24, pattern: /^[0-9]+$/ })
    }), { min: 1, max: 20 }),
    requestId: string({ min: 1, max: 64, pattern: /^[A-Za-z0-9_-]+$/ })
});

export type CasinoRouletteInput = Infer<typeof casinoRouletteInput>;

/** European roulette, one zero: even-money 2x, dozens/columns 3x, straight 36x, all stake included. RTP 36/37. */
export const casinoRoulette = object({
    roundId: string(),
    pocket: number({ int: true, min: 0, max: 36 }),
    color: enumOf(['red', 'black', 'green']),
    totalBetNano: string(),
    payoutNano: string(),
    balanceNano: string(),
    bonusNano: string(),
    fairness: casinoRevealedFairness
});

export type CasinoRoulette = Infer<typeof casinoRoulette>;

export const casinoBlackjackInput = casinoBetInput;

export type CasinoBlackjackInput = Infer<typeof casinoBlackjackInput>;

export const casinoBlackjackActionInput = object({
    action: enumOf(['hit', 'stand', 'double', 'split']),
    requestId: string({ min: 1, max: 64, pattern: /^[A-Za-z0-9_-]+$/ })
});

export type CasinoBlackjackActionInput = Infer<typeof casinoBlackjackActionInput>;

const casinoCard = object({
    rank: number({ int: true, min: 1, max: 13 }),
    suit: number({ int: true, min: 0, max: 3 })
});

const casinoBlackjackHand = object({
    cards: array(casinoCard),
    total: number({ int: true, min: 0 }),
    soft: boolean(),
    betNano: string(),
    status: enumOf(['playing', 'stood', 'bust', 'blackjack', 'doubled']),
    outcome: enumOf(['win', 'lose', 'push', 'blackjack']).optional()
});

/**
 * Blackjack: dealer stands on all 17s, blackjack pays 3:2, double on any
 * first two cards (also after a split), one split of an equal-value
 * pair, split aces take one card each, no insurance or surrender, the
 * dealer peeks. While playing, the dealer's hole card is null and
 * `dealer.total` is the up-card alone; `activeHand` indexes the hand in
 * play (the last hand once settled). A hand untouched for an hour
 * auto-stands on the next state or history read.
 */
export const casinoBlackjack = object({
    roundId: string(),
    status: enumOf(['playing', 'settled']),
    playerHands: array(casinoBlackjackHand),
    activeHand: number({ int: true, min: 0 }),
    dealer: object({
        cards: array(casinoCard.nullable()),
        total: number({ int: true, min: 0 })
    }),
    payoutNano: string(),
    balanceNano: string(),
    bonusNano: string(),
    fairness: casinoFairness
});

export type CasinoBlackjack = Infer<typeof casinoBlackjack>;

export const casinoCrashInput = object({
    betNano: string({ max: 24, pattern: /^[0-9]+$/ }),
    requestId: string({ min: 1, max: 64, pattern: /^[A-Za-z0-9_-]+$/ }),
    autoCashoutBps: number({ int: true, min: 10_000, max: 100_000_000 }).nullable().optional()
});

export type CasinoCrashInput = Infer<typeof casinoCrashInput>;

/**
 * Crash: the multiplier grows as exp(growthPerMs * elapsed) from
 * `startedAtMs` on the server clock. The crash point is
 * max(1.00x, 0.97 / (1 - u)) for u uniform from the fair stream - 3%
 * instant crashes, 97% RTP - truncated so the payout cap and house
 * cover hold. Cashing at or past the crash point loses.
 */
export const casinoCrashStart = object({
    roundId: string(),
    status: enumOf(['running', 'cashed', 'crashed']),
    startedAtMs: number(),
    elapsedMs: number({ min: 0 }),
    growthPerMs: number(),
    serverSeedHash: string(),
    clientSeed: string(),
    nonce: number({ int: true, min: 0 }),
    balanceNano: string(),
    bonusNano: string()
});

export type CasinoCrashStart = Infer<typeof casinoCrashStart>;

export const casinoCrash = object({
    roundId: string(),
    status: enumOf(['running', 'cashed', 'crashed']),
    multiplierBps: number({ int: true, min: 0 }),
    crashPointBps: number({ int: true, min: 0 }).nullable(),
    payoutNano: string(),
    startedAtMs: number(),
    elapsedMs: number({ min: 0 }),
    growthPerMs: number(),
    fairness: casinoFairness,
    balanceNano: string(),
    bonusNano: string()
});

export type CasinoCrash = Infer<typeof casinoCrash>;

export const casinoCrashCashoutInput = object({
    requestId: string({ min: 1, max: 64, pattern: /^[A-Za-z0-9_-]+$/ })
});

export type CasinoCrashCashoutInput = Infer<typeof casinoCrashCashoutInput>;

const casinoHistoryDetail = object({
    reels: array(number({ int: true, min: 0, max: 5 })).optional(),
    multiplierBps: number({ int: true, min: 0 }).optional(),
    pocket: number({ int: true, min: 0, max: 36 }).optional(),
    color: enumOf(['red', 'black', 'green']).optional(),
    bets: array(object({
        type: string(),
        number: number({ int: true, min: 0, max: 36 }).optional(),
        amountNano: string()
    })).optional(),
    playerHands: array(casinoBlackjackHand).optional(),
    dealerCards: array(casinoCard.nullable()).optional(),
    dealerTotal: number({ int: true, min: 0 }).optional(),
    startedAtMs: number().optional(),
    crashPointBps: number({ int: true, min: 0 }).nullable().optional(),
    autoCashoutBps: number({ int: true, min: 0 }).nullable().optional(),
    cashedMultiplierBps: number({ int: true, min: 0 }).optional(),
    fairness: casinoFairness.optional()
});

export const casinoHistory = object({
    rounds: array(object({
        roundId: string(),
        game: enumOf(['slots', 'roulette', 'blackjack', 'crash']),
        betNano: string(),
        payoutNano: string(),
        status: enumOf(['settled', 'playing', 'running', 'cashed', 'crashed']),
        createdAt: string(),
        detail: casinoHistoryDetail
    }))
});

export type CasinoHistory = Infer<typeof casinoHistory>;

export const walletSignIn = object({
    address: string(),
    nonce: string(),
    signature: string(),
    providerRdns: string().optional(),

    /**
     * Signed by a guest key this browser made, not a wallet. Self-declared, and it only ever takes
     * away: a guest session has nothing on chain, so claiming it falsely costs the claimer alone.
     */
    guest: boolean().optional(),

    /** The code in the invite link somebody followed here, kept by the browser until a wallet signs in. Anything that is no code is let go of. */
    invite: string({ max: 32 }).optional(),
    device: object({
        id: string({ max: 22 }),
        exchangeKey: string({ max: 512 }),
        signingKey: string({ max: 512 }),
        label: string({ trim: true, max: 64 })
    }).optional()
});

/** Claiming a different @handle. The unique index arbitrates, exactly as it does at creation. */
export const handleInput = object({ handle: string({ trim: true, min: 2, max: 32 }) });

/**
 * The part of a profile somebody writes for themselves.
 *
 * Both bounds are the COLUMN's, stated here because that is where a wire shape is decided once:
 * `display_name` is `text` but the product renders it in one line, and a bio that reached Postgres
 * over-long would come back as 22001, which is a 500 any signed-in caller could produce.
 *
 * The handle is not here. It is claimed by INSERT against a unique index and can be REFUSED, so it
 * has its own route and its own answer; folding it in would make one request that half-succeeds.
 */
export const profileInput = object({
    displayName: string({ trim: true, min: 1, max: 40 }),
    bio: string({ trim: true, max: 240 }),
    avatar: string({ trim: true, max: 256 }).optional()
});

export const avatarInput = object({ data: string({ nonempty: true, max: 87_384 }) });

export const avatarResult = object({ url: string() });

export const handleResult = object({ handle: string() });

export const signOutResult = object({ ended: number() });
/* -------------------------------------------------------------------------- the chain */

export const chainProfile = object({
    id: string(),
    owner: string(),
    username: string(),
    displayName: string(),
    bio: string(),
    avatar: string(),
    cover: string(),
    location: string(),
    jobTitle: string(),
    company: string(),
    record: string(),
    updatedAt: string()
});

export type ChainProfile = Infer<typeof chainProfile>;

export const chainProfileState = object({
    configured: boolean(),
    registry: string(),
    chainId: string(),
    record: string(),
    profile: chainProfile.optional()
});

export type ChainProfileState = Infer<typeof chainProfileState>;

export const chainFace = object({
    username: string(),
    displayName: string(),
    bio: string(),
    avatar: string()
});

export type ChainFace = Infer<typeof chainFace>;

export const chainPerson = object({
    configured: boolean(),
    profile: chainFace.optional()
});

export type ChainPerson = Infer<typeof chainPerson>;

export const chainCall = object({
    to: string(),
    data: string(),
    kind: enumOf(['create', 'fields'])
});

export type ChainCall = Infer<typeof chainCall>;

export const chainPublish = object({ calls: array(chainCall) });

/**
 * Whether the server pays the gas of the profile's next write: no while it pays for nothing
 * (`off`), while the reader's wallet can pay (`pays`), past the day's limits (`limit`) or for a
 * write heavier than it pays for (`heavy`); yes with the request to sign, the gas it names and when
 * it stops being good.
 */
export const profileSponsorAsk = union([
    object({ sponsored: literal(false), why: enumOf(['off', 'pays', 'limit', 'heavy']) }),
    object({ sponsored: literal(true), typedData: string(), gas: string(), deadline: number() })
]);

export type ProfileSponsorAsk = Infer<typeof profileSponsorAsk>;

export const profileSponsorInput = object({
    gas: string({ min: 1, max: 10 }),
    deadline: number({ int: true }),
    signature: string({ min: 132, max: 132 })
});

export const profileSponsored = object({ hash: string() });

const vaultBalances = object({
    address: string(),
    free: string(),
    locked: string(),
    wallet: string()
});

export const vaultState = union([
    object({ configured: literal(false) }),
    object({
        configured: literal(true),
        vault: string(),
        chainId: number(),
        fee: number(),

        /** The fee each game is played at; a game named nowhere is played at `fee`. */
        games: record(number()),
        maxStake: string(),
        reclaimAfter: number(),
        paused: boolean(),
        ladder: array(string()),

        /** NURA per dollar in wei, as the staff set it, for the shortcuts that open a table; absent while none is set. */
        usd: string().optional(),
        may: enumOf(ELIGIBILITIES),
        breakUntil: string().optional(),
        balances: vaultBalances.optional()
    })
]);

export type VaultState = Infer<typeof vaultState>;

export const walletCall = object({
    from: string(),
    to: string(),
    data: string(),
    value: string(),
    chainId: number(),
    gasPrice: string().optional()
});

export type WalletCall = Infer<typeof walletCall>;

const adminEscrow = object({
    id: string(),
    game: string(),
    state: enumOf(ESCROW_STATES),
    amount: string(),
    seats: number(),
    since: string(),
    table: string(),
    match: string().optional(),
    error: string().optional(),
    openTx: string().optional(),
    closeTx: string().optional()
});

export const adminVault = union([
    object({ configured: literal(false) }),
    object({
        configured: literal(true),
        vault: string(),
        chainId: number(),
        fee: number(),
        minFee: number(),
        maxFee: number(),

        /** The part of each seat's fee its inviter is paid, in basis points of the fee, and the bounds the vault holds it to. */
        share: number(),
        minShare: number(),
        maxShare: number(),

        /** Every game with the fee it is played at, and whether that is a fee of its own. */
        games: array(object({ game: string(), fee: number(), own: boolean() })),
        maxStake: string(),
        reclaimAfter: number(),
        paused: boolean(),
        held: string(),
        free: string(),
        locked: string(),
        fees: string(),
        solvent: boolean(),
        referee: object({
            address: string(),
            gas: string(),
            games: string().optional(),
            low: boolean(),
            allowed: boolean(),

            /** Who the vault names as its referee, which is this server's key only while `allowed`. */
            named: string()
        }),
        roles: object({ admin: boolean(), pauser: boolean() }),
        playing: number(),
        states: array(object({ state: enumOf(ESCROW_STATES), count: number() })),
        stuck: array(adminEscrow)
    })
]);

export type AdminVault = Infer<typeof adminVault>;

export const adminFeeInput = object({ bps: number({ int: true, min: 0, max: 10_000 }) });

export const adminGameFeeInput = object({ game: string({ min: 1, max: 32 }), bps: number({ int: true, min: 0, max: 10_000 }) });

export const adminRefereeInput = object({ address: string({ max: 64 }) });

export const staffMember = object({
    handle: string(),
    displayName: string(),
    hue: number(),
    avatar: string().optional(),
    role: enumOf(STAFF_ROLES),
    grantedBy: string().optional(),
    grantedAt: string().optional()
});

export const staffList = object({ owners: array(staffMember), members: array(staffMember) });

export type StaffList = Infer<typeof staffList>;

export const staffInput = object({
    handle: string({ min: 1, max: 42 }),
    role: enumOf([...GRANTED_ROLES, 'none']),
    reason: said()
});

export const staffLogQuery = object({
    cursor: string({ max: 80 }).optional(),
    staff: string({ max: 32 }).optional(),
    person: string({ max: 32 }).optional(),
    kind: enumOf(ACTION_KINDS).optional()
});

export const staffLogRow = object({
    id: string(),
    at: string(),
    staff: string().optional(),
    staffRole: enumOf(STAFF_ROLES).optional(),
    kind: enumOf(ACTION_KINDS),
    person: string().optional(),
    reason: string(),
    details: record(string())
});

export const staffLog = object({ rows: array(staffLogRow), cursor: string().optional() });

export type StaffLog = Infer<typeof staffLog>;

export const adminPauseInput = object({ paused: boolean() });

/** The shop's money as the reader's wallet holds its roles: the contract's books, this server's seller, and what waits for a person. */
export const adminShopMoney = union([
    object({ configured: literal(false) }),
    object({
        configured: literal(true),
        shop: string(),
        chainId: number(),
        revenue: string(),
        owed: string(),
        held: string(),
        solvent: boolean(),
        share: number(),
        maxShare: number(),
        paused: boolean(),

        /** This server's quote key, whether it holds the seller role, and the seller the contract names. */
        seller: object({ address: string(), allowed: boolean(), named: string() }),
        roles: object({ owner: boolean(), pauser: boolean() }),
        undelivered: number(),
        refunding: number()
    })
]);

export type AdminShopMoney = Infer<typeof adminShopMoney>;

/** Who operates the markets: this server's key, whether it holds the operator's role, the operator the contract names, and whether the reader's wallet owns the contract. */
export const adminMarkets = union([
    object({ configured: literal(false) }),
    object({
        configured: literal(true),
        markets: string(),
        chainId: number(),
        operator: object({ address: string(), allowed: boolean(), named: string() }),
        owner: boolean()
    })
]);

export type AdminMarkets = Infer<typeof adminMarkets>;

const adminMinterChange = object({
    id: string(),
    contract: string(),
    operation: enumOf(MINTER_OPERATIONS),
    state: enumOf(MINTER_STATES),
    by: string(),
    reason: string(),
    hash: string().optional(),
    failure: string().optional(),
    at: string(),
    settledAt: string().optional()
});

/**
 * Who may mint the NFTs: the address of the minting key, each NFT contract with what NuraChain says of
 * the key's `MINTER_ROLE` and of the reader's wallet's `DEFAULT_ADMIN_ROLE`, and the changes asked of
 * those roles, newest first. A contract is named by a key the staff address it with, and carries the
 * change that is waiting on the owner's wallet or on NuraChain, if there is one.
 */
export const adminMinters = union([
    object({ configured: literal(false) }),
    object({
        configured: literal(true),
        chainId: number(),
        minter: string(),
        admin: string().optional(),
        contracts: array(object({
            key: string(),
            name: string(),
            address: string(),
            state: enumOf(MINTER_CONTRACT_STATES),

            /** The chain the node answered on, where it is not the one this server is set to. */
            node: number().optional(),
            role: string().optional(),
            minter: boolean().optional(),
            admin: boolean().optional(),
            open: adminMinterChange.optional()
        })),
        changes: array(adminMinterChange),
        updatedAt: string().optional()
    })
]);

export type AdminMinters = Infer<typeof adminMinters>;

export const adminMinterInput = object({ reason: said() });

export const adminMinterSentInput = object({ hash: string({ pattern: /^0x[0-9a-fA-F]{64}$/ }) });

/** A change recorded as asked, and the call the owner's wallet sends for it. */
export const adminMinterAsked = object({ change: string(), call: walletCall });

export type AdminMinterAsked = Infer<typeof adminMinterAsked>;

export const adminShopRefundInput = object({ reason: said() });

export const vaultAmountInput = object({ amount: string({ max: 40 }) });

export const vaultGame = object({
    id: string(),
    game: string(),
    amount: string(),
    feeBps: number(),
    seats: number(),
    seat: number(),
    state: enumOf(ESCROW_STATES),
    won: boolean().optional(),
    share: string().optional(),
    openTx: string().optional(),
    closeTx: string().optional(),
    match: string().optional(),
    at: string()
});

export type VaultGame = Infer<typeof vaultGame>;

export const vaultGames = object({ games: array(vaultGame), cursor: string().optional() });

export type VaultGames = Infer<typeof vaultGames>;

export const vaultGamesQuery = object({ cursor: string({ max: 80 }).optional() });

export const adminPeopleQuery = object({
    q: string({ max: 80 }).optional(),
    list: enumOf(PEOPLE_LISTS).optional(),
    cursor: string({ max: 80 }).optional()
});

const adminFace = {
    handle: string(),
    displayName: string(),
    hue: number(),
    avatar: string().optional(),
    address: string().optional(),
    createdAt: string(),
    minor: boolean(),
    suspended: boolean(),
    staff: enumOf(STAFF_ROLES).optional(),
    reports: number()
};

export const adminPeople = object({ rows: array(object(adminFace)), cursor: string().optional() });

export type AdminPeople = Infer<typeof adminPeople>;

/** A look the person owns, as the staff read it: how it came, from whom when a friend gave it, when, and whether they wear it. */
const adminLook = object({ item: string(), via: enumOf(OWNED_VIA), from: string().optional(), at: string(), worn: boolean() });

export const adminNoteInput = object({ text: said() });

export const adminSuspendInput = object({
    days: union(SUSPEND_DAYS.map((days) => literal(days))).optional(),
    category: enumOf(SUSPEND_CATEGORIES),
    reason: said()
});

export const adminLiftInput = object({ reason: said() });

export const adminClearInput = object({ part: enumOf(CLEAR_PARTS), reason: said() });

export const adminSignOutInput = object({ reason: said() });

export const adminGiveInput = object({ item: string({ max: 40 }), reason: said() });

export const adminTakeInput = object({ reason: said() });

export const adminMinorInput = object({ minor: boolean(), reason: said() });

export const adminDeleteInput = object({ reason: said() });

/** The account is gone; its handle is all that is left to answer with. */
export const adminDeleted = object({ handle: string() });

export type AdminDeleted = Infer<typeof adminDeleted>;

export const adminHistoryQuery = object({ cursor: string({ max: 80 }).optional() });

export const reclaimInput = object({ id: string({ max: 36 }) });

export const vaultBreakInput = object({ days: union(BREAK_DAYS.map((days) => literal(days))) });

export const vaultTermsInput = object({ adult: literal(true) });

/** A look of `domains/shop/catalogue.ts` the reader owns: how it came to them, when, and who gave it when it was a gift. */
export const ownedLook = object({
    item: string(),
    via: enumOf(OWNED_VIA),
    at: string(),
    from: string().optional(),

    /** The look minted, or being minted, into the reader's wallet. */
    nft: nftMark.optional()
});

/** Everything the reader owns and what they chose for each slot; a slot with nothing chosen is Classic. */
export const shopCollection = object({
    owned: array(ownedLook),
    chosen: array(object({ slot: enumOf(SLOT_IDS), item: string() }))
});

export type ShopCollectionView = Infer<typeof shopCollection>;

/** A look chosen for a slot, or Classic when `item` is left out. */
export const shopChooseInput = object({
    slot: enumOf(SLOT_IDS),
    item: string({ max: 40 }).optional()
});

/** A look or a bundle on sale, in wei, and its sale while one runs. What the shop does not list is not for sale. */
const shopPrice = object({
    id: string(),
    price: string(),
    sale: object({ price: string(), until: string() }).optional()
});

/** The shop as the reader finds it: not open here, or what is on sale, the featured collection, whether they may buy, and whether their own looks cost them nothing. */
export const shopState = union([
    object({
        open: literal(false),
        items: array(shopPrice),
        featured: enumOf(SHOP_COLLECTIONS),
        may: enumOf(SHOP_MAY),
        free: literal(true).optional()
    }),
    object({
        open: literal(true),
        chainId: number(),
        items: array(shopPrice),
        featured: enumOf(SHOP_COLLECTIONS),
        may: enumOf(SHOP_MAY),
        free: literal(true).optional()
    })
]);

export type ShopState = Infer<typeof shopState>;

/** A look or a bundle to buy, for the reader or, by handle, for a friend. */
export const shopOrderInput = object({
    item: string({ max: 40 }),
    for: string({ max: 40 }).optional()
});

/** One order the reader placed: what, for whom when it is a gift, its price in wei, where it stands and its transaction. */
export const shopOrder = object({
    id: string(),
    item: string(),
    for: string().optional(),
    price: string(),
    state: enumOf(ORDER_STATES),
    deadline: string(),
    hash: string().optional(),

    /** The word the shop refused the payment with, while the order is `failed`. */
    failure: string().optional(),

    /** Whether the sale gave anything: a look already owned by then gives nothing. */
    delivered: boolean().optional(),
    at: string(),
    paidAt: string().optional()
});

export type ShopOrderView = Infer<typeof shopOrder>;

/** An order, and the purchase the reader's wallet sends to pay for it. */
/** An order and the call the buyer's wallet sends to pay it. */
export const shopPaying = object({ order: shopOrder, call: walletCall });

export type ShopPaying = Infer<typeof shopPaying>;

/** What Buy is answered with: an order to pay, or a look the reader is given at once and pays nothing for. */
export const shopPurchase = union([shopPaying, object({ given: literal(true) })]);

export type ShopPurchase = Infer<typeof shopPurchase>;

export const shopSentInput = object({ hash: string({ pattern: /^0x[0-9a-fA-F]{64}$/ }) });

export const shopOrders = object({ orders: array(shopOrder), cursor: string().optional() });

export type ShopOrders = Infer<typeof shopOrders>;

export const shopOrdersQuery = object({ cursor: string({ max: 80 }).optional() });

/** The NURA in the reader's wallet, in wei. */
export const shopBalance = object({ address: string(), wallet: string() });

export type ShopBalance = Infer<typeof shopBalance>;

/** What the shop owes the reader for the people they brought in, in wei, and the share of a sale it credits, in basis points. */
export const shopEarnings = object({ address: string(), earnings: string(), share: number() });

export type ShopEarnings = Infer<typeof shopEarnings>;

/** Whether donations are open here, and for the reader: whether they take them, whether they may give, and the amounts, in wei. */
export const donationsState = union([
    object({ open: literal(false) }),
    object({
        open: literal(true),
        accepting: boolean(),
        may: enumOf(DONATE_MAY),
        presets: array(string()),
        least: string(),
        most: string()
    })
]);

export type DonationsState = Infer<typeof donationsState>;

/** One gift, as its giver or its receiver reads it: `to` for a gift of theirs, `from` for one to them. */
export const donation = object({
    id: string(),
    to: string().optional(),
    from: string().optional(),
    amount: string(),
    state: enumOf(DONATION_STATES),
    game: string(),
    deadline: string(),
    hash: string().optional(),

    /** The chain's word for a gift it refused, or for what it holds in the gift's place. */
    failure: string().optional(),
    at: string(),
    confirmedAt: string().optional()
});

export type DonationView = Infer<typeof donation>;

/** A gift, and the call the reader's wallet sends to make it. */
export const donationPaying = object({ donation, call: walletCall });

export type DonationPaying = Infer<typeof donationPaying>;

export const donationInput = object({
    match: string({ max: 64 }),
    to: string({ max: 64 }),

    /** Wei. */
    amount: string({ pattern: /^[0-9]{1,40}$/ })
});

export const donationSentInput = object({ hash: string({ pattern: /^0x[0-9a-fA-F]{64}$/ }) });

export const donations = object({ donations: array(donation), cursor: string().optional() });

export type Donations = Infer<typeof donations>;

export const donationsQuery = object({ side: enumOf(['given', 'received']), cursor: string({ max: 80 }).optional() });

/** The players of a game the reader watches, and whether the reader may give to each. */
export const donationPlayers = object({ players: array(object({ who: string(), may: boolean() })) });

export type DonationPlayers = Infer<typeof donationPlayers>;

export const donationPlayersQuery = object({ match: string({ max: 64 }) });

export const donationsAccepting = object({ accepting: boolean() });

export const donationsAcceptInput = object({ on: boolean() });

/** Whether markets are open here, and for the reader: whether they may take a position, and the limits, in wei. */
export const marketsState = union([
    object({ open: literal(false) }),
    object({
        open: literal(true),
        may: enumOf(MARKET_MAY),
        presets: array(string()),
        least: string(),
        most: string(),
        perBettor: string(),
        perDay: string(),
        pool: string(),
        feeBps: number(),

        /** Seconds a market takes positions for once its game has started. */
        window: number()
    })
]);

export type MarketsState = Infer<typeof marketsState>;

/** One outcome of a market: a seat and who sits in it, a side and who plays on it, or a draw. */
export const marketChoice = union([
    object({ kind: literal('seat'), seat: number(), who: string() }),
    object({ kind: literal('side'), seats: array(number()), who: array(string()) }),
    object({ kind: literal('draw') })
]);

export type MarketChoice = Infer<typeof marketChoice>;

/** One of the reader's positions as it stands, and what it came to once its market was resolved. */
export const marketPosition = object({
    id: string(),
    market: string(),
    match: string(),
    game: string(),
    outcome: number(),

    /** Who the outcome backed is, by handle as it is now. */
    choice: marketChoice,

    /** The reader's wallet that placed it, in lower case: its claim is sent from there. */
    address: string(),

    /** Wei. */
    amount: string(),
    state: enumOf(POSITION_STATES),
    deadline: string(),
    hash: string().optional(),

    /** The chain's word for a placement it refused. */
    failure: string().optional(),
    at: string(),
    confirmedAt: string().optional(),

    /** Once its market is resolved and the chain held it: its outcome happened, it did not, or every stake went back. */
    result: enumOf(['won', 'lost', 'refund']).optional(),

    /** Wei: what claiming it pays, from the pools the chain holds. */
    payout: string().optional(),
    claimableAt: string().optional(),
    claimedAt: string().optional(),

    /** Wei: what its claim paid, read off the claim's receipt. */
    paid: string().optional(),
    claimHash: string().optional()
});

export type MarketPositionView = Infer<typeof marketPosition>;

/** A market on one game: its outcomes and the stakes held on each, its state, and the reader's own positions. */
export const marketView = object({
    id: string(),
    match: string(),
    game: string(),
    state: enumOf(MARKET_STATES),
    closesAt: string(),
    feeBps: number(),
    minBettors: number(),
    minOutcomes: number(),

    /** Each outcome with the stakes the chain holds on it, in wei. */
    outcomes: array(object({ choice: marketChoice, pool: string() })),
    pool: string(),
    bettors: number(),

    /** The outcome that happened, once the game is over and the market was not called off. */
    outcome: number().optional(),
    claimableAt: string().optional(),
    hash: string().optional(),
    mine: array(marketPosition)
});

export type MarketView = Infer<typeof marketView>;

/** The market on a game, where there is one the reader may see. */
export const marketLook = object({ market: marketView.optional() });

export type MarketLook = Infer<typeof marketLook>;

/** A position, and the call the reader's wallet sends to place it. */
export const marketPaying = object({ position: marketPosition, call: walletCall });

export type MarketPaying = Infer<typeof marketPaying>;

export const marketPositionInput = object({
    outcome: number({ int: true, min: 0, max: 15 }),

    /** Wei. */
    amount: string({ pattern: /^[0-9]{1,40}$/ })
});

export const marketSentInput = object({ hash: string({ pattern: /^0x[0-9a-fA-F]{64}$/ }) });

export const marketPositions = object({ positions: array(marketPosition), cursor: string().optional() });

export type MarketPositions = Infer<typeof marketPositions>;

export const marketPositionsQuery = object({ cursor: string({ max: 80 }).optional() });

export const marketClaimInput = object({ positions: array(string({ max: 64 }), { min: 1, max: 50 }) });

export const marketClaimSentInput = object({
    hash: string({ pattern: /^0x[0-9a-fA-F]{64}$/ }),
    positions: array(string({ max: 64 }), { min: 1, max: 50 })
});

export const nftItem = object({
    contract: string(),
    tokenId: string(),
    standard: enumOf(['erc721', 'erc1155']),
    amount: string(),
    collection: string(),
    name: string(),
    image: string()
});

export type NftItem = Infer<typeof nftItem>;

export const nftPage = object({
    configured: boolean(),
    total: number(),
    items: array(nftItem)
});

export type NftPage = Infer<typeof nftPage>;

export const nftQuery = object({ offset: string({ max: 6 }).optional(), limit: string({ max: 3 }).optional() });

export const langQuery = object({ lang: string({ trim: true, max: 32 }).optional() });


/* -------------------------------------------------------------------------- devices */

/**
 * Who vouched for a device, as a closed set.
 *
 * It is a required field on the wire and a required prop on the badge: every device carries a
 * wallet proof, and a device that cannot be proven must not be able to render as one by leaving
 * the question out.
 */
export const attestation = enumOf(['wallet', 'contract']);

export type Attestation = Infer<typeof attestation>;

/**
 * One device.
 *
 * The public keys are published on purpose. The browser re-derives `id` from them on every read -
 * `id === base64url(SHA-256(exchangeKey || signingKey)).slice(0, 22)` - so a server that swapped a
 * device's keys for its own produces a row that no longer adds up, and the client can see that
 * without asking anyone. PR 12 wraps epoch keys to `exchangeKey` and checks signatures against
 * `signingKey`; there is no private half of either anywhere on this server.
 */
export const device = object({
    id: string(),
    label: string(),
    exchangeKey: string(),
    signingKey: string(),
    attested: attestation,

    /** Revoked devices stay in the list. A signed-out device that vanished would look like a bug. */
    revoked: boolean(),

    createdAt: string(),
    lastSeenAt: string().optional()
});

export type Device = Infer<typeof device>;

export const deviceList = object({
    devices: array(device),

    /** The device the session making this request is signed in on, if it has enrolled one. */
    current: string().optional()
});

export type DeviceList = Infer<typeof deviceList>;

export const deviceRef = object({ id: string() });

/**
 * What enrolment sends.
 *
 * `nonce` and `signature` are required: every account proves a device with the wallet on it, and
 * the server refuses an enrolment that arrives without one rather than attesting it itself.
 */
export const enrolInput = object({
    id: string({ max: 22 }),
    exchangeKey: string({ max: 512 }),
    signingKey: string({ max: 512 }),
    label: string({ trim: true, max: 64 }),
    nonce: string(),
    signature: string()
});

export const deviceLabelInput = object({ label: string({ trim: true, max: 64 }) });

/* ---------------------------------------------------------------- recovery */

/**
 * What this account's recovery vault looks like from outside it.
 *
 * `salt` is here because deriving the key needs it and it is public by construction - a salt is
 * part of a key, never part of a secret. `checkValue` is here so a browser can tell somebody their
 * phrase is wrong without first failing to open an archive. Nothing else about the vault travels,
 * and nothing that does would help anybody read a message.
 */
export const recoveryState = object({
    configured: boolean(),
    salt: string().optional(),
    checkValue: string().optional(),
    createdAt: string().optional()
});

export type RecoveryState = Infer<typeof recoveryState>;

/**
 * Writing or replacing the vault.
 *
 * Replacing is how a phrase is rolled: the client re-seals the SAME archive key under a new phrase,
 * so everything already archived stays readable and only the outer wrapping changes. This server
 * cannot tell the two cases apart, which is correct - it can read neither.
 */
export const recoveryVaultInput = object({
    salt: string(),

    /** The uncompressed P-256 point, which verifies a signature and decrypts nothing. */
    publicKey: string(),

    wrapped: string(),
    checkValue: string()
});

/** One epoch key, sealed to the archive key rather than to a device. */
export const archiveInput = object({
    conversationId: string({ max: 36 }),
    epoch: number({ int: true, min: 0, max: 2147483647 }),
    wrapped: string()
});

export const archiveEntry = object({
    conversationId: string(),
    epoch: number(),
    wrapped: string()
});

export const archiveList = object({ entries: array(archiveEntry) });

export type ArchiveList = Infer<typeof archiveList>;

/** A one-shot challenge for one device, plus the salt needed to derive the key that signs it. */
export const recoveryChallengeInput = object({ deviceId: string() });

export const recoveryChallengeOut = object({
    nonce: string(),
    salt: string(),
    expiresAt: string()
});

export const recoveryRestoreInput = object({
    deviceId: string(),
    nonce: string(),
    signature: string()
});

/** What a browser gets for proving the phrase: the sealed archive key, and nothing else. */
export const recoveryRestoreOut = object({ wrapped: string() });

/**
 * A device of somebody ELSE, as a peer may see it.
 *
 * A separate shape from `device` on purpose, and the difference is what is missing: no label, no
 * last-seen, no confirmation state, no revoked flag. Those answer "what are my devices" for an
 * owner; handing them to anyone who can open a conversation would publish a device count, a
 * last-seen timestamp and a name somebody typed - a description of their life, for a feature that
 * needs two public keys.
 *
 * What IS here is the proof. `attested` is narrowed to the two kinds that can be checked, and the
 * address, message and signature travel with the device so the recipient recovers the signer
 * ITSELF rather than believing this server about it. Without that, "wrap the epoch key to every
 * member device" means wrapping it to whatever list this server hands over.
 */
export const peerDevice = object({
    id: string(),
    exchangeKey: string(),
    signingKey: string(),

    /** Only the provable kinds. A server-attested device is not listed to a peer at all. */
    attested: enumOf(['wallet', 'contract']),

    /** The address that signed the enrolment, the exact bytes, and the signature over them. */
    address: string(),
    message: string(),
    signature: string()
});

export type PeerDevice = Infer<typeof peerDevice>;

/**
 * One member of a conversation and the devices a key may be wrapped to.
 *
 * `devices` is empty rather than absent when somebody has none, because the client has to tell
 * "nobody on the other side can read this" from "I have not loaded the other side yet", and a
 * missing key cannot say that.
 */
export const conversationMember = object({
    /**
     * The account uuid, and the only uuid this product puts on the wire.
     *
     * Everywhere else a person is a handle - the public identifier, the url key, the thing a
     * rename is supposed to change. `nura-e2ee/v1` binds the sender's account into the AAD, and an
     * identifier somebody can rename is one that stops matching a signature made last week. So the
     * crypto gets the immutable id and nothing else does.
     */
    accountId: string(),

    handle: string(),

    /**
     * The wallet this account signs in with.
     *
     * It is what anchors a device attestation to a PERSON, and it is shown so it can be compared out
     * of band the way a safety number is. Without it the attestation chain terminates in an address
     * the server chose, agreeing only with itself.
     */
    address: string().optional(),

    devices: array(peerDevice)
});

export const conversationDevices = object({ members: array(conversationMember) });

export type ConversationDevices = Infer<typeof conversationDevices>;

/**
 * A device that may have signed something in this conversation's past, revoked ones included.
 *
 * The recipient list and the signer list are different questions and this is the second one. A
 * device revoked last month still signed what it signed; hiding it would make every message of
 * every epoch it touched permanently unverifiable, which turns replacing a laptop into losing a
 * conversation's provenance. `revoked` travels so the reader can say which it is looking at, and
 * nothing here is ever a recipient - that list comes from `conversationDevices`, and the server
 * refuses a revoked device as a recipient anyway.
 */
export const peerSigner = object({
    accountId: string(),
    handle: string(),
    id: string(),
    exchangeKey: string(),
    signingKey: string(),
    revoked: boolean(),
    attested: enumOf(['wallet', 'contract']),
    address: string(),
    message: string(),
    signature: string()
});

export type PeerSigner = Infer<typeof peerSigner>;

export const conversationSigners = object({ signers: array(peerSigner) });

export type ConversationSigners = Infer<typeof conversationSigners>;

/* -------------------------------------------------------------------------- social */

/** The answer to a write that has nothing to report but that it happened. */
export const ack = object({ ok: boolean() });

export const relation = enumOf(['me', 'friend', 'incoming', 'outgoing', 'blocked', 'none']);

export type Relation = Infer<typeof relation>;

export const muteSubject = enumOf(['person', 'conversation', 'game', 'notice']);

export type MuteSubject = Infer<typeof muteSubject>;

export const messageRefusal = enumOf(['blocked', 'strangers-off', 'minor-safety', 'self']);

/**
 * Somebody else, as this viewer is allowed to see them.
 *
 * `lastSeenAt` is ABSENT rather than null when the viewer may not have it. That is the privacy
 * switch being enforced where it cannot be undone: a client cannot render what it was never
 * sent, and a filter it was trusted to apply is a filter one code path forgets.
 */
export const personSummary = object({
    /** The HANDLE. Every person reference on this wire is one - see the identity notes. */
    id: string(),
    handle: string(),
    displayName: string(),

    /**
     * What they wrote about themselves, empty when they have written nothing.
     *
     * Not gated by privacy the way `lastSeenAt` is: a bio is a sentence somebody chose to publish
     * on their own profile, which is a different kind of fact from when they were last online.
     */
    bio: string(),

    avatar: string().optional(),
    hue: number(),
    isMinor: boolean(),
    lastSeenAt: string().optional(),

    /** The frame round their picture and the ground behind their name, looks they bought; absent for Classic. */
    deco: string().optional(),
    nameplate: string().optional()
});

export type PersonSummary = Infer<typeof personSummary>;

/**
 * One row of a game's leaderboard: a person, their rating and what it was earned on.
 *
 * `played` travels beside `rating` deliberately. A rating on its own invites the reading that a
 * number near the top was hard-won, and the honest qualifier is how many games are behind it -
 * which is also what the `MIN_PLAYED` floor on the query is for.
 */
export const standing = object({
    handle: string(),

    /**
     * Enough to draw the row, and deliberately less than a person.
     *
     * It travels WITH the row rather than being fetched per name, because a leaderboard is the one
     * list in this product where nearly every row is somebody the reader has never been told about:
     * a payload of bare handles made twenty rows twenty requests, which is the shape that took the
     * rate limiter out during the responsive matrix.
     *
     * But this route is UNGUARDED with the rest of the catalogue, so whatever is here is published
     * to anybody at all - and it shipped for one commit as a whole `personSummary`, which carries a
     * bio and `isMinor`. Every other route that says who somebody is sits behind a session. A
     * child-safety flag broadcast to the open internet is not a thing to hand over so an avatar can
     * be the right colour, and a name and a hue are all an avatar asks for.
     */
    person: object({
        handle: string(),
        displayName: string(),
        hue: number(),

        /** Looks somebody bought to be seen in: public by what they are. */
        deco: string().optional(),
        nameplate: string().optional()
    }),

    rating: number(),
    played: number(),
    won: number(),

    /**
     * Where this row stands, counted by the SERVER over the whole board.
     *
     * The client used to draw it as `standings.indexOf(row) + 1`, which is right only while the
     * board is one page that starts at the top - and wrong the moment anything is paged, or a row
     * is shown out of band. It is also O(n^2) over the array it is searching.
     *
     * Ties share a rank: two people on the same XP with the same rating are both 4th, because the
     * order that separates them is `handle` and being earlier in the alphabet is not an achievement.
     */
    rank: number(),

    /**
     * What this person earned, over the window being asked about.
     *
     * The board RANKS by this rather than by rating, and the two say different things on purpose.
     * A rating is a running estimate of how well somebody plays and it can go down; XP is a count
     * of what they did, so it only goes up and it can be summed over a month. Ranking a monthly
     * board by rating would just be the all-time board with the inactive hidden.
     */
    xp: number()
});

/**
 * How far back a board looks.
 *
 * Four windows rather than one, because "the best players" and "who has been at it this week" are
 * different questions and a single all-time board only ever answers the first - which is the board
 * nobody new can ever appear on.
 *
 * The boundaries are Postgres `date_trunc` over `now()`, so they are the SERVER's day and month.
 * That is stated rather than hidden: somebody in Tehran sees a board that turns over at UTC
 * midnight, which is a real limitation and a smaller one than storing everybody's timezone to fix.
 */
export type Standing = Infer<typeof standing>;

export const leaderboardWindow = enumOf(['today', 'month', 'year', 'all', 'season']);

export type LeaderboardWindow = Infer<typeof leaderboardWindow>;

export const leaderboardQuery = object({
    window: leaderboardWindow.optional(),

    /**
     * Where the next page starts, as the last rank already shown.
     *
     * A rank rather than a row-value keyset, which is what `matches/history` uses and what this
     * would normally copy. The board's order is already a total one, but the RANK has to be
     * computed over every row whichever page is asked for - so the window function runs regardless,
     * and once it has, "everything after rank 20" is both the cheapest predicate and the only one
     * that keeps the numbers on the second page continuous with the first.
     *
     * A STRING on the wire, like every other cursor in this api, because a query parameter always
     * IS one - `?after=10` arrives as `"10"`, and a `number()` here refused it as "Expected a
     * number" on every request that tried to page. `matches/history` and `notifications` both carry
     * their cursor as a string for the same reason, so this is the shape rather than an exception.
     *
     * Bounded and parsed on the far side of the boundary: it reaches a comparison against an
     * integer, and an unbounded value there is a 22003 - the class of 500 this server has now been
     * bitten by three times.
     */
    after: string({ max: 12 }).optional()
});

export const leaderboard = object({
    game: string(),
    window: leaderboardWindow,
    standings: array(standing),

    /** Absent when this is the last page, exactly as the history cursor is. */
    cursor: number().optional(),

    /** On the `season` window, the season it ranks; absent between seasons, when that board is empty. */
    season: object({ number: number(), name: string(), startedAt: string(), endsAt: string() }).optional()
});

export type Leaderboard = Infer<typeof leaderboard>;

/**
 * A request, and the PERSON on the other end of it.
 *
 * `from` and `to` are handles because that is how this wire names anybody, and the relation checks
 * compare them. The person travels as well, and has to: the browser renders a request row out of
 * `people.store`, which holds only what the server has actually sent. Sending handles alone meant a
 * request from somebody this browser had never seen rendered as NOTHING - the Requests tab counted
 * it in the badge and showed an empty panel underneath, with no way to accept or decline. That is
 * the ordinary case for a friend request, not an exotic one; a stranger is who sends you one.
 */
export const friendRequest = object({
    id: string(),
    from: string(),
    to: string(),
    at: string(),

    /** The other side, from the reader's point of view: the sender of an incoming request. */
    person: personSummary
});

export type FriendRequest = Infer<typeof friendRequest>;

export const mute = object({ kind: muteSubject, id: string() });

/** Everything one account knows about its own relationships. One call on boot. */
export const socialGraph = object({
    friends: array(personSummary),
    incoming: array(friendRequest),
    outgoing: array(friendRequest),
    blocked: array(personSummary),
    mutes: array(mute)
});

export type SocialGraph = Infer<typeof socialGraph>;

export const suggestion = object({ person: personSummary, mutual: number() });

export const suggestionList = object({ suggestions: array(suggestion) });

export const personList = object({ people: array(personSummary) });

export const namesQuery = object({ handles: string({ max: 2400 }) });

export const peopleQuery = object({ q: string({ max: 64 }) });

/**
 * A profile as seen by somebody in particular: the person, our relationship, and whether the
 * viewer may write to them. The last one is a SERVER answer, so the compose box can be honest
 * about a door the server is going to hold shut anyway.
 */
export const personView = object({
    person: personSummary,
    relation,
    mutual: number(),
    joinedAt: string().optional(),
    refusal: messageRefusal.optional(),

    /** The cover and colours of their profile, and what plays over it as it opens; absent for Classic. */
    theme: string().optional(),
    effect: string().optional()
});

export type PersonView = Infer<typeof personView>;

/**
 * A profile as somebody who is not signed in sees it: the face and when they joined, and nothing a
 * relationship decides. No online state, no last seen, no friends, and no account under 18 at all.
 */
export const publicPerson = object({
    person: object({
        handle: string(),
        displayName: string(),
        bio: string(),
        avatar: string().optional(),
        hue: number(),

        /** Looks somebody bought to be seen in: public by what they are, and with the page's two, all a set is worked out from. */
        deco: string().optional(),
        nameplate: string().optional()
    }),
    joinedAt: string(),
    theme: string().optional(),
    effect: string().optional()
});

export type PublicPerson = Infer<typeof publicPerson>;

/**
 * What the campaign running now gives: a look to whoever invited for each friend whose invite
 * counts, one to the friend, a look for a number of friends, at most `most` rewards a person, and
 * whether every reward is looked at first. Never which reward is waiting for whom.
 */
const inviteCampaign = object({
    name: string(),
    inviter: string().optional(),
    invitee: string().optional(),
    milestones: array(object({ count: number(), item: string() })),
    most: number().optional(),
    review: boolean(),
    endsAt: string().optional()
});

/**
 * The reader's own code and the link that carries it (`next` is when a new one may be made, while
 * that is still ahead), what came of their links over every code they have had (the devices that
 * opened one, a device a day, the friends who joined and those who played), and the campaign
 * running now.
 */
export const inviteSummary = object({
    code: string(),
    link: string(),
    since: string(),
    next: string().optional(),
    visits: number(),
    joined: number(),
    played: number(),
    campaign: inviteCampaign.optional()
});

export type InviteSummary = Infer<typeof inviteSummary>;

const inviteFace = object({
    handle: string(),
    displayName: string(),
    avatar: string().optional(),
    hue: number(),
    deco: string().optional()
});

/**
 * What a link's page shows of whoever invited: their face as their public profile shows it, and
 * nothing where that profile shows nothing (a minor), though the link still works.
 */
export const inviteCard = object({ inviter: inviteFace.optional() });

export type InviteCard = Infer<typeof inviteCard>;

/** Somebody the reader invited: their face, when they joined and whether they have played, and nothing else of them. */
export const invitedPeople = object({
    people: array(object({ person: inviteFace, joinedAt: string(), played: boolean() })),
    cursor: string().optional()
});

export type InvitedPeople = Infer<typeof invitedPeople>;

export const invitedQuery = object({ cursor: string({ max: 80 }).optional() });

/**
 * The top inviters: friends whose invite counted, in the campaign running now or all time with
 * none, each in a place of their own; and the reader's own place when they are on it. `listed`
 * says whether the reader let themselves be shown.
 */
export const inviteBoard = object({
    listed: boolean(),
    campaign: object({ name: string() }).optional(),
    rows: array(object({ place: number(), person: inviteFace, friends: number() })),
    me: object({ place: number(), friends: number() }).optional()
});

export type InviteBoard = Infer<typeof inviteBoard>;

/** Whether the reader is shown among the top inviters. */
export const inviteListed = object({ listed: boolean() });

export type InviteListed = Infer<typeof inviteListed>;

/**
 * What the reader's invites have earned them at tables played for NURA: the part of each seat's fee
 * the vault pays whoever brought that player in, the fee it is a part of, and everything the vault
 * has paid the reader's wallet so far, which already sits in their balance there. Off where the server
 * keeps no vault, or the reader has no wallet.
 */
export const inviteEarnings = union([
    object({ tables: literal(false) }),
    object({ tables: literal(true), share: number(), fee: number(), earned: string() })
]);

export type InviteEarnings = Infer<typeof inviteEarnings>;

export const inviteListedInput = object({ on: boolean() });

export const inviteVisitInput = object({ visitor: string({ pattern: VISITOR_SHAPE }) });

export const personRef = object({ id: string() });

export const voiceScope = enumOf(VOICE_SCOPES);

export const voiceSwitch = object({ voice: voiceScope });

export const answerInput = object({ id: string(), outcome: enumOf(['accepted', 'declined']) });

export const requestResult = object({ outcome: enumOf(['sent', 'accepted']) });

export const muteInput = object({ kind: muteSubject, id: string(), muted: boolean() });

export const reportCategory = enumOf(['harassment', 'spam', 'cheating', 'inappropriate', 'other']);

/**
 * What a report says, and what it may show.
 *
 * The disclosure is one message and never more. Under `nura-e2ee/v1` this server cannot read a
 * conversation, so moderation sees exactly what the reporter chose to show it - and `frankingKey`
 * is what makes that excerpt worth reading: with it the server recomputes the commitment the sender
 * published and its own MAC over it, and a fabricated message fails both. Without franking, "they
 * said this" would be an assertion anybody could make about anybody.
 */
export const reportInput = object({
    id: string(),
    category: reportCategory,

    conversationId: string().optional(),
    messageId: string().optional(),

    /** The words, in the clear, because disclosing them is the whole point of filing. */
    text: string().optional(),

    /** The key the commitment was made under. Sealed inside the message until a reader shows it. */
    frankingKey: string().optional(),

    /** Also to the staff of the group whose room the line is in (MS-D40). Only with the line shown. */
    group: literal(true).optional()
});

export const reportResult = object({ id: string() });

export const reportEntry = object({
    id: string(),
    against: string(),
    category: reportCategory,
    status: enumOf(['received', 'reviewed', 'actioned']),
    at: string()
});

export const reportList = object({ reports: array(reportEntry) });

/** A person as the staff's lists draw one: the face, and their role on the staff while they hold one. */
const staffFaceFields = { handle: string(), displayName: string(), hue: number(), avatar: string().optional(), staff: enumOf(STAFF_ROLES).optional() };

const staffFace = object(staffFaceFields);

const adminReportFields = {
    id: string(),
    category: reportCategory,
    status: enumOf(REPORT_STATUSES),
    at: string(),
    disclosed: boolean(),
    by: staffFace,
    about: staffFace
};

export const adminReportRow = object(adminReportFields);

export const adminReports = object({ rows: array(adminReportRow), cursor: string().optional(), waiting: number() });

export type AdminReports = Infer<typeof adminReports>;

export const adminReport = object({
    ...adminReportFields,
    message: string().optional(),
    together: array(object({ id: string(), game: string(), at: string(), live: boolean(), by: string().optional(), about: string().optional() })),
    history: array(staffLogRow)
});

export type AdminReport = Infer<typeof adminReport>;

export const adminReportsQuery = object({ status: enumOf(REPORT_LISTS).optional(), cursor: string({ max: 80 }).optional() });

export const adminReviewInput = object({ outcome: enumOf(REPORT_OUTCOMES), reason: said() });

export const reportsWaiting = object({ count: number() });

const adminGameRow = object({ game: string(), status: gameStatus, matches: number(), tables: number() });

export const adminPlay = object({
    games: array(adminGameRow),
    stuck: number()
});

export type AdminPlay = Infer<typeof adminPlay>;

/** An alert standing, named to a role that opens its section (`ops/measures.ts`): what crossed, about what, its value, its limit and since when. */
const standingAlert = object({
    alert: enumOf(ALERT_KINDS),
    about: string().optional(),
    level: enumOf(ALERT_LEVELS),
    value: number(),
    limit: number(),
    since: string()
});

/** How many wait, and the seconds the oldest has waited; no age for nothing waiting. */
const waitingFor = { count: number(), oldest: number().optional() };

/** The server's own measures over the last hour, and what the latest sample of the database read. */
const serverWatch = object({
    opened: number(),
    closed: record(number()),
    refused: record(number()),
    deepest: number(),
    waiting: number(),
    delivery: object({ frames: number(), p50: number(), p95: number(), p99: number() }).optional(),
    families: array(object({ family: enumOf(FAMILIES), requests: number(), failed: number() })),
    queues: array(object({ queue: enumOf(QUEUES), ...waitingFor })),
    moves: record(number()),
    sampledAt: string().optional()
});

/** The money on its way, as the monitor holds it; what this server does not run is absent. */
const payoutsWatch = object({
    stuck: number().optional(),
    markets: object(waitingFor).optional(),
    failedLocks: number(),
    failing: array(object({ worker: enumOf(WORKERS), count: number(), oldest: number() })),
    reachable: boolean(),
    checks: object({ open: number(), oldest: number().optional() }).optional()
});

export const adminOverview = object({
    at: string(),
    people: object({ total: number(), day: number(), week: number(), active: number(), suspended: number(), minors: number() }),
    online: number(),
    games: array(adminGameRow),
    stuck: number(),
    reports: number(),
    money: object({ playing: number(), inPlay: string(), stuck: number() }).optional(),

    /** What paid orders not refunded came to, in wei, over the last day, the week and in all, and how many delivered nothing, for a role that opens Money where the shop runs. */
    shop: object({ day: string(), week: string(), all: string(), undelivered: number() }).optional(),

    /** The rewards of inviting friends that wait for the staff, for a role that opens Invites. */
    invites: object({ waiting: number() }).optional(),

    /** The disagreements with NuraChain still open, for a role that opens Money where this server checks any. */
    checks: number().optional(),

    /** The alerts standing that the reader's role opens: the server's to `health`, the money's to `money`. */
    alerts: array(standingAlert),
    health: object({
        uptime: number(),
        rss: number(),
        heap: number(),
        loop: object({ busy: number(), stall: number() }),
        pool: object({ total: number(), idle: number(), waiting: number() }),
        sockets: number(),
        requests: number(),
        failed: number(),
        failures: array(object({ at: string(), method: string(), path: string(), status: number() })),
        watch: serverWatch.optional()
    }).optional(),
    payouts: payoutsWatch.optional()
});

export type AdminOverview = Infer<typeof adminOverview>;

/** What inviting friends came to in a window: devices that opened a link, friends who joined, played and were flagged, and the rewards written, by how each stands now. */
const inviteFunnel = object({
    visits: number(),
    joined: number(),
    played: number(),
    flagged: number(),
    given: number(),
    review: number(),
    refused: number(),
    taken: number()
});

/** A campaign as the staff read it: what it gives, its limits and window, who wrote it, and what came of it. */
export const adminInviteCampaign = object({
    id: string(),
    name: string(),
    state: enumOf(CAMPAIGN_STATES),
    inviterItem: string().optional(),
    inviteeItem: string().optional(),
    milestones: array(object({ count: number(), item: string() })),
    most: number().optional(),
    review: boolean(),
    startsAt: string().optional(),
    endsAt: string().optional(),
    at: string(),
    by: string().optional(),
    running: boolean(),

    /** It has written a reward, so what it gives stays as it is. */
    gave: boolean(),
    joined: number(),
    played: number(),
    given: number(),
    waiting: number(),
    refused: number(),
    taken: number()
});

export type AdminInviteCampaign = Infer<typeof adminInviteCampaign>;

/** Inviting friends at a glance, by UTC days: today, the last seven days and all, each of the last fourteen days, the inviters whose friends played most, the campaign running and the rewards waiting. */
export const adminInvites = object({
    today: inviteFunnel,
    week: inviteFunnel,
    all: inviteFunnel,
    days: array(object({ day: string(), visits: number(), joined: number(), played: number() })),
    top: array(object({ person: staffFace, joined: number(), played: number(), flagged: number() })),
    running: adminInviteCampaign.optional(),
    waiting: number()
});

export type AdminInvites = Infer<typeof adminInvites>;

export const adminInviteCampaigns = object({ campaigns: array(adminInviteCampaign), cursor: string().optional() });

export type AdminInviteCampaigns = Infer<typeof adminInviteCampaigns>;

export const adminCampaignsQuery = object({ cursor: string({ max: 80 }).optional() });

/** A campaign as the staff write it, whole, every time: an absent look, limit or end is none. */
export const adminCampaignInput = object({
    name: string({ min: 3, max: 80, pattern: SAYS_SOMETHING }),
    inviterItem: string({ min: 1, max: 40 }).optional(),
    inviteeItem: string({ min: 1, max: 40 }).optional(),
    milestones: array(object({ count: number({ int: true, min: 1, max: MILESTONE_MOST }), item: string({ min: 1, max: 40 }) }), { max: MILESTONES_MOST }),
    most: number({ int: true, min: 1, max: CAMPAIGN_MOST }).optional(),
    review: boolean(),
    startsAt: string({ max: 40 }).optional(),
    endsAt: string({ max: 40 }).optional(),
    reason: said()
});

export type AdminCampaignInput = Infer<typeof adminCampaignInput>;

export const adminCampaignMove = object({ to: enumOf(CAMPAIGN_MOVES), reason: said() });

/** A reward as the staff read it: for whom, what for, how it stands and who decided, the invite's flags and the friend it came through. */
export const adminInviteReward = object({
    id: string(),
    kind: enumOf(REWARD_KINDS),
    milestone: number().optional(),
    item: string(),
    state: enumOf(REWARD_STATES),
    delivered: boolean().optional(),
    at: string(),
    decidedAt: string().optional(),
    decidedBy: string().optional(),
    reason: string().optional(),
    campaign: object({ id: string(), name: string() }),
    flags: array(enumOf(INVITE_FLAGS)).optional(),
    person: object({ ...staffFaceFields, suspended: boolean() }),
    friend: staffFace.optional()
});

export type AdminInviteReward = Infer<typeof adminInviteReward>;

export const adminInviteRewards = object({ rewards: array(adminInviteReward), cursor: string().optional(), waiting: number() });

export type AdminInviteRewards = Infer<typeof adminInviteRewards>;

/**
 * Inviting friends as one person's page reads it: who invited them, by which code and when, when their invite
 * counted and its flags; what came of their own invites; and their rewards newest first, fifty of them.
 */
export const adminPersonInvites = object({
    by: object({
        person: staffFace.optional(),
        code: string().optional(),
        at: string(),
        countedAt: string().optional(),
        flags: array(enumOf(INVITE_FLAGS)).optional(),
        campaign: object({ id: string(), name: string() }).optional()
    }).optional(),
    invited: object({ joined: number(), played: number(), flagged: number() }),
    rewards: array(adminInviteReward),
    more: boolean().optional()
});

export type AdminPersonInvites = Infer<typeof adminPersonInvites>;

export const adminPerson = object({
    ...adminFace,
    bio: string(),
    lastSeenAt: string().optional(),
    strangers: boolean(),
    shown: boolean(),
    wallets: array(string()),
    filed: number(),
    sessions: array(object({
        browser: string().optional(),
        system: string().optional(),
        openedAt: string(),
        usedAt: string().optional(),
        device: boolean()
    })),
    devices: array(object({
        label: string(),
        browser: string().optional(),
        system: string().optional(),
        attested: string(),
        createdAt: string(),
        seenAt: string().optional(),
        revoked: boolean()
    })),
    reportsAbout: array(object({
        id: string(),
        against: boolean(),
        other: string(),
        category: string(),
        status: enumOf(REPORT_STATUSES),
        at: string()
    })),
    paid: object({ acceptedAt: string().optional(), breakUntil: string().optional() }),
    suspension: object({ category: enumOf(SUSPEND_CATEGORIES), until: string().optional(), since: string() }).optional(),
    history: array(staffLogRow),
    historyCursor: string().optional(),
    games: array(matchHistoryEntry),
    paidGames: array(vaultGame),
    looks: array(adminLook),
    invites: adminPersonInvites
});

export type AdminPerson = Infer<typeof adminPerson>;

export const adminRewardsQuery = object({ list: enumOf(REWARD_LISTS).optional(), person: string({ max: 40 }).optional(), cursor: string({ max: 80 }).optional() });

export const adminRewardDecision = object({ to: enumOf(REWARD_MOVES), reason: said() });

export const adminChecksQuery = object({ list: enumOf(CHECK_LISTS).optional(), cursor: string({ max: 80 }).optional() });

/**
 * One disagreement between a money record and what NuraChain holds for it. `db` and `chain` are
 * what each side said when it was last seen, `about` what the page says about the record, each a
 * few words the admin translates (`domains/reconcile/`).
 */
export const adminCheck = object({
    id: string(),
    family: enumOf(CHECK_FAMILIES),
    record: string(),
    kind: enumOf(CHECK_KINDS),
    db: record(string()),
    chain: record(string()),
    about: record(string()),
    firstSeen: string(),
    lastSeen: string(),
    resolvedAt: string().optional(),
    resolution: enumOf(CHECK_RESOLUTIONS).optional(),
    staff: string().optional(),
    reason: string().optional()
});

export type AdminCheck = Infer<typeof adminCheck>;

export const adminChecks = object({
    rows: array(adminCheck),
    cursor: string().optional(),
    open: number(),

    /** The families this server checks: the ones whose contract it keeps. */
    watching: array(enumOf(CHECK_FAMILIES)),

    /** When this server last finished a pass, while it has finished one. */
    checkedAt: string().optional()
});

export type AdminChecks = Infer<typeof adminChecks>;

export const adminCheckClose = object({ reason: said() });

export const adminCheckClosed = object({ check: adminCheck, open: number() });

export type AdminCheckClosed = Infer<typeof adminCheckClosed>;

export const adminGameInput = object({ on: boolean(), reason: said() });

export const adminVoidInput = object({ reason: said() });

export const adminCloseInput = object({ reason: said() });

/** NURA per dollar in wei; with no `usd` the shortcuts are turned off. */
export const adminRateInput = object({ usd: string({ max: 40 }).optional(), reason: said() });

export const adminRate = object({ usd: string().optional() });

export type AdminRate = Infer<typeof adminRate>;

const noticeLine = () => string({ trim: true, min: 3, max: NOTICE_MAX, pattern: SAYS_SOMETHING });

export const adminNotice = object({
    notice: object({ id: string(), en: string(), fa: string(), until: string(), at: string(), by: string().optional() }).optional()
});

export type AdminNotice = Infer<typeof adminNotice>;

export const adminNoticeInput = object({
    en: noticeLine(),
    fa: noticeLine(),
    hours: union(NOTICE_HOURS.map((hours) => literal(hours))),
    reason: said()
});

export const adminNoticeEnd = object({ id: string({ max: 36 }), reason: said() });

/** One season as the staff read it: its number, name and window, who started it and how many ratings it pulled back. */
export const seasonView = object({
    number: number(),
    name: string(),
    startedAt: string(),
    endsAt: string(),
    ratingsReset: number(),
    by: string().optional()
});

export type SeasonView = Infer<typeof seasonView>;

/** Every season, newest first, with the running one beside them when there is one, and how long one lasts. */
export const adminSeasons = object({
    days: number(),
    current: seasonView.optional(),
    seasons: array(seasonView)
});

export type AdminSeasons = Infer<typeof adminSeasons>;

export const adminSeasonStart = object({ name: string({ trim: true, max: SEASON_NAME_MOST }), reason: said() });

/**
 * The two switches an account controls, and the one it does not.
 *
 * `isMinor` rides along because the UI has to say WHY a switch is disabled. A control that is
 * simply dead, with no reason given, reads as a bug.
 */
export const privacy = object({
    allowStrangerMessages: boolean(),
    showOnline: boolean(),
    isMinor: boolean()
});

export type Privacy = Infer<typeof privacy>;

export const privacyInput = object({
    allowStrangerMessages: boolean(),
    showOnline: boolean()
});

/* ------------------------------------------------------------------------ groups */

export const groupRole = enumOf(GROUP_ROLES);

export type GroupRole = Infer<typeof groupRole>;

/**
 * Who can find a group.
 *
 * Two levels, not three. `tables` carries `friends` as well and no query has ever read it - it is
 * stored on every row and consulted by nothing, which makes it a setting that lies to whoever picks
 * it. A level arrives here when a WHERE clause needs it.
 */
export const groupPrivacy = enumOf(['private', 'public']);

export type GroupPrivacy = Infer<typeof groupPrivacy>;

export const groupRight = enumOf(GROUP_RIGHTS);

/** What the members of a group may do, as its owner set it. */
export const groupSwitches = object({
    send: boolean(),
    media: boolean(),
    add: boolean(),
    pin: boolean(),
    info: boolean(),
    call: boolean(),
    joinCall: boolean(),
    speak: boolean()
});

export type GroupSwitchesWire = Infer<typeof groupSwitches>;

/** A mute in force, with its end when it ends by itself. */
export const groupMuted = object({ until: string().optional() });

/**
 * A group, as everything that renders one needs it.
 *
 * `id` is the SLUG. Groups follow people here: the wire names a group by the thing the url
 * carries and a person can type, and the server keys on uuid internally. One identifier at the
 * edge means a link, a route parameter and an api call are all the same string.
 *
 * `members` omits anyone this viewer has blocked, which is why `memberCount` is separate: the
 * list is who you can see, the count is how many are actually in the room.
 */
export const groupSummary = object({
    id: string(),
    slug: string(),
    name: string(),
    blurb: string(),
    crest: string(),
    hue: number(),
    game: string().optional(),
    privacy: groupPrivacy,

    /** The address of its picture; absent where the crest stands in. */
    photo: string().optional(),

    switches: groupSwitches,

    /** Whether joining it is a request somebody answers. */
    approval: boolean(),

    /** The owner's handle. */
    owner: string(),

    /** Absent when this viewer is only looking. */
    role: groupRole.optional(),

    /** The rights this viewer holds, as an admin. */
    rights: array(groupRight).optional(),

    /** A mute in force on this viewer. */
    muted: groupMuted.optional(),

    /** That this viewer waits for an answer to a request to join. */
    requested: literal(true).optional(),

    /** How many wait for an answer, to whoever may give one. */
    requests: number().optional(),

    /** How many reports about a line in its room wait for this viewer, to whoever may work them. */
    reports: number().optional(),

    /** Up to six members, the staff first: who the card and the head draw. Never every member: the list is paged. */
    faces: array(string()),

    memberCount: number(),

    /** Absent for a group this viewer is not in - a non-member has no thread to open. */
    conversationId: string().optional(),

    createdAt: string()
});

export type GroupSummary = Infer<typeof groupSummary>;

export const groupList = object({ groups: array(groupSummary) });

export const groupCreateInput = object({
    name: string({ trim: true, nonempty: true, max: 60 }),
    blurb: string({ trim: true, max: 240 }),
    crest: string({ max: 24 }),
    hue: number({ int: true, min: 0, max: 359 }),
    privacy: groupPrivacy,

    /** Empty means the group is about the people rather than about one game. */
    game: string({ max: 24 }),

    /** A picture uploaded here, by its address. */
    photo: string({ max: 300 }).optional(),

    /** The first members, by handle, besides whoever makes it. */
    members: array(string({ max: 32 }), { max: FIRST_MEMBERS_MOST }).optional(),

    switches: groupSwitches.optional(),
    approval: boolean().optional()
});

/**
 * The whole editable surface, every time.
 *
 * A form that submits all of itself needs no tri-state for "leave this alone" versus "clear it",
 * which is the ambiguity a partial patch would have to encode somewhere. The slug is absent on
 * purpose: it is claimed once, and a url that moves when somebody edits a name is a url that
 * breaks every link anyone shared.
 */
export const groupEditInput = object({
    name: string({ trim: true, nonempty: true, max: 60 }),
    blurb: string({ trim: true, max: 240 }),
    crest: string({ max: 24 }),
    game: string({ max: 24 }),

    /*
     * Editable, unlike a table's - and the table is not the precedent it looks like, because a table
     * has no edit route at all. The alternative is worse than the feature: a group that wants to
     * close its doors would have to be deleted and remade, taking its thread and its history with it.
     */
    privacy: groupPrivacy,

    /** A picture uploaded here, by its address; empty takes it away, absent leaves it. */
    photo: string({ max: 300 }).optional()
});

/** What the members may do, and whether joining is a request: the owner's to set. */
export const groupSwitchesInput = object({ switches: groupSwitches, approval: boolean() });

/** A member given a role below the owner's, with an admin's rights. */
export const groupRoleInput = object({
    id: string({ min: 1, max: 32 }),
    role: enumOf(['admin', 'moderator', 'member']),
    rights: array(groupRight, { max: GROUP_RIGHTS.length }).optional()
});

/** A member muted for some hours, or until somebody lifts it. */
export const groupMuteInput = object({
    id: string({ min: 1, max: 32 }),
    hours: number({ int: true }).optional()
});

export const groupMember = object({
    person: personSummary,
    role: groupRole,
    rights: array(groupRight).optional(),
    joinedAt: string(),

    /** To the staff alone: a mute in force. */
    muted: groupMuted.optional()
});

export const groupMembersQuery = object({
    q: string({ max: 64 }).optional(),
    cursor: string({ max: 80 }).optional()
});

export const groupMembers = object({ members: array(groupMember), cursor: string().optional(), count: number() });

export type GroupMembers = Infer<typeof groupMembers>;

export const groupLogRow = object({
    id: string(),
    at: string(),
    kind: enumOf(GROUP_EVENTS),
    actor: string().optional(),
    actorRole: groupRole.optional(),
    person: string().optional(),
    details: record(string())
});

export const groupLog = object({ rows: array(groupLogRow), cursor: string().optional() });

export type GroupLog = Infer<typeof groupLog>;

export const groupBanned = object({ people: array(object({ person: personSummary, at: string() })) });

/** The reader's friends a group could take in: not in it, not kept out of it. */
export const groupAddable = object({ people: array(personSummary) });

/** A link made to bring people into a group: an end in hours and a limit of uses, each from a short list, and whether it asks first. */
export const groupLinkInput = object({
    hours: number({ int: true }).optional(),
    uses: number({ int: true }).optional(),
    approval: boolean()
});

export const groupLink = object({
    id: string(),

    /** The whole address to share, this server's own. */
    link: string(),
    by: string().optional(),
    at: string(),
    ends: string().optional(),
    most: number().optional(),
    uses: number(),
    approval: boolean(),
    revoked: string().optional(),

    /** Whether it still brings anybody in. */
    live: boolean()
});

export const groupLinks = object({ links: array(groupLink) });

export type GroupLinks = Infer<typeof groupLinks>;

/** What a link opens onto: the group as its holder may see it, and what they can do. */
export const groupLinkFace = object({
    group: groupSummary,
    can: enumOf(['member', 'join', 'request', 'requested', 'banned'])
});

export type GroupLinkFace = Infer<typeof groupLinkFace>;

export const groupRequests = object({ requests: array(object({ person: personSummary, at: string(), byLink: boolean() })) });

export type GroupRequests = Infer<typeof groupRequests>;

export const groupAnswerInput = object({ id: string({ min: 1, max: 32 }), approve: boolean() });

/** A line as a group's staff are shown it in a report: its words, or what a voice message or a file is, never what opens it (MS-D45). */
export const groupReportSaid = object({
    text: string().optional(),

    /** A voice message's length, in milliseconds. */
    voice: number().optional(),
    file: object({ name: string(), as: enumOf(['photo', 'video', 'file']) }).optional()
});

/** A report about a line in a group's room, as its staff are shown it: never who filed it (MS-D42). */
export const groupReport = object({
    id: string(),
    person: personSummary,
    category: reportCategory,
    at: string(),
    state: enumOf(GROUP_REPORT_STATES),
    said: groupReportSaid,

    /** The line, while it is still in the room, so the staff can take it away from where they read it. */
    line: string().optional(),

    /** Who closed it and when, once it is closed. */
    closedBy: string().optional(),
    closedAt: string().optional()
});

export type GroupReport = Infer<typeof groupReport>;

export const groupReports = object({ reports: array(groupReport), cursor: string().optional() });

export type GroupReports = Infer<typeof groupReports>;

export const groupReportsQuery = object({
    list: enumOf(['open', 'closed', 'all']).optional(),
    cursor: string({ max: 80 }).optional()
});

export const groupReportCloseInput = object({ outcome: enumOf(['dismissed', 'actioned']) });

/* ---------------------------------------------------------------------- channels */

export const channelPrivacy = enumOf(CHANNEL_PRIVACY);

export const channelRole = enumOf(CHANNEL_ROLES);

/**
 * What a reader is told of a file before fetching it, in the clear in a channel's post: the same
 * fields a sealed message's document carries, held by the server to the same check (`sentFileOf`).
 */
export const sentFile = object({
    id: string(),
    key: string(),
    iv: string(),
    as: enumOf(FILE_AS),
    mime: string(),
    name: string(),
    bytes: number(),
    w: number().optional(),
    h: number().optional(),
    ms: number().optional(),
    thumb: string().optional()
});

/**
 * A poll as its reader sees it. `voters` beside an answer is absent from an anonymous poll for
 * everybody, its poster included: the poll says nobody sees who chose what, and the wire is where
 * that is kept or broken.
 */
export const pollView = object({
    question: string(),
    answers: array(object({ text: string(), votes: number(), voters: array(string()).optional() })),
    anonymous: boolean(),
    multiple: boolean(),

    /** How many people have voted, whatever they chose. */
    voters: number(),

    /** The answers this reader chose. */
    mine: array(number()),
    closed: boolean()
});

export const channelPost = object({
    id: string(),
    channelId: string(),
    kind: enumOf(CHANNEL_POST_KINDS),

    /** Who posted it, by handle; absent once their account is gone. */
    from: string().optional(),
    text: string(),
    file: sentFile.optional(),
    poll: pollView.optional(),
    at: string()
});

export type ChannelPost = Infer<typeof channelPost>;

/**
 * A channel as this reader sees it. `role` and `unread` are absent for somebody only looking, which
 * anybody may do at a public channel; a private one they are not in is not there to them at all.
 */
export const channelSummary = object({
    id: string(),
    slug: string(),
    name: string(),
    bio: string(),
    photo: string().optional(),
    privacy: channelPrivacy,

    /** The owner's handle. */
    owner: string(),
    role: channelRole.optional(),
    memberCount: number(),
    unread: number().optional(),
    last: channelPost.optional(),
    createdAt: string()
});

export type ChannelSummary = Infer<typeof channelSummary>;

export const channelList = object({ channels: array(channelSummary) });

/** The whole face, every time: a name, a bio, a photo as the address an avatar upload answered ('' for none), and who may find it. */
export const channelFaceInput = object({
    name: string({ trim: true, nonempty: true, max: CHANNEL_NAME_MOST }),
    bio: string({ trim: true, max: CHANNEL_BIO_MOST }),
    photo: string({ max: 512 }),
    privacy: channelPrivacy
});

export const channelPage = object({
    posts: array(channelPost),
    hasMore: boolean(),
    cursor: string().optional()
});

export const channelPageQuery = object({ cursor: string({ max: 64 }).optional() });

export const channelPostInput = object({
    kind: enumOf(CHANNEL_POST_KINDS),

    /** The words, or a file's caption; empty for a poll. */
    text: string({ max: CHANNEL_TEXT_MOST }),
    file: sentFile.optional(),
    poll: object({
        question: string({ max: POLL_QUESTION_MOST }),
        answers: array(string({ max: POLL_ANSWER_MOST }), { max: POLL_ANSWERS_MOST }),
        anonymous: boolean(),
        multiple: boolean()
    }).optional()
});

/** The answers a member chooses, replacing what they chose before; none takes their vote back. */
export const voteInput = object({ choices: array(number({ int: true, min: 0, max: POLL_ANSWERS_MOST - 1 }), { max: POLL_ANSWERS_MOST }) });

export const channelRoleInput = object({ id: string(), role: enumOf(['admin', 'member']) });

export const channelMembers = object({ members: array(object({ handle: string(), role: channelRole })) });

/* ------------------------------------------------------------------------ tables */

export const tableMode = enumOf(['live', 'turns']);

/**
 * Who may sit down, and every level is read by a query.
 *
 * `invite` is what `private` was called while it did nothing at all - `byId` had no privacy check,
 * so a table offered as "Only people you invite can sit down" was joinable by anybody holding the
 * code. `friends` was equally empty, because the open list filtered on `public` strictly and a
 * friends table was therefore invisible to friends too.
 *
 * `room` cannot be CHOSEN on this input. It is what a table gets by being opened from a
 * conversation, and `create` derives it from whether a room came with the request - the two are one
 * fact, and a caller able to send them separately is a caller able to send a `public` table with a
 * private group's room attached to it.
 */
export const tablePrivacy = enumOf(['invite', 'room', 'friends', 'public']);

export type TablePrivacy = Infer<typeof tablePrivacy>;

/** The three levels a table with blinds can be played at. A closed set, so it is an enum. */
export const tableBlinds = enumOf(['low', 'mid', 'high']);

/**
 * `ready` means every chair is taken. It does NOT mean playing.
 *
 * There is no game engine behind a table and none is implied: this domain stops at the seam a
 * game plugs into, and a status that claimed otherwise would be the first thing in it that was
 * not true.
 */
export const tableStatus = enumOf(['open', 'ready', 'playing', 'closed']);

export type TableStatus = Infer<typeof tableStatus>;

export const tableMoney = object({
    state: enumOf(ESCROW_STATES),
    feeBps: number(),
    openTx: string().optional(),
    closeTx: string().optional(),
    winners: array(number()).optional(),
    failed: string().optional(),
    blame: string().optional()
});

export type TableMoney = Infer<typeof tableMoney>;

/**
 * A Gram bet at this table, newest first: the pot the ledger holds (or held),
 * the rake it carries, and who won once settled. Absent at a free or NURA
 * table and before the first Gram game here.
 */
export const tableGramMoney = object({
    state: enumOf(['open', 'settled', 'refunded']),
    feeBps: number(),
    amountNano: string(),
    potNano: string(),
    winners: array(number()).optional(),
    matchId: string().optional()
});

export type TableGramMoney = Infer<typeof tableGramMoney>;

/** Which money a table's stake is in. Absent on the wire means NURA, as it always did. */
export const stakeCurrency = enumOf(['nura', 'gram']);

export type StakeCurrency = Infer<typeof stakeCurrency>;

/** One chair. `who` and `invited` are handles, because that is how the wire names a person. */
export const tableSeat = object({
    seat: number(),
    who: string().optional(),
    invited: string().optional(),
    ready: boolean(),
    host: boolean(),

    /** This player's rating at the table's game; absent on an empty chair. Unrated reads as the 1200 start. */
    rating: number().optional()
});

export type TableSeat = Infer<typeof tableSeat>;

/**
 * A table, as everything that renders one needs it.
 *
 * `id` is the uuid and `code` is the short thing a person reads out - unlike a group, whose slug
 * IS its id, because a table code is disposable and a table is usually reached by link.
 */
export const tableSummary = object({
    id: string(),
    code: string(),
    game: string(),
    seats: number(),
    mode: tableMode,
    privacy: tablePrivacy,
    target: number(),
    cube: boolean(),
    blinds: string(),

    /** The time control each side plays under (`table/clocks.ts`). Absent at a game with none and at a turn-based table. */
    clock: enumOf(CLOCKS).optional(),
    chat: boolean(),
    voice: voiceScope,
    teams: boolean(),
    status: tableStatus,
    host: string().optional(),
    chairs: array(tableSeat),
    taken: number(),

    /** This viewer's chair, absent when they are not sitting here. */
    mine: number().optional(),

    /** Absent for somebody who has not sat down: no chair, no thread. */
    conversationId: string().optional(),

    /** The game being played here, absent until somebody starts one. */
    matchId: string().optional(),

    lastMatchId: string().optional(),

    yourTurn: boolean().optional(),

    /**
     * The conversation this table was opened in, absent for a table opened from the games pages.
     *
     * Not the table's own `conversationId`, which every table has. This is the room whose members
     * are its guest list, and it is on the wire so a client can say "in Friday Night Crew" rather
     * than leaving a person to wonder why a table they can see is not in the public list.
     */
    roomId: string().optional(),

    removed: boolean().optional(),

    closedBy: literal('staff').optional(),

    /** The code of the tournament this game belongs to. */
    tournament: string().optional(),

    /** Until when a tournament table waits for both players to say they are ready, before it is settled without them. */
    readyBy: string().optional(),

    quick: boolean().optional(),

    keptOut: array(string()).optional(),

    stake: string().optional(),

    /** Which money `stake` is in, present exactly when `stake` is. */
    stakeCurrency: stakeCurrency.optional(),

    money: tableMoney.optional(),

    gramMoney: tableGramMoney.optional(),

    createdAt: string()
});

export type TableSummary = Infer<typeof tableSummary>;

export const tableList = object({ tables: array(tableSummary) });

export const tableCreateInput = object({
    game: string({ max: 32 }),
    seats: number({ int: true, min: 2, max: 32 }),
    mode: tableMode,
    privacy: tablePrivacy,
    target: number({ int: true, min: 0, max: 9999 }),
    cube: boolean(),
    blinds: tableBlinds,

    /** Asked for, and normalized like the cube: a game with no controls, or a turn-based table, stores none. */
    clock: enumOf(CLOCKS).optional(),
    chat: boolean(),
    voice: voiceScope,
    teams: boolean(),

    /** Handles. Each one holds a chair until they take it or the host gives it away. */
    invitees: array(string({ max: 32 })),

    /**
     * The conversation to open this table IN, making its members the guest list.
     *
     * Absent for a table opened from the games pages, which is the global kind. Present for one
     * opened from a chat thread or a group, which is the kind the other people in that room can
     * join and nobody else can see - and it DECIDES the privacy rather than travelling beside it,
     * so `privacy` is ignored when this is here.
     */
    roomId: string({ max: 64 }).optional(),

    stake: string({ max: 40 }).optional(),

    /** `gram` makes `stake` nanoGram of balance at a configured tier; absent is NURA wei. */
    stakeCurrency: stakeCurrency.optional()
});

export const tableQuickInput = object({
    game: string({ max: 32 }),
    seats: number({ int: true, min: 2, max: 9 }).optional(),
    mode: tableMode.optional(),
    target: number({ int: true, min: 1, max: 9999 }).optional(),
    blinds: tableBlinds.optional(),
    cube: boolean().optional(),
    teams: boolean().optional(),
    clock: enumOf(CLOCKS).optional(),
    voice: voiceScope,
    stake: string({ max: 40 }).optional(),
    stakeCurrency: stakeCurrency.optional(),
    signature: string({ max: 4096 }).optional()
});

export const quickStakeInput = object({ game: string({ max: 32 }), stake: string({ max: 40 }) });

export const readyInput = object({ ready: boolean(), signature: string({ max: 4096 }).optional() });

export const stakeTerms = object({ typedData: string(), deadline: string() });

export type StakeTerms = Infer<typeof stakeTerms>;

export const leaveInput = object({ forfeit: boolean() });

export const openQuery = object({ game: string().optional(), mode: tableMode.optional() });

/** What a seat claim answers: the chair, or nothing when there was none to be had. */
export const seatResult = object({
    table: tableSummary,
    seat: number().optional()
});

export const partyStage = enumOf(PARTY_STAGES);

export const partyEnd = enumOf(PARTY_ENDS);

export const partyView = object({
    id: string(),
    game: string(),
    leader: string(),
    member: string(),
    stage: partyStage,
    remainingMs: number({ int: true, min: 0 })
});

export type PartyView = Infer<typeof partyView>;

export const partyInvite = object({
    id: string(),
    game: string(),
    from: string(),
    remainingMs: number({ int: true, min: 0 })
});

export type PartyInvite = Infer<typeof partyInvite>;

export const partyEnded = object({
    id: string(),
    reason: partyEnd,
    by: string().optional()
});

export const partyState = object({
    party: partyView.optional(),
    invites: array(partyInvite),
    ended: partyEnded.optional()
});

export type PartyState = Infer<typeof partyState>;

export const partyInput = object({
    id: string({ max: 32 }),
    game: string({ max: 32 })
});

/* ------------------------------------------------------------------- calls */

/**
 * Somebody in a group's voice chat (MS-D33): held until somebody lets them speak, with a hand up,
 * in its room now, and their place in the group, which the page asks before it offers to hold or
 * take them out.
 */
export const callPerson = object({
    who: string(),
    held: boolean(),
    hand: boolean(),
    here: boolean(),
    role: groupRole.optional()
});

/**
 * A call as one of the people in it reads it (MS-D30). `person` is the other one of a direct call,
 * absent once their account is gone; `rung` says a page of the callee's has it, which is when the
 * caller's card says Ringing rather than Calling; `remainingMs` is what is left of a ring by the
 * server's clock, counted from when the answer arrives. `people` is everybody in a group's voice
 * chat who has not left it, and `may.calls` whether the reader holds the calls right there, which
 * holding, letting speak, taking out and ending need.
 */
export const callView = object({
    id: string(),
    room: string(),
    kind: enumOf(CALL_KINDS),
    state: enumOf(CALL_STATES),
    ending: enumOf(CALL_ENDINGS).optional(),
    out: boolean(),
    person: string().optional(),
    people: array(callPerson).optional(),
    may: object({ calls: boolean() }).optional(),
    rung: boolean(),
    remainingMs: number({ int: true, min: 0 }).optional(),
    at: string(),
    answeredAt: string().optional(),
    endedAt: string().optional()
});

export type CallView = Infer<typeof callView>;

/**
 * A group's voice chat as anybody in its conversation sees it from the head (MS-D38): how many
 * are in its room, the first of them by handle, and `removed` for a reader taken out of it, who
 * cannot come back into it. Absent while none runs.
 */
export const voiceChatState = object({
    call: object({
        id: string(),
        here: number({ int: true, min: 0 }),
        faces: array(string()),
        removed: literal(true).optional()
    }).optional()
});

export type VoiceChatState = Infer<typeof voiceChatState>;

/** The reader's open calls, and those that ended a moment ago, newest first. */
export const callsState = object({ calls: array(callView) });

export type CallsState = Infer<typeof callsState>;

/**
 * A call the reader took part in that has ended, as their Calls tab lists it (MS-D39): the other
 * person of a call between two by handle (`with`), or the group of a voice chat by slug, whether the
 * reader rang it or began it (`out`), how it ended, when it began and how long it ran once answered.
 */
export const callRecord = object({
    id: string(),
    room: string(),
    kind: enumOf(CALL_KINDS),
    with: string().optional(),
    group: string().optional(),
    out: boolean(),
    ending: enumOf(CALL_ENDINGS),
    at: string(),
    seconds: number({ int: true, min: 0 })
});

export type CallRecord = Infer<typeof callRecord>;

/** The reader's calls that have ended, newest first, thirty a page, with the cursor to the next page while there is one. */
export const callHistory = object({ calls: array(callRecord), cursor: string().optional() });

export type CallHistory = Infer<typeof callHistory>;

export const callInput = object({ room: string({ max: 64 }) });

/** A hand up or down in a group's voice chat. */
export const callHandInput = object({ up: boolean() });

/** Somebody in a group's voice chat, by handle, held or let speak. */
export const callHoldInput = object({ id: string({ min: 1, max: 32 }), held: boolean() });

/** Somebody in a group's voice chat, by handle. */
export const callPersonInput = object({ id: string({ min: 1, max: 32 }) });

/* ----------------------------------------------------------------- matches */

/**
 * A game somebody is playing.
 *
 * The board is the server's. A client is told where every token stands and, when it is their turn,
 * which of their own tokens may move - it is never asked to work either out, and there is no field
 * anywhere on the way in that carries a dice value. `rev` is how a client notices it missed a
 * realtime frame: every answer carries it, and a doorbell naming a higher one means read again.
 */
export const matchToken = object({
    piece: number(),
    at: number(),
    cell: object({ col: number(), row: number() }).optional()
});

/**
 * What a player chose for one game's table, a look by kind; a kind left out is Classic. Every
 * player and every watcher of the game draws that player's things in it, and nobody else's.
 */
export const tableLook = object({
    dice: string().optional(),
    pawns: string().optional(),
    yard: string().optional(),
    back: string().optional(),
    face: string().optional(),
    felt: string().optional(),
    chips: string().optional(),
    checkers: string().optional(),
    home: string().optional(),
    pieces: string().optional(),
    celebration: string().optional()
});

export type TableLookView = Infer<typeof tableLook>;

/**
 * One seat, as the ENVELOPE knows it: who is in it and how their match went.
 *
 * Deliberately not where they stand on a board. This shape is shared by every game, and a colour, a
 * set of tokens and a home count are ludo's idea of a seat - a hokm seat has a team and a hand, a
 * poker seat has a stack and two cards nobody else may see. Those live in the board below, which
 * the engine composes PER VIEWER.
 */
export const matchPlayer = object({
    seat: number(),
    who: string(),

    /**
     * Turns this seat has let run out IN A ROW, which is the number that decides a forfeit.
     *
     * It travels because the table has to be able to see it. The server plays a missed turn and
     * ends the seat on the third in a row, and until this column reached a screen the whole rule
     * happened silently: nobody knew somebody had gone quiet, nobody knew a seat was one miss from
     * ending, and the first anyone saw was a player vanishing from a game they were in.
     */
    timeouts: number().optional(),

    result: enumOf(['won', 'drawn', 'lost', 'abandoned', 'void']).optional(),

    exit: enumOf(['resign', 'left', 'timeout']).optional(),

    /**
     * What the game did to this seat's rating. Both or neither, and absent for a match that did not
     * move one - a room that emptied is recorded and scores nothing, so a client that renders a
     * change here is rendering something that happened.
     */
    ratingBefore: number().optional(),
    ratingAfter: number().optional(),

    side: number({ int: true, min: 0, max: 8 }).optional(),
    place: number({ int: true, min: 1, max: 9 }).optional(),

    /** What this seat's player had chosen for this game's table as it started; absent when it is all Classic. */
    look: tableLook.optional()
});

/**
 * The BOARD, composed by the engine for one viewer.
 *
 * `matchView` used to carry a required `tokens` array with 15x15 grid cells, a `die` and a
 * `moves: number[]` - which is a ludo turn on a route every game shares. A hokm hand, a poker pot
 * and a backgammon dice pair have nowhere to go in that shape, and a card game would have had to
 * send an empty token array that means nothing.
 *
 * A discriminated union rather than an opaque blob, because `schemas.ts` is where a wire shape is
 * decided exactly once and the browser infers its type from this declaration. A game joins by
 * adding a member here and a `view` to its engine; nothing else in the shared path changes.
 *
 * **This is the shape that makes hidden information possible at all.** The engine is handed the
 * viewer's seat and composes what that seat may know - so a hand a player must not see is not
 * filtered out on the way past, it is never built.
 */
export const ludoBoard = object({
    kind: literal('ludo'),

    /** The roll waiting to be used, absent when the player still has to roll. Public in ludo. */
    die: number().optional(),

    /** THIS viewer's legal moves, empty unless it is their turn and they have rolled. */
    moves: array(number()),

    controls: number({ int: true, min: 0, max: 3 }),

    seats: array(object({
        seat: number(),
        colour: string(),
        tokens: array(matchToken),
        home: number(),
        out: boolean(),
        side: number({ int: true, min: 0, max: 3 })
    }))
});

/**
 * A hokm board, composed for ONE viewer, and the reason the seam takes a seat.
 *
 * `hand` is this reader's cards and nobody else's ever appear - not as a field, not as a null, not
 * as a flag. What the others hold is a COUNT, which is what you can see across a real table, and
 * the trick in front of everybody is face up because it is face up.
 *
 * During `trump` at three and four every count but the Hâkem's is zero, because the deal has not
 * happened: the privacy is in the state rather than in this projection, so a careless reader has
 * nothing to leak. At two, `offer` and `glimpse` reach only the drawer, the stock is a count, and
 * nothing describes a card put face down.
 */
export const hokmBoard = object({
    kind: literal('hokm'),

    phase: enumOf(['trump', 'discard', 'draw', 'tricks']),

    hakem: number(),

    /** Derived from the Hâkem rather than stored, so the two can never disagree. */
    dealer: number(),

    trump: enumOf(['clubs', 'diamonds', 'hearts', 'spades']).optional(),

    turn: number(),

    /** The seat that led the trick in progress, so each card on the table has an owner. */
    lead: number(),

    /** THIS reader's cards, and empty for somebody watching. */
    hand: array(number()),

    /** What this reader may legally play right now, which is empty unless it is their turn. */
    plays: array(number()),

    trick: array(number()),

    /**
     * The trick just gathered, which is face up at a real table until the winner picks it up. The
     * fourth card and the resolution land in one response here, so without this everybody who did
     * not take it watches their own card leave and never sees what beat it.
     */
    took: object({
        lead: number(),
        cards: array(number()),
        seat: number()
    }).optional(),

    seats: array(object({
        seat: number(),
        side: number(),
        held: number(),
        tricks: number(),
        out: boolean()
    })),

    points: array(number()),

    target: number(),
    round: number(),
    needed: number({ int: true, min: 7, max: 7 }).optional(),
    full: number({ int: true, min: 13, max: 17 }),
    offer: number({ int: true, min: 0, max: 51 }).optional(),
    glimpse: number({ int: true, min: 0, max: 51 }).optional(),
    stock: number({ int: true, min: 0, max: 42 }).optional(),
    discard: number({ int: true, min: 2, max: 3 }).optional()
});

export const backgammonBoard = object({
    kind: literal('backgammon'),
    phase: enumOf(['opening', 'roll', 'move', 'double']),
    turn: number({ int: true, min: 0, max: 1 }),
    dice: array(number({ int: true, min: 1, max: 6 }), { max: 2 }),
    seats: array(object({
        seat: number({ int: true, min: 0, max: 1 }),
        checkers: array(number({ int: true, min: 0, max: 15 }), { min: 26, max: 26 }),
        pips: number({ int: true, min: 0, max: 375 }),
        score: number({ int: true, min: 0, max: 999 })
    }), { min: 2, max: 2 }),
    cubed: boolean(),
    cube: number({ int: true, min: 1, max: 64 }),
    owner: number({ int: true, min: 0, max: 1 }).optional(),
    doubling: boolean(),
    crawford: boolean(),
    target: number({ int: true, min: 1, max: 99 }),
    round: number({ int: true, min: 1, max: 999 }),
    opening: array(object({
        seat: number({ int: true, min: 0, max: 1 }),
        die: number({ int: true, min: 1, max: 6 })
    }), { max: 2 }).optional()
});

const pokerSeat = number({ int: true, min: 0, max: 8 });

const pokerChips = number({ int: true, min: 0, max: 1_000_000 });

const pokerCard = number({ int: true, min: 0, max: 51 });

const pokerStreet = enumOf(['preflop', 'flop', 'turn', 'river']);

const pokerCategory = enumOf(['high-card', 'pair', 'two-pair', 'trips', 'straight', 'flush', 'full-house', 'quads', 'straight-flush']);

export const pokerBoard = object({
    kind: literal('poker'),
    street: pokerStreet,
    hand: number({ int: true, min: 1, max: 1_000_000 }),
    button: pokerSeat,
    turn: pokerSeat.optional(),
    board: array(pokerCard, { max: 5 }),
    pot: pokerChips,
    pots: array(object({
        amount: pokerChips,
        eligible: array(pokerSeat, { max: 9 })
    }), { max: 9 }),
    seats: array(object({
        seat: pokerSeat,
        stack: pokerChips,
        bet: pokerChips,
        folded: boolean(),
        allIn: boolean(),
        out: boolean()
    }), { min: 2, max: 9 }),
    blinds: object({
        small: pokerChips,
        big: pokerChips,
        level: number({ int: true, min: 1, max: 1000 }),
        next: number({ int: true, min: 1, max: 10 })
    }),
    hole: array(pokerCard, { max: 2 }),
    toCall: pokerChips.optional(),
    minRaiseTo: pokerChips.optional(),
    maxRaiseTo: pokerChips.optional(),
    last: object({
        board: array(pokerCard, { max: 5 }),
        shown: array(object({
            seat: pokerSeat,
            cards: array(pokerCard, { min: 2, max: 2 }),
            category: pokerCategory
        }), { max: 9 }),
        pots: array(object({
            amount: pokerChips,
            winners: array(pokerSeat, { min: 1, max: 9 })
        }), { max: 9 })
    }).optional(),
    winner: pokerSeat.optional()
});

const chessSeat = number({ int: true, min: 0, max: 1 });

const chessSquare = number({ int: true, min: 0, max: 63 });

const chessPiece = enumOf(['P', 'N', 'B', 'R', 'Q', 'K', 'p', 'n', 'b', 'r', 'q', 'k']);

const chessPromotion = enumOf(['q', 'r', 'b', 'n']);

const chessBank = number({ int: true, min: 0, max: 86_400_000 });

/**
 * A chess board, which is the same for every reader: nothing is hidden. The position itself
 * travels (the 64 squares from a1, the side to move, the castling rights and the en passant square)
 * so the browser works out what may be played with the server's own move generator, as a
 * backgammon board does with its `stage`.
 */
export const chessBoard = object({
    kind: literal('chess'),
    white: chessSeat,
    board: string({ min: 64, max: 64, pattern: /^[.PNBRQKpnbrqk]{64}$/ }),
    turn: enumOf(['w', 'b']),
    castling: string({ max: 4, pattern: /^K?Q?k?q?$/ }),
    ep: chessSquare.optional(),
    halfmove: number({ int: true, min: 0, max: 9999 }),
    fullmove: number({ int: true, min: 1, max: 9999 }),
    ply: number({ int: true, min: 0, max: 99_999 }),
    last: object({ from: chessSquare, to: chessSquare }).optional(),
    clock: object({
        base: chessBank,
        increment: number({ int: true, min: 0, max: 600_000 }),
        left: array(chessBank, { min: 2, max: 2 })
    }).optional(),
    notation: array(string({ max: 12 })),
    moved: array(boolean(), { min: 2, max: 2 }),
    offer: chessSeat.optional(),
    offered: array(number({ int: true, min: -1, max: 9999 }), { min: 2, max: 2 }),
    over: object({ reason: enumOf(REASONS), winner: chessSeat.optional() }).optional()
});

export const matchBoard = union([ludoBoard, hokmBoard, backgammonBoard, pokerBoard, chessBoard]);

export type MatchBoard = Infer<typeof matchBoard>;

export const matchView = object({
    id: string(),
    tableId: string(),
    game: string(),
    rev: number(),
    seats: number(),
    players: array(matchPlayer),

    /** Whose turn it is, as a seat. The engine's own index never crosses the wire. */
    turn: number().optional(),

    /** This viewer's chair, absent for somebody who is only watching. */
    mine: number().optional(),

    /** What this viewer may see of the board, and nothing they may not. */
    view: matchBoard,

    remainingMs: number({ int: true, min: 0 }).optional(),
    winner: number().optional(),
    outcome: enumOf(['won', 'drawn', 'abandoned']).optional(),
    voided: literal(true).optional(),
    startedAt: string(),
    finishedAt: string().optional()
});

export type MatchView = Infer<typeof matchView>;

/**
 * One thing that happened, flattened.
 *
 * The engine's events are a union and the wire is a record, so every arm's fields are optional here
 * and `e` says which ones are filled. Declared rather than left open: this is what the board
 * animates from, and a payload nobody has described is one a renderer guesses at.
 */
/**
 * One thing that happened in a ludo turn.
 *
 * Eight event names, a piece, a die and a victim: this is ludo's vocabulary and it sat on a route
 * every game shares, which is the same defect the board had. A hokm trick and a poker raise have
 * nowhere to put themselves in this shape, and a card game would have had to borrow `piece` to mean
 * a card.
 */
export const ludoMove = object({
    e: enumOf(['roll', 'enter', 'step', 'capture', 'home', 'pass', 'forfeit', 'finish']),
    seat: number().optional(),
    owner: number().optional(),
    piece: number().optional(),
    from: number().optional(),
    to: number().optional(),
    victim: number().optional(),
    victimPiece: number().optional(),
    die: number().optional(),
    why: string().optional(),
    reason: string().optional(),
    side: number().optional(),
    seats: array(number({ int: true, min: 0, max: 3 }), { max: 4 }).optional()
});

export const ludoLog = object({
    kind: literal('ludo'),
    moves: array(ludoMove)
});

/**
 * What happened in one action, composed by the ENGINE for one viewer.
 *
 * The discriminant is on the action rather than on each event, because an action belongs to exactly
 * one game and repeating the game's name beside every capture would be noise. Same shape as
 * `matchBoard`, and for the same reason: `since` handed every action's raw event array to every
 * player, so a deal, a draw or anything else a game writes into its own log would have been
 * readable by asking for revision zero.
 */
export const hokmMove = object({
    e: enumOf(['trump', 'card', 'trick', 'hand', 'deal', 'discard', 'draw', 'forfeit', 'finish']),
    seat: number().optional(),
    suit: string().optional(),
    card: number().optional(),
    side: number().optional(),
    points: number().optional(),
    kot: boolean().optional(),
    hakem: number().optional(),
    reason: string().optional()
});

/**
 * Hokm's log needs no filtering and that is a property of what is LOGGED, not of the filter.
 *
 * A card is played face up, a trump is declared out loud, a trick is taken in front of everybody
 * and a hand is scored on a sheet - every event here is public at a real table. The deal, the draw
 * and the cards put face down are not events - a discard or a draw names only the seat - which keeps
 * the private things in the game out of an append-only ledger that `since` hands back from revision
 * zero forever.
 */
export const hokmLog = object({
    kind: literal('hokm'),
    moves: array(hokmMove)
});

export const backgammonMove = object({
    e: enumOf(['throw', 'tie', 'opening', 'roll', 'move', 'pass', 'double', 'take', 'drop', 'game', 'forfeit', 'finish']),
    seat: number({ int: true, min: 0, max: 1 }).optional(),
    dice: array(number({ int: true, min: 1, max: 6 }), { max: 2 }).optional(),
    from: number({ int: true, min: 0, max: 25 }).optional(),
    to: number({ int: true, min: 0, max: 25 }).optional(),
    die: number({ int: true, min: 1, max: 6 }).optional(),
    hit: boolean().optional(),
    cube: number({ int: true, min: 1, max: 64 }).optional(),
    how: enumOf(['single', 'gammon', 'backgammon']).optional(),
    points: number({ int: true, min: 1, max: 192 }).optional(),
    reason: string({ max: 16 }).optional()
});

export const backgammonLog = object({
    kind: literal('backgammon'),
    moves: array(backgammonMove)
});

export const pokerMove = object({
    e: enumOf(['deal', 'blind', 'fold', 'check', 'call', 'raise', 'allin', 'board', 'refund', 'show', 'pot', 'end', 'bust', 'forfeit', 'finish']),
    seat: pokerSeat.optional(),
    hand: number({ int: true, min: 1, max: 1_000_000 }).optional(),
    button: pokerSeat.optional(),
    small: pokerChips.optional(),
    big: pokerChips.optional(),
    amount: pokerChips.optional(),
    street: pokerStreet.optional(),
    cards: array(pokerCard, { max: 5 }).optional(),
    category: pokerCategory.optional(),
    winners: array(pokerSeat, { max: 9 }).optional(),
    dealt: array(pokerSeat, { max: 9 }).optional(),
    by: array(pokerSeat, { max: 9 }).optional(),
    place: number({ int: true, min: 1, max: 9 }).optional(),
    reason: string({ max: 16 }).optional()
});

export const pokerLog = object({
    kind: literal('poker'),
    moves: array(pokerMove)
});

export const chessMove = object({
    e: enumOf(['colours', 'move', 'offer', 'accept', 'decline', 'resign', 'flag', 'forfeit', 'finish']),
    seat: chessSeat.optional(),
    white: chessSeat.optional(),
    from: chessSquare.optional(),
    to: chessSquare.optional(),
    piece: chessPiece.optional(),
    captured: chessPiece.optional(),
    promotion: chessPromotion.optional(),
    castle: enumOf(['k', 'q']).optional(),
    enPassant: boolean().optional(),
    check: boolean().optional(),
    mate: boolean().optional(),
    san: string({ max: 12 }).optional(),
    reason: string({ max: 16 }).optional(),
    winner: chessSeat.optional()
});

export const chessLog = object({
    kind: literal('chess'),
    moves: array(chessMove)
});

export const matchLog = union([ludoLog, hokmLog, backgammonLog, pokerLog, chessLog]);

export type MatchLog = Infer<typeof matchLog>;

export const matchEvent = object({
    rev: number(),
    seat: number(),
    at: string(),
    log: matchLog
});

export const matchDelta = object({ match: matchView, events: array(matchEvent) });

export type MatchEvent = Infer<typeof matchEvent>;

/**
 * What an action answers.
 *
 * `applied` is three values rather than a boolean because "you already did this" and "the board
 * moved on" are different answers, and neither is a failure: a retried request and a tap that
 * crossed a realtime frame are both ordinary. Conflating them is the shape that made an empty
 * presence delta unable to say somebody had left.
 */
export const matchAck = object({
    match: matchView,
    applied: enumOf(['now', 'already', 'stale']),
    events: array(matchEvent)
});

/**
 * `key` is the caller's name for ONE intention, held across retries. Without it two identical rolls
 * both apply - after a six the turn has not passed, so the second is perfectly legal.
 *
 * `rev` is the revision the caller believed it was acting on, so an action composed against a board
 * that has since moved writes nothing rather than landing for a different reason.
 */
export const matchActionInput = object({
    key: string({ max: 64 }),
    rev: number({ int: true, min: 0 }).optional()
});

/**
 * What a player asks a LUDO board to do, and the third shape discriminated by the game's name.
 *
 * There were two routes here - `/roll` and `/move` - which are ludo's verbs on a feature every game
 * shares. Hokm plays a card and calls a trump, backgammon doubles and takes, poker raises; three
 * more routes each, on a path whose authorisation, idempotency and revision check are identical
 * every time. One route carrying a per-game action is the same answer `matchBoard` and `matchLog`
 * already give for what comes back.
 *
 * **There is no `die` here and there cannot be one.** `roll` asks the SERVER to draw; the engine is
 * handed a `Draws` and takes the number itself, so there is no field on the way in that could carry
 * a result and no randomness inside an engine to subvert. `ludo-dice.spec.ts` reads this file as
 * text and fails if one appears.
 */
export const ludoPlay = object({
    kind: literal('ludo'),
    verb: enumOf(['roll', 'move']),

    /** Which of the caller's own four tokens to move. Absent on a roll, which names nothing. */
    piece: number({ int: true, min: 0, max: 3 }).optional()
});

/**
 * What a player asks a hokm board to do: name the trump, put cards face down, keep or pass a drawn
 * card, or play one of their own cards. Keep and pass name no card, because the payload is stored as
 * asked and a pass naming its card would write a face-down card into the ledger.
 *
 * `card` is bounded to the deck here rather than trusted, for the reason every bounded column in
 * this file states - an out-of-range number reaching Postgres comes back as a 500 that any signed-in
 * caller could produce. Whether the card is in their HAND is the engine's question, not the wire's.
 */
export const hokmPlay = object({
    kind: literal('hokm'),
    verb: enumOf(['trump', 'card', 'discard', 'keep', 'reject']),
    suit: enumOf(['clubs', 'diamonds', 'hearts', 'spades']).optional(),
    card: number({ int: true, min: 0, max: 51 }).optional(),
    cards: array(number({ int: true, min: 0, max: 51 }), { min: 2, max: 3 }).optional()
});

export const backgammonHop = object({
    from: number({ int: true, min: 0, max: 25 }),
    to: number({ int: true, min: 0, max: 25 })
});

export const backgammonPlay = object({
    kind: literal('backgammon'),
    verb: enumOf(['roll', 'move', 'double', 'take', 'drop']),
    hops: array(backgammonHop, { min: 1, max: 4 }).optional()
});

export const pokerPlay = object({
    kind: literal('poker'),
    verb: enumOf(['fold', 'check', 'call', 'raise', 'allin']),
    amount: number({ int: true, min: 0, max: 1_000_000 }).optional()
});

/** A move names its squares and, reaching the last rank, its piece; an offer, an answer to one and a claim of a fallen flag name nothing. Resigning is the platform's own verb. */
export const chessPlay = object({
    kind: literal('chess'),
    verb: enumOf(['move', 'offer', 'accept', 'decline', 'flag']),
    from: chessSquare.optional(),
    to: chessSquare.optional(),
    promotion: chessPromotion.optional()
});

export const matchPlay = union([ludoPlay, hokmPlay, backgammonPlay, pokerPlay, chessPlay]);

export type MatchPlay = Infer<typeof matchPlay>;

export const matchPlayInput = object({
    key: string({ max: 64 }),
    rev: number({ int: true, min: 0 }).optional(),
    play: matchPlay
});

/**
 * A game as a spectator sees it: the board as it stands, which is the engine's view for no seat.
 *
 * The board inside is an ordinary `matchView` with no `mine` and no `moves`, so it draws through
 * the same renderer a player uses. A watcher has no chair and no legal moves, and a view that
 * cannot name one cannot offer one; nor a hand, a hole card or anything else a seat keeps to itself.
 */
export const matchWatch = object({
    match: matchView,

    /** Whether the game is still being played. */
    live: boolean(),

    events: array(matchEvent)
});

export type MatchWatch = Infer<typeof matchWatch>;

const proofSeat = object({
    seat: number(),
    who: string(),
    address: string(),
    commit: string(),
    secret: string(),
    nonce: string(),
    deadline: number(),
    signature: string()
});

const proofAction = object({
    rev: number(),
    seat: number(),
    kind: enumOf(['open', 'play', 'forfeit']),
    payload: string(),
    events: string()
});

export const matchProof = object({
    game: string(),
    variant: enumOf(VARIANTS),
    seats: array(number()),
    target: number(),
    cube: boolean(),
    blinds: tableBlinds,
    chainId: number(),
    vault: string(),
    amount: string(),
    feeBps: number(),
    state: enumOf(ESCROW_STATES),
    players: array(proofSeat),
    actions: array(proofAction),
    openTx: string().optional(),
    closeTx: string().optional()
});

export type MatchProof = Infer<typeof matchProof>;

/** One table with a game running on it, as somebody looking for something to watch sees it. */
export const watchableTable = object({
    id: string(),
    code: string(),
    game: string(),
    seats: number(),
    players: array(string()),
    startedAt: string()
});

export const watchableTables = object({ tables: array(watchableTable) });

export type WatchableTables = Infer<typeof watchableTables>;

export const sinceQuery = object({ rev: string().optional() });

export const historyQuery = object({ cursor: string().optional() });

/* ----------------------------------------------------------------- notifications */

export const notificationKind = enumOf([
    'friend-request',
    'friend-accepted',
    'group-added',
    'table-invite',
    'table-removed',
    'message',

    /**
     * Your go, at a table that gives you a day to take it.
     *
     * Written only for `turns` tables. A live table gives forty-five seconds to somebody already
     * looking at the board, so one of these per turn there would be noise nobody wants - and the
     * sweep plays the turn of anybody who walked away from one.
     */
    'turn',

    /** Somebody's account was made through the reader's link. */
    'invite-joined',

    /** Somebody who came in through the reader's link has played a first game, and the invite counts. */
    'invite-played',

    /** An invite gave the reader a look, which is in their collection now. */
    'invite-reward',

    /** A friend bought the reader a look, and it is theirs now. */
    'gift',

    /** Somebody watching a game the reader plays gave them NURA, and the gift is theirs now. */
    'donation',

    /** A reward quest is ready to be claimed. */
    'reward-ready',

    /** A reward streak reminder is ready for the player today. */
    'reward-streak',

    /** Somebody asked to join a group the reader may let people into. */
    'group-request',

    /** The reader asked to join a group, and somebody there let them in. */
    'group-approved',

    /** A group is the reader's now: its owner handed it on, or left it to them. */
    'group-owner',

    /** Somebody put the reader in a channel; `channelId` is its slug, as a group's `groupId` is. */
    'channel-invite',

    /** A line in a group the reader helps run was reported, and the copy is theirs to work. Nobody is named. */
    'group-report',

    /** Somebody is calling the reader; taken back once it is answered or declined (MS-D35). */
    'call',

    /** A call the reader did not answer: missed, called off by whoever rang, or rung while they were busy. */
    'call-missed',

    /** Somebody started a voice chat in a group the reader is in; taken back once it ends. */
    'group-call',

    /** A tournament the reader has a place in has started, and its first games are dealt soon. */
    'tournament-start',

    /** A game of a tournament is ready at its table, with the clock running. */
    'tournament-game',

    'tournament-cancelled',

    'tournament-over'
]);

export const rewardLadderStep = object({
    day: number(),
    amount: number(),
    claimed: boolean(),
    look: enumOf(['weekly', 'exclusive']).optional()
});

export const rewardState = object({
    streak: number(),
    lastDay: number(),
    best: number(),
    claimable: boolean(),
    today: number(),
    ladder: array(rewardLadderStep),
    cycleGranted: number(),
    withdrawable: number(),
    daily: array(object({
        id: string(),
        game: string(),
        target: number(),
        progress: number(),
        done: boolean(),
        claimed: boolean()
    })),
    weekly: array(object({
        id: string(),
        game: string(),
        target: number(),
        progress: number(),
        done: boolean(),
        claimed: boolean()
    })),
    chestClaimed: boolean(),
    reason: string().optional()
});

export type RewardState = Infer<typeof rewardState>;

export const rewardHistoryItem = object({
    id: string(),
    kind: enumOf(['check-in', 'quest', 'withdrawal', 'bonus']),
    at: string(),
    amount: number(),
    note: string().optional()
});

export const rewardHistoryPage = object({
    items: array(rewardHistoryItem),
    hasMore: boolean(),
    cursor: string().optional()
});

export type RewardHistoryPage = Infer<typeof rewardHistoryPage>;

export const rewardQuestClaim = object({
    claimed: boolean(),
    period: enumOf(['daily', 'weekly']),
    id: string(),
    amount: number(),
    reason: string().optional()
});

export type RewardQuestClaim = Infer<typeof rewardQuestClaim>;

export const rewardWithdraw = object({
    status: enumOf(['ready', 'queued', 'none']),
    amount: number(),
    txHash: string().optional(),
    queued: number()
});

export type RewardWithdraw = Infer<typeof rewardWithdraw>;

export const rewardClaimAll = object({
    claimed: array(object({
        period: enumOf(['daily', 'weekly']),
        id: string(),
        amount: number()
    })),
    total: number()
});

export type RewardClaimAll = Infer<typeof rewardClaimAll>;

export const rewardActivity = object({
    today: number(),
    matchesPlayed: number(),
    daily: object({ done: number(), claimed: number() }),
    weekly: object({ done: number(), claimed: number() }),
    activityScore: number(),
    activityLevel: enumOf(['bronze', 'silver', 'gold']),
    firstMatchOfDay: boolean()
});

export type RewardActivity = Infer<typeof rewardActivity>;

export type NotificationKind = Infer<typeof notificationKind>;

/* ----------------------------------------------------------------- tournaments */

export const tournamentFormat = enumOf(['single', 'double', 'round-robin', 'swiss', 'groups']);

export const tournamentStatus = enumOf(['open', 'running', 'finished', 'cancelled']);

export const tournamentCreateInput = object({
    name: string({ trim: true, nonempty: true, max: 60 }),
    game: string({ max: 32 }),
    format: tournamentFormat,
    size: number({ int: true, min: 4, max: 128 }),
    bestOf: number({ int: true, min: 1, max: 5 }),
    listed: boolean(),
    startsAt: string({ max: 40 })
});

/** Whom the creator takes out before the start, by handle. */
export const tournamentKickInput = object({
    who: string({ trim: true, nonempty: true, max: 40 })
});

export const tournamentsQuery = object({
    status: enumOf(['open', 'running', 'finished', 'mine']).optional(),
    game: string({ max: 32 }).optional()
});

export const tournamentSummary = object({
    code: string(),
    name: string(),
    game: string(),
    format: tournamentFormat,
    size: number(),
    bestOf: number(),
    listed: boolean(),

    /** Pinned to the top of the list by the staff. */
    featured: boolean(),
    status: tournamentStatus,
    entered: number(),
    startsAt: string(),
    createdAt: string(),
    startedAt: string().optional(),
    finishedAt: string().optional(),
    creator: string().optional(),
    champion: string().optional(),

    /** The reader's own place, once they have confirmed one. */
    spot: number().optional()
});

export type TournamentSummary = Infer<typeof tournamentSummary>;

export const tournamentList = object({ tournaments: array(tournamentSummary) });

const tournamentStanding = object({
    seed: number(),
    who: string().optional(),

    /** Absent while there is still something for them to play for. */
    place: number().optional(),
    played: number(),
    wins: number(),
    losses: number(),
    draws: number(),
    points: number(),
    diff: number()
});

const tournamentGame = object({
    stage: string(),
    round: number(),
    slot: number(),
    phase: number(),
    a: string().optional(),
    b: string().optional(),
    aSeed: number().optional(),
    bSeed: number().optional(),
    scoreA: number(),
    scoreB: number(),
    winner: enumOf(['a', 'b']).optional(),
    how: enumOf(['played', 'bye', 'seed', 'draw', 'void']).optional(),
    attempt: number(),
    live: boolean(),

    /** The table of its latest game, while that table can still be opened. */
    tableId: string().optional()
});

export const tournamentDetail = object({
    code: string(),
    name: string(),
    game: string(),
    format: tournamentFormat,
    size: number(),
    bestOf: number(),
    listed: boolean(),
    featured: boolean(),
    status: tournamentStatus,
    entered: number(),
    startsAt: string(),
    createdAt: string(),
    startedAt: string().optional(),
    finishedAt: string().optional(),
    creator: string().optional(),
    champion: string().optional(),
    spot: number().optional(),
    id: string(),
    rounds: number(),

    /** When the games now waiting are dealt, as the server has it. */
    nextRoundAt: string().optional(),
    entrants: array(object({
        spot: number(),
        who: string().optional(),
        seed: number().optional(),
        place: number().optional(),

        /** Taken out by the staff after the draw: still named, every game of theirs lost by walkover. */
        removed: boolean().optional()
    })),
    games: array(tournamentGame),
    standings: array(tournamentStanding),
    tables: array(object({
        group: number().optional(),
        qualify: number(),
        rows: array(tournamentStanding)
    })),
    can: enumOf(['join', 'leave', 'none']),
    mayCancel: boolean(),

    /** The creator may start it now: still open, and enough players have a place. */
    mayStart: boolean(),

    /** The table of the game the reader is playing right now. */
    myGame: string().optional()
});

export type TournamentDetail = Infer<typeof tournamentDetail>;

export const adminTournamentsQuery = object({
    search: string({ trim: true, max: 60 }).optional(),
    status: tournamentStatus.optional()
});

export const adminTournaments = object({
    tournaments: array(object({
        code: string(),
        name: string(),
        game: string(),
        format: string(),
        status: tournamentStatus,
        size: number(),
        listed: boolean(),
        hidden: boolean(),
        featured: boolean(),
        entered: number(),
        live: number(),
        startsAt: string(),
        creator: string().optional()
    }))
});

export type AdminTournaments = Infer<typeof adminTournaments>;

export const adminTournament = object({
    tournament: tournamentDetail,

    /** Taken off the list by the staff, whatever its creator chose. */
    hidden: boolean(),
    log: array(staffLogRow)
});

export type AdminTournament = Infer<typeof adminTournament>;

export const adminTournamentTime = object({ startsAt: string({ max: 40 }), reason: said() });

export const adminTournamentRemove = object({ player: string({ trim: true, min: 1, max: 42 }), reason: said() });

export const adminTournamentSwitch = object({ on: boolean(), reason: said() });

/**
 * What a notification points at, as a closed set.
 *
 * The same rule `lineParams` follows, for the same reason: a notification carries an id the
 * client resolves, never a sentence somebody wrote. The row is `jsonb` and would take anything;
 * this is what stops it.
 */
export const notificationRef = object({
    conversationId: string().optional(),
    tableId: string().optional(),
    groupId: string().optional(),
    channelId: string().optional(),
    requestId: string().optional(),
    personId: string().optional(),
    game: string().optional(),
    item: string().optional(),

    /** A tournament, by the code its link carries. */
    tournament: string().optional(),

    /** Wei: what a donation gave. */
    amount: string({ pattern: /^[0-9]{1,40}$/ }).optional()
});

/**
 * One notification.
 *
 * `count` is how many times it has happened since it was last read - twelve messages in one
 * conversation are ONE of these with a count of twelve. There is no text: the client composes the
 * sentence from `kind`, `actor` and `count` at display time, so it follows a language switch.
 */
export const notification = object({
    id: string(),
    kind: notificationKind,

    /** The handle of whoever caused it, absent for anything the product announces itself. */
    actor: string().optional(),

    ref: notificationRef,
    count: number(),
    at: string(),
    read: boolean()
});

export type Notification = Infer<typeof notification>;

export const notificationPage = object({
    items: array(notification),
    hasMore: boolean(),
    cursor: string().optional(),
    unread: number()
});

export type NotificationPage = Infer<typeof notificationPage>;

/** The server's push public key, absent only while it cannot reach the one it keeps. */
export const pushKey = object({ key: string().optional() });

export const pushSubscribeInput = object({
    endpoint: string(),
    p256dh: string(),
    auth: string()
});

export const pushEndpoint = object({ endpoint: string() });

/* -------------------------------------------------------------------------- chat */

export const messageKind = enumOf(['text', 'voice', 'file', 'reaction', 'edit', 'deleted', 'system', 'invite', 'result']);

/**
 * What a server-authored line may say ABOUT, as a closed set.
 *
 * Not a free-form bag: the server writes these, the client renders them through the message
 * catalogue, and an open shape is how a "system message" ends up carrying prose that looks like
 * somebody said it. Every parameter here is an id or a handle the client resolves itself.
 */
export const lineParams = object({
    game: string().optional(),
    winners: array(string(), { max: 9 }).optional(),
    who: string().optional(),
    tableId: string().optional(),

    /** A group's name, for the line that says it changed. Free text, rendered as a value. */
    name: string().optional(),

    /** Whom a donation went to: a handle. */
    to: string().optional(),

    /** Wei: what a donation gave. */
    amount: string({ pattern: /^[0-9]{1,40}$/ }).optional(),

    /** How a call ended, for the line its room is told; `who` is whoever rang. */
    ending: enumOf(CALL_ENDINGS).optional(),

    /** How long a call that was answered lasted, in whole seconds. */
    seconds: string({ pattern: /^[0-9]{1,9}$/ }).optional()
});

export const line = object({ key: string(), params: lineParams });

/**
 * A sealed row about another row: a reaction, or an edit of the words of a line. Its target is in
 * the clear, so that a page of history can be handed what is about its lines; what it says is not.
 */
export const chatRelation = object({
    id: string(),
    conversationId: string(),
    kind: messageKind,
    target: string(),
    from: string().optional(),
    body: string(),
    at: string(),
    epoch: number(),
    seq: number(),
    iv: string(),
    senderDeviceId: string(),
    senderAccountId: string(),
    signature: string(),
    clientAt: string(),
    commitment: string(),
    expiresAt: string().optional()
});

export type ChatRelation = Infer<typeof chatRelation>;

/**
 * One message.
 *
 * `body` XOR `payload`, the same exclusive-or the database holds: words for what a person typed,
 * `{ key, params }` for the three kinds the server authors. `from` is a HANDLE, because that is
 * what the client keys people by and what survives being shown to somebody who has never seen
 * this account before.
 */
export const chatMessage = object({
    id: string(),
    conversationId: string(),
    kind: messageKind,
    from: string().optional(),
    body: string().optional(),
    payload: line.optional(),
    at: string(),

    /**
     * The envelope, present on a sealed message and absent from a line the server wrote.
     *
     * These are the AAD fields that are not already somewhere else in this shape. `body` is the
     * ciphertext for a text message, so every one of them has to travel or the recipient cannot
     * reconstruct what the signature was made over. `senderAccountId` travels rather than being
     * looked up from the member list, because somebody who has LEFT a conversation is not in that
     * list and their messages are still in it.
     */
    epoch: number().optional(),
    seq: number().optional(),
    iv: string().optional(),
    senderDeviceId: string().optional(),
    senderAccountId: string().optional(),
    signature: string().optional(),
    clientAt: string().optional(),

    /**
     * The franking commitment, in the clear.
     *
     * The server's own MAC over it deliberately does NOT travel: a client has no way to check it and
     * no reason to hold it, and publishing it would hand every reader a token that only matters when
     * a report is filed.
     */
    commitment: string().optional(),

    /** When it stops existing, if it does. Absent on a message that lasts. */
    expiresAt: string().optional(),
    reactions: array(chatRelation).optional(),

    /** The newest edit of the line by whoever wrote it. Every reader opens it and checks that again. */
    edits: array(chatRelation, { max: 1 }).optional(),

    /**
     * The file a voice message plays, in the clear as a reaction's target is. Its sealed document
     * names the file again, and a reader refuses a message whose two disagree.
     */
    voice: string().optional(),

    /**
     * The file a photo, a video or a file message names, in the clear as a voice message's is. Its
     * sealed document names it again, with its key, its name and its size.
     */
    file: string().optional(),

    /** What that file was sent as. The document says it again, and a reader refuses a message whose two disagree. */
    fileAs: enumOf(FILE_AS).optional(),

    /** The album it was sent in, a photo or a video alone. Its document names it again with its place. */
    album: string().optional(),

    /**
     * Where the author stands in the room's group, where that is above a member: what the page asks
     * before offering to take the line away. Absent from a member's line, from the line of somebody
     * who left, and from every room that is not a group's.
     */
    rank: enumOf(['owner', 'admin', 'moderator']).optional(),

    /** A voice message the reader has played. */
    played: literal(true).optional(),

    /** A voice message of the reader's that somebody else has played. */
    heard: literal(true).optional(),

    /**
     * The reader's own line, and somebody else in the room has read up to it: the newest read
     * watermark among the others is at or past the moment it was stored. The server's own fact,
     * as the unread count is, and absent from anybody else's line.
     */
    read: literal(true).optional()
});

export type ChatMessage = Infer<typeof chatMessage>;

export const conversationKind = enumOf(['direct', 'group', 'game']);

/**
 * A conversation as the list needs it: who is in it, what was last said, and how much of it I
 * have not read. `pinned` and `unread` are MINE - they come from my membership row, not from
 * the conversation - so pinning a thread does not pin it for everybody in it.
 */
export const conversationSummary = object({
    id: string(),
    kind: conversationKind,
    members: array(string()),
    game: string().optional(),
    title: string().optional(),
    groupId: string().optional(),
    tableId: string().optional(),
    pinned: boolean(),
    unread: number(),
    last: chatMessage.optional(),

    /** How long a message in this room lasts, in seconds. Absent when it lasts. */
    expireAfter: number().optional(),
    quiet: literal(true).optional()
});

export type ConversationSummary = Infer<typeof conversationSummary>;

export const conversationList = object({ conversations: array(conversationSummary), cursor: string().optional() });

/**
 * One page of history, oldest-first within the page, plus the cursor for the page BEFORE it.
 *
 * Keyset, not offset: a conversation grows at one end while somebody reads the other, and an
 * offset page repeats or skips a line every time a message arrives.
 */
/** A line pinned at the head of its room: the line as the thread draws it, who pinned it and when. */
export const pinnedLine = object({ message: chatMessage, by: string().optional(), at: string() });

export const messagePage = object({
    messages: array(chatMessage),
    hasMore: boolean(),
    cursor: string().optional(),

    /** The room's pins, newest first, on the first page and on no other. */
    pins: array(pinnedLine).optional()
});

export type MessagePage = Infer<typeof messagePage>;

export const pinLineInput = object({ messageId: string({ min: 1, max: 64 }) });

/**
 * What sending a sealed message states.
 *
 * The server checks the shape, the membership, the policy and that the device is this account's -
 * and then stores an envelope it cannot open and a ciphertext it cannot read. It does not check
 * the signature: the only thing a signature check here would prove is that the client that sent it
 * could also make it, which is not in doubt, and the recipient has to do the real check anyway.
 *
 * `id` is chosen by the CLIENT, because the message id is bound into the AAD and a server-assigned
 * id could not be. That is not a hole - the id is a uuid the sender picks, the primary key refuses
 * a collision, and nothing about the id authorises anything.
 */
export const sendInput = object({
    id: string(),
    kind: enumOf(['text', 'voice', 'file', 'reaction', 'edit']),
    target: string().optional(),

    /** The file a voice message names: an upload of the sender's own, or a file a forward reuses. */
    voice: string().optional(),

    /** The file a photo, a video or a file message names, under the same rule. */
    file: string().optional(),

    /** What that file is sent as, which a file message states; in the clear for the gallery, and in the document again. */
    fileAs: enumOf(FILE_AS).optional(),
    epoch: number(),
    seq: number(),
    iv: string(),

    /** Ciphertext. The only field in this product that is deliberately unreadable to the server. */
    body: string(),

    senderDeviceId: string(),
    signature: string(),
    clientAt: string(),

    /** `HMAC(frankingKey, plaintext)`, with the key sealed inside `body`. See *Franking*. */
    commitment: string(),

    /**
     * When this message stops existing, in epoch milliseconds. `0` means it does not.
     *
     * Signed into the envelope, so this server can delete the row on time and cannot extend a
     * message's life by a second - a recipient checks the expiry it was signed with, not the one a
     * row happens to carry.
     */
    expiresAt: number()
});

/** Turning disappearing messages on for a room, or off. Seconds, or absent for off. */
export const expiryInput = object({ seconds: number().optional() });

export const expiryResult = object({ seconds: number().optional() });

/* ---------------------------------------------------------------- epochs */

/**
 * One epoch as its recipients receive it: the commitment, and this device's copy of the key.
 *
 * `wrapped` is absent rather than null when this device was not a recipient, which is the state a
 * device lands in after somebody else rotated without it - it can read nothing of this epoch and
 * has to wait to be included in the next one. `stale` says the recipient set no longer describes
 * the room, and it is the whole of rotation: the next sender mints, because this server holds no
 * key it could re-wrap with.
 */
export const epochState = object({
    epoch: number().optional(),
    mintedBy: string().optional(),

    /** The sorted recipient device ids, exactly as the minter signed them. */
    recipients: string().optional(),
    signature: string().optional(),
    confirmation: string().optional(),

    wrapped: object({ ephemeralKey: string(), wrapped: string() }).optional(),

    /** The next number this device may use for a message in this epoch. */
    nextSeq: number(),

    /** Who a new epoch could be wrapped to right now, as the server sees eligibility. */
    eligible: array(string()),

    stale: boolean()
});

export type EpochState = Infer<typeof epochState>;

/**
 * Which epoch to read, when it is not the current one.
 *
 * History is the reason this exists. A page of old messages is sealed under the epoch that was
 * current when it was written, and a device reading it after a rotation needs that epoch's wrapped
 * key - which it can only be given for an epoch it was a recipient of. Absent means "the one in
 * force now", which is what sending needs.
 */
export const epochQuery = object({
    epoch: string().optional(),

    /**
     * Which device is asking.
     *
     * It used to be resolved from `sessions.device_id`, which is only ever written by an enrolment -
     * so a browser that signed out and back in held perfectly good keys, was never offered the
     * enrol button (its keyring is not empty), and could never be handed its own wrapped key again.
     * The caller names its device and the server checks the device is theirs, which is the same
     * authorisation `mint` already does and does not depend on how the session came to exist.
     */
    device: string().optional()
});

export const wrappedKey = object({
    deviceId: string(),
    ephemeralKey: string(),
    wrapped: string()
});

/**
 * Minting the next epoch.
 *
 * The epoch and every wrapped key arrive together and are written in one transaction. An epoch row
 * with missing keys is an epoch somebody cannot open, and it would take the conversation with it:
 * every later sender would seal under a key that recipient does not hold.
 */
export const mintEpochInput = object({
    epoch: number({ int: true, min: 0, max: 2147483647 }),
    mintedBy: string({ max: 22 }),
    recipients: array(string()),
    signature: string(),
    confirmation: string(),
    keys: array(wrappedKey)
});

/**
 * Whether this caller claimed the epoch.
 *
 * `false` is an ordinary outcome, not an error: two devices noticing the same membership change at
 * the same moment both compute the same next number, and the primary key arbitrates. The loser
 * refetches - and if the winner's recipient set is the one it expected, there is nothing left to
 * do. A 409 here would make a race that resolved itself correctly look like a failure.
 */
export const mintResult = object({ minted: boolean(), epoch: number() });

export const pinInput = object({ pinned: boolean() });

export const conversationRef = object({ id: string() });

/** The keyset cursor, opaque to the client: the last row of the page it already has. */
export const cursorQuery = object({ cursor: string().optional() });

export const notificationQuery = object({ cursor: string().optional(), notice: string({ max: 16 }).optional() });

export const threadQuery = object({ cursor: string().optional(), limit: string({ max: 3 }).optional() });

/**
 * Two to ten photos and videos sent together as one album (MS-D46): each its own sealed message, as
 * one sent alone states it, under the album id their sender chose.
 */
export const albumInput = object({
    album: string({ max: 36 }),
    messages: array(sendInput, { min: FILE_ALBUM_LEAST, max: FILE_ALBUM_MOST })
});

export const albumSent = object({ messages: array(chatMessage) });

/** Which of a conversation's lists the gallery reads, and from where. */
export const mediaQuery = object({
    kind: enumOf(MEDIA_KINDS),
    cursor: string({ max: 80 }).optional()
});

/** A page of a conversation's gallery: the sealed rows, newest first, with the cursor to the next. */
export const mediaPage = object({ messages: array(chatMessage), cursor: string().optional() });

export type MediaPage = Infer<typeof mediaPage>;

const playFace = object({ handle: string(), displayName: string(), hue: number(), avatar: string().optional() });

const playSeat = object({ seat: number(), handle: string(), displayName: string(), hue: number(), avatar: string().optional(), staff: enumOf(STAFF_ROLES).optional() });

export const adminMatchRow = object({
    id: string(),
    game: string(),
    code: string(),
    mode: tableMode,
    startedAt: string(),
    deadline: string().optional(),
    stake: string().optional(),
    players: array(playSeat),
    stuck: object({ since: string(), kind: enumOf(STUCK_KINDS) }).optional()
});

export const adminMatches = object({ rows: array(adminMatchRow), cursor: string().optional() });

export type AdminMatches = Infer<typeof adminMatches>;

export const adminMatchesQuery = object({ list: enumOf(MATCH_LISTS).optional(), game: string({ max: 32 }).optional(), cursor: string({ max: 80 }).optional() });

export const adminTableRow = object({
    id: string(),
    code: string(),
    game: string(),
    mode: tableMode,
    privacy: tablePrivacy,
    seats: number(),
    taken: number(),
    host: playFace.optional(),
    people: array(playSeat),
    at: string(),
    quick: boolean(),
    stake: string().optional()
});

export const adminTables = object({ rows: array(adminTableRow), cursor: string().optional() });

export type AdminTables = Infer<typeof adminTables>;

export const adminTablesQuery = object({ game: string({ max: 32 }).optional(), cursor: string({ max: 80 }).optional() });

/** A price the staff set, in wei: a whole number, under a million NURA. */
const WEI = /^[1-9][0-9]{0,23}$/;

/** A look or a bundle as the staff run it: its price and the catalogue's own, its sale while one runs, its status and how many were sold. */
const adminShopItem = object({
    id: string(),
    price: string(),
    listed: string(),
    sale: object({ price: string(), until: string() }).optional(),
    status: enumOf(SHOP_ITEM_STATUSES),
    sold: number()
});

/** The shop as the staff run it: the featured collection, and every look and bundle in the catalogue's order. */
export const adminShop = object({ featured: enumOf(SHOP_COLLECTIONS), items: array(adminShopItem) });

export type AdminShop = Infer<typeof adminShop>;

/** One change to a look or a bundle, with its reason: its price, a sale for a time or none, or its status. */
export const adminShopItemInput = object({
    price: string({ pattern: WEI }).optional(),
    sale: union([object({ price: string({ pattern: WEI }), hours: union(SALE_HOURS.map((hours) => literal(hours))) }), literal(false)]).optional(),
    status: enumOf(SHOP_ITEM_STATUSES).optional(),
    reason: said()
});

export const adminShopFeatureInput = object({ collection: enumOf(SHOP_COLLECTIONS), reason: said() });

/** Every price moved by one whole percentage, up or down, with the reason (`domains/shop/reprice.ts`). */
export const adminShopRepriceInput = object({ percent: number({ int: true }), reason: said() });

export const adminShopOrdersQuery = object({
    state: enumOf(ORDER_STATES).optional(),

    /** `no` keeps the paid orders that delivered nothing. */
    delivered: enumOf(['no']).optional(),
    item: string({ max: 40 }).optional(),
    person: string({ max: 40 }).optional(),
    cursor: string({ max: 80 }).optional()
});

/** An order as the staff read it: what, who paid, for whom when it was a gift, its price in wei, where it stands and its transaction. */
const adminShopOrder = object({
    id: string(),
    item: string(),
    price: string(),
    state: enumOf(ORDER_STATES),
    buyer: playFace,
    for: playFace.optional(),
    at: string(),
    paidAt: string().optional(),
    hash: string().optional(),
    delivered: boolean().optional(),
    failure: string().optional(),

    /** When the owner last asked NuraChain to refund it, while the order worker still watches for the refund. */
    refundAsked: string().optional()
});

/** The orders a page at a time, and the chain they were paid on while the shop runs here, so a transaction can be linked. */
export const adminShopOrders = object({ rows: array(adminShopOrder), cursor: string().optional(), chainId: number().optional() });

export type AdminShopOrders = Infer<typeof adminShopOrders>;

export const adminLiveRow = object({
    handle: string(),
    displayName: string(),
    hue: number(),
    avatar: string().optional(),
    staff: enumOf(STAFF_ROLES).optional(),
    state: enumOf(['online', 'away']),
    since: string(),
    tables: array(object({ code: string(), game: string(), mode: tableMode, playing: boolean() })),
    call: object({ code: string(), game: string() }).optional()
});

export const adminLive = object({ total: number(), rows: array(adminLiveRow), cursor: string().optional() });

export type AdminLive = Infer<typeof adminLive>;

export const adminLiveQuery = object({ cursor: string({ max: 80 }).optional() });
