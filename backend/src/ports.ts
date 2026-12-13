import type { Principal } from './http/auth.ts';
import type {
    AchievementLadder,
    DonationPaying,
    DonationPlayers,
    DonationView,
    Donations,
    DonationsState,
    MarketPaying,
    MarketPositions,
    MarketPositionView,
    MarketsState,
    MarketLook,
    AdminCheckClosed,
    AdminChecks,
    AdminPeople,
    AdminPerson,
    AdminDeleted,
    AdminMatches,
    AdminLive,
    AdminNotice,
    AdminSeasons,
    AdminOverview,
    AdminPlay,
    AdminShop,
    AdminMarkets,
    AdminMinterAsked,
    AdminMinters,
    AdminShopMoney,
    AdminShopOrders,
    AdminInviteCampaign,
    AdminInviteCampaigns,
    AdminInviteReward,
    AdminInviteRewards,
    AdminInvites,
    AdminTables,
    AdminReport,
    AdminReports,
    AdminVault,
    Leaderboard,
    MatchWatch,
    MatchProof,
    LiveCounts,
    MatchHistory,
    PersonRecord,
    WatchableTables,
    Account,
    Challenge,
    ChainCall,
    ProfileSponsorAsk,
    StakeTerms,
    VaultGames,
    VaultState,
    WalletCall,
    ChainFace,
    ChainProfile,
    GameList,
    MuteSubject,
    PersonSummary,
    PersonView,
    PublicPerson,
    InviteBoard,
    InviteCard,
    InviteEarnings,
    InviteListed,
    InviteSummary,
    InvitedPeople,
    Privacy,
    ChatMessage,
    ConversationDevices,
    ConversationSigners,
    ConversationSummary,
    EpochState,
    ArchiveList,
    DeviceList,
    Device,
    RecoveryState,
    Challenge as DeviceChallenge,
    GroupLinkFace,
    GroupLinks,
    GroupLog,
    GroupMembers,
    GroupRequests,
    GroupReport,
    GroupReports,
    GroupPrivacy,
    GroupSummary,
    GroupSwitchesWire,
    ChannelPost,
    ChannelSummary,
    MediaPage,
    MessagePage,
    NotificationPage,
    ServerInfo,
    SocialGraph,
    LeaderboardWindow,
    TablePrivacy,
    TableSummary,
    MatchPlay,
    MatchView,
    NftPage,
    PartyState,
    CallView,
    CallsState,
    CallHistory,
    VoiceChatState,
    ShopCollectionView,
    ShopOrderView,
    ShopPaying,
    ShopPurchase,
    ShopState,
    StaffList,
    StaffLog,
    RewardState,
    RewardHistoryPage,
    RewardQuestClaim,
    RewardClaimAll,
    RewardActivity,
    RewardWithdraw,
    TelegramLaunchDiagnostic,
    GramState,
    GramChallenge,
    GramDepositInfo,
    GramLinkInput,
    GramClientDiagnostic,
    GramWithdrawInfo,
    GramWithdrawInput,
    GramWithdrawal,
    GramHistory,
    AdminGramRake,
    AdminGramGrant,
    AdminGramGrantInput,
    CasinoState,
    CasinoClientSeed,
    CasinoClientSeedInput,
    CasinoSlots,
    CasinoSlotsInput,
    CasinoRoulette,
    CasinoRouletteInput,
    CasinoBlackjack,
    CasinoBlackjackInput,
    CasinoBlackjackActionInput,
    CasinoCrash,
    CasinoCrashStart,
    CasinoCrashInput,
    CasinoCrashCashoutInput,
    CasinoHistory,
    StakeCurrency
} from './schemas.ts';
import type { Infer } from '@azerothjs/schema';
import type { tournamentCreateInput, tournamentList, tournamentsQuery, AdminRate, adminRateInput, AdminTournament, AdminTournaments, TournamentDetail, adminTournamentRemove, adminTournamentSwitch, adminTournamentTime, adminTournamentsQuery, adminMinterInput, adminMinterSentInput, adminCampaignInput, adminCampaignMove, adminCampaignsQuery, adminRewardDecision, adminRewardsQuery, adminCheckClose, adminChecksQuery, adminClearInput, adminGameInput, adminLiftInput, adminNoticeEnd, adminNoticeInput, adminSeasonStart, adminMatchesQuery, adminLiveQuery, adminTablesQuery, adminNoteInput, adminPeopleQuery, adminReportsQuery, adminReviewInput, adminGiveInput, adminTakeInput, adminShopFeatureInput, adminShopItemInput, adminShopRepriceInput, adminShopOrdersQuery, adminShopRefundInput, adminSignOutInput, adminMinorInput, adminDeleteInput, adminSuspendInput, adminVoidInput, adminCloseInput, matchEvent, shopBalance, shopEarnings, shopOrders, staffInput, staffLogQuery } from './schemas.ts';
import type { BreakDays } from './domains/stake/policy.ts';
import type { ShopSlot } from './domains/shop/catalogue.ts';
import type { QuickAsk } from './domains/table/quick.ts';
import type { VoiceScope } from './domains/table/voices.ts';

/**
 * What the route declarations are allowed to know about the rest of the server.
 *
 * This file, `./api.ts` and `./schemas.ts` are the CLIENT-SAFE triangle: the browser's
 * `frontend/src/api.ts` does `import type { Api } from '../../backend/src/api.ts'` to get its
 * typed client, which pulls this whole import graph into the WEB typecheck program.
 *
 * That program is `frontend/tsconfig.json`, which has no `experimentalDecorators`. An entity
 * reached from here - even transitively, even as a type - would be parsed as an ES decorator
 * rather than a legacy one and fail `azeroth check` with an error pointing at the server.
 *
 * So handlers are injected rather than imported. Interfaces only below; every implementation
 * lives behind `buildPorts()` in `./services.ts`, which is server-only and free to touch
 * entities, the DataSource and anything else.
 *
 * `http/auth.ts` is on the safe side of the line too: it imports `@azerothjs/http` and one
 * entity TYPE ALIAS, never an entity class.
 */

export interface MetaPort
{
    info(): ServerInfo;
}

export interface CataloguePort
{
    /** Every game, in display order, each with the rules a table of it may be configured with. */
    games(): Promise<GameList>;

    /** Every achievement definition, in display order. Who has earned what is a different port. */

    /**
     * How many people are at a table of each game right now, counted.
     *
     * Unguarded like the rest of the catalogue: it is a count of open public tables, which is what
     * a landing page shows a stranger to say the place is alive.
     */
    live(): Promise<LiveCounts>;
}

/** What a sign-in hands back: the account, and the bearer token the cookie will carry. */
export interface Established
{
    token: string;
    account: Account;
}

export interface IdentityPort
{
    /** Resolves the caller from a request's cookie. Null when signed out - not an error. */
    principal(request: Request): Promise<Principal | null>;

    /** Whether the cookie a request carries names a session that was ended rather than one that ran out. */
    ended(request: Request): Promise<'revoked' | null>;

    me(userId: string): Promise<Account | null>;

    challenge(address: string, deviceId?: string | undefined): Promise<Challenge>;

    signInWithWallet(input: {
        address: string;
        nonce: string;
        signature: string;
        providerRdns?: string | undefined;
        userAgent: string;
        guest?: boolean | undefined;
        invite?: string | undefined;
        device?: { id: string; exchangeKey: string; signingKey: string; label: string } | undefined;
    }): Promise<Established>;

    signInWithTelegram(input: { initData: string; userAgent: string }): Promise<Established>;

    /** Writes one launch-diagnostic line to the server log. Names and booleans only. */
    noteTelegramLaunch(diagnostic: TelegramLaunchDiagnostic): void;

    signOut(sessionId: string): Promise<void>;
    signOutEverywhere(userId: string): Promise<number>;
    claimHandle(userId: string, handle: string): Promise<string>;

    /**
     * Writes the part of a profile somebody writes for themselves.
     *
     * Separate from `claimHandle` because a handle can be REFUSED - it is claimed against a unique
     * index - and one request that half-succeeds is worse than two that each say what happened.
     */
    setProfile(userId: string, input: { displayName: string; bio: string; avatar?: string | undefined }): Promise<Account>;

    uploadAvatar(data: string): Promise<{ url: string }>;

    avatar(hash: string): Promise<{ type: string; bytes: Uint8Array } | null>;

    /** Whether cookies must carry Secure. Decided by configuration, never by a request. */
    readonly secureCookies: boolean;
}

export interface SocialPort
{
    /** Every relationship this account holds. One call, because the shell needs all of it. */
    graph(me: string): Promise<SocialGraph>;

    directory(me: string, limit: number): Promise<PersonSummary[]>;
    search(me: string, asked: string, limit: number): Promise<PersonSummary[]>;
    names(handles: readonly string[]): Promise<PersonSummary[]>;

    /** A profile for somebody signed out, or null for a handle nobody holds, a suspended account or a minor. */
    shown(handle: string): Promise<PublicPerson | null>;
    suggestions(me: string, limit: number): Promise<{ person: PersonSummary; mutual: number }[]>;

    /** A profile as this viewer may see it, including whether they may write to it. */
    view(me: string, handle: string): Promise<PersonView | null>;

    sendRequest(me: string, otherId: string): Promise<{ outcome: 'sent' | 'accepted' }>;
    answerRequest(me: string, requestId: string, outcome: 'accepted' | 'declined'): Promise<void>;
    withdrawRequest(me: string, otherId: string): Promise<void>;
    removeFriend(me: string, otherId: string): Promise<void>;

    block(me: string, otherId: string): Promise<void>;
    unblock(me: string, otherId: string): Promise<void>;

    setMute(me: string, kind: MuteSubject, subjectId: string, muted: boolean): Promise<void>;

    /**
     * Files a report, optionally disclosing ONE message.
     *
     * The disclosure is verified before it is written: the server recomputes the commitment from the
     * words and the key, and its own MAC over the context it stored. A fabricated message fails
     * both, which is the only reason an excerpt from a conversation this server cannot read is
     * worth anything to moderation.
     */
    report(me: string, handle: string, category: string, disclosure?: {
        conversationId?: string;
        messageId?: string;
        text?: string;
        frankingKey?: string;
        group?: true;
    }): Promise<string>;
    reports(me: string): Promise<{ id: string; against: string; category: string; status: string; at: string }[]>;

    privacy(me: string): Promise<Privacy>;
    setPrivacy(me: string, wanted: { allowStrangerMessages: boolean; showOnline: boolean }): Promise<Privacy>;
}

/**
 * Every group route names its group by SLUG and its people by HANDLE, because that is what the
 * url carries and what the browser keys by. The uuids stay behind `services.ts`.
 *
 * Every write answers with the group as it now stands, so a caller never has to guess what the
 * server did with what it sent.
 */
export interface GroupPort
{
    mine(me: string): Promise<GroupSummary[]>;
    discover(me: string, limit: number): Promise<GroupSummary[]>;

    /** One group, as this viewer may see it. Null when there is no such slug. */
    view(me: string, slug: string): Promise<GroupSummary | null>;

    create(me: string, input: {
        name: string;
        blurb: string;
        crest: string;
        hue: number;
        game: string;
        privacy: GroupPrivacy;
        photo?: string;
        members?: string[];
        switches?: GroupSwitchesWire;
        approval?: boolean;
    }): Promise<GroupSummary>;
    edit(me: string, slug: string, input: { name: string; blurb: string; crest: string; game: string; privacy: GroupPrivacy; photo?: string }): Promise<GroupSummary>;

    /** What the members may do, and whether joining is a request. The owner's alone. */
    permissions(me: string, slug: string, input: { switches: GroupSwitchesWire; approval: boolean }): Promise<GroupSummary>;

    /** A role below the owner's, and an admin's rights. */
    role(me: string, slug: string, input: { id: string; role: 'admin' | 'moderator' | 'member'; rights?: string[] }): Promise<GroupSummary>;

    ban(me: string, slug: string, handle: string): Promise<GroupSummary>;
    unban(me: string, slug: string, handle: string): Promise<GroupSummary>;
    mute(me: string, slug: string, input: { id: string; hours?: number }): Promise<GroupSummary>;
    unmute(me: string, slug: string, handle: string): Promise<GroupSummary>;

    /** The members a page at a time, the staff first, narrowed by a name or a handle. */
    members(me: string, slug: string, asked: string | undefined, cursor: string | undefined): Promise<GroupMembers>;

    /** The group's log, for its staff; null for anybody else, answered as a page that is not there. */
    log(me: string, slug: string, cursor: string | undefined): Promise<GroupLog | null>;

    /** Who is kept out, for whoever may lift a ban; null for anybody else. */
    banned(me: string, slug: string): Promise<{ people: { person: PersonSummary; at: string }[] } | null>;

    /** The reader's friends who could be added, for whoever may add somebody; null for anybody else. */
    addable(me: string, slug: string): Promise<{ people: PersonSummary[] } | null>;

    /** The group's links, for whoever may make them; null for anybody else. */
    links(me: string, slug: string): Promise<GroupLinks | null>;
    makeLink(me: string, slug: string, input: { hours?: number; uses?: number; approval: boolean }): Promise<GroupLinks>;
    revokeLink(me: string, slug: string, id: string): Promise<GroupLinks>;

    /** What a link opens onto; a link that no longer works is refused in one way whatever ended it. */
    byLink(me: string, token: string): Promise<GroupLinkFace>;
    joinByLink(me: string, token: string): Promise<GroupLinkFace>;

    /** Takes back one's own request through the link it was asked by, which is how a private group's asker reaches it. */
    withdrawByLink(me: string, token: string): Promise<GroupLinkFace>;

    /** Who waits to be let in, for whoever may answer; null for anybody else. */
    requests(me: string, slug: string): Promise<GroupRequests | null>;
    answer(me: string, slug: string, input: { id: string; approve: boolean }): Promise<GroupSummary>;
    withdraw(me: string, slug: string): Promise<GroupSummary>;

    /** The reports about lines in its room the reader may work, newest first; null for anybody else. */
    reports(me: string, slug: string, query: { list?: 'open' | 'closed' | 'all'; cursor?: string }): Promise<GroupReports | null>;

    /** Closes one as nothing to do or dealt with; one already closed stays as it was. Null where the reader may not read it. */
    closeReport(me: string, slug: string, id: string, outcome: 'dismissed' | 'actioned'): Promise<GroupReport | null>;

    join(me: string, slug: string): Promise<GroupSummary>;

    /** Returns null when the group went with them: the last member out takes it. */
    leave(me: string, slug: string): Promise<null>;

    add(me: string, slug: string, handle: string): Promise<GroupSummary>;
    remove(me: string, slug: string, handle: string): Promise<GroupSummary>;
    transfer(me: string, slug: string, handle: string): Promise<GroupSummary>;
}

/**
 * Channels: broadcasts beside the sealed chats, readable by this server. People are named by handle
 * and a channel by its slug; a private channel a reader is not in answers as one that is not there.
 */
export interface ChannelPort
{
    mine(me: string): Promise<ChannelSummary[]>;
    discover(me: string, limit: number): Promise<ChannelSummary[]>;
    view(me: string, slug: string): Promise<ChannelSummary>;
    create(me: string, input: { name: string; bio: string; photo: string; privacy: 'public' | 'private' }): Promise<ChannelSummary>;
    edit(me: string, slug: string, input: { name: string; bio: string; photo: string; privacy: 'public' | 'private' }): Promise<ChannelSummary>;
    join(me: string, slug: string): Promise<ChannelSummary>;
    leave(me: string, slug: string): Promise<void>;
    invite(me: string, slug: string, handle: string): Promise<ChannelSummary>;
    remove(me: string, slug: string, handle: string): Promise<ChannelSummary>;
    setRole(me: string, slug: string, handle: string, role: 'admin' | 'member'): Promise<ChannelSummary>;
    transfer(me: string, slug: string, handle: string): Promise<ChannelSummary>;
    destroy(me: string, slug: string): Promise<void>;
    members(me: string, slug: string): Promise<{ handle: string; role: 'owner' | 'admin' | 'member' }[]>;
    posts(me: string, slug: string, cursor: string | undefined): Promise<{ posts: ChannelPost[]; hasMore: boolean; cursor?: string }>;
    markRead(me: string, slug: string): Promise<void>;
    post(me: string, slug: string, input: { kind: 'text' | 'file' | 'poll'; text: string; file?: unknown; poll?: unknown }): Promise<ChannelPost>;
    removePost(me: string, slug: string, postId: string): Promise<void>;
    vote(me: string, slug: string, postId: string, choices: number[]): Promise<ChannelPost>;
    closePoll(me: string, slug: string, postId: string): Promise<ChannelPost>;
}

/**
 * Tables: seat containers, and nothing about playing.
 *
 * Every route names people by handle and the table by its uuid - except `byCode`, which is how a
 * link somebody pasted into a chat resolves. Every write answers with the table as it now stands.
 */
export interface TournamentPort
{
    list(me: string, query: Infer<typeof tournamentsQuery>): Promise<Infer<typeof tournamentList>>;
    detail(me: string, code: string): Promise<TournamentDetail | null>;
    create(me: string, input: Infer<typeof tournamentCreateInput>): Promise<TournamentDetail | null>;
    join(me: string, code: string): Promise<TournamentDetail | null>;
    leave(me: string, code: string): Promise<TournamentDetail | null>;
    cancel(me: string, code: string): Promise<TournamentDetail | null>;

    /** The creator, before the start only: frees the place and keeps that person out. */
    kick(me: string, code: string, handle: string): Promise<TournamentDetail | null>;

    /** The creator starts it before its time, once enough players have a place. */
    startNow(me: string, code: string): Promise<TournamentDetail | null>;
}

export interface TablePort
{
    quick(me: string, input: QuickAsk & { game: string; voice: VoiceScope; stake?: string; stakeCurrency?: StakeCurrency; signature?: string }): Promise<TableSummary>;

    quickStake(me: string, game: string, stake: string): Promise<StakeTerms>;

    /** The tables this account is sitting at. */
    mine(me: string): Promise<TableSummary[]>;

    view(me: string, tableId: string): Promise<TableSummary | null>;
    byCode(me: string, code: string): Promise<TableSummary | null>;

    /**
     * Opens a table.
     *
     * `privacy` and `roomId` are one decision and the service resolves it: a room makes the table
     * that room's, whatever privacy came with the request, and a `room` privacy with no room is
     * demoted to `invite` rather than written as a row `tables_room_is_private` refuses.
     */
    create(me: string, input: {
        game: string;
        seats: number;
        mode: 'live' | 'turns';
        privacy: TablePrivacy;
        target: number;
        cube: boolean;
        blinds: string;
        clock?: string;
        chat: boolean;
        voice: VoiceScope;
        teams: boolean;
        invitees: string[];
        roomId?: string;
        stake?: string;
        stakeCurrency?: StakeCurrency;
    }): Promise<TableSummary>;

    /**
     * Sits down, or says there was no chair.
     *
     * `seat` absent means the table filled up first - an answer, not an error, because two people
     * reaching for the last chair is ordinary rather than exceptional.
     */
    claim(me: string, tableId: string): Promise<{ table: TableSummary; seat: number | null }>;

    leave(me: string, tableId: string, forfeit: boolean): Promise<void>;
    setReady(me: string, tableId: string, ready: boolean, signature?: string): Promise<TableSummary>;

    stake(me: string, tableId: string): Promise<StakeTerms>;
    invite(me: string, tableId: string, handle: string): Promise<TableSummary>;
    remove(me: string, tableId: string, handle: string): Promise<TableSummary>;
    close(me: string, tableId: string): Promise<void>;
    setVoice(me: string, tableId: string, voice: VoiceScope): Promise<TableSummary>;
}

export interface PartyPort
{
    state(me: string): Promise<PartyState>;
    invite(me: string, handle: string, game: string): Promise<PartyState>;
    accept(me: string, partyId: string): Promise<PartyState>;
    decline(me: string, partyId: string): Promise<void>;
    leave(me: string, partyId: string): Promise<void>;
}

/** Calls between people and a group's voice chat (MS-D28 to MS-D39): each answers the call as the reader now stands in it. */
export interface CallPort
{
    state(me: string): Promise<CallsState>;
    view(me: string, callId: string): Promise<CallView>;

    /** A friend rung in a direct conversation, or a group's voice chat begun or joined in its room. */
    ring(me: string, room: string): Promise<CallView>;
    join(me: string, callId: string): Promise<CallView>;
    accept(me: string, callId: string): Promise<CallView>;
    decline(me: string, callId: string): Promise<CallView>;
    hangUp(me: string, callId: string): Promise<CallView>;

    /** A group's voice chat ended for everybody in it. */
    end(me: string, callId: string): Promise<CallView>;

    /** The reader's hand up or down in a group's voice chat. */
    hand(me: string, callId: string, up: boolean): Promise<CallView>;

    /** Somebody in a group's voice chat held, or let speak, by its group's staff. */
    hold(me: string, callId: string, handle: string, held: boolean): Promise<CallView>;

    /** Everybody ranked below the reader in a group's voice chat held at once. */
    holdAll(me: string, callId: string): Promise<CallView>;

    /** Somebody taken out of a group's voice chat for good. */
    remove(me: string, callId: string, handle: string): Promise<CallView>;

    /** The voice chat running in a group's room, as its members see it from the head. */
    room(me: string, room: string): Promise<VoiceChatState>;

    /** The reader's calls that have ended, newest first, a page at a time (MS-D39). */
    history(me: string, cursor: string | null): Promise<CallHistory>;
}

/**
 * Notifications, and the browsers that asked to be woken about them.
 *
 * Nothing here composes a sentence. A notification is a kind, an actor, a count and a reference;
 * the client says it in the reader's language at the moment it is read.
 */
export interface NotifyPort
{
    page(me: string, cursor: string | undefined, notice?: string): Promise<NotificationPage>;
    markRead(me: string, id: string): Promise<void>;
    markAllRead(me: string): Promise<void>;
    dismiss(me: string, id: string): Promise<void>;

    /** The public key a browser subscribes with, or nothing while the server cannot reach its own. */
    pushKey(): Promise<string | undefined>;

    subscribe(me: string, input: { endpoint: string; p256dh: string; auth: string; userAgent: string }): Promise<void>;
    unsubscribe(me: string, endpoint: string): Promise<void>;
}

/**
 * Devices, which hold keys.
 *
 * Nothing here reaches a private key, because there is nowhere on this server one could be put.
 * A device publishes two public keys and an id that is their hash; everything else is bookkeeping
 * about who vouched for it and whether it is still allowed to be a device.
 *
 * Every route is mine-only. A device belonging to somebody else is not refused differently from
 * one that does not exist - the WHERE clause is the authorisation, not a check in front of it.
 */
export interface DevicePort
{
    list(me: string, sessionId: string): Promise<DeviceList>;

    /** The bytes a wallet signs to authorise one device. */
    challenge(me: string, deviceId: string): Promise<DeviceChallenge>;

    enrol(me: string, sessionId: string, input: {
        id: string;
        exchangeKey: string;
        signingKey: string;
        label: string;
        nonce?: string | undefined;
        signature?: string | undefined;
        userAgent: string;
    }): Promise<Device>;

    /* ------------------------------------------------------------ recovery */

    /** Whether this account has a phrase, and the public half of what it needs to use one. */
    recovery(me: string): Promise<RecoveryState>;

    /**
     * Writes or replaces the vault.
     *
     * Needs a live device of this account on the session, so a stolen cookie alone cannot write
     * or clear it.
     */
    setRecovery(me: string, sessionId: string, input: {
        salt: string;
        publicKey: string;
        wrapped: string;
        checkValue: string;
    }): Promise<RecoveryState>;

    /** Throws the vault AND the archive away. A phrase that restores nothing is worse than none. */
    clearRecovery(me: string, sessionId: string): Promise<void>;

    /** Adds one epoch key to the archive. */
    archive(me: string, input: { conversationId: string; epoch: number; wrapped: string }): Promise<void>;

    /** Everything archived, for a browser that has just proved the phrase. */
    archived(me: string): Promise<ArchiveList>;

    /** A one-shot challenge for one of this account's live devices. */
    recoveryChallenge(me: string, deviceId: string): Promise<{ nonce: string; salt: string; expiresAt: string }>;

    /** The sealed archive key, for a browser that proves it holds the phrase. */
    restore(me: string, input: { deviceId: string; nonce: string; signature: string }): Promise<{ wrapped: string }>;

    rename(me: string, deviceId: string, label: string): Promise<Device>;

    /** Signs the device out, burns its id for good, and closes whatever it had open. */
    revoke(me: string, deviceId: string): Promise<Device>;
}

/** A sealed message as a send states it: an envelope this server reads, and a body it cannot. */
export interface SealedSend
{
    id: string;
    kind: 'text' | 'voice' | 'file' | 'reaction' | 'edit';
    target?: string;
    voice?: string;
    file?: string;
    fileAs?: 'photo' | 'video' | 'file';
    epoch: number;
    seq: number;
    iv: string;
    body: string;
    senderDeviceId: string;
    signature: string;
    clientAt: string;
    commitment: string;
    expiresAt: number;
}

export interface ChatPort
{
    list(me: string, cursor?: string): Promise<{ conversations: ConversationSummary[]; cursor?: string }>;

    /**
     * The member devices of one conversation, as a peer may see them.
     *
     * Here rather than on `DevicePort` because the authorisation is the conversation: being in it
     * is what entitles you to the keys of the people in it, and the membership check that answers
     * every other chat route is the same one that answers this.
     */
    devices(me: string, conversationId: string): Promise<ConversationDevices>;

    /**
     * Every device that could have signed in this conversation, revoked ones included.
     *
     * A separate read from `devices` because it answers a separate question. That one is "who may
     * I wrap a key to", which must exclude a device somebody signed out; this one is "who could
     * have signed what I am reading", which must not - a device revoked in April still signed what
     * it signed in March, and hiding it would make that history permanently unverifiable.
     */
    signers(me: string, conversationId: string): Promise<ConversationSigners>;

    /**
     * Where the key schedule has got to, from a device this account owns.
     *
     * A caller may name a device explicitly; otherwise the session's bound device is used when
     * present. Sessions created by wallet sign-in can be unbound while the browser still holds
     * previously enrolled keys.
     */
    epoch(
        me: string,
        sessionId: string,
        conversationId: string,
        epoch: string | undefined,
        device: string | undefined
    ): Promise<EpochState>;

    /**
     * Claims the next epoch, or reports that somebody else claimed it first.
     *
     * The signing device is authenticated by its signature and ownership, not by a session binding:
     * sessions created by wallet sign-in are intentionally not bound to an existing device.
     */
    mint(me: string, conversationId: string, input: {
        epoch: number;
        mintedBy: string;
        recipients: string[];
        signature: string;
        confirmation: string;
        keys: { deviceId: string; ephemeralKey: string; wrapped: string }[];
    }): Promise<{ minted: boolean; epoch: number }>;

    messages(me: string, conversationId: string, cursor: string | undefined, limit?: string): Promise<MessagePage>;

    /**
     * Stores a sealed message: an envelope this server can read and a body it cannot.
     *
     * The session's device is what the envelope must name. A message claiming to come from another
     * of the account's devices is refused rather than stored - a device signs its own words, and
     * accepting one device's claim about another's is the shape of every re-attribution this
     * format binds the AAD to prevent.
     */
    send(me: string, sessionId: string, conversationId: string, input: SealedSend): Promise<ChatMessage>;

    /** Two to ten photos and videos sent together as one album, each its own sealed message (MS-D46). */
    sendAlbum(me: string, sessionId: string, conversationId: string, input: { album: string; messages: SealedSend[] }): Promise<{ messages: ChatMessage[] }>;

    remove(me: string, conversationId: string, messageId: string): Promise<void>;

    /** Takes away every photo and video of an album at once, as its sender or the group's staff may. */
    removeAlbum(me: string, conversationId: string, album: string): Promise<void>;

    /** A conversation's photos and videos, its files or its voice messages, a page at a time (MS-D25). */
    media(me: string, conversationId: string, kind: 'media' | 'files' | 'voice', cursor: string | undefined): Promise<MediaPage>;

    /** Pins a line for everybody in the room, or takes its pin away; a group says who may. */
    pinLine(me: string, conversationId: string, messageId: string): Promise<void>;
    unpinLine(me: string, conversationId: string, messageId: string): Promise<void>;

    /** Keeps a voice file as its sender's browser sealed it. `fresh` is false for a retry of one already kept. */
    storeVoice(me: string, id: string, bytes: Uint8Array): Promise<{ id: string; size: number; fresh: boolean }>;

    /** A voice file's ciphertext, or null for anybody who may not hear it and for a file that is not there. */
    voiceFile(me: string, id: string): Promise<Uint8Array | null>;

    /** Keeps a photo, a video or a file as its sender's browser sealed it. `fresh` is false for a retry. */
    storeFile(me: string, id: string, bytes: Uint8Array): Promise<{ id: string; size: number; fresh: boolean }>;

    /** A file's ciphertext, or null for anybody who may not fetch it and for a file that is not there. */
    file(me: string, id: string): Promise<Uint8Array | null>;

    /** The reader has started a voice message: its dot goes, and its sender's when nobody had played it. */
    played(me: string, conversationId: string, messageId: string): Promise<void>;

    /**
     * How long a message in this room lasts, in seconds. Null turns it off.
     *
     * A property of the ROOM, settable by anybody in it, applying to what is said NEXT. It cannot
     * reach back: every message already sent carries its own expiry, signed.
     */
    setExpiry(me: string, conversationId: string, seconds: number | null): Promise<number | null>;
    markRead(me: string, conversationId: string): Promise<void>;
    setPinned(me: string, conversationId: string, pinned: boolean): Promise<void>;

    /** The direct conversation with a handle, created if this is the first word between them. */
    openDirect(me: string, handle: string): Promise<string>;
}

/**
 * A game in progress.
 *
 * The verbs a player has never name a destination: a move names a
 * token, the server computes where it lands from the die it drew itself, and there is no field
 * anywhere on the way in that carries a dice value. Everything else here is a read.
 *
 * `view` and `since` answer null for somebody who is not playing this game, which the route turns
 * into the same 404 a game that never existed gets - a match belonging to other people is not
 * refused differently from one that is not there.
 */
export type Applied = 'now' | 'already' | 'stale';

export type MatchEventLog = Infer<typeof matchEvent>;

export interface MatchPort
{
    view(me: string, matchId: string): Promise<MatchView | null>;

    /** Everything after `rev`, for a client that missed a doorbell. */
    since(me: string, matchId: string, rev: number): Promise<{ match: MatchView; events: MatchEventLog[] } | null>;

    /** Deals the board. Refuses a table with an empty chair or anybody not ready. */
    start(me: string, tableId: string): Promise<MatchView>;

    /**
     * One route for every game's verbs, because the authorisation, the idempotency key and the
     * revision check are identical whatever is being asked for.
     *
     * `/roll` and `/move` were ludo's, and three more games would have been nine more routes over
     * one body of shared work. The play is a per-game shape declared in `schemas.ts`, and the
     * engine is what reads it - a play addressed to a game this server does not run, or one that
     * does not add up, is refused the same way, because both mean the same to whoever sent it.
     */
    play(me: string, matchId: string, input: { key: string; rev?: number; play: MatchPlay }): Promise<{ match: MatchView; applied: Applied; events: MatchEventLog[] }>;

    /** Gives up. A decision, so a real loss. */
    resign(me: string, matchId: string, input: { key: string }): Promise<{ match: MatchView; applied: Applied; events: MatchEventLog[] }>;

    /**
     * This reader's finished games, newest first, by keyset.
     *
     * Deliberately only their OWN. A profile shows somebody's record - what they have played and
     * won in aggregate - because that is what a profile has always shown; a list of every game
     * somebody sat at, with who else was there and when, is a description of their week. The
     * social graph is already the thing E2EE cannot hide, and this would be a second copy of it
     * anybody could read.
     */
    history(me: string, cursor: string | null): Promise<MatchHistory>;

    /** A person's record and their standing against every achievement. */
    record(handle: string): Promise<PersonRecord | null>;
    ladder(handle: string, game: string | null, family: string): Promise<AchievementLadder | null>;

    /** The best ratings at one game, among people who have played enough games to have one. */
    /** `after` is the last rank already shown, so a page continues the numbering rather than restarting. */
    leaderboard(game: string, window: LeaderboardWindow, after?: number): Promise<Leaderboard>;

    watch(me: string, matchId: string, rev: number | null): Promise<MatchWatch | null>;

    proof(me: string, matchId: string): Promise<MatchProof | null>;

    /** Public tables with a game running on them, for somebody looking for one to watch. */
    watchable(me: string, game: string | null): Promise<WatchableTables>;
}

export interface ChainPort
{
    readonly configured: boolean;
    readonly registry: string;
    readonly chainId: string;

    profile(userId: string, lang: string): Promise<ChainProfile | null>;

    person(handle: string, lang: string): Promise<ChainFace | null | undefined>;

    record(userId: string): Promise<string>;

    publish(userId: string): Promise<ChainCall[]>;

    /** Whether the server pays the gas of the profile's next write, and the request to sign when it does. */
    sponsor(userId: string): Promise<ProfileSponsorAsk>;

    /** That request, signed, sent with the server's key: the hash of the transaction. */
    sponsored(userId: string, input: { gas: string; deadline: number; signature: string }): Promise<{ hash: string }>;

    nfts(userId: string, offset: number, limit: number): Promise<NftPage>;

    nftImage(userId: string, contract: string, tokenId: string): Promise<{ type: string; bytes: Uint8Array } | null>;
}

export interface VaultPort
{
    state(me: string): Promise<VaultState>;

    accept(me: string): Promise<VaultState>;

    rest(me: string, days: BreakDays): Promise<VaultState>;

    deposit(me: string, amount: string): Promise<WalletCall>;

    withdraw(me: string, amount: string): Promise<WalletCall>;

    games(me: string, cursor: string | null): Promise<VaultGames>;

    reclaim(me: string, escrowId: string): Promise<WalletCall>;
}

/** A person's invite code, what came of it, and the page a link with it opens. */
export interface InvitePort
{
    /** The reader's live code with the link that carries it, made the first time it is asked for, and what came of their links. */
    summary(me: string): Promise<InviteSummary>;

    /** A new code in place of the reader's live one, at most once a day (`invite-code-soon`): links already shared stop bringing anybody in. */
    renew(me: string): Promise<InviteSummary>;

    /** The people the reader invited, newest first, twenty a page; a suspended account left out. */
    people(me: string, cursor: string | null): Promise<InvitedPeople>;

    /** The top inviters, in the campaign running now or all time with none, and the reader's own place when they are on it. */
    board(me: string): Promise<InviteBoard>;

    /** Whether the reader is shown among the top inviters. */
    listed(me: string): Promise<InviteListed>;

    /** Shows the reader among the top inviters, or takes them off. */
    list(me: string, on: boolean): Promise<InviteListed>;

    /** What the reader's invites have earned them at tables played for NURA, read from the vault: `chain-unreachable` when it cannot be. */
    earnings(me: string): Promise<InviteEarnings>;

    /** Who a link invites to, as their public profile shows them; a link that no longer works is `invite-missing`. */
    card(code: string): Promise<InviteCard>;

    /** A device that opened a link, counted once a day and never for the code's own owner. */
    visit(code: string, visitor: string, viewer: string | null): Promise<void>;
}

export interface ShopPort
{
    /** Everything the reader owns and what they chose for each slot. */
    collection(me: string): Promise<ShopCollectionView>;

    /** Chooses an owned look for a slot, or Classic with no look; answers the collection as it now stands. */
    choose(me: string, slot: ShopSlot, item: string | null): Promise<ShopCollectionView>;

    /** Whether the shop is open here, what is on sale at what price, the featured collection and whether the reader may buy. */
    state(me: string): Promise<ShopState>;

    /** The NURA in the reader's wallet. */
    balance(me: string): Promise<Infer<typeof shopBalance>>;

    /**
     * An order for a look or a bundle, for the reader or a friend by handle, and the purchase their
     * wallet sends to pay it: the order they already hold for it while it has time left, or a new one.
     */
    order(me: string, item: string, recipient: string | undefined): Promise<ShopPaying>;

    /** What Buy does: the free buyer's own look given at once, anybody else's purchase an order to pay. */
    purchase(me: string, item: string, recipient: string | undefined): Promise<ShopPurchase>;

    /** The reader's orders, newest first, fifty a page. */
    orders(me: string, cursor: string | null): Promise<Infer<typeof shopOrders>>;

    /** One of the reader's orders; anything else is `shop-order`. */
    one(me: string, id: string): Promise<ShopOrderView>;

    /** The transaction the reader's wallet sent for an order. */
    sent(me: string, id: string, hash: string): Promise<ShopOrderView>;

    /** What the shop owes the reader for the people they brought in. */
    earnings(me: string): Promise<Infer<typeof shopEarnings>>;

    /** The claim of those earnings, for the reader's wallet to send. */
    claim(me: string): Promise<WalletCall>;
}

/** Somebody watching a game giving NURA to a player of it. */
export interface DonatePort
{
    /** Whether donations are open here, whether the reader takes them, whether they may give, and the amounts. */
    state(me: string): Promise<DonationsState>;

    /** Whether the reader takes donations from now on. */
    accept(me: string, on: boolean): Promise<{ accepting: boolean }>;

    /** The players of a game the reader watches, and whether the reader may give to each; a game they cannot watch has none. */
    players(me: string, matchId: string): Promise<DonationPlayers>;

    /** A gift for a player of that game, and the call the reader's wallet sends to make it. */
    prepare(me: string, input: { match: string; to: string; amount: string }): Promise<DonationPaying>;

    /** One of the reader's gifts; anything else is `donate-missing`. */
    one(me: string, id: string): Promise<DonationView>;

    /** The transaction the reader's wallet sent for a gift. */
    sent(me: string, id: string, hash: string): Promise<DonationView>;

    /** What the reader gave, or was given, newest first, fifty a page. */
    history(me: string, side: 'given' | 'received', cursor: string | null): Promise<Donations>;
}

/** People watching a game backing one of its outcomes with NURA, in a pool the winners share. */
export interface MarketPort
{
    /** Whether markets are open here, whether the reader may take a position, and the limits. */
    state(me: string): Promise<MarketsState>;

    /** That the reader read what a market is; answers the state as it now is. */
    disclose(me: string): Promise<MarketsState>;

    /** The market on a game the reader may watch: its outcomes, the stakes held on each, and the reader's own. */
    view(me: string, matchId: string): Promise<MarketLook>;

    /** A position on one outcome, and the call the reader's wallet sends to place it. */
    place(me: string, marketId: string, input: { outcome: number; amount: string }): Promise<MarketPaying>;

    /** One of the reader's positions; anything else is `market-missing`. */
    one(me: string, id: string): Promise<MarketPositionView>;

    /** The transaction the reader's wallet sent for a position. */
    sent(me: string, id: string, hash: string): Promise<MarketPositionView>;

    /** The reader's positions, newest first, fifty a page. */
    positions(me: string, cursor: string | null): Promise<MarketPositions>;

    /** The claim of the positions named that the contract would pay now, for the reader's wallet to send. */
    claim(me: string, ids: readonly string[]): Promise<WalletCall>;

    /** The claim the reader's wallet sent; what it paid is read off its receipt. */
    claimSent(me: string, hash: string, ids: readonly string[]): Promise<MarketPositions>;
}

export interface AdminPort
{
    vault(me: string): Promise<AdminVault | null>;

    fee(me: string, feeBps: number): Promise<WalletCall | null>;

    /** The part of each seat's fee its inviter is paid, as a call for the owner's wallet to send. */
    share(me: string, shareBps: number): Promise<WalletCall | null>;

    gameFee(me: string, game: string, feeBps: number): Promise<WalletCall | null>;

    referee(me: string, address: string): Promise<WalletCall | null>;

    ceiling(me: string, amount: string): Promise<WalletCall | null>;

    fees(me: string, amount: string): Promise<WalletCall | null>;

    pause(me: string, paused: boolean): Promise<WalletCall | null>;

    staff(me: string): Promise<StaffList | null>;

    setStaff(me: string, input: Infer<typeof staffInput>): Promise<StaffList | null>;

    log(me: string, query: Infer<typeof staffLogQuery>): Promise<StaffLog | null>;

    people(me: string, query: Infer<typeof adminPeopleQuery>): Promise<AdminPeople | null>;

    person(me: string, handle: string): Promise<AdminPerson | null>;

    history(me: string, handle: string, cursor: string | null): Promise<StaffLog | null>;

    note(me: string, handle: string, input: Infer<typeof adminNoteInput>): Promise<AdminPerson | null>;

    suspend(me: string, handle: string, input: Infer<typeof adminSuspendInput>): Promise<AdminPerson | null>;

    lift(me: string, handle: string, input: Infer<typeof adminLiftInput>): Promise<AdminPerson | null>;

    clear(me: string, handle: string, input: Infer<typeof adminClearInput>): Promise<AdminPerson | null>;

    signOut(me: string, handle: string, input: Infer<typeof adminSignOutInput>): Promise<AdminPerson | null>;

    minor(me: string, handle: string, input: Infer<typeof adminMinorInput>): Promise<AdminPerson | null>;

    deleteAccount(me: string, handle: string, input: Infer<typeof adminDeleteInput>): Promise<AdminDeleted | null>;

    reports(me: string, query: Infer<typeof adminReportsQuery>): Promise<AdminReports | null>;

    reportsWaiting(me: string): Promise<{ count: number } | null>;

    report(me: string, id: string): Promise<AdminReport | null>;

    /** The file of the voice message a report disclosed, for whoever's role opens the reports. */
    reportVoice(me: string, id: string): Promise<Uint8Array | null>;

    /** The photo, video or file a report disclosed, for whoever's role opens the reports. */
    reportFile(me: string, id: string): Promise<Uint8Array | null>;

    review(me: string, id: string, input: Infer<typeof adminReviewInput>): Promise<AdminReport | null>;

    play(me: string): Promise<AdminPlay | null>;

    switchGame(me: string, game: string, input: Infer<typeof adminGameInput>): Promise<AdminPlay | null>;

    liveMatches(me: string, query: Infer<typeof adminMatchesQuery>): Promise<AdminMatches | null>;

    waitingTables(me: string, query: Infer<typeof adminTablesQuery>): Promise<AdminTables | null>;

    voidMatch(me: string, id: string, input: Infer<typeof adminVoidInput>): Promise<AdminPlay | null>;

    tournaments(me: string, query: Infer<typeof adminTournamentsQuery>): Promise<AdminTournaments | null>;

    tournament(me: string, code: string): Promise<AdminTournament | null>;

    cancelTournament(me: string, code: string, input: Infer<typeof adminCloseInput>): Promise<AdminTournament | null>;

    startTournament(me: string, code: string, input: Infer<typeof adminCloseInput>): Promise<AdminTournament | null>;

    moveTournament(me: string, code: string, input: Infer<typeof adminTournamentTime>): Promise<AdminTournament | null>;

    featureTournament(me: string, code: string, input: Infer<typeof adminTournamentSwitch>): Promise<AdminTournament | null>;

    hideTournament(me: string, code: string, input: Infer<typeof adminTournamentSwitch>): Promise<AdminTournament | null>;

    removeFromTournament(me: string, code: string, input: Infer<typeof adminTournamentRemove>): Promise<AdminTournament | null>;

    closeTable(me: string, id: string, input: Infer<typeof adminCloseInput>): Promise<AdminPlay | null>;

    overview(me: string): Promise<AdminOverview | null>;

    /** What NuraChain and the database disagree about, newest first, fifty a page, for a role that opens Money. */
    checks(me: string, query: Infer<typeof adminChecksQuery>): Promise<AdminChecks | null>;

    /** A disagreement closed by somebody whose role opens Money, with their reason. */
    closeCheck(me: string, id: string, input: Infer<typeof adminCheckClose>): Promise<AdminCheckClosed | null>;

    live(me: string, query: Infer<typeof adminLiveQuery>): Promise<AdminLive | null>;

    notice(me: string): Promise<AdminNotice | null>;

    stakeRate(me: string): Promise<AdminRate | null>;

    setStakeRate(me: string, input: Infer<typeof adminRateInput>): Promise<AdminRate | null>;

    /** The owner's Gram rake total and newest entries; null to anybody who is not the owner. */
    gramRake(me: string): Promise<AdminGramRake | null>;

    /** Free Gram given to a player by an admin; null to anybody without the money ability. */
    gramGrant(me: string, input: AdminGramGrantInput): Promise<AdminGramGrant | null>;

    putNotice(me: string, input: Infer<typeof adminNoticeInput>): Promise<AdminNotice | null>;

    endNotice(me: string, input: Infer<typeof adminNoticeEnd>): Promise<AdminNotice | null>;

    seasons(me: string): Promise<AdminSeasons | null>;

    /** Starts the next 45-day season and pulls every rating halfway home; refused while one runs. */
    startSeason(me: string, input: Infer<typeof adminSeasonStart>): Promise<AdminSeasons | null>;

    shop(me: string): Promise<AdminShop | null>;

    shopItem(me: string, id: string, input: Infer<typeof adminShopItemInput>): Promise<AdminShop | null>;

    shopFeature(me: string, input: Infer<typeof adminShopFeatureInput>): Promise<AdminShop | null>;

    /** Every price in the shop moved by one percentage; null to anybody who may not run the shop. */
    shopReprice(me: string, input: Infer<typeof adminShopRepriceInput>): Promise<AdminShop | null>;

    shopOrders(me: string, query: Infer<typeof adminShopOrdersQuery>): Promise<AdminShopOrders | null>;

    /** A look given to somebody the reader outranks, by a role that opens the shop, answered with the person as they now read. */
    giveLook(me: string, handle: string, input: Infer<typeof adminGiveInput>): Promise<AdminPerson | null>;

    /** A look the staff gave taken back, by the same rule. */
    takeLook(me: string, handle: string, item: string, input: Infer<typeof adminTakeInput>): Promise<AdminPerson | null>;

    /** The shop's books and roles as the reader's wallet holds them, for a role that opens Money. */
    shopMoney(me: string): Promise<AdminShopMoney | null>;

    /** Revenue to the owner's own wallet, composed for it and asked of the shop first: the owner's alone, as each call below is. */
    shopWithdraw(me: string, amount: string): Promise<WalletCall | null>;

    shopShare(me: string, bps: number): Promise<WalletCall | null>;

    shopSeller(me: string, address: string): Promise<WalletCall | null>;

    /** Who operates the markets, for the money page; null to anybody who may not see money. */
    marketsMoney(me: string): Promise<AdminMarkets | null>;

    /** The owner's `setOperator`, composed for their wallet; null to anybody who may not move money. */
    marketsOperator(me: string, address: string): Promise<WalletCall | null>;

    /** Who may mint the NFTs, and the changes asked of it, for the money page; null to anybody who may not see money. */
    minters(me: string): Promise<AdminMinters | null>;

    /** The owner's grant of the minter's role on a contract, composed for their wallet; null to anybody who may not move money and for a contract that is not one of the worker's. */
    minterGrant(me: string, contract: string, input: Infer<typeof adminMinterInput>): Promise<AdminMinterAsked | null>;

    minterRevoke(me: string, contract: string, input: Infer<typeof adminMinterInput>): Promise<AdminMinterAsked | null>;

    /** The transaction the owner's wallet sent for a change it was asked for; null for a change that is not there or not theirs. */
    minterSent(me: string, change: string, input: Infer<typeof adminMinterSentInput>): Promise<AdminMinters | null>;

    shopPause(me: string, paused: boolean): Promise<WalletCall | null>;

    /** A paid order's price asked back of NuraChain for its payer, written to the log as the request it is. */
    shopRefund(me: string, order: string, input: Infer<typeof adminShopRefundInput>): Promise<WalletCall | null>;

    /** Inviting friends at a glance, for a role that opens Invites, as every call below is. */
    invites(me: string): Promise<AdminInvites | null>;

    campaigns(me: string, query: Infer<typeof adminCampaignsQuery>): Promise<AdminInviteCampaigns | null>;

    writeCampaign(me: string, input: Infer<typeof adminCampaignInput>): Promise<AdminInviteCampaign | null>;

    changeCampaign(me: string, id: string, input: Infer<typeof adminCampaignInput>): Promise<AdminInviteCampaign | null>;

    moveCampaign(me: string, id: string, input: Infer<typeof adminCampaignMove>): Promise<AdminInviteCampaign | null>;

    rewards(me: string, query: Infer<typeof adminRewardsQuery>): Promise<AdminInviteRewards | null>;

    /** A reward given, refused or taken back, held to the rank rule against the person it is for. */
    decideReward(me: string, id: string, input: Infer<typeof adminRewardDecision>): Promise<AdminInviteReward | null>;
}

/** Every port the API declaration may reach. One member per domain. */
export interface RewardPort
{
    state(me: string): Promise<RewardState>;
    checkIn(me: string): Promise<RewardState>;
    claimQuest(me: string, period: 'daily' | 'weekly', id: string): Promise<RewardQuestClaim>;
    claimAll(me: string): Promise<RewardClaimAll>;
    withdraw(me: string): Promise<RewardWithdraw>;
    history(me: string, cursor?: string | null): Promise<RewardHistoryPage>;
    activity(me: string): Promise<RewardActivity>;
}

export interface GramPort
{
    /** The linked TON wallet and the posted Gram balance. A guest session may read it: a
     *  Telegram account is a guest session, and it is exactly who links a Gram wallet. */
    state(me: string): Promise<GramState>;
    challenge(me: string): Promise<GramChallenge>;
    link(me: string, input: GramLinkInput): Promise<GramState>;

    /** Where this account sends a deposit, and the memo that credits it. Unavailable
     *  while no house wallet is configured. */
    depositInfo(me: string): Promise<GramDepositInfo>;

    /** Scan the house wallet now and answer with the refreshed state. */
    checkDeposits(me: string): Promise<GramState>;

    /** Where a withdrawal would go, its minimum and fee, and whether withdrawals are open. */
    withdrawInfo(me: string): Promise<GramWithdrawInfo>;

    /** Debit the balance and send to the linked wallet; the request id makes a retry safe. */
    withdraw(me: string, input: GramWithdrawInput): Promise<GramWithdrawal>;

    /** Newest ledger movements and withdrawals, for the wallet page. */
    history(me: string): Promise<GramHistory>;

    /** One line for the server log saying where a connect or deposit stopped. */
    noteClientDiagnostic(diagnostic: GramClientDiagnostic): void;
}

export interface CasinoPort
{
    /** Balances, bet limits and the next round's seed hash. A guest (Telegram) session may read it, like Gram. */
    state(me: string): Promise<CasinoState>;

    /** Sets the player's client seed for coming rounds; the server seed hash does not move. */
    setClientSeed(me: string, input: CasinoClientSeedInput): Promise<CasinoClientSeed>;

    slots(me: string, input: CasinoSlotsInput): Promise<CasinoSlots>;

    roulette(me: string, input: CasinoRouletteInput): Promise<CasinoRoulette>;

    blackjack(me: string, input: CasinoBlackjackInput): Promise<CasinoBlackjack>;

    blackjackAction(me: string, roundId: string, input: CasinoBlackjackActionInput): Promise<CasinoBlackjack>;

    crash(me: string, input: CasinoCrashInput): Promise<CasinoCrashStart>;

    crashState(me: string, roundId: string): Promise<CasinoCrash>;

    crashCashout(me: string, roundId: string, input: CasinoCrashCashoutInput): Promise<CasinoCrash>;

    /** The newest thirty rounds, newest first; reading settles whatever the clock finished. */
    history(me: string): Promise<CasinoHistory>;
}

export interface Ports
{
    meta: MetaPort;
    catalogue: CataloguePort;
    identity: IdentityPort;
    social: SocialPort;
    group: GroupPort;
    channels: ChannelPort;
    table: TablePort;
    tournament: TournamentPort;
    party: PartyPort;
    calls: CallPort;
    match: MatchPort;
    notify: NotifyPort;
    device: DevicePort;
    chat: ChatPort;
    chain: ChainPort;
    vault: VaultPort;
    gram: GramPort;
    casino: CasinoPort;
    invites: InvitePort;
    reward: RewardPort;
    shop: ShopPort;
    donate: DonatePort;
    markets: MarketPort;
    admin: AdminPort;
}
