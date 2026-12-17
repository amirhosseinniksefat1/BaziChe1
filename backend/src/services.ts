import { randomUUID } from 'node:crypto';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@azerothjs/http';
import type { DataSource } from 'typeorm';
import { getAddress, type Hex } from 'viem';

import { createCatalogueService } from './domains/catalogue/service.ts';
import { createChatService, type ConversationRow, type MessageRow } from './domains/chat/service.ts';
import { createFranking, discloses } from './domains/chat/franking.ts';
import { affectedBy } from './lib/rows.ts';
import { createEpochService } from './domains/chat/epochs.ts';
import { threadSize } from './domains/chat/pages.ts';
import { isDeviceId } from './domains/device/id.ts';
import { createPeerDevices, type PeerDeviceRow } from './domains/device/peers.ts';
import { namesDevice } from './domains/device/resource.ts';
import { createRecoveryService } from './domains/device/recovery-service.ts';
import { createDeviceService, type DeviceRow } from './domains/device/service.ts';
import { createChannelService } from './domains/channel/service.ts';
import { createNftService, type NftSweep } from './domains/nft/service.ts';
import { createGroupService, refused as refusedInGroup, switchesOf, type GroupRow, type LinkRow, type ReportCopyRow } from './domains/group/service.ts';
import { saidOf } from './domains/group/reports.ts';
import { LINK_HOURS, LINK_USES, MUTE_HOURS, mayIn } from './domains/group/roles.ts';
import { createNotifyService, type NotificationRow } from './domains/notify/service.ts';
import { isNotice, NOTICE_OF, type Notice } from './domains/notify/notices.ts';
import { sendPush, type VapidKeys } from './domains/notify/push.ts';
import { pushKeys } from './domains/notify/push-keys.ts';
import { createAchieveService } from './domains/achieve/service.ts';
import { endingOf } from './domains/match/declare.ts';
import { ENGINES, createMatchService, voidedOf, type MatchLoad } from './domains/match/service.ts';
import { WATCH_TAIL } from './domains/match/turns.ts';
import { callRefusal, createCallService, type CallChange, type CallRow } from './domains/call/service.ts';
import { RING_SECONDS, type CallEnding } from './domains/call/rules.ts';
import { createParties, type PartyWhy } from './domains/party/parties.ts';
import { partyRefused } from './domains/party/refusal.ts';
import { createRegistry } from './domains/party/registry.ts';
import { createTableService, noInvitee, tableRefusal, type TableRow } from './domains/table/service.ts';
import { createTournamentService, type Advanced, type TournamentCreate } from './domains/tournament/service.ts';
import { strikes } from './domains/table/sweep.ts';
import { isClock } from './domains/table/clocks.ts';
import { teamsOf } from './domains/table/teams.ts';
import { createChainProfiles, recordValue } from './chain/profile.ts';
import { createNftReader } from './chain/nfts.ts';
import { createShopChain, type ShopChain } from './chain/shop.ts';
import { createMarketsChain, type MarketsChain } from './chain/markets.ts';
import { createNftChain, type NftChain } from './chain/minting.ts';
import { createProfileSponsor, type ProfileSponsor } from './chain/sponsor.ts';
import { createRewardWallet, type RewardWallet } from './chain/rewards.ts';
import { createTipsChain, type TipsChain } from './chain/tips.ts';
import { createVault, type Vault } from './chain/vault.ts';
import { GAME_SEEDS } from './db/seed-reference.ts';
import { seatsOfMask } from './domains/stake/policy.ts';
import { createStakeService, type StakeSweep } from './domains/stake/service.ts';
import { createIdentityService } from './domains/identity/service.ts';
import { createGramService } from './domains/gram/service.ts';
import { createGramBetting } from './domains/gram/betting.ts';
import { createGramWithdrawals } from './domains/gram/withdrawals.ts';
import { createGramGrants } from './domains/gram/bonus.ts';
import { createCasino, DEFAULT_CASINO_FALLBACK_COVER_NANO } from './domains/casino/service.ts';
import { houseWalletSender, type HouseWalletVersion } from './domains/gram/house-wallet.ts';
import { DEFAULT_RAKE_BPS, DEFAULT_STAKE_TIERS_GRAM, DEFAULT_WELCOME_BONUS_GRAM, gramToNano as gramDecimalToNano, stakeTiersOf } from './domains/gram/policy.ts';
import { tonAddressFriendly, tonAddressRaw } from './domains/gram/ton-proof.ts';
import { createInviteService, noInvite } from './domains/invite/service.ts';
import { isAdminAddress } from './domains/identity/admin.ts';
import { createProfileSponsorship } from './domains/identity/sponsor.ts';
import { may, ownersOf, shownOwnersOf, type Ability, type GrantedRole } from './domains/admin/roles.ts';
import { createPeopleService } from './domains/admin/people.ts';
import { createLiveService, type Call, type Online } from './domains/admin/live.ts';
import { createPlayService, stuckKindOf, type Stuck } from './domains/admin/play.ts';
import { createNoticeService } from './domains/admin/notice.ts';
import { createSeasonService } from './domains/admin/seasons.ts';
import { createShopAdmin } from './domains/admin/shop.ts';
import { createInviteAdmin } from './domains/admin/invites.ts';
import { createMarketsMoney } from './domains/admin/markets-money.ts';
import { createMintersAdmin } from './domains/admin/minters.ts';
import { createShopMoney } from './domains/admin/shop-money.ts';
import { worn, type ProfileLooks } from './domains/shop/looks.ts';
import { createOrderService, type ShopSweep } from './domains/shop/orders.ts';
import { donationLineOf } from './domains/donate/line.ts';
import { createDonationService, type DonateSweep } from './domains/donate/service.ts';
import { createMarketService, type MarketSweep } from './domains/market/service.ts';
import type { Auditor } from './domains/reconcile/audit.ts';
import type { CheckFamily, Holder } from './domains/reconcile/kinds.ts';
import { createReconciler, type ReconcileSweep } from './domains/reconcile/service.ts';
import type { Books } from './chain/rpc.ts';
import { createShopService } from './domains/shop/service.ts';
import { createRewardService } from './domains/reward/service.ts';
import type { RewardFinishEffects } from './domains/reward/progress.ts';
import { createReportsService } from './domains/admin/reports.ts';
import { createStaffService, record, staffRefusal, type Actor } from './domains/admin/staff.ts';
import { rateOf, setUsdRate, usdRate } from './domains/stake/rate.ts';
import { createTournamentStaff } from './domains/admin/tournaments.ts';
import { createVaultAdmin } from './domains/stake/admin.ts';
import { avatarHashOf } from './domains/identity/avatar.ts';
import { maySeeOnline } from './domains/social/policy.ts';
import { createSocialService, type PersonRow } from './domains/social/service.ts';
import type { ServerConfig } from './env.ts';
import { readSessionToken, SESSION_TTL_SECONDS } from './http/auth.ts';
import type { OpsReader } from './http/ops.ts';
import type { Sampled } from './ops/monitor.ts';
import { createSampler, poolOf } from './ops/sample.ts';
import type { MatchEventLog, Ports } from './ports.ts';
import type {
    Account,
    CallView,
    ChatMessage,
    ChatRelation,
    ConversationDevices,
    ConversationSummary,
    Device,
    GroupSummary,
    Notification,
    PersonSummary,
    MatchPlay,
    MatchProof,
    MatchView,
    Pulse,
    TableSummary
} from './schemas.ts';
import { matchView } from './schemas.ts';

/**
 * Builds the real implementations behind `Ports`.
 *
 * SERVER-ONLY. This is the first file in the chain that may touch the DataSource and the
 * entities, and nothing the browser imports may ever reach it.
 */
/**
 * What the realtime layer needs to be told, and nothing about how it says it.
 *
 * A structural type rather than the `Hub` itself, so this file does not import the gateway and
 * the client-safe line stays where it is: `api.ts` never learns a socket exists.
 */
export interface WriteListener
{
    chatChanged(conversationId: string, ...also: string[]): void;
    chatSeen(conversationId: string, userId: string): void;
    socialChanged(...userIds: string[]): void;
    edgesChanged(...userIds: string[]): void;
    selfChanged(userId: string, what: 'notifications' | 'devices' | 'profile' | 'party' | 'calls' | 'vault' | 'shop' | 'donations' | 'markets' | 'channels' | 'rewards'): void;
    callChanged(callId: string, people: readonly string[]): void;
    voiceChatChanged(conversationId: string): void;
    gamePushed(pushes: readonly { userId: string; match: MatchView; events: MatchEventLog[] }[]): void;
    gameWatched(viewers: readonly string[], match: MatchView, events: MatchEventLog[]): void;
    tableChanged(tableId: string, people: readonly string[]): void;
    tableViewed(userId: string, tableId: string): void;
    catalogueChanged(): void;
    sessionsRevoked(sessionIds: readonly string[]): void;
    seen(userId: string): void;
}

export interface PresenceReader
{
    present(userIds: readonly string[]): ReadonlySet<string>;
    online?(): readonly Online[];
    calls?(): readonly Call[];
    sockets?(): number;
    looking?(tableId: string): readonly string[];
}

/**
 * Everything the composition root gets: the ports the API may call, plus the periodic work.
 *
 * `Ports` is the CLIENT-SAFE contract - `api.ts` imports it as a type and the browser's typecheck
 * program follows - so a sweep that only the server runs does not belong in it. It belongs here,
 * where `main.ts` already reaches, and the api still takes the narrower thing.
 */
export interface TurnSweep
{
    played: number;
    stuck: { matchId: string; game: string; reason: string }[];
}

export interface TableSweep
{
    stoodUp: number;
    closed: number;

    /** Tables closed because nobody had played at them for an hour. */
    idle: number;
    failed: { tableId: string; reason: string }[];
}

/** A line for the server's log: said at `info` unless it is a warning somebody should act on. */
export type Note = (event: string, fields: Record<string, unknown>, level?: 'info' | 'warn') => void;

export interface Services extends Ports
{
    jobs: {
        sweepTurns(forMs: number): Promise<TurnSweep>;
        sweepTables(): Promise<TableSweep>;

        /** Starts what is due and moves every running tournament on; each is its own transaction. */
        sweepTournaments(): Promise<{ failed: { tournamentId: string; reason: string }[] }>;
        sweepStakes(forMs: number): Promise<StakeSweep>;
        sweepShop(forMs: number): Promise<ShopSweep>;
        sweepDonations(forMs: number): Promise<DonateSweep>;

        /** One house-wallet scan crediting Gram deposits; inert while no house wallet is set. */
        sweepGramDeposits(): Promise<import('./domains/gram/service.ts').GramDepositSweep>;

        /** Sends Gram withdrawals that never broadcast and resolves the unconfirmed ones. */
        sweepGramWithdrawals(): Promise<import('./domains/gram/withdrawals.ts').GramWithdrawalSweep>;
        sweepMarkets(forMs: number): Promise<MarketSweep>;
        sweepRewards(forMs: number): Promise<import('./domains/reward/payout.ts').RewardPayoutSweep>;

        /** Owed NFTs written down and a few asked of the chain and sent; nothing when the minter is not configured. */
        sweepNfts(): Promise<NftSweep>;
        reconcile(forMs: number): Promise<ReconcileSweep>;

        /** What only the database knows of the work behind: the queues, the stuck payments and the open disagreements. */
        sample(): Promise<Sampled>;
        waiting(): Promise<{ game: string; mode: string; players: number; tables: number; oldest: number }[]>;
        otherServers(): Promise<number>;
        tidy(): Promise<Record<string, number>>;
        liftSuspensions(): Promise<number>;

        /** Rings nobody answered, and live calls one side left, ended. */
        sweepCalls(): Promise<{ missed: number; ended: number }>;

        /** Everybody out of every call's room, as a server that has just started holds nobody in one. */
        emptyCallRooms(): Promise<number>;

        /** Somebody came into a call's room or went out of it, as the hub saw it. */
        callMoved(userId: string, room: string, here: boolean): Promise<void>;
    };

    pulse(): Promise<Pulse>;
}

/** A Gram decimal from configuration as nanoGram; empty takes the 0.01 default. */
const gramToNano = (text: string): bigint =>
{
    if (text === '')
    {
        return 10_000_000n;
    }
    const [whole, fraction = ''] = text.split('.');
    return BigInt(whole) * 1_000_000_000n + BigInt(fraction.padEnd(9, '0') || '0');
};

/** A seconds count from configuration; empty takes the default. */
const secondsOr = (text: string, fallback: number): number => text === '' ? fallback : Number(text);

const PUSH_AT_ONCE = 64;

const PAID_GAMES = GAME_SEEDS.map((game) => game.id);

const WATCHABLE_MAX = 48;

const WAITING_SEATS = 500;

const IDLE_TABLES = 200;

const ADMIN_TOURNAMENTS = 100;

export function buildPorts(db: DataSource, config: ServerConfig, live?: WriteListener, presence?: PresenceReader, note?: Note, vault?: Vault, ops?: OpsReader, shopChain?: ShopChain, tipsChain?: TipsChain, marketsChain?: MarketsChain, nftChain?: NftChain, sponsorChain?: ProfileSponsor, rewardChain?: RewardWallet): Services
{
    const here = (userIds: readonly string[]) => presence?.present(userIds) ?? new Set(userIds);

    // Secure cookies require TLS, and the browser silently drops a Secure cookie on plain http -
    // which in development is every request. Decided from configuration, never from a header a
    // caller controls.
    const secureCookies = config.origin.startsWith('https://');

    // The bonus gates, read once and handed to every place conversion is
    // checked: state reads, deposit posting, settlement, grants, withdrawals.
    const gramGateNanoOr = (text: string | undefined, fallback: string): bigint =>
        gramDecimalToNano(text || fallback) ?? gramDecimalToNano(fallback) as bigint;
    const gramGates = {
        depositGateNano: gramGateNanoOr(config.gramWithdrawDepositMin || config.gramWithdrawDepositGate, '1'),
        wagerMultiplierBps: Math.round(Number(config.gramBonusWagerMultiplier === '' ? '3' : config.gramBonusWagerMultiplier) * 10_000)
    };

    const social = createSocialService(db);
    const franking = createFranking(config.secret);
    const chat = createChatService(db, social, franking);
    const group = createGroupService(db, social);
    const channels = createChannelService(db, social, config.origin);

    /**
     * Tells everybody in a channel, and anybody else named, that it changed: each reads it again, as
     * a room's change is said and never carried.
     */
    const ringChannel = async (channelId: string, ...also: string[]) =>
    {
        for (const userId of new Set([...await channels.membersOf(channelId), ...also]))
        {
            live?.selfChanged(userId, 'channels');
        }
    };

    /** A person named by handle, or the answer a missing one gets. */
    const personNamed = async (handle: string) =>
    {
        const other = await social.personByHandle(handle);

        if (other === null)
        {
            throw new NotFoundError('No account with that name.');
        }
        return other;
    };
    const achieve = createAchieveService(db);

    const owners = () => ownersOf(config.adminWallet);

    const invites = createInviteService(db, owners);

    /** A code with the link that carries it, on the origin the browser is served from. */
    const linked = <T extends { code: string }>(view: T) => ({ ...view, link: `${ config.origin }/join/${ view.code }` });

    const table = createTableService(db, social, { gramRatingBand: config.gramRatingBand === '' ? 200 : Number(config.gramRatingBand) });
    const catalogue = createCatalogueService(db);
    const notify = createNotifyService(db, social);
    const rewardWallet = rewardChain ?? createRewardWallet({ rpcUrl: config.rpcUrl, chainId: config.chainId, rewardsKey: config.rewardsKey });
    const reward = createRewardService(db, rewardWallet, { mined: (userId) => live?.selfChanged(userId, 'rewards') });
    const shop = createShopService(db);

    /**
     * The server's own push keys, made once and kept in the database (`push-keys.ts`), so push is
     * always on and nothing about it is written in `.env`. Asked for the first time they are
     * needed; a database that could not answer is asked again next time rather than never.
     */
    let vapid: Promise<VapidKeys> | null = null;

    const keys = async () =>
    {
        vapid ??= pushKeys(db, config.origin).catch((error: unknown) =>
        {
            vapid = null;
            throw error;
        });

        return await vapid;
    };

    /**
     * Wakes somebody's browsers, and never makes a request wait for it.
     *
     * The push carries nothing. It is a nudge to open the app, where the content comes over a
     * session the reader is already authorised on - which is the only shape that survives
     * `nura-e2ee/v1`, because this server will not be able to read the message either.
     *
     * Fire and forget on purpose: a push service being slow must not make sending a message slow,
     * and a push service being down must not make it fail.
     */
    let pushing = 0;

    const wake = (userId: string) =>
    {
        if (pushing >= PUSH_AT_ONCE)
        {
            return;
        }

        pushing += 1;

        void (async () =>
        {
            const signing = await keys();

            for (const subscription of await notify.subscriptionsOf(userId))
            {
                const outcome = await sendPush(subscription.endpoint, signing, Date.now());
                if (outcome === 'gone')
                {
                    await notify.retire(subscription.id);
                }
            }
        })().catch(() => undefined).finally(() =>
        {
            pushing -= 1;
        });
    };

    /** Tells somebody, then wakes them if they asked to be woken. */
    const tell = async (input: {
        userId: string;
        kind: Notification['kind'];
        actorId: string | null;
        ref: Record<string, string>;
        dedupeKey: string;
        once?: boolean;
    }) =>
    {
        if (await notify.tell(input))
        {
            live?.selfChanged(input.userId, 'notifications');
            wake(input.userId);
        }
    };

    const rewardEffects = async (effects: RewardFinishEffects) =>
    {
        for (const userId of new Set(effects.changed))
        {
            live?.selfChanged(userId, 'rewards');
        }

        for (const ready of effects.ready)
        {
            await courtesy('reward ready notice', () => tell({
                userId: ready.userId,
                kind: 'reward-ready',
                actorId: null,
                ref: {},
                dedupeKey: `reward-ready:${ ready.periodKey }:${ ready.questId }`,
                once: true
            }));
        }
    };

    const retract = async (userId: string, kind: Notification['kind'], dedupeKey: string) =>
    {
        if (await notify.retract(userId, kind, dedupeKey))
        {
            live?.selfChanged(userId, 'notifications');
        }
    };

    const asNotification = (row: NotificationRow) =>
    {
        const item: Notification = {
            id: row.id,
            kind: row.kind,
            ref: row.ref,
            count: row.count,
            at: row.created_at.toISOString(),
            read: row.read_at !== null
        };
        if (row.actor !== null)
        {
            item.actor = row.actor;
        }
        return item;
    };

    const asMessage = (row: MessageRow) =>
    {
        const message: ChatMessage = {
            id: row.id,
            conversationId: row.conversation_id,
            kind: row.kind,
            at: row.created_at.toISOString()
        };
        if (row.sender !== null)
        {
            message.from = row.sender;
        }
        if (row.body !== null)
        {
            message.body = row.body;
        }
        if (row.payload !== null)
        {
            message.payload = row.payload as ChatMessage['payload'];
        }

        // The envelope travels whole or not at all, which the CHECK constraints already hold: a
        // recipient rebuilds the AAD from these fields and a partial one verifies against nothing.
        if (row.epoch !== null && row.seq !== null && row.iv !== null
            && row.sender_device_id !== null && row.signature !== null && row.client_at !== null
            && row.sender_account_id !== null)
        {
            message.epoch = row.epoch;
            message.seq = Number(row.seq);
            message.iv = row.iv;
            message.senderDeviceId = row.sender_device_id;
            message.senderAccountId = row.sender_account_id;
            message.signature = row.signature;
            message.clientAt = row.client_at.toISOString();

            if (row.commitment !== null)
            {
                message.commitment = row.commitment;
            }
        }

        if (row.expires_at !== null)
        {
            message.expiresAt = row.expires_at.toISOString();
        }

        if (row.seen === true)
        {
            message.read = true;
        }

        if (row.voice_id !== null)
        {
            message.voice = row.voice_id;
        }

        if (row.file_id !== null)
        {
            message.file = row.file_id;
        }

        if (row.file_as !== null)
        {
            message.fileAs = row.file_as;
        }

        if (row.album_id !== null)
        {
            message.album = row.album_id;
        }

        if (row.played === true)
        {
            message.played = true;
        }

        if (row.heard === true)
        {
            message.heard = true;
        }

        return message;
    };

    /** Rows about other rows, by the row each is about. */
    const asRelations = (rows: MessageRow[]) =>
    {
        const on = new Map<string, ChatRelation[]>();

        for (const row of rows)
        {
            if (row.target_id === null || row.body === null || row.epoch === null || row.seq === null || row.iv === null
                || row.sender_device_id === null || row.sender_account_id === null || row.signature === null
                || row.client_at === null || row.commitment === null)
            {
                continue;
            }

            const relation: ChatRelation = {
                id: row.id,
                conversationId: row.conversation_id,
                kind: row.kind,
                target: row.target_id,
                body: row.body,
                at: row.created_at.toISOString(),
                epoch: row.epoch,
                seq: Number(row.seq),
                iv: row.iv,
                senderDeviceId: row.sender_device_id,
                senderAccountId: row.sender_account_id,
                signature: row.signature,
                clientAt: row.client_at.toISOString(),
                commitment: row.commitment,
                ...(row.sender === null ? {} : { from: row.sender }),
                ...(row.expires_at === null ? {} : { expiresAt: row.expires_at.toISOString() })
            };

            on.set(row.target_id, [...(on.get(row.target_id) ?? []), relation]);
        }

        return on;
    };

    /**
     * A handle, as the uuid the tables are keyed on.
     *
     * Every person-taking route goes through here, so "the wire speaks handles" is one
     * translation at the edge rather than a rule each route is trusted to remember.
     */
    const mustResolve = async (handle: string) =>
    {
        const row = await social.personByHandle(handle);
        if (row === null)
        {
            throw new NotFoundError('No account with that name.');
        }
        return row.id;
    };

    /**
     * One request, carrying the person on the OTHER end of it.
     *
     * Which end that is depends on the direction: the sender of an incoming request, the recipient
     * of an outgoing one. A request whose counterparty cannot be read - suspended between the two
     * queries - keeps the handles and carries a person built from them, because a request the
     * reader cannot render is a request they cannot answer.
     */
    const asRequest = (
        row: { id: string; from_user: string; to_user: string; created_at: Date },
        handles: Map<string, string>,
        viewer: PersonRow,
        people: Map<string, PersonRow>,
        direction: 'incoming' | 'outgoing'
    ) =>
    {
        const otherId = direction === 'incoming' ? row.from_user : row.to_user;
        const other = people.get(otherId);
        const handle = handles.get(otherId) ?? '';
        return {
            id: row.id,
            from: handles.get(row.from_user) ?? '',
            to: handles.get(row.to_user) ?? '',
            at: row.created_at.toISOString(),
            person: other === undefined
                ? { id: handle, handle, displayName: handle, bio: '', hue: 0, isMinor: false }
                : seenBy(viewer, other, direction)
        };
    };

    const asConversation = (row: ConversationRow) =>
    {
        const summary: ConversationSummary = {
            id: row.id,
            kind: row.kind,
            members: row.members,
            pinned: row.pinned,
            unread: row.unread
        };
        if (row.game !== null)
        {
            summary.game = row.game;
        }
        if (row.title !== null)
        {
            summary.title = row.title;
        }
        if (row.group_slug !== null)
        {
            summary.groupId = row.group_slug;
        }
        if (row.table_id !== null)
        {
            summary.tableId = row.table_id;
        }
        if (row.expire_after !== null)
        {
            summary.expireAfter = row.expire_after;
        }
        if (row.quiet)
        {
            summary.quiet = true;
        }
        if (row.last_id !== null && row.last_at !== null && row.last_kind !== null)
        {
            summary.last = asMessage({
                id: row.last_id,
                conversation_id: row.id,
                kind: row.last_kind,
                body: row.last_body,
                payload: row.last_payload,
                sender: row.last_from,
                sender_account_id: row.last_sender_account_id,
                created_at: row.last_at,
                epoch: row.last_epoch,
                seq: row.last_seq,
                iv: row.last_iv,
                sender_device_id: row.last_sender_device_id,
                signature: row.last_signature,
                client_at: row.last_client_at,
                commitment: row.last_commitment,
                frank: row.last_frank,
                expires_at: row.last_expires_at,
                target_id: null,
                voice_id: row.last_voice_id,
                file_id: row.last_file_id,
                file_as: row.last_file_as,
                album_id: row.last_album_id,
                seen: row.last_seen
            });

            const edited = row.edit_id === null || row.edit_at === null ? undefined : asRelations([{
                id: row.edit_id,
                conversation_id: row.id,
                kind: 'edit',
                body: row.edit_body,
                payload: null,
                sender: row.last_from,
                sender_account_id: row.last_sender_account_id,
                created_at: row.edit_at,
                epoch: row.edit_epoch,
                seq: row.edit_seq,
                iv: row.edit_iv,
                sender_device_id: row.edit_sender_device_id,
                signature: row.edit_signature,
                client_at: row.edit_client_at,
                commitment: row.edit_commitment,
                frank: null,
                expires_at: row.edit_expires_at,
                target_id: row.last_id,
                voice_id: null,
                file_id: null,
                file_as: null,
                album_id: null
            }]).get(row.last_id);

            if (edited !== undefined)
            {
                summary.last.edits = edited;
            }
        }
        return summary;
    };

    const asGroup = (row: GroupRow) =>
    {
        const summary: GroupSummary = {
            id: row.slug,
            slug: row.slug,
            name: row.name,
            blurb: row.blurb,
            crest: row.crest,
            hue: row.hue,
            privacy: row.privacy,
            switches: switchesOf(row),
            approval: row.approval,
            owner: row.owner ?? '',
            faces: row.faces,
            memberCount: row.member_count,
            createdAt: row.created_at.toISOString()
        };
        if (row.photo !== null)
        {
            summary.photo = row.photo;
        }
        if (row.game !== null)
        {
            summary.game = row.game;
        }
        if (row.requested)
        {
            summary.requested = true;
        }
        if (row.role !== null)
        {
            summary.role = row.role;

            if (row.role === 'admin' && row.rights !== null)
            {
                summary.rights = row.rights;
            }
            if (row.muted)
            {
                summary.muted = row.muted_until === null ? {} : { until: row.muted_until.toISOString() };
            }
            if (mayIn({ role: row.role, rights: row.rights }, switchesOf(row), 'approve'))
            {
                summary.requests = row.request_count;
            }
            if (mayIn({ role: row.role, rights: row.rights }, switchesOf(row), 'reports'))
            {
                summary.reports = row.report_count;
            }

            // Only a member is given the thread. A non-member holding the id could not read it -
            // `mustBeMember` sees to that - but an id it has no use for is an id it should not
            // have been sent.
            if (row.conversation_id !== null)
            {
                summary.conversationId = row.conversation_id;
            }
        }
        return summary;
    };

    const mustSee = async (me: string, slug: string) =>
    {
        const found = await group.bySlug(me, slug);
        if (found === null)
        {
            throw new NotFoundError('No group there.');
        }
        return found;
    };

    const reread = async (me: string, groupId: string) =>
    {
        const found = await group.byId(me, groupId);
        if (found === null)
        {
            throw new NotFoundError('No group there.');
        }
        return found;
    };

    const someone = async (handle: string) =>
    {
        const other = await social.personByHandle(handle);
        if (other === null)
        {
            throw new NotFoundError('No account with that name.');
        }
        return other;
    };

    /** A group's picture: one uploaded to this server, by the address it was given, or a refusal. */
    const pictureOf = async (link: string) =>
    {
        const hash = avatarHashOf(config.origin, link);
        if (hash === null || await identity.avatar(hash) === null)
        {
            throw refusedInGroup('group-picture', 'That picture was not uploaded here.');
        }
        return link;
    };

    /**
     * Writes the line that says what just happened, into the group's own thread.
     *
     * `{ key, params }`, never prose - which is what lets it follow a language switch, and what
     * stops a server-authored row from reading like something a person said. An explicit `who`
     * wins over the actor's handle, because "Sara was removed" names Sara while the row records
     * that the owner wrote it.
     *
     * A failed line does not undo the change it describes: the membership is the fact and the
     * announcement is the courtesy, so it is written after the change and a failure is only said.
     */
    const announce = (
        row: GroupRow,
        actor: string | null,
        what: 'created' | 'joined' | 'left' | 'removed' | 'renamed' | 'owner' | 'closed' | 'opened' | 'photo' | 'pinned',
        params: Record<string, string>
    ) => courtesy(`group line ${ what }`, async () =>
    {
        if (row.conversation_id === null)
        {
            return;
        }

        const named = params.who ?? (actor === null ? undefined : (await social.handlesOf([actor])).get(actor));
        await chat.post(
            row.conversation_id,
            'system',
            { key: `chat.line.group.${ what }`, params: { ...params, ...(named === undefined ? {} : { who: named }) } },
            actor
        );
    });

    /**
     * The doorbell for a group that changed.
     *
     * Two scopes, not a third: the thread's membership moved (`chat`) and so did everybody's
     * group list (`social`). A `group` scope would carry no information the other two do not
     * already carry, and a wire grows for new information rather than for new vocabulary.
     */
    const ring = async (row: GroupRow, ...also: string[]) =>
    {
        if (row.conversation_id !== null)
        {
            live?.chatChanged(row.conversation_id, ...also);
        }
        live?.socialChanged(...await group.memberIds(row.id), ...also);
    };

    /** A link as its makers see it, with the address to share on this server. */
    const asLink = (row: LinkRow) => ({
        id: row.id,
        link: `${ config.origin }/app/g/${ row.token }`,
        ...(row.by === null ? {} : { by: row.by }),
        at: row.created_at.toISOString(),
        ...(row.expires_at === null ? {} : { ends: row.expires_at.toISOString() }),
        ...(row.max_uses === null ? {} : { most: row.max_uses }),
        uses: row.uses,
        approval: row.approval,
        ...(row.revoked_at === null ? {} : { revoked: row.revoked_at.toISOString() }),
        live: row.live
    });

    /** Somebody asked to join: everybody who may answer is told, and rung with the asker. */
    const askedToJoin = (row: GroupRow, asker: string) => courtesy('group request notices', async () =>
    {
        const approvers = (await group.approvers(row.id)).filter((id) => id !== asker);

        for (const approver of approvers)
        {
            await tell({
                userId: approver,
                kind: 'group-request',
                actorId: asker,
                ref: { groupId: row.slug },
                dedupeKey: `group-request:${ row.id }`
            });
        }
        live?.socialChanged(asker, ...approvers);
    });

    /** A line reported in a group: whoever reads the copy is told, with nobody named (MS-D44), and rung for its count. */
    const toldOfReport = (groupId: string, againstId: string, reporter: string) => courtesy('group report notices', async () =>
    {
        const [readers, slug] = await Promise.all([group.reportReaders(groupId, againstId, reporter), group.slugOf(groupId)]);

        if (slug === null)
        {
            return;
        }

        for (const reader of readers)
        {
            await tell({ userId: reader, kind: 'group-report', actorId: null, ref: { groupId: slug }, dedupeKey: `group-report:${ groupId }` });
        }
        live?.socialChanged(...readers);
    });

    /** A copy closed: whoever has no open copy left to read is no longer told of one, and every reader's count is rung. */
    const quietedReports = (groupId: string) => courtesy('group report notices', async () =>
    {
        const load = await group.reportLoad(groupId);

        for (const one of load.filter((row) => row.open === 0))
        {
            await retract(one.user_id, 'group-report', `group-report:${ groupId }`);
        }
        live?.socialChanged(...load.map((row) => row.user_id));
    });

    /** A queue of requests that has emptied takes back what told the staff of it. */
    const quieted = (row: GroupRow, left: number) => left > 0 ? Promise.resolve() : courtesy('group request notices', async () =>
    {
        for (const approver of await group.approvers(row.id))
        {
            await retract(approver, 'group-request', `group-request:${ row.id }`);
        }
    });

    /** Somebody a group was handed to is told whose it was. */
    const toldOwner = (row: GroupRow, from: string, to: string) => courtesy('group owner notice', () => tell({
        userId: to,
        kind: 'group-owner',
        actorId: from,
        ref: { groupId: row.slug },
        dedupeKey: `group-owner:${ row.id }`
    }));

    /** Somebody added to a group is told, as an addition always was. */
    const toldAdded = (row: GroupRow, actor: string, otherId: string) => courtesy('group added notice', () => tell({
        userId: otherId,
        kind: 'group-added',
        actorId: actor,
        ref: { groupId: row.slug },
        dedupeKey: `group:${ row.id }`
    }));

    const asTable = (row: TableRow) =>
    {
        const summary: TableSummary = {
            id: row.id,
            code: row.code,
            game: row.game,
            seats: row.seats,
            mode: row.mode,
            privacy: row.privacy,
            target: row.target,
            cube: row.cube,
            blinds: row.blinds,
            ...(isClock(row.clock) ? { clock: row.clock } : {}),
            chat: row.chat,
            voice: row.voice,
            teams: row.teams,
            status: row.status,
            chairs: row.chairs.map((chair) => ({
                seat: chair.seat,
                ready: chair.ready,
                host: chair.host,
                ...(chair.who === null ? {} : { who: chair.who }),
                ...(chair.invited === null ? {} : { invited: chair.invited }),
                ...(chair.rating === null ? {} : { rating: chair.rating })
            })),
            taken: row.taken,
            createdAt: row.created_at.toISOString()
        };

        if (row.host !== null)
        {
            summary.host = row.host;
        }
        if (row.mine !== null)
        {
            summary.mine = row.mine;

            // Only somebody sitting here is given the thread. A non-player holding the id could
            // not read it anyway, and an id with no use is an id that should not have been sent.
            if (row.conversation_id !== null)
            {
                summary.conversationId = row.conversation_id;
            }
        }
        if (row.ready_by !== null)
        {
            summary.readyBy = new Date(row.ready_by).toISOString();
        }

        if (row.tournament !== null)
        {
            summary.tournament = row.tournament;
        }
        if (row.match_id !== null)
        {
            summary.matchId = row.match_id;
        }
        if (row.last_match_id !== null)
        {
            summary.lastMatchId = row.last_match_id;
        }
        if (row.room_id !== null)
        {
            summary.roomId = row.room_id;
        }
        if (row.removed)
        {
            summary.removed = true;
        }
        if (row.closed_by_staff)
        {
            summary.closedBy = 'staff';
        }
        if (row.quick)
        {
            summary.quick = true;
        }
        if (row.kept_out.length > 0)
        {
            summary.keptOut = row.kept_out;
        }
        if (row.stake !== null)
        {
            summary.stake = row.stake;
            summary.stakeCurrency = row.stake_currency ?? 'nura';
        }
        if (row.gram_money !== null)
        {
            summary.gramMoney = {
                state: row.gram_money.state,
                feeBps: row.gram_money.feeBps,
                amountNano: row.gram_money.amountNano,
                potNano: row.gram_money.potNano,
                ...(row.gram_money.winners === null ? {} : { winners: seatsOfMask(row.gram_money.winners) }),
                ...(row.gram_money.matchId === null ? {} : { matchId: row.gram_money.matchId })
            };
        }
        if (row.money !== null)
        {
            summary.money = {
                state: row.money.state,
                feeBps: row.money.feeBps,
                ...(row.money.openTx === null ? {} : { openTx: row.money.openTx }),
                ...(row.money.closeTx === null ? {} : { closeTx: row.money.closeTx }),
                ...(row.money.winners === null ? {} : { winners: seatsOfMask(row.money.winners) }),
                ...(row.money.error === null ? {} : { failed: row.money.error }),
                ...(row.money.blame === null ? {} : { blame: row.money.blame })
            };
        }
        return summary;
    };

    const mustTable = async (me: string, tableId: string) =>
    {
        const found = await table.byId(me, tableId);
        if (found === null)
        {
            throw new NotFoundError('No table there.');
        }
        return found;
    };

    const ringTable = async (row: TableRow, ...also: string[]) =>
    {
        if (row.conversation_id !== null)
        {
            live?.chatChanged(row.conversation_id);
        }
        live?.tableChanged(row.id, [...await table.peopleAt(row.id), ...also]);
    };

    const match = createMatchService(db, achieve, ENGINES, shop.looksAt, reward, gramGates);

    const tournaments = createTournamentService(db, { seat: table.seatForTournament, deal: match.dealTournament });
    const tournamentStaff = createTournamentStaff(db, tournaments, owners);

    /**
     * The board as a client is allowed to see it.
     *
     * `turn` and `winner` become SEATS here: the engine counts players by their index in its own
     * array, and that index is meaningless to anybody outside it. `moves` is computed for this
     * viewer only and is empty unless it is their turn - a client is told what it may do, never
     * left to work it out, so an older client renders fewer options rather than an illegal one.
     */
    const asMatch = (load: MatchLoad) =>
    {
        const state = load.state;
        const turn = load.match.finishedAt === null ? match.turnOf(load.match.game, state) : null;

        /**
         * The seats come from `match_players`, not from the engine's state.
         *
         * Who is in a chair, how many turns they have missed and what the match did to their rating
         * are the DATABASE's facts - the same for every game - and reading them off the state meant
         * walking an engine's own player array to find a handle. `turn` and `winner` went the same
         * way: the engine answers the first and `matches.winner_seat` already holds the second,
         * written by the recorder from the judge's plan.
         */
        const view: MatchView = {
            id: load.match.id,
            tableId: load.match.tableId,
            game: load.match.game,
            rev: load.match.rev,
            seats: load.match.seats,
            players: match.envelope(load),
            ...(turn === null ? {} : { turn }),

            /**
             * Composed by the ENGINE, for this viewer, rather than assembled here for everybody.
             *
             * This function used to walk `state.players` and emit every seat's contents to whoever
             * asked - which is safe for ludo, where a board is face up, and is the single thing
             * that would have leaked a hokm hand or a poker hole card the day a second engine
             * landed. The seat goes in; what that seat may know comes out.
             */
            view: match.board(load.match.game, state, load.mine < 0 ? null : load.mine),

            /**
             * Absent, not -1, for somebody with no chair.
             *
             * A watcher is loaded with `mine: -1` because the internal shape needs a number, and
             * putting that on the wire would say "your seat is minus one" to a client that checks
             * whether the field is there. Absence is the answer this product gives everywhere else
             * something is not somebody's - `lastSeenAt` is missing rather than null for a viewer
             * who may not have it - and a client cannot act on a seat it was never given.
             */
            ...(load.mine < 0 ? {} : { mine: load.mine }),
            startedAt: load.match.startedAt.toISOString()
        };

        if (load.match.deadlineAt !== null)
        {
            view.remainingMs = Math.max(0, load.match.deadlineAt.getTime() - Date.now());
        }
        if (load.match.winnerSeat !== null)
        {
            view.winner = load.match.winnerSeat;
        }
        if (load.match.outcome !== null)
        {
            view.outcome = load.match.outcome;
        }
        if (voidedOf(state))
        {
            view.voided = true;
        }
        if (load.match.finishedAt !== null)
        {
            view.finishedAt = load.match.finishedAt.toISOString();
        }

        return view;
    };

    /**
     * The doorbell for a board that moved.
     *
     * A third scope, where groups and tables deliberately reuse two. The objection recorded beside
     * `ringTable` - that a third would be new vocabulary for information `chat` and `social` already
     * carry - does not hold here: a move is genuinely new, `social` fans a presence snapshot to
     * every socket on the server and could not be afforded per roll, and a `chat` nudge would hand
     * the chat store an id it would resolve as a conversation. It stays a doorbell: the frame
     * carries the match id and nothing about the move.
     */
    const shipped = (view: MatchView) => matchView.parse(view);

    const pushMatch = async (matchId: string, before: number) =>
    {
        if (live === undefined)
        {
            return;
        }

        const found = await match.feed(matchId, before);

        if (found === null)
        {
            return;
        }

        const playing = found.load.match.finishedAt === null
            ? found.load.players.filter((row) => row.result === null)
            : found.load.players;

        live.gamePushed(playing.map((row) => ({
            userId: row.user_id,
            match: shipped(asMatch({ ...found.load, mine: row.seat })),
            events: logged(found.events(row.seat))
        })));

        const players = new Set(playing.map((row) => row.user_id));
        const looking = (presence?.looking?.(found.load.match.tableId) ?? []).filter((userId) => !players.has(userId));
        const viewers = await table.mayWatch(found.load.match.tableId, looking);

        if (viewers.length > 0)
        {
            live.gameWatched(viewers, shipped(asMatch({ ...found.load, mine: -1 })), logged(found.events(null)));
        }
    };

    /**
     * Everything that happens AFTER a move has landed, and none of it may unland it.
     *
     * The move is the fact; the line in the thread and the notification are the courtesy. They run
     * outside the transaction for that reason - and they have to be unable to fail the request for
     * the same one. A stale CHECK constraint on `notifications.kind` turned a perfectly good roll
     * into a 500 the first time this ran: the game had already been played, the row was already
     * written, and the person was told their move failed.
     *
     * It is the rule `wake` already follows for push, and for the identical reason: a courtesy
     * being broken must not make the thing it is a courtesy about broken too. The failure is not
     * swallowed silently - it goes to stderr, which is where an unhandled rejection would have
     * gone anyway.
     */
    const courtesy = (what: string, run: () => Promise<void>): Promise<void> =>
        run().catch((error: unknown) =>
        {
            process.stderr.write(`${ what } failed: ${ error instanceof Error ? error.message : String(error) }\n`);
        });

    const party = createParties({
        registry: createRegistry({
            now: () => Date.now(),

            after(ms, run)
            {
                const timer = setTimeout(run, ms);

                timer.unref();

                return () => clearTimeout(timer);
            },

            ring: (userIds) => void courtesy('party ring', async () =>
            {
                for (const userId of userIds)
                {
                    live?.selfChanged(userId, 'party');
                }
            }),

            id: randomUUID
        }),

        person: async (handle) => (await social.personByHandle(handle))?.id ?? null,

        handles: (userIds) => social.handlesOf(userIds),

        async reaches(a, b)
        {
            try
            {
                const [there, back] = await Promise.all([social.mayMessage(a, b), social.mayMessage(b, a)]);

                return there === null && back === null;
            }
            catch (error)
            {
                if (error instanceof NotFoundError)
                {
                    return false;
                }

                throw error;
            }
        },

        muted: (userId, by, game) => social.hasMuted(userId, [
            { kind: 'person', id: by },
            { kind: 'notice', id: 'invites' satisfies Notice },
            { kind: 'game', id: game }
        ]),

        teamGame: async (game) => (await catalogue.games()).games.some((row) =>
            row.id === game && row.status === 'available' && row.rules.seats.includes(4) && teamsOf(row.rules.partners, 4, true))
    });

    const calls = createCallService(db, social, group);

    /**
     * When a page of the callee's first read a call that rings for them. Memory, as presence is: a
     * restart forgets it, and the callee's page reads its calls again as its socket comes back.
     */
    const rung = new Map<string, number>();

    /** Who is in a group's voice chat with their place in the group, and whether the reader may run it. */
    const voiceChatOf = (me: string, row: CallRow) =>
    {
        const self = row.people.find((one) => one.id === me);

        return {
            people: row.people.filter((one) => !one.gone).map((one) => ({
                who: one.handle,
                held: one.held,
                hand: one.hand,
                here: one.here,
                ...(one.role === null ? {} : { role: one.role })
            })),
            may: { calls: self !== undefined && row.switches !== null && mayIn({ role: self.role, rights: self.rights }, row.switches, 'calls') }
        };
    };

    const asCall = (me: string, row: CallRow): CallView =>
    {
        const person = row.people.find((one) => one.id !== me);

        return {
            id: row.id,
            room: row.room,
            kind: row.kind,
            state: row.state,
            ...(row.ending === null ? {} : { ending: row.ending }),
            out: row.startedBy === me,
            ...(row.kind === 'direct' && person !== undefined ? { person: person.handle } : {}),
            ...(row.kind === 'group' ? voiceChatOf(me, row) : {}),
            rung: row.state === 'ringing' && rung.has(row.id),
            ...(row.state === 'ringing' ? { remainingMs: row.remainingMs } : {}),
            at: row.at.toISOString(),
            ...(row.answeredAt === null ? {} : { answeredAt: row.answeredAt.toISOString() }),
            ...(row.endedAt === null ? {} : { endedAt: row.endedAt.toISOString() })
        };
    };

    /** A call read by somebody in it: read by its callee as it rings, the caller is told it rings for them. */
    const callRead = (me: string, row: CallRow) =>
    {
        if (row.state === 'ringing' && row.startedBy !== null && row.startedBy !== me && !rung.has(row.id))
        {
            rung.set(row.id, Date.now());
            live?.selfChanged(row.startedBy, 'calls');
        }

        return asCall(me, row);
    };

    /** The endings in which the callee never answered: the bell says they missed it. */
    const UNANSWERED: ReadonlySet<CallEnding | null> = new Set(['missed', 'cancelled', 'busy']);

    /**
     * What a change of a call says once it is made. Everybody in it is rung, and its room lets go of
     * whoever may no longer be in it. The callee's bell says a call is ringing, says it was missed
     * under the same key when nobody answered it, and lets go of it once it was answered or declined
     * (MS-D35); a push wakes them as every notice does. And a call that ended says so in its room
     * (MS-D34), unless it failed, as the caller's line: never unread for whoever rang, and its time
     * in whole seconds as every clock here says it. The bell and the line are courtesies to a
     * change already made.
     */
    const afterCall = async (row: CallRow, change?: CallChange, by: string | null = null) =>
    {
        live?.callChanged(row.id, row.people.map((one) => one.id));

        if (row.kind === 'group')
        {
            await afterVoiceChat(row, change?.started === true, by);
            return;
        }

        const caller = row.people.find((one) => one.id === row.startedBy);
        const callee = row.people.find((one) => one.id !== row.startedBy);

        if (caller === undefined || callee === undefined)
        {
            return;
        }

        const about = { actorId: caller.id, ref: { conversationId: row.room }, dedupeKey: `call:${ row.id }` };

        if (row.state === 'ringing')
        {
            await courtesy('call notice', () => tell({ userId: callee.id, kind: 'call', ...about }));
            return;
        }

        await courtesy('call notice', () => (row.state === 'ended' && UNANSWERED.has(row.ending)
            ? tell({ userId: callee.id, kind: 'call-missed', ...about })
            : retract(callee.id, 'call', about.dedupeKey)));

        if (row.state === 'ended' && row.ending !== null && row.ending !== 'failed')
        {
            const seconds = row.answeredAt === null || row.endedAt === null
                ? undefined
                : String(Math.max(0, Math.floor((row.endedAt.getTime() - row.answeredAt.getTime()) / 1000)));

            await courtesy('call line', async () =>
            {
                await chat.post(row.room, 'system', { key: 'chat.line.call', params: { who: caller.handle, ending: row.ending, ...(seconds === undefined ? {} : { seconds }) } }, caller.id);
                live?.chatChanged(row.room);
            });
        }
    };

    /**
     * What a change of a group's voice chat says once it is made. Everybody in its conversation reads
     * it again, so the head shows who is in it. Begun, the room says who began it and every member
     * is told (MS-D35), a push waking whoever asked; ended, the room says how long it ran, and the
     * bell lets go of it, since there is nothing left to join (MS-D34). Each a courtesy to a change
     * already made.
     */
    const afterVoiceChat = async (row: CallRow, started: boolean, by: string | null) =>
    {
        live?.voiceChatChanged(row.room);

        const dedupeKey = `call:${ row.id }`;
        const starter = row.people.find((one) => one.id === row.startedBy);

        if (started && starter !== undefined)
        {
            await courtesy('voice chat line', async () =>
            {
                await chat.post(row.room, 'system', { key: 'chat.line.voice.started', params: { who: starter.handle } }, starter.id);
                live?.chatChanged(row.room);
            });

            await courtesy('voice chat notice', async () =>
            {
                for (const userId of await notify.tellAll(await chat.recipients(row.room), { kind: 'group-call', actorId: starter.id, ref: { conversationId: row.room }, dedupeKey }))
                {
                    live?.selfChanged(userId, 'notifications');
                    wake(userId);
                }
            });
            return;
        }

        if (row.state !== 'ended')
        {
            return;
        }

        const seconds = row.answeredAt === null || row.endedAt === null
            ? 0
            : Math.max(0, Math.floor((row.endedAt.getTime() - row.answeredAt.getTime()) / 1000));

        await courtesy('voice chat line', async () =>
        {
            await chat.post(row.room, 'system', { key: 'chat.line.voice.ended', params: { seconds: String(seconds) } }, by);
            live?.chatChanged(row.room);
        });

        await courtesy('voice chat notice', async () =>
        {
            for (const userId of await notify.retractAll('group-call', dedupeKey))
            {
                live?.selfChanged(userId, 'notifications');
            }
        });
    };

    const callAnswer = async (me: string, change: CallChange) =>
    {
        const [row] = await calls.loaded([change.id]);

        if (row === undefined)
        {
            throw callRefusal('call-missing');
        }

        if (change.changed)
        {
            await afterCall(row, change, me);
        }

        return asCall(me, row);
    };

    /** Somebody kept quiet in a group is held in its voice chat too, and its room carries them no more. */
    const quietInVoiceChat = (room: string | null, userId: string) => courtesy('voice chat', async () =>
    {
        const held = room === null ? null : await calls.quieted(room, userId);

        if (held !== null)
        {
            live?.callChanged(held, [userId]);
        }
    });

    /**
     * Whoever is no longer in a group is no longer in its voice chat, and its room lets go of them:
     * after leaving it, being taken out of it and being banned from it.
     */
    const outOfVoiceChat = (room: string | null, ...userIds: string[]) => courtesy('voice chat', async () =>
    {
        const left = room === null ? null : await calls.outOf(room, userIds);

        if (left !== null && room !== null)
        {
            live?.callChanged(left, userIds);
            live?.voiceChatChanged(room);
        }
    });

    /** Ends somebody's calls with anybody they may no longer call: after an unfriend, a block or a suspension. */
    const recall = (userId: string) => courtesy('call revalidate', async () =>
    {
        for (const row of await calls.revalidate(userId))
        {
            await afterCall(row);
        }
    });

    const teamed = (answer: { ok: true } | { ok: false; why: PartyWhy }) =>
    {
        if (!answer.ok)
        {
            throw partyRefused(answer.why);
        }
    };

    const startPushed = async (me: string, tableId: string) =>
    {
        const load = await match.start(me, tableId);

        await courtesy('game push', () => pushMatch(load.match.id, load.match.rev - 1));
        live?.tableChanged(tableId, await table.peopleAt(tableId));

        return load;
    };

    /**
     * Writes the line that says how a game ended, into the table's own thread.
     *
     * Outside the transaction that finished it, exactly like the group lines: the result is the fact
     * and the announcement is the courtesy, so a line that fails to write must not roll back a game
     * somebody won.
     */
    const declareResult = async (matchId: string) =>
    {
        const ending = await endingOf(db, matchId);

        if (ending === null)
        {
            return;
        }

        await chat.post(ending.conversationId, 'result', { key: ending.key, params: ending.params }, null);
        live?.chatChanged(ending.conversationId);
    };

    /**
     * The first game an invitee plays out with somebody who vouches for it is what makes their
     * invite count, once whoever the game made established is: the inviter is told, and their ladder
     * of people brought in is asked again. A courtesy, after the game is written.
     */
    const countInvites = async (matchId: string) =>
    {
        await invites.establish(matchId);

        const { game, counted } = await invites.countedBy(matchId);

        for (const one of counted)
        {
            await db.transaction((tx) => achieve.record(tx, one.inviterId, matchId, game));
            await tell({ userId: one.inviterId, kind: 'invite-played', actorId: one.inviteeId, ref: {}, dedupeKey: `invite-played:${ one.inviteeId }` });
            await courtesy('invite reward', async () =>
            {
                for (const look of await invites.reward(one))
                {
                    live?.selfChanged(look.userId, 'shop');
                    await tell({ userId: look.userId, kind: 'invite-reward', actorId: look.actorId, ref: { item: look.itemId }, dedupeKey: `invite-reward:${ look.id }` });
                }
            });
        }
    };

    /** What a tournament moving on owes everybody, once it is written. A courtesy: the rows are the fact. */
    const tournamentFollowUp = async (done: Advanced | null) =>
    {
        if (done === null || !done.changed)
        {
            return;
        }

        for (const one of done.dealt)
        {
            await courtesy('game push', async () =>
            {
                const load = await match.peek(one.matchId);

                if (load !== null)
                {
                    await pushMatch(one.matchId, load.match.rev - 1);
                }
            });
            live?.tableChanged(one.tableId, one.players);
        }

        // A table opened to wait for its players, or closed when the wait ran out.
        for (const one of done.rung)
        {
            live?.tableChanged(one.tableId, one.players);
        }

        for (const notice of done.notices)
        {
            for (const userId of notice.userIds)
            {
                await courtesy('tournament notice', () => tell({
                    userId,
                    kind: notice.kind,
                    actorId: null,
                    ref: { tournament: done.code, game: done.game, ...(notice.tableId === undefined ? {} : { tableId: notice.tableId }) },
                    dedupeKey: `${ notice.kind }:${ done.id }:${ notice.tableId ?? '' }`
                }));
            }
        }

        live?.tableChanged(done.id, done.entrants);
    };

    /** A Ready at a tournament table deals its game at once, rather than at the next sweep. */
    const nudgeTournamentTable = async (tableId: string) =>
    {
        const tournamentId = await tournaments.ofTable(tableId);

        if (tournamentId !== null)
        {
            await tournamentFollowUp(await tournaments.advance(tournamentId));
        }
    };

    /** Only a nudge, so a bracket does not wait for the sweep: the sweep is what guarantees it moves. */
    const nudgeTournament = async (matchId: string) =>
    {
        const tournamentId = await tournaments.ofMatch(matchId);

        if (tournamentId !== null)
        {
            await tournamentFollowUp(await tournaments.advance(tournamentId));
        }
    };

    const sweepTournaments = async () =>
    {
        const failed: { tournamentId: string; reason: string }[] = [];

        for (const tournamentId of await tournaments.sweep())
        {
            await tournaments.advance(tournamentId).then(tournamentFollowUp).catch((error: unknown) =>
            {
                failed.push({ tournamentId, reason: error instanceof Error ? error.message : String(error) });
            });
        }

        return { failed };
    };

    const finished = async (matchId: string) =>
    {
        await courtesy('result line', () => declareResult(matchId));
        await courtesy('invite counted', () => countInvites(matchId));
        await courtesy('tournament', () => nudgeTournament(matchId));
    };

    /**
     * Tells whoever the turn passed to, but only where nobody is watching for it.
     *
     * A `turns` table gives a player twenty-four hours, so without this the product's answer to
     * "whose go is it?" is to keep opening the page - which is not a correspondence game, it is a
     * page somebody has to remember. A `live` table gives forty-five seconds and the person is
     * already looking at the board, so a notification per turn there would be pure noise, and the
     * sweep plays the turn of anybody who walked away.
     *
     * The dedupe key is the MATCH rather than the table, because `table:<id>` is what an invite to
     * the same table already uses - and one key shared by two kinds is two different things
     * collapsing into one row that says neither.
     */
    const nudgeTurn = async (load: MatchLoad, actor: string | null) =>
    {
        const room = await table.roomOf(load.match.tableId);

        if (room === null || room.mode !== 'turns')
        {
            return;
        }

        const key = `turn:${ load.match.id }`;
        const seat = load.match.finishedAt === null ? match.turnOf(load.match.game, load.state) : null;
        const next = load.players.find((one) => one.seat === seat);

        for (const one of load.players)
        {
            if (one.user_id !== next?.user_id)
            {
                await retract(one.user_id, 'turn', key);
            }
        }

        if (next === undefined || next.user_id === actor)
        {
            return;
        }

        await tell({
            userId: next.user_id,
            kind: 'turn',
            actorId: null,
            ref: { tableId: load.match.tableId, game: load.match.game },
            dedupeKey: key
        });
    };

    const vaults = vault ?? createVault({
        rpcUrl: config.rpcUrl,
        chainId: config.chainId,
        vault: config.vaultAddress,
        refereeKey: config.refereeKey,
        games: PAID_GAMES
    });

    const vaultAdmin = createVaultAdmin(db, vaults, PAID_GAMES);

    const looksShop = shopChain ?? createShopChain({
        rpcUrl: config.rpcUrl,
        chainId: config.chainId,
        shop: config.shopAddress,
        sellerKey: config.refereeKey
    });

    const orders = createOrderService(db, looksShop, {
        changed: (userIds) => userIds.forEach((userId) => live?.selfChanged(userId, 'shop')),
        gifted: (gift) => courtesy('gift notice', () => tell({
            userId: gift.recipient,
            kind: 'gift',
            actorId: gift.buyer,
            ref: { item: gift.item },
            dedupeKey: `gift:${ gift.order }`
        })),
        unworn: (userId) => courtesy('profile look', () => ringProfile(userId))
    }, owners);

    const shopFunds = createShopMoney(db, looksShop);

    const shownOwners = () => shownOwnersOf(config.adminWallet);

    const team = createStaffService(db, shownOwners);

    const accounts = createPeopleService(db, owners, shownOwners, config.origin, config.adminTelegramId ?? '');

    const desk = createReportsService(db, shownOwners);

    const plays = createPlayService(db, owners, shownOwners);

    const onlineNow = createLiveService(db, shownOwners);

    const notices = createNoticeService(db);
    const seasons = createSeasonService(db);

    const shopAdmin = createShopAdmin(db);

    const inviteAdmin = createInviteAdmin(db, shownOwners);

    const liveNow = async () =>
    {
        const [counts, notice] = await Promise.all([catalogue.live(), notices.current()]);

        return { ...counts, ...(notice === null ? {} : { notice }) };
    };

    const stuckNow = async () =>
    {
        const live = new Set(await plays.stillLive([...stuckMatches.keys()]));

        for (const id of [...stuckMatches.keys()])
        {
            if (!live.has(id))
            {
                stuckMatches.delete(id);
            }
        }

        return stuckMatches;
    };

    const playNow = async () => ({ games: await plays.games(), stuck: (await stuckNow()).size });

    const roleOf = (row: { address: string | null; staff_role: GrantedRole | null }) =>
        isAdminAddress(row.address, config.adminWallet) ? 'owner' as const : row.staff_role;

    /**
     * The owner's other identity: the Telegram account ADMIN_TELEGRAM_ID
     * names. A Telegram Mini App session is a guest session with no wallet
     * to be the admin wallet with, so without this the owner inside Telegram
     * is a stranger to his own admin panel - no shield on his profile, the
     * /admin guards refusing him, the rake report the one door that knew
     * him. The account it names IS the owner, with the owner's role
     * everywhere staff are read; the id is verified by Telegram initData at
     * sign-in, never claimed by the client. Empty, nobody is.
     */
    const telegramOwner = async (userId: string): Promise<boolean> =>
        (config.adminTelegramId ?? '') !== ''
        && (await db.query(
            `select 1 from telegram_accounts where user_id = $1 and telegram_id = $2::bigint`,
            [userId, config.adminTelegramId]
        ) as unknown[]).length > 0;

    const staffOf = async (me: string) =>
    {
        const row = await identity.profileFor(me);
        const held = row === null || row.is_suspended ? null : roleOf(row);
        const role = held === 'owner' || row === null || row.is_suspended
            ? held
            : await telegramOwner(me) ? 'owner' as const : held;

        return row === null || role === null
            ? null
            : { id: row.id, handle: row.handle, role, address: row.address === null ? null : getAddress(row.address) };
    };

    const ableTo = async (me: string, ability: Ability) =>
    {
        const actor = await staffOf(me);

        return actor !== null && may(actor.role, ability) ? actor : null;
    };

    const tournamentView = async (me: string, code: string) =>
    {
        const view = await tournaments.staff.view(me, code);

        return view === null ? null : { ...view, log: await team.ofTournament(view.tournament.id) };
    };

    /** One thing the staff do to a tournament, answered with the page as it now stands. */
    const staffOnTournament = async (me: string, code: string, work: (actor: Actor) => Promise<unknown>) =>
    {
        const actor = await ableTo(me, 'tournaments');

        if (actor === null)
        {
            return null;
        }

        await work(actor);

        return await tournamentView(me, code);
    };

    const stakes = createStakeService(db, vaults, {
        begin: (escrowId) => match.begin(escrowId),

        async began(matchId)
        {
            const load = await match.peek(matchId);

            if (load === null)
            {
                return;
            }

            await courtesy('game push', () => pushMatch(matchId, load.match.rev - 1));
            await courtesy('turn notice', () => nudgeTurn(load, null));
        },

        changed: (tableId, players) => courtesy('table ring', async () =>
        {
            live?.tableChanged(tableId, await table.peopleAt(tableId));

            for (const player of players)
            {
                live?.selfChanged(player, 'vault');
            }
        })
    });

    const tipping = tipsChain ?? createTipsChain({ rpcUrl: config.rpcUrl, chainId: config.chainId, tips: config.tipsAddress });

    const minting = nftChain ?? createNftChain({
        rpcUrl: config.rpcUrl,
        chainId: config.chainId,
        minterKey: config.minterKey,
        looks: config.looksAddress,
        achievements: config.achievementsAddress
    });

    /** Owned looks and legendary achievements mirrored as soulbound tokens on NuraChain. */
    const mirror = createNftService(db, minting);

    /** A confirmed gift's line in its game's table chat: after the gift, which it can never undo. */
    const giftLine = async (donationId: string) =>
    {
        const said = await donationLineOf(db, donationId);

        if (said === null)
        {
            return;
        }

        await chat.post(said.conversationId, 'system', { key: 'chat.line.donation', params: said.params }, null);
        live?.chatChanged(said.conversationId);
    };

    const donations = createDonationService(db, tipping, (me) => stakes.standingOf(me), (tableId, userIds) => table.mayWatch(tableId, userIds), {
        changed: (userIds) => userIds.forEach((userId) => live?.selfChanged(userId, 'donations')),

        async confirmed(gift)
        {
            await courtesy('donation notice', () => tell({
                userId: gift.receiver,
                kind: 'donation',
                actorId: gift.giver,
                ref: { amount: gift.amount },
                dedupeKey: `donation:${ gift.id }`
            }));
            await courtesy('donation line', () => giftLine(gift.id));
        }
    });

    const forecasts = marketsChain ?? createMarketsChain({ rpcUrl: config.rpcUrl, chainId: config.chainId, markets: config.marketsAddress, operatorKey: config.refereeKey });

    const marketsFunds = createMarketsMoney(forecasts);

    const minterDesk = createMintersAdmin(db, minting, courtesy);

    const markets = createMarketService(
        db,
        forecasts,
        ENGINES,
        (me) => stakes.standingOf(me),
        (tableId, userIds) => table.mayWatch(tableId, userIds),
        {
            changed(tableId, userIds)
            {
                for (const userId of new Set([...(tableId === null ? [] : presence?.looking?.(tableId) ?? []), ...userIds]))
                {
                    live?.selfChanged(userId, 'markets');
                }
            }
        }
    );

    const auditors = new Map<Exclude<CheckFamily, 'contract'>, Auditor>();
    const holders = new Map<Holder, () => Promise<Books>>();

    if (vaults.configured)
    {
        auditors.set('escrow', (ask) => stakes.audit(ask));
        holders.set('vault', () => vaults.books());
    }

    if (looksShop.configured)
    {
        auditors.set('order', (ask) => orders.audit(ask));
        holders.set('shop', () => looksShop.books());
    }

    if (tipping.configured)
    {
        auditors.set('donation', (ask) => donations.audit(ask));
    }

    if (forecasts.configured)
    {
        auditors.set('market', (ask) => markets.auditMarkets(ask));
        auditors.set('position', (ask) => markets.auditPositions(ask));
        holders.set('markets', () => forecasts.books());
    }

    if (rewardWallet.configured && reward.audit !== undefined)
    {
        auditors.set('reward', (ask) => reward.audit!(ask));
    }

    const reconciler = createReconciler(db, auditors, holders, { said: (event, fields) => note?.(event, fields, 'warn') });

    const sampleWork = createSampler(db, {
        vault: vaults.configured,
        shop: looksShop.configured,
        gifts: tipping.configured,
        markets: forecasts.configured,
        checks: reconciler.watching.length > 0
    });

    const walkAway = async (me: string, tableId: string, forfeit: boolean) =>
    {
        const before = await mustTable(me, tableId);
        const people = await table.peopleAt(before.id);

        const { walked } = await table.leave(me, before.id, (tx) => match.walkOut(tx, me, before.id, forfeit));

        if (walked !== null)
        {
            await rewardEffects(walked.rewardEffects);
            await courtesy('game push', () => pushMatch(walked.matchId, walked.before));

            const load = await match.peek(walked.matchId);

            if (load !== null)
            {
                await courtesy('turn notice', () => nudgeTurn(load, me));
            }

            if (load !== null && load.match.finishedAt !== null)
            {
                await finished(walked.matchId);
                stakes.kick();
            }
        }

        if (before.conversation_id !== null)
        {
            live?.chatChanged(before.conversation_id, me);
        }
        live?.tableChanged(before.id, people);
    };

    const afterVoid = async (matchId: string, ended: { tableId: string; before: number }) =>
    {
        await courtesy('game push', () => pushMatch(matchId, ended.before));

        const load = await match.peek(matchId);

        if (load !== null)
        {
            await courtesy('turn notice', () => nudgeTurn(load, null));
        }

        await finished(matchId);
        live?.tableChanged(ended.tableId, await table.peopleAt(ended.tableId));
        stakes.kick();
    };

    const reportOf = async (id: string) =>
    {
        const found = await desk.find(id);

        if (found === null)
        {
            return null;
        }

        const [together, history] = await Promise.all([
            desk.together(found.row.by_id, found.row.about_id),
            team.ofReport(id)
        ]);

        return { ...found.report, together, history };
    };

    const personOf = async (handle: string) =>
    {
        const found = await accounts.view(handle);

        if (found === null)
        {
            return null;
        }

        const [history, games, paid, looks, invites] = await Promise.all([
            team.about(found.id, null),
            match.history(found.id, null),
            vaults.configured ? stakes.games(found.id, null) : { games: [] },
            shopAdmin.looksOf(found.id),
            inviteAdmin.ofPerson(found.id)
        ]);

        return {
            ...found.person,
            history: history.rows,
            ...(history.cursor === undefined ? {} : { historyCursor: history.cursor }),
            games: games.matches,
            paidGames: paid.games,
            looks,
            invites
        };
    };

    const logged = (events: { rev: number; seat: number; at: Date; log: MatchEventLog['log'] }[]): MatchEventLog[] =>
        events.map((entry) => ({ rev: entry.rev, seat: entry.seat, at: entry.at.toISOString(), log: entry.log }));

    const played = async (
        me: string,
        matchId: string,
        want: { play: MatchPlay | null; key: string; rev?: number }
    ): Promise<{ match: MatchView; applied: 'now' | 'already' | 'stale'; events: MatchEventLog[] }> =>
    {
        const answer = await match.act(me, matchId, want);

        if (answer.applied === 'now')
        {
            await rewardEffects(answer.rewardEffects);
            await courtesy('game push', () => pushMatch(matchId, answer.before));
            await courtesy('turn notice', () => nudgeTurn(answer.load, me));

            if (answer.load.match.finishedAt !== null)
            {
                await finished(matchId);
                live?.tableChanged(answer.load.match.tableId, await table.peopleAt(answer.load.match.tableId));
                stakes.kick();
            }
        }

        const since = want.rev === undefined ? null : await match.since(me, matchId, want.rev);

        return { match: asMatch(answer.load), applied: answer.applied, events: since === null ? [] : logged(since.events) };
    };

    const TIDY: Record<string, string> = {
        nonces: `delete from siwe_nonces where expires_at < now() - interval '1 day'`,
        recoveryNonces: `delete from recovery_nonces where expires_at < now() - interval '1 day'`,
        sessions: `delete from sessions
                    where expires_at < now() - interval '30 days'
                       or revoked_at < now() - interval '30 days'`,
        pushes: `delete from push_subscriptions where failed_at is not null`
    };

    const otherServers = async () =>
        (await db.query<{ others: number }[]>(
            `select count(distinct application_name)::int as others
               from pg_stat_activity
              where datname = current_database()
                and application_name like 'baziche %'
                and application_name <> current_setting('application_name')`
        ))[0].others;

    const tidy = async () =>
    {
        const gone: Record<string, number> = {};

        for (const [what, sql] of Object.entries(TIDY))
        {
            gone[what] = affectedBy(await db.query(sql));
        }

        return gone;
    };

    const sweepTurns = async (forMs: number): Promise<TurnSweep> =>
    {
        const until = Date.now() + forMs;
        const stuck: TurnSweep['stuck'] = [];
        let played = 0;

        while (Date.now() < until)
        {
            const expired = await match.expireNext();

            if (expired === null)
            {
                break;
            }

            if (!expired.played)
            {
                stuck.push({ matchId: expired.matchId, game: expired.game, reason: expired.reason });

                if (!stuckMatches.has(expired.matchId))
                {
                    stuckMatches.set(expired.matchId, { since: new Date(), kind: stuckKindOf(expired.reason) });
                }

                continue;
            }

            stuckMatches.delete(expired.matchId);
            played += 1;
            await rewardEffects(expired.rewardEffects);
            await courtesy('game push', () => pushMatch(expired.matchId, expired.before));

            const load = await match.peek(expired.matchId);

            if (load === null)
            {
                continue;
            }

            await courtesy('turn notice', () => nudgeTurn(load, null));

            if (load.match.finishedAt !== null)
            {
                await finished(expired.matchId);
                live?.tableChanged(load.match.tableId, await table.peopleAt(load.match.tableId));
                stakes.kick();
            }
        }

        return { played, stuck };
    };

    let struck: ReadonlySet<string> = new Set<string>();

    const stuckMatches = new Map<string, Stuck>();

    const sweepTables = async (): Promise<TableSweep> =>
    {
        const waiting = await table.waitingSeats(WAITING_SEATS);
        const around = here(waiting.map((seat) => seat.userId));
        const { vacate, next } = strikes(struck, waiting.filter((seat) => !around.has(seat.userId)));
        const failed: TableSweep['failed'] = [];
        let stoodUp = 0;
        let closed = 0;

        struck = next;

        for (const seat of vacate)
        {
            const gone = await table.vacate(seat.tableId, seat.userId, here).catch((error: unknown) =>
            {
                failed.push({ tableId: seat.tableId, reason: error instanceof Error ? error.message : String(error) });

                return null;
            });

            if (gone === null)
            {
                continue;
            }

            stoodUp += 1;
            closed += gone.closed ? 1 : 0;

            await courtesy('table ring', async () =>
            {
                if (gone.conversationId !== null)
                {
                    live?.chatChanged(gone.conversationId, seat.userId);
                }
                live?.tableChanged(seat.tableId, [...await table.peopleAt(seat.tableId), seat.userId]);
            });
        }

        let idle = 0;

        for (const tableId of await table.idle(IDLE_TABLES))
        {
            const shut = await table.retire(tableId).catch((error: unknown) =>
            {
                failed.push({ tableId, reason: error instanceof Error ? error.message : String(error) });

                return null;
            });

            if (shut === null)
            {
                continue;
            }

            idle += 1;

            await courtesy('table ring', async () =>
            {
                if (shut.conversationId !== null)
                {
                    live?.chatChanged(shut.conversationId);
                }
                live?.tableChanged(tableId, await table.peopleAt(tableId));
            });
        }

        return { stoodUp, closed, idle, failed };
    };

    const peers = createPeerDevices(db);
    const epochs = createEpochService(db);
    const recovery = createRecoveryService(db);

    /**
     * Tells every room this account is in that its recipient set has moved.
     *
     * A doorbell and nothing more, exactly like the rest of `nura-rt/v1`: the frame says the
     * conversation changed and each client re-reads it through the route that already exists. There
     * is no key here to hand anybody - this server holds none - so the only thing it can do about a
     * membership change is make sure nobody misses it.
     */
    const ringRooms = async (userId: string) =>
    {
        if (live === undefined)
        {
            return;
        }

        live.selfChanged(userId, 'devices');

        for (const conversationId of await chat.seatedIn(userId))
        {
            live.chatChanged(conversationId);
        }
    };

    const ringShared = async (me: string, other: string) =>
    {
        if (live === undefined)
        {
            return;
        }

        const theirs = new Set(await chat.seatedIn(other));

        for (const conversationId of await chat.seatedIn(me))
        {
            if (theirs.has(conversationId))
            {
                live.chatChanged(conversationId, me, other);
            }
        }
    };

    const ringProfile = async (userId: string) =>
    {
        if (live === undefined)
        {
            return;
        }

        const [edges, requests] = await Promise.all([social.edgesFor(userId), social.requests(userId)]);
        const parties = [...requests.incoming, ...requests.outgoing].map((request) => request.from_user === userId ? request.to_user : request.from_user);

        live.selfChanged(userId, 'profile');
        live.socialChanged(userId, ...(edges?.friends ?? []), ...parties);

        for (const conversationId of await chat.seatedIn(userId))
        {
            live.chatChanged(conversationId);
        }

        for (const row of await group.mine(userId))
        {
            await ring(row);
        }

        for (const row of await table.mine(userId))
        {
            await ringTable(row);
        }
    };

    /**
     * Folds the join back into one entry per member.
     *
     * The LEFT JOIN gives one row per (member, device) and one null-device row for a member with
     * none. Grouping here rather than in SQL keeps the empty case obvious: the member is created
     * with an empty array the first time their handle is seen, and a null device id simply adds
     * nothing to it.
     */
    const asConversationDevices = (rows: PeerDeviceRow[]): ConversationDevices =>
    {
        const byHandle = new Map<string, ConversationDevices['members'][number]>();

        for (const row of rows)
        {
            let member = byHandle.get(row.handle);
            if (member === undefined)
            {
                member = {
                    accountId: row.account_id,
                    handle: row.handle,
                    ...(row.wallet_address === null ? {} : { address: row.wallet_address }),
                    devices: []
                };
                byHandle.set(row.handle, member);
            }

            // Every proof field is non-null together by CHECK constraint, so one test covers the
            // set; the casts are the compiler catching up with what the database already refuses.
            if (row.device_id !== null && row.attested !== null && row.attested_address !== null)
            {
                member.devices.push({
                    id: row.device_id,
                    exchangeKey: row.exchange_key!,
                    signingKey: row.signing_key!,
                    attested: row.attested,
                    address: row.attested_address,
                    message: row.attested_message!,
                    signature: row.attested_signature!
                });
            }
        }

        return { members: [...byHandle.values()] };
    };

    const device = createDeviceService(db, {
        origin: config.origin,
        chainId: config.chainId,
        rpcUrl: config.rpcUrl
    });

    /**
     * A device as the browser reads it.
     *
     * Both public keys go out, because the client re-derives the id from them on every read and a
     * row it cannot check is a row it has to take on trust. `revoked` is a boolean rather than the
     * timestamp behind it: a date on the wire is a date somebody eventually displays in the wrong
     * timezone.
     */
    const asDevice = (row: DeviceRow): Device => ({
        id: row.id,
        label: row.label,
        exchangeKey: row.exchange_key,
        signingKey: row.signing_key,
        attested: row.attested,
        revoked: row.revoked_at !== null,
        createdAt: row.created_at.toISOString(),
        ...(row.last_seen_at === null ? {} : { lastSeenAt: row.last_seen_at.toISOString() })
    });

    const chain = createChainProfiles({
        rpcUrl: config.rpcUrl,
        registry: config.profileRegistry,
        lens: config.profileLens
    });

    /** What the reader's profile on the chain is asked to hold: what this server holds of them. */
    const profileWrite = async (userId: string) =>
    {
        const row = await identity.profileFor(userId);

        if (row === null || row.address === null)
        {
            return null;
        }

        const calls = await chain.publish({
            address: row.address,
            displayName: row.display_name,
            bio: row.bio,
            avatar: row.avatar ?? '',
            record: recordValue(await achieve.recordOf(row.handle))
        });

        return { owner: getAddress(row.address), calls };
    };

    const sponsorship = createProfileSponsorship(
        db,
        sponsorChain ?? createProfileSponsor({ rpcUrl: config.rpcUrl, chainId: config.chainId, registry: config.profileRegistry, sponsorKey: config.sponsorKey }),
        async (userId) =>
        {
            const write = await profileWrite(userId);
            const [call] = write?.calls ?? [];

            return write === null || call === undefined ? null : { owner: write.owner, to: getAddress(call.to), data: call.data as Hex };
        }
    );

    const nfts = createNftReader({ rpcUrl: config.rpcUrl, explorerApi: config.explorerApi });


    const gramNetwork = config.tonNetwork === 'mainnet' ? 'mainnet' as const : 'testnet' as const;
    const gramTiers = stakeTiersOf(config.gramStakeTiers || DEFAULT_STAKE_TIERS_GRAM)
        ?? stakeTiersOf(DEFAULT_STAKE_TIERS_GRAM) as bigint[];
    const gramRakeBps = config.gramRakeBps ? Number(config.gramRakeBps) : DEFAULT_RAKE_BPS;
    const gramNanoOr = (text: string | undefined, fallback: string): bigint =>
        gramDecimalToNano(text || fallback) ?? gramDecimalToNano(fallback) as bigint;

    const gram = createGramService(db, {
        origin: config.origin,
        network: gramNetwork,
        houseWallet: config.tonHouseWallet ?? '',
        apiUrl: config.tonApiUrl ?? '',
        apiKey: config.tonApiKey ?? '',
        minDepositNano: gramToNano(config.tonDepositMinGram ?? ''),
        confirmSeconds: secondsOr(config.tonDepositConfirmSeconds ?? '', 30),
        stakeTiersNano: gramTiers.map((tier) => tier.toString()),
        rakeBps: gramRakeBps,
        welcomeBonusNano: gramNanoOr(config.gramWelcomeBonus, DEFAULT_WELCOME_BONUS_GRAM),
        gates: gramGates,
        note
    });

    const gramBetting = createGramBetting(db, {
        network: gramNetwork,
        houseWallet: config.tonHouseWallet ?? '',
        stakeTiersNano: gramTiers,
        rakeBps: gramRakeBps,
        apiKey: config.tonApiKey ?? '',
        note
    }, { deal: (tx, tableId) => match.dealIn(tx, tableId) });

    const gramWithdrawals = createGramWithdrawals(db, {
        network: gramNetwork,
        minNano: gramNanoOr(config.gramWithdrawMin, '0.1'),
        feeNano: gramNanoOr(config.gramWithdrawFee, '0.01'),
        depositGateNano: gramGates.depositGateNano,
        wagerMultiplierBps: gramGates.wagerMultiplierBps,
        sender: () => houseWalletSender({
            mnemonic: config.tonHouseWalletMnemonic ?? '',
            version: (config.tonHouseWalletVersion || 'v5r1') as HouseWalletVersion,
            network: gramNetwork,
            houseWallet: config.tonHouseWallet ?? '',
            apiUrl: config.tonApiUrl ?? '',
            apiKey: config.tonApiKey ?? ''
        }),
        note
    });

    const gramGrants = createGramGrants(db, { network: gramNetwork, gates: gramGates, note });

    const casino = createCasino(db, {
        network: gramNetwork,
        houseWallet: config.tonHouseWallet ?? '',
        apiKey: config.tonApiKey ?? '',
        minBetNano: gramNanoOr(config.casinoMinBet, '0.01'),
        maxBetNano: gramNanoOr(config.casinoMaxBet, '1'),
        maxPayoutNano: gramNanoOr(config.casinoMaxPayout, '20'),
        fallbackCoverNano: config.casinoFallbackCover
            ? gramNanoOr(config.casinoFallbackCover, '5')
            : DEFAULT_CASINO_FALLBACK_COVER_NANO,
        gates: gramGates,
        note
    });

    const identity = createIdentityService(db, {
        origin: config.origin,
        chainId: config.chainId,
        rpcUrl: config.rpcUrl,
        sessionTtlSeconds: SESSION_TTL_SECONDS,
        vault: config.vaultAddress,
        telegramBotToken: config.telegramBotToken,
        note
    });

    const present = async (row: {
        id: string;
        handle: string;
        display_name: string;
        bio: string;
        avatar: string | null;
        hue: number;
        is_minor: boolean;
        address: string | null;
        created_at: Date;
        staff_role: GrantedRole | null;
    } & ProfileLooks): Promise<Account> =>
    {
        const held = roleOf(row);
        // The Telegram owner reads as the owner here too, so his profile
        // draws the admin shield and the /admin guards let him in; see
        // `telegramOwner` where staff are read.
        const role = held === 'owner' ? held : await telegramOwner(row.id) ? 'owner' as const : held;

        return {
            id: row.id,
            handle: row.handle,
            displayName: row.display_name,
            bio: row.bio,
            ...(row.avatar === null ? {} : { avatar: row.avatar }),
            hue: row.hue,
            isMinor: row.is_minor,
            joinedAt: row.created_at.toISOString(),
            address: row.address ?? undefined,
            ...(role === null ? {} : { staff: role }),
            ...worn('deco', row.deco),
            ...worn('nameplate', row.nameplate),
            ...worn('theme', row.theme),
            ...worn('effect', row.effect)
        };
    };

    /**
     * A person, with what the viewer may not know REMOVED rather than flagged.
     *
     * `lastSeenAt` is the only field privacy touches today, and it is omitted - not nulled, not
     * sent with a "don't show this" flag - because a payload the client has to be trusted to
     * filter is a payload one component forgets to filter. If it is not in the JSON, no render
     * path can leak it.
     */
    /** Copies of reports as the group's staff are shown them: the person reported, what was said, never who filed it. */
    const copiesFor = async (me: string, rows: ReportCopyRow[]) =>
    {
        const viewer = await social.person(me);
        const people = new Map((await social.peopleOf(rows.map((row) => row.against))).map((row) => [row.id, row]));
        const friends = new Set((await social.friends(me)).map((row) => row.id));

        return rows.flatMap((row) =>
        {
            const person = people.get(row.against);

            return person === undefined || viewer === null
                ? []
                : [{
                    id: row.id,
                    person: seenBy(viewer, person, friends.has(person.id) ? 'friend' : 'none'),
                    category: row.category,
                    at: row.created_at.toISOString(),
                    state: row.state,
                    said: saidOf(row.disclosed),
                    ...(row.line === null ? {} : { line: row.line }),
                    ...(row.closed_by === null ? {} : { closedBy: row.closed_by }),
                    ...(row.closed_at === null ? {} : { closedAt: row.closed_at.toISOString() })
                }];
        });
    };

    const seenBy = (viewer: PersonRow, row: PersonRow, relation: Parameters<typeof maySeeOnline>[2]) =>
    {
        const summary: PersonSummary = {
            // The handle, not the uuid. The browser keys people by handle - it is the public
            // identifier, it is what the URL carries, and it is what a message's author is - so
            // the wire says the same thing everywhere rather than two names for one person.
            id: row.handle,
            handle: row.handle,
            displayName: row.display_name,
            bio: row.bio,
            ...(row.avatar === null ? {} : { avatar: row.avatar }),
            hue: row.hue,
            isMinor: row.is_minor,
            ...worn('deco', row.deco),
            ...worn('nameplate', row.nameplate)
        };

        if (row.last_seen_at !== null && maySeeOnline(social.partyOf(viewer), social.partyOf(row), relation))
        {
            summary.lastSeenAt = row.last_seen_at.toISOString();
        }
        return summary;
    };

    return {
        jobs: {
            sweepTurns,
            sweepTables,
            sweepTournaments,
            sweepStakes: (forMs) => stakes.sweep(forMs),
            sweepShop: (forMs) => orders.sweep(forMs),
            sweepDonations: (forMs) => donations.sweep(forMs),
            sweepGramDeposits: () => gram.sweepDeposits(),
            sweepGramWithdrawals: () => gramWithdrawals.sweep(),
            sweepMarkets: (forMs) => markets.sweep(forMs),
            sweepRewards: (forMs) => reward.sweep(forMs),
            sweepNfts: () => mirror.pass(),
            reconcile: (forMs) => reconciler.sweep(forMs),
            sample: sampleWork,
            waiting: () => table.waitingByGame(),
            otherServers,
            tidy,
            liftSuspensions: () => accounts.expireDue(),

            async sweepCalls()
            {
                const { missed, ended } = await calls.sweep();

                for (const row of [...missed, ...ended])
                {
                    await afterCall(row);
                }

                for (const [callId, at] of rung)
                {
                    if (Date.now() - at > 2 * RING_SECONDS * 1000)
                    {
                        rung.delete(callId);
                    }
                }

                return { missed: missed.length, ended: ended.length };
            },

            emptyCallRooms: () => calls.emptyRooms(),

            async callMoved(userId, room, here)
            {
                const voiceChat = await calls.moved(userId, room, here);

                if (voiceChat !== null)
                {
                    live?.voiceChatChanged(voiceChat);
                }
            }
        },

        async pulse()
        {
            const [counts, watching] = await Promise.all([liveNow(), table.watchingMark()]);

            return { games: counts.games, watching, ...(counts.notice === undefined ? {} : { notice: counts.notice }) };
        },

        meta: {
            info: () => ({ wire: 'nura-e2ee/v1', env: config.env })
        },

        catalogue: { ...catalogue, live: liveNow },

        identity: {
            secureCookies,

            async principal(request)
            {
                const token = readSessionToken(request, secureCookies);
                const who = token === null ? null : await identity.principalFor(token);

                if (who !== null)
                {
                    live?.seen(who.userId);
                }

                return who;
            },

            async ended(request)
            {
                const token = readSessionToken(request, secureCookies);

                return token === null ? null : await identity.endedFor(token);
            },

            async me(userId)
            {
                const row = await identity.profileFor(userId);
                return row === null ? null : await present(row);
            },

            async challenge(address, deviceId)
            {
                if (deviceId !== undefined && !isDeviceId(deviceId))
                {
                    throw new BadRequestError('That is not a device id.');
                }
                const named = deviceId !== undefined && !(await device.liveFor(address, deviceId)) ? deviceId : undefined;
                return identity.challenge(address, named);
            },

            async signInWithWallet(input)
            {
                const result = await identity.signInWithWallet(input);
                const { userId, sessionId } = result.principal;

                if (result.created)
                {
                    await courtesy('referral', async () =>
                    {
                        const inviterId = await invites.refer(userId, input.invite);

                        if (inviterId !== null)
                        {
                            await tell({ userId: inviterId, kind: 'invite-joined', actorId: userId, ref: {}, dedupeKey: `invite-joined:${ userId }` });
                        }
                    });
                }

                if (input.device !== undefined && namesDevice(result.proof.message, input.device.id))
                {
                    try
                    {
                        await device.enrol(userId, sessionId, { ...input.device, userAgent: input.userAgent }, result.proof);
                        await ringRooms(userId);
                    }
                    catch (error)
                    {
                        if (!(error instanceof ConflictError))
                        {
                            throw error;
                        }
                    }
                }

                const row = await identity.profileFor(userId);
                return { token: result.token, account: await present(row!) };
            },

            async signInWithTelegram(input)
            {
                const result = await identity.signInWithTelegram(input);
                const row = await identity.profileFor(result.principal.userId);
                return { token: result.token, account: await present(row!) };
            },

            noteTelegramLaunch(diagnostic)
            {
                identity.noteTelegramLaunch(diagnostic);
            },

            async signOut(sessionId)
            {
                await identity.signOut(sessionId);
                live?.sessionsRevoked([sessionId]);
            },

            async signOutEverywhere(userId)
            {
                const ended = await identity.signOutEverywhere(userId);

                await courtesy('letting go of push subscriptions', () => notify.forgetReach(userId));
                live?.sessionsRevoked(ended);
                return ended.length;
            },
            async claimHandle(userId, handle)
            {
                const claimed = await identity.claimHandle(userId, handle);
                live?.edgesChanged(userId);
                await ringProfile(userId);
                return claimed;
            },

            async setProfile(userId, input)
            {
                const row = await identity.setProfile(userId, input);
                await ringProfile(userId);
                return await present(row);
            },

            async uploadAvatar(data)
            {
                return { url: await identity.uploadAvatar(data) };
            },

            avatar: (hash) => identity.avatar(hash)
        },

        vault: {
            state: (me) => stakes.state(me),
            accept: (me) => stakes.accept(me),
            rest: (me, days) => stakes.rest(me, days),
            deposit: (me, amount) => stakes.deposit(me, amount),
            withdraw: (me, amount) => stakes.withdraw(me, amount),
            games: (me, cursor) => stakes.games(me, cursor),
            reclaim: (me, escrowId) => stakes.reclaim(me, escrowId)
        },

        gram: {
            state: (me) => gram.state(me),
            challenge: (me) => gram.challenge(me),
            link: (me, input) => gram.link(me, input),
            depositInfo: (me) => gram.depositInfo(me),
            checkDeposits: (me) => gram.checkDeposits(me),
            withdrawInfo: (me) => gramWithdrawals.withdrawInfo(me),
            withdraw: (me, input) => gramWithdrawals.withdraw(me, input),
            history: (me) => gramWithdrawals.history(me),
            noteClientDiagnostic: (diagnostic) => gram.noteClientDiagnostic(diagnostic)
        },

        casino: {
            state: (me) => casino.state(me),
            setClientSeed: (me, input) => casino.setClientSeed(me, input),
            slots: (me, input) => casino.slots(me, input),
            roulette: (me, input) => casino.roulette(me, input),
            blackjack: (me, input) => casino.blackjack(me, input),
            blackjackAction: (me, roundId, input) => casino.blackjackAction(me, roundId, input),
            crash: (me, input) => casino.crash(me, input),
            crashState: (me, roundId) => casino.crashState(me, roundId),
            crashCashout: (me, roundId, input) => casino.crashCashout(me, roundId, input),
            history: (me) => casino.history(me)
        },

        invites: {
            summary: async (me) => linked(await invites.summary(me)),

            renew: async (me) => linked(await invites.renew(me)),

            people: (me, cursor) => invites.people(me, cursor),

            board: (me) => invites.board(me),

            listed: (me) => invites.listed(me),

            list: (me, on) => invites.list(me, on),

            async earnings(me)
            {
                const row = vaults.configured ? await identity.profileFor(me) : null;

                if (row === null || row.address === null)
                {
                    return { tables: false as const };
                }

                const [earned, share, terms] = await Promise.all([vaults.earned(getAddress(row.address)), vaults.share(), vaults.terms()]);

                return { tables: true as const, share, fee: terms.fee, earned: earned.toString() };
            },

            /** A link's page shows its inviter only where their public profile would, so a minor's link works with no face. */
            async card(code)
            {
                const owner = await invites.ownerOf(code);
                const person = owner === null ? null : await social.person(owner.userId);

                if (person === null)
                {
                    throw noInvite();
                }

                return person.is_minor ? {} : {
                    inviter: {
                        handle: person.handle,
                        displayName: person.display_name,
                        ...(person.avatar === null ? {} : { avatar: person.avatar }),
                        hue: person.hue,
                        ...worn('deco', person.deco)
                    }
                };
            },

            visit: (code, visitor, viewer) => invites.visit(code, visitor, viewer)
        },

        reward: {
            async state(me)
            {
                const state = await reward.state(me);

                return {
                    ...state,
                    ladder: state.ladder.map(({ look, ...rest }) => look === undefined ? rest : { ...rest, look })
                };
            },
            async checkIn(me)
            {
                const [payload, state] = await Promise.all([reward.checkIn(me), reward.state(me)]);
                const next = {
                    ...state,
                    claimable: payload.claimed === false && state.claimable,
                    ladder: state.ladder.map(({ look, ...rest }) => look === undefined ? rest : { ...rest, look })
                };

                live?.selfChanged(me, 'rewards');
                return next;
            },
            async claimQuest(me, period, id)
            {
                const result = await reward.claimQuest(me, period, id);
                if (result.claimed)
                {
                    live?.selfChanged(me, 'rewards');
                }
                return result;
            },
            async withdraw(me)
            {
                const result = await reward.withdraw(me);
                if (result.status !== 'none')
                {
                    live?.selfChanged(me, 'rewards');
                }
                return result;
            },
            async history(me, cursor)
            {
                const rows = await db.query(
                    `select id, source, amount, created_at as at, source_key as note
                     from reward_grants where user_id = $1 order by created_at desc limit 25`,
                    [me]
                );

                const items = rows.map((row: { id: string; source: string; amount: string; at: Date; note: string }) =>
                {
                    const kind = row.source === 'checkin' ? 'check-in' : row.source === 'bonus' ? 'bonus' : 'quest';
                    return {
                        id: row.id,
                        kind,
                        at: row.at.toISOString(),
                        amount: Number(row.amount),
                        note: row.note
                    };
                });

                return {
                    items,
                    hasMore: false,
                    ...(cursor === null || cursor === undefined ? {} : { cursor })
                };
            },
            async claimAll(me)
            {
                const result = await reward.claimAll(me);
                if (result.claimed.length > 0)
                {
                    live?.selfChanged(me, 'rewards');
                }
                return result;
            },
            async activity(me)
            {
                return await reward.activity(me);
            }
        },

        shop: {
            collection: (me) => shop.collection(me),

            async choose(me, slot, item)
            {
                const chosen = await shop.choose(me, slot, item);

                live?.selfChanged(me, 'shop');

                // A look on the profile is drawn wherever the person is, so everybody who draws them hears of it.
                if (slot.startsWith('profile.'))
                {
                    await courtesy('profile look', () => ringProfile(me));
                }

                return chosen;
            },

            state: (me) => orders.state(me),
            balance: (me) => orders.balance(me),
            order: (me, item, recipient) => orders.order(me, item, recipient),
            purchase: (me, item, recipient) => orders.purchase(me, item, recipient),
            orders: (me, cursor) => orders.orders(me, cursor),
            one: (me, id) => orders.one(me, id),
            sent: (me, id, hash) => orders.sent(me, id, hash),
            earnings: (me) => orders.earnings(me),
            claim: (me) => orders.claim(me)
        },

        donate: {
            state: (me) => donations.state(me),
            accept: (me, on) => donations.accept(me, on),
            players: (me, matchId) => donations.players(me, matchId),
            prepare: (me, input) => donations.prepare(me, input),
            one: (me, id) => donations.one(me, id),
            sent: (me, id, hash) => donations.sent(me, id, hash),
            history: (me, side, cursor) => donations.history(me, side, cursor)
        },

        markets: {
            state: (me) => markets.state(me),
            disclose: (me) => markets.disclose(me),
            view: (me, matchId) => markets.view(me, matchId),
            place: (me, marketId, input) => markets.place(me, marketId, input),
            one: (me, id) => markets.one(me, id),
            sent: (me, id, hash) => markets.sent(me, id, hash),
            positions: (me, cursor) => markets.positions(me, cursor),
            claim: (me, ids) => markets.claim(me, ids),
            claimSent: (me, hash, ids) => markets.claimSent(me, hash, ids)
        },

        admin: {
            async vault(me)
            {
                const actor = await ableTo(me, 'money');

                return actor === null || actor.address === null ? null : await vaultAdmin.standing(actor.address);
            },

            async fee(me, feeBps)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await vaultAdmin.fee(actor.address, feeBps);
            },

            async share(me, shareBps)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await vaultAdmin.share(actor.address, shareBps);
            },

            async gameFee(me, game, feeBps)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await vaultAdmin.gameFee(actor.address, game, feeBps);
            },

            async referee(me, address)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await vaultAdmin.referee(actor.address, address);
            },

            async ceiling(me, amount)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await vaultAdmin.ceiling(actor.address, amount);
            },

            async fees(me, amount)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await vaultAdmin.fees(actor.address, amount);
            },

            async pause(me, paused)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await vaultAdmin.pause(actor.address, paused);
            },

            async staff(me)
            {
                return await ableTo(me, 'staff') === null ? null : await team.list();
            },

            async setStaff(me, input)
            {
                const actor = await ableTo(me, 'staff');

                return actor === null ? null : await team.set(actor, input.handle, input.role, input.reason);
            },

            async log(me, query)
            {
                return await ableTo(me, 'log') === null
                    ? null
                    : await team.log({
                        ...(query.staff === undefined ? {} : { staff: query.staff }),
                        ...(query.person === undefined ? {} : { person: query.person }),
                        ...(query.kind === undefined ? {} : { kind: query.kind })
                    }, query.cursor ?? null);
            },

            async people(me, query)
            {
                return await ableTo(me, 'people') === null
                    ? null
                    : await accounts.find({
                        ...(query.q === undefined ? {} : { q: query.q }),
                        ...(query.list === undefined ? {} : { list: query.list }),
                        ...(query.cursor === undefined ? {} : { cursor: query.cursor })
                    });
            },

            async person(me, handle)
            {
                return await ableTo(me, 'people') === null ? null : await personOf(handle);
            },

            async history(me, handle, cursor)
            {
                const id = await ableTo(me, 'people') === null ? null : await accounts.idOf(handle);

                return id === null ? null : await team.about(id, cursor);
            },

            async note(me, handle, input)
            {
                const actor = await ableTo(me, 'people');

                if (actor === null)
                {
                    return null;
                }

                await accounts.note(actor, handle, input.text);
                return await personOf(handle);
            },

            async suspend(me, handle, input)
            {
                const actor = await ableTo(me, 'people');

                if (actor === null)
                {
                    return null;
                }

                const target = await accounts.reachable(actor, handle);

                for (const seat of await table.mine(target.id))
                {
                    await courtesy('suspension forfeit', () => walkAway(target.id, seat.id, true));
                }

                const { id, sessions } = await accounts.suspend(actor, handle, { days: input.days ?? null, category: input.category, reason: input.reason });

                live?.sessionsRevoked(sessions);
                await recall(id);
                await courtesy('letting go of push subscriptions', () => notify.forgetReach(id));

                return await personOf(handle);
            },

            async lift(me, handle, input)
            {
                const actor = await ableTo(me, 'people');

                if (actor === null)
                {
                    return null;
                }

                await accounts.lift(actor, handle, input.reason);
                return await personOf(handle);
            },

            async clear(me, handle, input)
            {
                const actor = await ableTo(me, 'people');

                if (actor === null)
                {
                    return null;
                }

                const { id, changed } = await accounts.clear(actor, handle, input.part, input.reason);

                if (changed)
                {
                    await courtesy('profile cleared', () => ringProfile(id));
                }

                return await personOf(handle);
            },

            async signOut(me, handle, input)
            {
                const actor = await ableTo(me, 'people');

                if (actor === null)
                {
                    return null;
                }

                const { id, sessions } = await accounts.signOut(actor, handle, input.reason);

                if (sessions.length > 0)
                {
                    live?.sessionsRevoked(sessions);
                    await courtesy('letting go of push subscriptions', () => notify.forgetReach(id));
                }

                return await personOf(handle);
            },

            async minor(me, handle, input)
            {
                const actor = await ableTo(me, 'people');

                if (actor === null)
                {
                    return null;
                }

                const { id, changed } = await accounts.minor(actor, handle, input.minor, input.reason);

                if (input.minor)
                {
                    for (const seat of await table.mine(id))
                    {
                        if (seat.stake !== null && seat.match_id === null)
                        {
                            await courtesy('paid table left', () => walkAway(id, seat.id, false));
                        }
                    }

                    for (const { matchId, ended } of await plays.voidPaid(actor, id, input.reason, match.voidIn))
                    {
                        await afterVoid(matchId, ended);
                    }
                }

                if (changed)
                {
                    await courtesy('party revalidate', () => party.revalidate(id));
                    live?.edgesChanged(id);
                    live?.selfChanged(id, 'vault');
                    await courtesy('profile changed', () => ringProfile(id));
                }

                return await personOf(handle);
            },

            async deleteAccount(me, handle, input)
            {
                const actor = await ableTo(me, 'deleteAccount');

                if (actor === null)
                {
                    return null;
                }

                const { id, handle: gone, sessions } = await accounts.remove(actor, handle, input.reason);

                live?.sessionsRevoked(sessions);
                live?.edgesChanged(id);
                await courtesy('letting go of push subscriptions', () => notify.forgetReach(id));

                return { handle: gone };
            },

            async reports(me, query)
            {
                return await ableTo(me, 'reports') === null ? null : await desk.queue(query.status ?? 'received', query.cursor ?? null);
            },

            async reportsWaiting(me)
            {
                return await ableTo(me, 'reports') === null ? null : { count: await desk.waiting() };
            },

            async report(me, id)
            {
                return await ableTo(me, 'reports') === null ? null : await reportOf(id);
            },

            async reportVoice(me, id)
            {
                return await ableTo(me, 'reports') === null ? null : await desk.voiceOf(id);
            },

            async reportFile(me, id)
            {
                return await ableTo(me, 'reports') === null ? null : await desk.fileOf(id);
            },

            async review(me, id, input)
            {
                const actor = await ableTo(me, 'reports');
                const found = actor === null ? null : await desk.find(id);

                if (actor === null || found === null)
                {
                    return null;
                }

                await accounts.reachable(actor, found.row.about_handle);

                if (await desk.review(actor, id, input.outcome, input.reason))
                {
                    live?.socialChanged(found.row.by_id);
                }

                return await reportOf(id);
            },

            async play(me)
            {
                return await ableTo(me, 'play') === null ? null : await playNow();
            },

            async switchGame(me, game, input)
            {
                const actor = await ableTo(me, 'play');
                const changed = actor === null ? null : await plays.switchGame(actor, game, input.on, input.reason);

                if (changed === null)
                {
                    return null;
                }

                if (changed)
                {
                    live?.catalogueChanged();
                }

                return await playNow();
            },

            async liveMatches(me, query)
            {
                return await ableTo(me, 'play') === null
                    ? null
                    : await plays.matches(query.list ?? 'all', query.game ?? null, query.cursor ?? null, await stuckNow());
            },

            async waitingTables(me, query)
            {
                return await ableTo(me, 'play') === null ? null : await plays.tables(query.game ?? null, query.cursor ?? null);
            },

            async voidMatch(me, id, input)
            {
                const actor = await ableTo(me, 'play');
                const ended = actor === null ? null : await plays.voidMatch(actor, id, input.reason, match.voidIn);

                if (ended === null)
                {
                    return null;
                }

                await afterVoid(id, ended);

                return await playNow();
            },

            async tournaments(me, query)
            {
                return await ableTo(me, 'tournaments') === null ? null : { tournaments: await tournaments.staff.list(query, ADMIN_TOURNAMENTS) };
            },

            async tournament(me, code)
            {
                return await ableTo(me, 'tournaments') === null ? null : await tournamentView(me, code);
            },

            cancelTournament: (me, code, input) => staffOnTournament(me, code, async (actor) =>
            {
                await tournamentFollowUp(await tournamentStaff.cancel(actor, code, input.reason));
            }),

            startTournament: (me, code, input) => staffOnTournament(me, code, async (actor) =>
            {
                await tournamentFollowUp(await tournamentStaff.start(actor, code, input.reason));
            }),

            moveTournament: (me, code, input) => staffOnTournament(me, code, (actor) => tournamentStaff.move(actor, code, input.startsAt, input.reason)),

            featureTournament: (me, code, input) => staffOnTournament(me, code, (actor) => tournamentStaff.feature(actor, code, input.on, input.reason)),

            hideTournament: (me, code, input) => staffOnTournament(me, code, (actor) => tournamentStaff.hide(actor, code, input.on, input.reason)),

            removeFromTournament: (me, code, input) => staffOnTournament(me, code, async (actor) =>
            {
                const out = await tournamentStaff.remove(actor, code, input.player, input.reason);

                // The game they were in is already lost by walkover, so ending its table is a courtesy
                // to the other player: one the staff may not be able to do, if they sit at it.
                if (out.match !== null)
                {
                    const matchId = out.match;

                    await courtesy('tournament void', async () =>
                    {
                        const ended = await plays.voidMatch(actor, matchId, input.reason, match.voidIn);

                        if (ended !== null)
                        {
                            await afterVoid(matchId, ended);
                        }
                    });
                }

                await tournamentFollowUp(await tournaments.advance(out.id));
            }),

            async closeTable(me, id, input)
            {
                const actor = await ableTo(me, 'play');
                const closed = actor === null ? null : await plays.closeTable(actor, id, input.reason, table.shutIn);

                if (closed === null)
                {
                    return null;
                }

                if (closed.conversationId !== null)
                {
                    live?.chatChanged(closed.conversationId);
                }
                live?.tableChanged(id, await table.peopleAt(id));

                return await playNow();
            },

            async overview(me)
            {
                const actor = await ableTo(me, 'overview');

                if (actor === null)
                {
                    return null;
                }

                const [people, games, reports, stuck, money, checks, shop, invites] = await Promise.all([
                    accounts.counts(),
                    plays.games(),
                    desk.waiting(),
                    stuckNow(),
                    may(actor.role, 'money') && vaults.configured ? vaultAdmin.counts() : null,
                    may(actor.role, 'money') && reconciler.watching.length > 0 ? reconciler.openCount() : null,
                    may(actor.role, 'money') && looksShop.configured ? shopFunds.sales() : null,
                    may(actor.role, 'invites') ? inviteAdmin.waiting() : null
                ]);

                const health = may(actor.role, 'health');
                const funds = may(actor.role, 'money');
                const watch = ops?.watch;

                return {
                    at: new Date().toISOString(),
                    people,
                    online: presence?.online?.().length ?? 0,
                    games,
                    stuck: stuck.size,
                    reports,
                    ...(money === null ? {} : { money }),
                    ...(checks === null ? {} : { checks }),
                    ...(shop === null ? {} : { shop }),
                    ...(invites === null ? {} : { invites: { waiting: invites } }),
                    alerts: (watch?.alertsFor({ health, money: funds }) ?? []).map((one) => ({ ...one, since: new Date(one.since).toISOString() })),
                    ...(health && ops !== undefined
                        ? { health: { ...ops.health(), pool: poolOf(db), sockets: presence?.sockets?.() ?? 0, ...(watch === undefined ? {} : { watch: watch.server() }) } }
                        : {}),
                    ...(funds && watch !== undefined ? { payouts: watch.money() } : {})
                };
            },

            async checks(me, query)
            {
                return await ableTo(me, 'money') === null ? null : await reconciler.list(query.list ?? 'open', query.cursor ?? null);
            },

            async closeCheck(me, id, input)
            {
                const actor = await ableTo(me, 'money');

                return actor === null ? null : await reconciler.close(actor, id, input.reason);
            },

            async live(me, query)
            {
                return await ableTo(me, 'live') === null
                    ? null
                    : await onlineNow.now(presence?.online?.() ?? [], presence?.calls?.() ?? [], query.cursor ?? null);
            },

            async notice(me)
            {
                return await ableTo(me, 'notice') === null ? null : await notices.standing();
            },

            async stakeRate(me)
            {
                if (await ableTo(me, 'money') === null)
                {
                    return null;
                }

                const rate = await usdRate(db);

                return rate === null ? {} : { usd: rate.toString() };
            },

            async gramRake(me)
            {
                // Owner-only: the `wallet` ability only the owner holds, by
                // either of his identities - the admin wallet, or the
                // Telegram account ADMIN_TELEGRAM_ID names (see
                // `telegramOwner`). Nobody else, and a refusal is the usual
                // admin 404.
                if (await ableTo(me, 'wallet') === null)
                {
                    return null;
                }
                const report = await gramBetting.rakeReport();
                const casinoReport = await casino.adminReport();
                const rakeWallet = (config.tonRakeWallet ?? '') === '' ? null : tonAddressRaw(config.tonRakeWallet as string);
                return {
                    ...report,
                    ...casinoReport,
                    ...(rakeWallet === null ? {} : { rakeWallet: tonAddressFriendly(rakeWallet, gramNetwork) })
                };
            },

            async gramGrant(me, input)
            {
                // Money ability: an admin (or the owner) giving free Gram.
                // Bonus by default in the panel; real is a claim on the house
                // wallet, so it is labelled as such there and audited here.
                const actor = await ableTo(me, 'money');

                return actor === null ? null : await gramGrants.grant(actor, input);
            },

            async setStakeRate(me, input)
            {
                const actor = await ableTo(me, 'money');

                if (actor === null)
                {
                    return null;
                }

                const wei = input.usd === undefined ? null : rateOf(input.usd);

                if (input.usd !== undefined && wei === null)
                {
                    throw staffRefusal('staff-rate', 'A dollar has to be worth a positive amount of NURA, to a ten-thousandth.');
                }

                await db.transaction(async (tx) =>
                {
                    const before = await setUsdRate(tx, wei, actor.id);

                    await record(tx, actor, {
                        kind: 'rate',
                        reason: input.reason,
                        details: { ...(before === null ? {} : { from: before.toString() }), ...(wei === null ? {} : { to: wei.toString() }) }
                    });
                });

                return wei === null ? {} : { usd: wei.toString() };
            },

            async putNotice(me, input)
            {
                const actor = await ableTo(me, 'notice');

                if (actor === null)
                {
                    return null;
                }

                const standing = await notices.put(actor, input);

                live?.catalogueChanged();

                return standing;
            },

            async endNotice(me, input)
            {
                const actor = await ableTo(me, 'notice');

                if (actor === null)
                {
                    return null;
                }

                const standing = await notices.end(actor, input.id, input.reason);

                live?.catalogueChanged();

                return standing;
            },

            async seasons(me)
            {
                return await ableTo(me, 'seasons') === null ? null : await seasons.read();
            },

            async startSeason(me, input)
            {
                const actor = await ableTo(me, 'seasons');

                return actor === null ? null : await seasons.start(actor, input);
            },

            async shop(me)
            {
                return await ableTo(me, 'shop') === null ? null : await shopAdmin.read();
            },

            async shopItem(me, id, input)
            {
                const actor = await ableTo(me, 'shop');

                if (actor === null || await shopAdmin.change(actor, id, input, input.reason) === null)
                {
                    return null;
                }

                return await shopAdmin.read();
            },

            async shopFeature(me, input)
            {
                const actor = await ableTo(me, 'shop');

                if (actor === null)
                {
                    return null;
                }

                await shopAdmin.feature(actor, input.collection, input.reason);

                return await shopAdmin.read();
            },

            async shopReprice(me, input)
            {
                const actor = await ableTo(me, 'shop');

                if (actor === null)
                {
                    return null;
                }

                await shopAdmin.reprice(actor, input.percent, input.reason);

                return await shopAdmin.read();
            },

            async shopOrders(me, query)
            {
                return await ableTo(me, 'shop') === null ? null : { ...await shopAdmin.orders(query), ...(looksShop.configured ? { chainId: looksShop.chainId } : {}) };
            },

            async giveLook(me, handle, input)
            {
                const actor = await ableTo(me, 'shop');

                if (actor === null)
                {
                    return null;
                }

                const target = await accounts.reachable(actor, handle);
                const given = await shopAdmin.give(actor, { id: target.id, handle: target.handle }, input.item, input.reason);

                if (given === null)
                {
                    return null;
                }

                if (given)
                {
                    live?.selfChanged(target.id, 'shop');
                }

                return await personOf(handle);
            },

            async takeLook(me, handle, item, input)
            {
                const actor = await ableTo(me, 'shop');

                if (actor === null)
                {
                    return null;
                }

                const target = await accounts.reachable(actor, handle);
                const { taken, worn } = await shopAdmin.take(actor, { id: target.id, handle: target.handle }, item, input.reason);

                if (taken)
                {
                    live?.selfChanged(target.id, 'shop');
                }

                if (worn.some((slot) => slot.startsWith('profile.')))
                {
                    await courtesy('profile look', () => ringProfile(target.id));
                }

                return await personOf(handle);
            },

            async shopMoney(me)
            {
                const actor = await ableTo(me, 'money');

                return actor === null || actor.address === null ? null : await shopFunds.standing(actor.address);
            },

            async shopWithdraw(me, amount)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await shopFunds.withdraw(actor.address, amount);
            },

            async shopShare(me, bps)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await shopFunds.share(actor.address, bps);
            },

            async shopSeller(me, address)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await shopFunds.seller(actor.address, address);
            },

            async marketsMoney(me)
            {
                const actor = await ableTo(me, 'money');

                return actor === null || actor.address === null ? null : await marketsFunds.standing(actor.address);
            },

            async marketsOperator(me, address)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await marketsFunds.operator(actor.address, address);
            },

            async minters(me)
            {
                const actor = await ableTo(me, 'money');

                return actor === null ? null : await minterDesk.read(actor);
            },

            async minterGrant(me, contract, input)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null ? null : await minterDesk.ask(actor, contract, true, input.reason);
            },

            async minterRevoke(me, contract, input)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null ? null : await minterDesk.ask(actor, contract, false, input.reason);
            },

            async minterSent(me, change, input)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null ? null : await minterDesk.sent(actor, change, input.hash);
            },

            async shopPause(me, paused)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await shopFunds.pause(actor.address, paused);
            },

            async shopRefund(me, order, input)
            {
                const actor = await ableTo(me, 'wallet');

                return actor === null || actor.address === null ? null : await shopFunds.refund(actor, actor.address, order, input.reason);
            },

            async invites(me)
            {
                return await ableTo(me, 'invites') === null ? null : await inviteAdmin.overview();
            },

            async campaigns(me, query)
            {
                return await ableTo(me, 'invites') === null ? null : await inviteAdmin.campaigns(query.cursor ?? null);
            },

            async writeCampaign(me, input)
            {
                const actor = await ableTo(me, 'invites');

                return actor === null ? null : await inviteAdmin.write(actor, input, input.reason);
            },

            async changeCampaign(me, id, input)
            {
                const actor = await ableTo(me, 'invites');

                return actor === null ? null : await inviteAdmin.change(actor, id, input, input.reason);
            },

            async moveCampaign(me, id, input)
            {
                const actor = await ableTo(me, 'invites');

                return actor === null ? null : await inviteAdmin.move(actor, id, input.to, input.reason);
            },

            async rewards(me, query)
            {
                return await ableTo(me, 'invites') === null ? null : await inviteAdmin.rewards(query.list ?? 'review', query.cursor ?? null, query.person ?? null);
            },

            async decideReward(me, id, input)
            {
                const actor = await ableTo(me, 'invites');
                const held = actor === null ? null : await inviteAdmin.held(id);

                if (actor === null || held === null)
                {
                    return null;
                }

                await accounts.reachable(actor, held.handle);

                const decided = await inviteAdmin.decide(actor, id, input.to, input.reason);

                if (decided === null)
                {
                    return null;
                }

                if (decided.given || decided.taken)
                {
                    live?.selfChanged(held.userId, 'shop');
                }

                if (decided.given)
                {
                    await courtesy('invite reward', () => tell({ userId: held.userId, kind: 'invite-reward', actorId: decided.actorId, ref: { item: decided.item }, dedupeKey: `invite-reward:${ id }` }));
                }

                if (decided.worn.some((slot) => slot.startsWith('profile.')))
                {
                    await courtesy('profile look', () => ringProfile(held.userId));
                }

                return decided.reward;
            }
        },

        chain: {
            configured: chain.configured,
            registry: chain.registry,
            chainId: config.chainId,

            async profile(userId, lang)
            {
                const row = await identity.profileFor(userId);
                return row === null || row.address === null ? null : chain.profile(row.address, lang);
            },

            async person(handle, lang)
            {
                const subject = await social.personByHandle(handle);
                if (subject === null)
                {
                    return undefined;
                }
                const row = await identity.profileFor(subject.id);
                const held = row === null || row.address === null ? null : await chain.profile(row.address, lang);
                if (held === null)
                {
                    return null;
                }
                return {
                    username: held.username,
                    displayName: held.displayName,
                    bio: held.bio,
                    avatar: avatarHashOf(config.origin, held.avatar) === null ? '' : held.avatar
                };
            },

            async record(userId)
            {
                const row = await identity.profileFor(userId);
                return row === null ? '' : recordValue(await achieve.recordOf(row.handle));
            },

            publish: async (userId) => (await profileWrite(userId))?.calls ?? [],

            sponsor: (userId) => sponsorship.ask(userId),

            sponsored: (userId, input) => sponsorship.send(userId, input),

            async nfts(userId, offset, limit)
            {
                const row = await identity.profileFor(userId);
                if (!nfts.configured || row === null || row.address === null)
                {
                    return { configured: nfts.configured, total: 0, items: [] };
                }
                const held = await nfts.holdings(row.address);
                const slice = held.slice(offset, offset + limit);
                const items = await Promise.all(slice.map(async (one) =>
                {
                    const meta = await nfts.meta(one);
                    return {
                        ...one,
                        name: meta.name,
                        image: meta.image === '' ? '' : `/api/nfts/image/${ one.contract }/${ one.tokenId }`
                    };
                }));
                return { configured: true, total: held.length, items };
            },

            async nftImage(userId, contract, tokenId)
            {
                const row = await identity.profileFor(userId);
                if (!nfts.configured || row === null || row.address === null)
                {
                    return null;
                }
                const wanted = contract.toLowerCase();
                const holding = (await nfts.holdings(row.address))
                    .find((one) => one.contract.toLowerCase() === wanted && one.tokenId === tokenId);
                return holding === undefined ? null : nfts.image(holding);
            }
        },

        social: {
            async graph(me)
            {
                const viewer = await social.person(me);
                if (viewer === null)
                {
                    return { friends: [], incoming: [], outgoing: [], blocked: [], mutes: [] };
                }

                const [friends, requests, blocked, mutes] = await Promise.all([
                    social.friends(me),
                    social.requests(me),
                    social.blocked(me),
                    social.mutes(me)
                ]);

                // A request names two people, and the wire names people by handle - so the two
                // uuids on the row have to be resolved before it leaves.
                const parties = [
                    ...requests.incoming.flatMap((row) => [row.from_user, row.to_user]),
                    ...requests.outgoing.flatMap((row) => [row.from_user, row.to_user])
                ];
                const handles = await social.handlesOf([...parties, ...mutes.filter((one) => one.kind === 'person').map((one) => one.id)]);

                // And the PERSON travels too, because the browser renders the row out of a cache of
                // what this server has sent it. Sending only handles made a request from somebody
                // it had never seen render as nothing at all.
                const others = new Map((await social.peopleOf(parties)).map((row) => [row.id, row]));

                return {
                    // A friend's presence is always visible to them, which is why the relation is
                    // passed as 'friend' rather than looked up again per row.
                    friends: friends.map((row) => seenBy(viewer, row, 'friend')),
                    incoming: requests.incoming.map((row) => asRequest(row, handles, viewer, others, 'incoming')),
                    outgoing: requests.outgoing.map((row) => asRequest(row, handles, viewer, others, 'outgoing')),
                    blocked: blocked.map((row) => seenBy(viewer, row, 'blocked')),
                    mutes: mutes.flatMap((one) =>
                    {
                        if (one.kind !== 'person')
                        {
                            return [one];
                        }

                        const handle = handles.get(one.id);

                        return handle === undefined ? [] : [{ kind: one.kind, id: handle }];
                    })
                };
            },

            async directory(me, limit)
            {
                const viewer = await social.person(me);
                if (viewer === null)
                {
                    return [];
                }
                const people = await social.directory(me, limit);
                const friends = new Set((await social.friends(me)).map((row) => row.id));
                return people.map((row) => seenBy(viewer, row, friends.has(row.id) ? 'friend' : 'none'));
            },

            async search(me, asked, limit)
            {
                const viewer = await social.person(me);
                if (viewer === null)
                {
                    return [];
                }
                const people = await social.search(me, asked, limit);
                const friends = new Set((await social.friends(me)).map((row) => row.id));
                return people.map((row) => seenBy(viewer, row, friends.has(row.id) ? 'friend' : 'none'));
            },

            async suggestions(me, limit)
            {
                const viewer = await social.person(me);
                if (viewer === null)
                {
                    return [];
                }
                const ranked = await social.suggestions(me, limit);
                return ranked.map((entry) => ({ person: seenBy(viewer, entry.person, 'none'), mutual: entry.mutual }));
            },

            async names(handles)
            {
                return (await social.namesOf(handles)).map((row) => ({
                    id: row.handle,
                    handle: row.handle,
                    displayName: row.display_name,
                    bio: row.bio,
                    ...(row.avatar === null ? {} : { avatar: row.avatar }),
                    hue: row.hue,
                    isMinor: row.is_minor,
                    ...worn('deco', row.deco),
                    ...worn('nameplate', row.nameplate)
                }));
            },

            async shown(handle)
            {
                const subject = await social.personByHandle(handle);

                if (subject === null || subject.is_minor)
                {
                    return null;
                }

                return {
                    person: {
                        handle: subject.handle,
                        displayName: subject.display_name,
                        bio: subject.bio,
                        ...(subject.avatar === null ? {} : { avatar: subject.avatar }),
                        hue: subject.hue,
                        ...worn('deco', subject.deco),
                        ...worn('nameplate', subject.nameplate)
                    },
                    joinedAt: subject.created_at.toISOString(),
                    ...worn('theme', subject.theme),
                    ...worn('effect', subject.effect)
                };
            },

            async view(me, handle)
            {
                const [viewer, subject] = await Promise.all([social.person(me), social.personByHandle(handle)]);
                if (viewer === null || subject === null)
                {
                    return null;
                }

                const { relation } = await social.relationOf(me, subject.id);
                const mutual = (await social.mutualWith(me, [subject.id])).get(subject.id) ?? 0;
                const refusal = await social.mayMessage(me, subject.id);

                return {
                    person: seenBy(viewer, subject, relation),
                    relation,
                    mutual,
                    joinedAt: subject.created_at.toISOString(),
                    ...(refusal === null ? {} : { refusal }),
                    ...worn('theme', subject.theme),
                    ...worn('effect', subject.effect)
                };
            },

            // Every one of these moves who may see or reach whom, so every one of them tells the
            // hub - including `setPrivacy` below, which writes the very column `maySeeOnline`
            // reads. A write that forgets leaves a cached edge standing until its ceiling.
            async sendRequest(me, handle)
            {
                const other = await mustResolve(handle);
                const outcome = await social.sendRequest(me, other);

                // Deduped on the SENDER, so asking twice is one notification. A request that was
                // answered by the asking - both sides wanted it - tells the other person they
                // were accepted rather than that they were asked.
                await tell({
                    userId: other,
                    kind: outcome.outcome === 'accepted' ? 'friend-accepted' : 'friend-request',
                    actorId: me,
                    ref: {},
                    dedupeKey: `friend:${ me }`
                });

                if (outcome.outcome === 'accepted')
                {
                    await retract(me, 'friend-request', `friend:${ other }`);
                    live?.edgesChanged(me, other);
                }
                else
                {
                    live?.socialChanged(me, other);
                }
                return outcome;
            },

            async answerRequest(me, requestId, outcome)
            {
                const asker = await social.requesterOf(me, requestId);
                await social.answerRequest(me, requestId, outcome);
                await courtesy('party revalidate', () => party.revalidate(me));

                // Only an acceptance is worth telling somebody about. A decline that announced
                // itself would be a product that makes saying no cost something.
                if (asker === null)
                {
                    live?.socialChanged(me);
                    return;
                }

                if (outcome === 'accepted')
                {
                    await tell({
                        userId: asker,
                        kind: 'friend-accepted',
                        actorId: me,
                        ref: {},
                        dedupeKey: `friend:${ me }`
                    });
                }

                await retract(me, 'friend-request', `friend:${ asker }`);

                if (outcome === 'accepted')
                {
                    live?.edgesChanged(me, asker);
                }
                else
                {
                    live?.socialChanged(me, asker);
                }
            },

            async withdrawRequest(me, handle)
            {
                const other = await mustResolve(handle);
                await social.withdrawRequest(me, other);
                await retract(other, 'friend-request', `friend:${ me }`);
                live?.socialChanged(me, other);
            },

            async removeFriend(me, handle)
            {
                const other = await mustResolve(handle);
                await social.removeFriend(me, other);
                await courtesy('party revalidate', () => party.revalidate(me));
                await recall(me);
                live?.edgesChanged(me, other);
            },

            async block(me, handle)
            {
                const other = await mustResolve(handle);
                await social.block(me, other);
                await courtesy('party revalidate', () => party.revalidate(me));
                await recall(me);
                await retract(other, 'friend-request', `friend:${ me }`);
                await retract(me, 'friend-request', `friend:${ other }`);
                live?.edgesChanged(me, other);
                await ringShared(me, other);
            },

            async unblock(me, handle)
            {
                const other = await mustResolve(handle);
                await social.unblock(me, other);
                await courtesy('party revalidate', () => party.revalidate(me));
                live?.edgesChanged(me, other);
                await ringShared(me, other);
            },
            async setMute(me, kind, subjectId, muted)
            {
                if (kind !== 'person')
                {
                    await social.setMute(me, kind, subjectId, muted);
                    return;
                }

                const person = await social.personByHandle(subjectId);

                if (person === null)
                {
                    throw new NotFoundError('That account does not exist.');
                }

                await social.setMute(me, kind, person.id, muted);
            },

            /**
             * Files a report, and CHECKS the disclosure before writing it.
             *
             * Two things have to hold, and they answer different questions. The commitment proves
             * the words are the words - recomputed from the key the reporter disclosed, so a single
             * character changed produces a different value. The frank proves the message passed
             * through this server at all, from that sender in that conversation, because recomputing
             * it needs a key only this server has.
             *
             * A disclosure that fails either is refused rather than stored without its proof: a
             * report moderation cannot check is worse than no report, because somebody will read it
             * anyway and act on it.
             *
             * Membership is checked too. A conversation the reporter is not in answers exactly as
             * one that does not exist, here as everywhere else.
             */
            report: async (me, handle, category, disclosure) =>
            {
                const againstId = await mustResolve(handle);
                const kind = category as Parameters<typeof social.report>[2];

                if (disclosure?.conversationId === undefined || disclosure.messageId === undefined
                    || disclosure.text === undefined || disclosure.frankingKey === undefined)
                {
                    return social.report(me, againstId, kind);
                }

                await chat.mustBeMember(me, disclosure.conversationId);

                const row = await chat.frankedMessage(disclosure.conversationId, disclosure.messageId);

                if (row === null || row.commitment === null || row.frank === null
                    || row.client_at === null || row.sender_device_id === null
                    || row.sender_account_id === null)
                {
                    throw new NotFoundError('No message with that id in this conversation.');
                }

                // The message has to be the reported person's. Franking proves what was said and
                // that it passed through here; it says nothing about WHO is being accused, and
                // without this a report against anybody could carry anybody else's words - a
                // moderator would read a real, verified, correctly-attributed message and act on it
                // against the wrong person. The one thing the whole mechanism exists to prevent.
                if (row.sender_account_id !== againstId)
                {
                    throw new ForbiddenError('That message was not sent by the person being reported.');
                }

                if (!discloses(disclosure.frankingKey, disclosure.text, row.commitment))
                {
                    throw new ForbiddenError('That is not what the message says.');
                }

                const seen = franking.holds({
                    conversationId: disclosure.conversationId,
                    messageId: row.id,
                    senderAccountId: row.sender_account_id,
                    senderDeviceId: row.sender_device_id,
                    clientAt: row.client_at.getTime(),
                    commitment: row.commitment
                }, row.frank);

                if (!seen)
                {
                    throw new ForbiddenError('That message cannot be verified, so it cannot be reported.');
                }

                const groupId = disclosure.group === true ? await chat.groupOf(disclosure.conversationId) : null;
                const id = await social.report(me, againstId, kind, {
                    messageId: row.id,
                    text: disclosure.text,
                    frankingKey: disclosure.frankingKey,
                    ...(row.kind === 'voice' && row.voice_id !== null ? { voiceId: row.voice_id } : {}),
                    ...(row.kind === 'file' && row.file_id !== null ? { fileId: row.file_id } : {})
                }, groupId);

                if (groupId !== null)
                {
                    await toldOfReport(groupId, againstId, me);
                }
                return id;
            },

            async reports(me)
            {
                const rows = await social.reportsBy(me);
                const handles = await social.handlesOf(rows.map((row) => row.against));
                return rows.map((row) => ({
                    id: row.id,
                    against: handles.get(row.against) ?? '',
                    category: row.category,
                    status: row.status,
                    at: row.created_at.toISOString()
                }));
            },

            async privacy(me)
            {
                const row = await social.person(me);
                if (row === null)
                {
                    return { allowStrangerMessages: false, showOnline: false, isMinor: false };
                }
                return {
                    allowStrangerMessages: row.allow_stranger_messages,
                    showOnline: row.show_online,
                    isMinor: row.is_minor
                };
            },

            async setPrivacy(me, wanted)
            {
                const row = await social.setPrivacy(me, wanted);
                await courtesy('party revalidate', () => party.revalidate(me));
                live?.edgesChanged(me);
                return {
                    allowStrangerMessages: row.allow_stranger_messages,
                    showOnline: row.show_online,
                    isMinor: row.is_minor
                };
            }
        },

        channels: {
            mine: (me) => channels.mine(me),

            discover: (me, limit) => channels.discover(me, limit),

            view: (me, slug) => channels.view(me, slug),

            async create(me, input)
            {
                const made = await channels.create(me, input);

                live?.selfChanged(me, 'channels');
                return made;
            },

            async edit(me, slug, input)
            {
                const after = await channels.edit(me, slug, input);

                await ringChannel(after.id);
                return after;
            },

            async join(me, slug)
            {
                const joined = await channels.join(me, slug);

                await ringChannel(joined.id);
                return joined.channel;
            },

            async leave(me, slug)
            {
                const id = await channels.leave(me, slug);

                await ringChannel(id, me);
            },

            async invite(me, slug, handle)
            {
                const other = await personNamed(handle);
                const invited = await channels.invite(me, slug, other.id);

                if (invited.arrived)
                {
                    await courtesy('channel invite notice', () => tell({
                        userId: other.id,
                        kind: 'channel-invite',
                        actorId: me,
                        ref: { channelId: invited.channel.slug },
                        dedupeKey: `channel:${ invited.id }`
                    }));
                }
                await ringChannel(invited.id);
                return invited.channel;
            },

            async remove(me, slug, handle)
            {
                const other = await personNamed(handle);
                const after = await channels.remove(me, slug, other.id);

                await courtesy('channel invite retraction', () => retract(other.id, 'channel-invite', `channel:${ after.id }`));
                await ringChannel(after.id, other.id);
                return after.channel;
            },

            async setRole(me, slug, handle, role)
            {
                const other = await personNamed(handle);
                const after = await channels.setRole(me, slug, other.id, role);

                await ringChannel(after.id);
                return after.channel;
            },

            async transfer(me, slug, handle)
            {
                const other = await personNamed(handle);
                const after = await channels.transfer(me, slug, other.id);

                await ringChannel(after.id);
                return after.channel;
            },

            async destroy(me, slug)
            {
                for (const userId of await channels.destroy(me, slug))
                {
                    live?.selfChanged(userId, 'channels');
                }
            },

            members: (me, slug) => channels.members(me, slug),

            posts: (me, slug, cursor) => channels.posts(me, slug, cursor),

            markRead: (me, slug) => channels.markRead(me, slug),

            async post(me, slug, input)
            {
                const made = await channels.post(me, slug, input);

                await ringChannel(made.id);
                return made.post;
            },

            async removePost(me, slug, postId)
            {
                await ringChannel(await channels.removePost(me, slug, postId));
            },

            async vote(me, slug, postId, choices)
            {
                const after = await channels.vote(me, slug, postId, choices);

                await ringChannel(after.id);
                return after.post;
            },

            async closePoll(me, slug, postId)
            {
                const after = await channels.closePoll(me, slug, postId);

                await ringChannel(after.id);
                return after.post;
            }
        },

        group: {
            async mine(me)
            {
                return (await group.mine(me)).map(asGroup);
            },

            async discover(me, limit)
            {
                return (await group.discover(me, limit)).map(asGroup);
            },

            async view(me, slug)
            {
                const found = await group.bySlug(me, slug);
                return found === null ? null : asGroup(found);
            },

            async create(me, input)
            {
                const photo = input.photo === undefined || input.photo === '' ? null : await pictureOf(input.photo);
                const first: string[] = [];

                for (const handle of new Set(input.members ?? []))
                {
                    const other = await social.personByHandle(handle);
                    if (other !== null)
                    {
                        first.push(other.id);
                    }
                }

                const made = await group.create(me, {
                    name: input.name,
                    blurb: input.blurb,
                    crest: input.crest,
                    hue: input.hue,
                    game: input.game === '' ? null : input.game,
                    privacy: input.privacy,
                    photo,
                    ...(input.switches === undefined ? {} : { switches: input.switches }),
                    ...(input.approval === undefined ? {} : { approval: input.approval }),
                    members: first
                });

                await announce(made.row, me, 'created', {});
                for (const other of made.seated)
                {
                    await toldAdded(made.row, me, other);
                }
                live?.socialChanged(me, ...made.seated);
                return asGroup(made.row);
            },

            async edit(me, slug, input)
            {
                const before = await mustSee(me, slug);
                const photo = input.photo === undefined ? undefined : (input.photo === '' ? null : await pictureOf(input.photo));
                const after = await group.update(me, before.id, {
                    name: input.name,
                    blurb: input.blurb,
                    crest: input.crest,
                    game: input.game === '' ? null : input.game,
                    privacy: input.privacy,
                    ...(photo === undefined ? {} : { photo })
                });

                // A door closing is not something to change behind somebody's back. The same
                // argument the expiry lines are written for: a member who does not know cannot tell
                // "we went private" from "nobody is joining any more".
                if (after.privacy !== before.privacy)
                {
                    await announce(after, me, after.privacy === 'private' ? 'closed' : 'opened', {});
                }

                if (after.name !== before.name)
                {
                    await announce(after, me, 'renamed', { name: after.name });
                }

                if (after.photo !== null && after.photo !== before.photo)
                {
                    await announce(after, me, 'photo', {});
                }
                await ring(after);
                return asGroup(after);
            },

            async join(me, slug)
            {
                const found = await mustSee(me, slug);
                const came = await group.join(me, found.id);

                const after = await reread(me, found.id);
                if (came === 'joined')
                {
                    await announce(after, me, 'joined', {});
                    await ring(after);
                }
                if (came === 'requested')
                {
                    await askedToJoin(after, me);
                }
                return asGroup(after);
            },

            async leave(me, slug)
            {
                const found = await mustSee(me, slug);
                const members = await group.memberIds(found.id);

                // The line goes in BEFORE the seat does, or it is written into a thread this
                // account has just been removed from - and a conversation it can no longer read.
                await announce(found, me, 'left', {});
                const outcome = await group.leave(me, found.id);
                await outOfVoiceChat(found.conversation_id, me);

                if (outcome.newOwner !== null)
                {
                    await announce(found, null, 'owner', { who: outcome.newOwner });
                }
                if (outcome.heirId !== null)
                {
                    await toldOwner(found, me, outcome.heirId);
                }
                if (found.conversation_id !== null)
                {
                    live?.chatChanged(found.conversation_id, me);
                }
                live?.socialChanged(...members);
                return null;
            },

            async add(me, slug, handle)
            {
                const found = await mustSee(me, slug);
                const other = await someone(handle);

                const arrived = await group.add(me, found.id, other.id);
                const after = await reread(me, found.id);

                if (arrived)
                {
                    await announce(after, me, 'joined', { who: other.handle });
                    await toldAdded(after, me, other.id);
                    await ring(after, other.id);
                }
                return asGroup(after);
            },

            async remove(me, slug, handle)
            {
                const found = await mustSee(me, slug);
                const other = await someone(handle);

                const removed = await group.remove(me, found.id, other.id);
                const after = await reread(me, found.id);

                if (removed)
                {
                    await outOfVoiceChat(after.conversation_id, other.id);
                    await announce(after, me, 'removed', { who: other.handle });
                    await ring(after, other.id);
                }
                return asGroup(after);
            },

            async transfer(me, slug, handle)
            {
                const found = await mustSee(me, slug);
                const other = await someone(handle);

                const handed = await group.transfer(me, found.id, other.id);
                const after = await reread(me, found.id);

                if (handed.changed)
                {
                    await announce(after, me, 'owner', { who: other.handle });
                    await toldOwner(after, me, other.id);
                    await ring(after);
                }
                return asGroup(after);
            },

            async permissions(me, slug, input)
            {
                const found = await mustSee(me, slug);
                const set = await group.setSwitches(me, found.id, input.switches, input.approval);
                const after = await reread(me, found.id);

                if (set.changed)
                {
                    await ring(after);
                }
                return asGroup(after);
            },

            async role(me, slug, input)
            {
                const found = await mustSee(me, slug);
                const other = await someone(input.id);

                const set = await group.setRole(me, found.id, other.id, input.role, input.rights ?? []);
                const after = await reread(me, found.id);

                if (set.changed)
                {
                    await ring(after, other.id);
                }
                return asGroup(after);
            },

            async ban(me, slug, handle)
            {
                const found = await mustSee(me, slug);
                const other = await someone(handle);

                const kept = await group.ban(me, found.id, other.id);
                const after = await reread(me, found.id);

                if (kept.changed)
                {
                    if (kept.wasMember)
                    {
                        await outOfVoiceChat(after.conversation_id, other.id);
                        await announce(after, me, 'removed', { who: other.handle });
                    }
                    await ring(after, other.id);
                }
                return asGroup(after);
            },

            async unban(me, slug, handle)
            {
                const found = await mustSee(me, slug);
                const other = await someone(handle);

                const lifted = await group.unban(me, found.id, other.id);
                const after = await reread(me, found.id);

                if (lifted.changed)
                {
                    await ring(after, other.id);
                }
                return asGroup(after);
            },

            async mute(me, slug, input)
            {
                if (input.hours !== undefined && !(MUTE_HOURS as readonly number[]).includes(input.hours))
                {
                    throw new ValidationError({ hours: 'An hour, a day or a week.' }, 'That is not how long a mute lasts.');
                }

                const found = await mustSee(me, slug);
                const other = await someone(input.id);

                const set = await group.mute(me, found.id, other.id, input.hours ?? null);
                const after = await reread(me, found.id);

                if (set.changed)
                {
                    await quietInVoiceChat(after.conversation_id, other.id);
                    await ring(after, other.id);
                }
                return asGroup(after);
            },

            async unmute(me, slug, handle)
            {
                const found = await mustSee(me, slug);
                const other = await someone(handle);

                const lifted = await group.unmute(me, found.id, other.id);
                const after = await reread(me, found.id);

                if (lifted.changed)
                {
                    await ring(after, other.id);
                }
                return asGroup(after);
            },

            async members(me, slug, asked, cursor)
            {
                const found = await mustSee(me, slug);
                const page = await group.members(me, found.id, asked, cursor);

                const viewer = await social.person(me);
                const people = new Map((await social.peopleOf(page.rows.map((row) => row.user_id))).map((row) => [row.id, row]));
                const friends = new Set((await social.friends(me)).map((row) => row.id));
                const staff = found.role !== null && found.role !== 'member';

                return {
                    members: page.rows.flatMap((row) =>
                    {
                        const person = people.get(row.user_id);
                        if (person === undefined || viewer === null)
                        {
                            return [];
                        }

                        return [{
                            person: seenBy(viewer, person, friends.has(person.id) ? 'friend' : 'none'),
                            role: row.role,
                            ...(row.role === 'admin' && row.rights !== null ? { rights: row.rights } : {}),
                            joinedAt: row.joined_at.toISOString(),
                            ...(staff && row.muted ? { muted: row.muted_until === null ? {} : { until: row.muted_until.toISOString() } } : {})
                        }];
                    }),
                    ...(page.cursor === undefined ? {} : { cursor: page.cursor }),
                    count: page.count
                };
            },

            async log(me, slug, cursor)
            {
                const found = await mustSee(me, slug);
                const page = await group.log(me, found.id, cursor);

                if (page === null)
                {
                    return null;
                }

                return {
                    rows: page.rows.map((row) => ({
                        id: row.id,
                        at: row.created_at.toISOString(),
                        kind: row.kind,
                        ...(row.actor_handle === null ? {} : { actor: row.actor_handle }),
                        ...(row.actor_role === null ? {} : { actorRole: row.actor_role }),
                        ...(row.person_handle === null ? {} : { person: row.person_handle }),
                        details: row.details
                    })),
                    ...(page.cursor === undefined ? {} : { cursor: page.cursor })
                };
            },

            async banned(me, slug)
            {
                const found = await mustSee(me, slug);
                const rows = await group.banned(me, found.id);

                if (rows === null)
                {
                    return null;
                }

                const viewer = await social.person(me);
                const people = new Map((await social.peopleOf(rows.map((row) => row.user_id))).map((row) => [row.id, row]));

                return {
                    people: rows.flatMap((row) =>
                    {
                        const person = people.get(row.user_id);
                        return person === undefined || viewer === null ? [] : [{ person: seenBy(viewer, person, 'none'), at: row.created_at.toISOString() }];
                    })
                };
            },

            async addable(me, slug)
            {
                const found = await mustSee(me, slug);
                const ids = await group.addable(me, found.id);

                if (ids === null)
                {
                    return null;
                }

                const viewer = await social.person(me);
                const people = new Map((await social.peopleOf(ids)).map((row) => [row.id, row]));

                return {
                    people: ids.flatMap((id) =>
                    {
                        const person = people.get(id);
                        return person === undefined || viewer === null ? [] : [seenBy(viewer, person, 'friend')];
                    })
                };
            },

            async links(me, slug)
            {
                const found = await mustSee(me, slug);
                const rows = await group.links(me, found.id);
                return rows === null ? null : { links: rows.map(asLink) };
            },

            async makeLink(me, slug, input)
            {
                if (input.hours !== undefined && !(LINK_HOURS as readonly number[]).includes(input.hours))
                {
                    throw new ValidationError({ hours: 'An hour, a day or a week.' }, 'That is not how long a link works.');
                }
                if (input.uses !== undefined && !(LINK_USES as readonly number[]).includes(input.uses))
                {
                    throw new ValidationError({ uses: 'Once, ten times or a hundred.' }, 'That is not how often a link can be used.');
                }

                const found = await mustSee(me, slug);
                const made = await group.makeLink(me, found.id, { hours: input.hours ?? null, uses: input.uses ?? null, approval: input.approval });
                const links = ((await group.links(me, found.id)) ?? []).map(asLink);

                // The one just made leads, so the page shows the address it asked for, whoever made another meanwhile.
                return { links: [...links.filter((one) => one.id === made), ...links.filter((one) => one.id !== made)] };
            },

            async revokeLink(me, slug, id)
            {
                const found = await mustSee(me, slug);
                await group.revokeLink(me, found.id, id);
                return { links: ((await group.links(me, found.id)) ?? []).map(asLink) };
            },

            async byLink(me, token)
            {
                const found = await group.byLink(me, token);
                if (found === null)
                {
                    throw refusedInGroup('group-link', 'That invite link no longer works.');
                }
                return { group: asGroup(found.row), can: found.can };
            },

            async joinByLink(me, token)
            {
                const { row, came } = await group.joinByLink(me, token);

                if (came === 'joined')
                {
                    await announce(row, me, 'joined', {});
                    await ring(row);
                }
                if (came === 'requested')
                {
                    await askedToJoin(row, me);
                }
                return { group: asGroup(row), can: came === 'requested' ? 'requested' : 'member' };
            },

            async withdrawByLink(me, token)
            {
                const found = await group.byLink(me, token);
                if (found === null)
                {
                    throw refusedInGroup('group-link', 'That invite link no longer works.');
                }

                const taken = await group.withdraw(me, found.row.id);
                if (taken.changed)
                {
                    await quieted(found.row, taken.left);
                    await ring(found.row, me);
                }

                const after = await group.byLink(me, token);
                if (after === null)
                {
                    throw refusedInGroup('group-link', 'That invite link no longer works.');
                }
                return { group: asGroup(after.row), can: after.can };
            },

            async requests(me, slug)
            {
                const found = await mustSee(me, slug);
                const rows = await group.requests(me, found.id);
                if (rows === null)
                {
                    return null;
                }

                const viewer = await social.person(me);
                const people = new Map((await social.peopleOf(rows.map((row) => row.user_id))).map((row) => [row.id, row]));
                const friends = new Set((await social.friends(me)).map((row) => row.id));

                return {
                    requests: rows.flatMap((row) =>
                    {
                        const person = people.get(row.user_id);
                        return person === undefined || viewer === null
                            ? []
                            : [{ person: seenBy(viewer, person, friends.has(person.id) ? 'friend' : 'none'), at: row.created_at.toISOString(), byLink: row.by_link }];
                    })
                };
            },

            async reports(me, slug, query)
            {
                const found = await mustSee(me, slug);
                const page = await group.reports(me, found.id, query.list ?? 'open', query.cursor);

                if (page === null)
                {
                    return null;
                }
                return { reports: await copiesFor(me, page.rows), ...(page.cursor === undefined ? {} : { cursor: page.cursor }) };
            },

            async closeReport(me, slug, id, outcome)
            {
                const found = await mustSee(me, slug);
                const closed = await group.closeReport(me, found.id, id, outcome);

                if (closed === null)
                {
                    return null;
                }
                if (closed.changed)
                {
                    await quietedReports(found.id);
                }
                return (await copiesFor(me, [closed.row]))[0] ?? null;
            },

            async answer(me, slug, input)
            {
                const found = await mustSee(me, slug);
                const other = await someone(input.id);

                const answered = await group.answer(me, found.id, other.id, input.approve);
                const after = await reread(me, found.id);

                if (answered.changed)
                {
                    if (answered.seated)
                    {
                        await announce(after, me, 'joined', { who: other.handle });
                        await courtesy('group approved notice', () => tell({
                            userId: other.id,
                            kind: 'group-approved',
                            actorId: me,
                            ref: { groupId: after.slug },
                            dedupeKey: `group-approved:${ after.id }`
                        }));
                    }
                    await quieted(after, answered.left);
                    await ring(after, other.id);
                }
                return asGroup(after);
            },

            async withdraw(me, slug)
            {
                const found = await mustSee(me, slug);
                const taken = await group.withdraw(me, found.id);
                const after = await reread(me, found.id);

                if (taken.changed)
                {
                    await quieted(after, taken.left);
                    await ring(after, me);
                }
                return asGroup(after);
            }
        },

        tournament: {
            async list(me, query)
            {
                return { tournaments: await tournaments.list(me, query) };
            },

            detail: (me, code) => tournaments.detail(me, code),

            async create(me, input)
            {
                return await tournaments.create(me, input as TournamentCreate);
            },

            async join(me, code)
            {
                const { started, view } = await tournaments.join(me, code);

                await tournamentFollowUp(started);

                return view;
            },

            leave: (me, code) => tournaments.leave(me, code),

            async cancel(me, code)
            {
                const { done, view } = await tournaments.cancel(me, code);

                await tournamentFollowUp(done);

                return view;
            },

            kick: (me, code, handle) => tournaments.kick(me, code, handle),

            async startNow(me, code)
            {
                const { done, view } = await tournaments.startNow(me, code);

                await tournamentFollowUp(done);

                return view;
            }
        },

        table: {
            async quick(me, input)
            {
                const began = performance.now();
                const refused = (error: unknown) =>
                {
                    note?.('quick play refused', { game: input.game, who: me, code: (error as { code?: string }).code ?? 'error' });

                    throw error;
                };
                const gramQuick = input.stakeCurrency === 'gram' && input.stake !== undefined;
                if (gramQuick)
                {
                    await gramBetting.mayOpen(me, input.stake, input.mode ?? 'live').catch(refused);
                }
                const nonce = gramQuick ? null : await stakes.signedSearch(me, input).catch(refused);
                const found = await table.quick(
                    me,
                    input,
                    here,
                    (tx) => match.playingAt(tx, me),
                    nonce === null ? undefined : (tx, tableId) => stakes.attach(tx, nonce, tableId)
                ).catch(refused);
                let after = await mustTable(me, found.id);
                const outcome = found.seated ? (after.is_host ? 'opened' : 'joined') : after.match_id === null ? 'already waiting' : 'already playing';

                if (after.status === 'ready' && after.chairs.every((chair) => chair.ready))
                {
                    await courtesy(after.stake === null ? 'quick start' : 'stake lock', async () =>
                    {
                        if (after.stake !== null && after.stake_currency === 'gram')
                        {
                            const locked = await gramBetting.lockIfReady(found.id);
                            if (locked.matchId !== undefined)
                            {
                                const load = await match.peek(locked.matchId);
                                if (load !== null)
                                {
                                    await courtesy('game push', () => pushMatch(locked.matchId as string, load.match.rev - 1));
                                    await courtesy('turn notice', () => nudgeTurn(load, me));
                                }
                            }
                            return;
                        }
                        if (after.stake !== null)
                        {
                            await stakes.lockIfReady(found.id);
                            return;
                        }

                        const load = await startPushed(me, found.id);

                        await courtesy('turn notice', () => nudgeTurn(load, me));
                    });
                    after = await mustTable(me, found.id);
                }

                if (found.seated)
                {
                    await ringTable(after);
                }

                note?.('quick play', {
                    game: after.game,
                    who: me,
                    asked: { seats: input.seats, mode: input.mode, target: input.target, blinds: input.blinds, cube: input.cube, teams: input.teams, clock: input.clock, stake: input.stake, stakeCurrency: input.stakeCurrency },
                    outcome,
                    table: after.id,
                    match: after.match_id,
                    taken: after.taken,
                    seats: after.seats,
                    away: found.passed?.away ?? 0,
                    missed: found.passed?.missed ?? 0,
                    letGo: found.left?.length ?? 0,
                    ms: Math.round(performance.now() - began)
                });

                for (const gone of found.left ?? [])
                {
                    await courtesy('table ring', async () =>
                    {
                        if (gone.conversationId !== null)
                        {
                            live?.chatChanged(gone.conversationId, me);
                        }
                        live?.tableChanged(gone.tableId, [...await table.peopleAt(gone.tableId), me]);
                    });
                }

                return asTable(after);
            },

            async mine(me)
            {
                const rows = await table.mine(me);
                const turns = await match.turnsAt(me, rows.flatMap((row) => row.match_id === null ? [] : [row.match_id]));

                return rows.map((row) =>
                {
                    const summary = asTable(row);
                    const yourTurn = row.match_id === null ? undefined : turns.get(row.match_id);

                    return yourTurn === undefined ? summary : { ...summary, yourTurn };
                });
            },

            async view(me, tableId)
            {
                const found = await table.byId(me, tableId);

                if (found !== null)
                {
                    live?.tableViewed(me, found.id);
                }
                return found === null ? null : asTable(found);
            },

            async byCode(me, code)
            {
                const found = await table.byCode(me, code);
                return found === null ? null : asTable(found);
            },

            async create(me, input)
            {
                const stake = input.stakeCurrency === 'gram'
                    ? await gramBetting.mayOpen(me, input.stake, input.mode)
                    : await stakes.mayOpen(me, input.stake, input.mode);
                const guests = await Promise.all(input.invitees.map((handle) => social.personByHandle(handle)));
                const known = guests.filter((person): person is NonNullable<typeof person> => person !== null);

                const made = await table.create(me, { ...input, invitees: known.map((person) => person.id), stake });
                live?.tableChanged(made.id, [me, ...known.map((person) => person.id)]);

                for (const person of known)
                {
                    await courtesy('invite notice', () => tell({
                        userId: person.id,
                        kind: 'table-invite',
                        actorId: me,
                        ref: { tableId: made.id },
                        dedupeKey: `table:${ made.id }`
                    }));
                }

                /**
                 * A table opened in a room is ANNOUNCED there, and that line is the only way anybody
                 * learns of it.
                 *
                 * A room table is deliberately absent from the global open list - that is the whole
                 * point of it - so without this the host would be sitting alone at a table nobody
                 * else could discover, in the room they opened it for. `courtesy` because the table
                 * is the fact and the announcement is the notice: a failed line must not undo an
                 * opened table.
                 */
                if (made.room_id !== null)
                {
                    const host = await social.person(me);

                    await courtesy('table line', async () =>
                    {
                        await chat.post(
                            made.room_id!,
                            'invite',
                            { key: 'chat.line.table', params: { who: host?.handle ?? '', game: made.game, tableId: made.id } },
                            me
                        );
                        live?.chatChanged(made.room_id!);
                    });
                }

                return asTable(made);
            },

            async claim(me, tableId)
            {
                const seen = await table.byId(me, tableId);

                if (seen !== null && seen.stake !== null && seen.mine === null)
                {
                    if (seen.stake_currency === 'gram')
                    {
                        await gramBetting.checkSeat(me, BigInt(seen.stake));
                    }
                    else
                    {
                        await stakes.playerOf(me);
                    }
                }

                const seat = await table.claimSeat(me, tableId);
                const after = await mustTable(me, tableId);

                if (seat !== null)
                {
                    await ringTable(after);
                }
                return { table: asTable(after), seat };
            },

            leave: (me, tableId, forfeit) => walkAway(me, tableId, forfeit),

            async setReady(me, tableId, ready, signature)
            {
                const seen = await mustTable(me, tableId);

                if (seen.stake === null)
                {
                    // A tournament table is the one free table left, and it is
                    // dealt by the tournament. A legacy free table cannot ready
                    // up into a new free game; un-readying stays allowed.
                    if (ready && seen.tournament === null)
                    {
                        throw tableRefusal('gram-required', 'Every table is played for a stake. Pick a Gram amount.');
                    }

                    await table.setReady(me, seen.id, ready);

                    if (ready && seen.tournament !== null)
                    {
                        await courtesy('tournament ready', () => nudgeTournamentTable(seen.id));
                    }
                }
                else if (seen.stake_currency === 'gram')
                {
                    if (ready)
                    {
                        await gramBetting.checkSeat(me, BigInt(seen.stake));
                    }
                    await table.setReady(me, seen.id, ready);
                    if (ready)
                    {
                        await courtesy('gram stake lock', async () =>
                        {
                            const locked = await gramBetting.lockIfReady(seen.id);
                            if (locked.matchId !== undefined)
                            {
                                const load = await match.peek(locked.matchId);
                                if (load !== null)
                                {
                                    await courtesy('game push', () => pushMatch(locked.matchId as string, load.match.rev - 1));
                                    await courtesy('turn notice', () => nudgeTurn(load, me));
                                }
                            }
                        });
                    }
                }
                else if (ready)
                {
                    await stakes.consent(me, seen.id, signature);
                    await courtesy('stake lock', async () =>
                    {
                        await stakes.lockIfReady(seen.id);
                    });
                }
                else
                {
                    await stakes.unready(me, seen.id);
                }

                const after = await mustTable(me, tableId);
                await ringTable(after);
                return asTable(after);
            },

            quickStake: (me, game, stake) => stakes.prepareSearch(me, game, stake),

            async stake(me, tableId)
            {
                const seen = await mustTable(me, tableId);

                if (seen.stake_currency === 'gram')
                {
                    throw tableRefusal('gram-stake', 'A Gram table needs no signature: ready up and the stake is taken from your balance.');
                }
                return await stakes.prepare(me, seen.id);
            },

            async invite(me, tableId, handle)
            {
                const other = await social.personByHandle(handle);
                if (other === null)
                {
                    throw noInvitee();
                }

                await table.invite(me, tableId, other.id);
                const after = await mustTable(me, tableId);

                await tell({
                    userId: other.id,
                    kind: 'table-invite',
                    actorId: me,
                    ref: { tableId: after.id },
                    dedupeKey: `table:${ after.id }`
                });

                /**
                 * And the table's own thread records who was asked.
                 *
                 * `MessageKind: 'invite'` and `chat.line.invite` were both reserved with nothing
                 * writing either. It goes in the TABLE's room rather than into a direct message,
                 * deliberately: a line in a DM would create a conversation between two people as a
                 * side effect of an invitation, which is a thing nobody asked for. Who was invited
                 * is part of this room's history the way who joined a group is part of that one's.
                 */
                if (after.conversation_id !== null)
                {
                    await courtesy('invite line', async () =>
                    {
                        await chat.post(
                            after.conversation_id!,
                            'invite',
                            { key: 'chat.line.invite', params: { who: handle } },
                            me
                        );
                        live?.chatChanged(after.conversation_id!);
                    });
                }

                await ringTable(after, other.id);
                return asTable(after);
            },

            async remove(me, tableId, handle)
            {
                const gone = await table.remove(me, tableId, handle);
                const after = await mustTable(me, tableId);

                await courtesy('table ring', async () =>
                {
                    if (gone.conversationId !== null)
                    {
                        live?.chatChanged(gone.conversationId, gone.userId);
                    }
                    live?.tableChanged(after.id, [...await table.peopleAt(after.id), gone.userId]);
                });

                await courtesy('removal notice', () => tell({
                    userId: gone.userId,
                    kind: 'table-removed',
                    actorId: me,
                    ref: { tableId: after.id, game: after.game },
                    dedupeKey: `removed:${ after.id }`
                }));

                return asTable(after);
            },

            async close(me, tableId)
            {
                const before = await mustTable(me, tableId);
                const people = await table.peopleAt(before.id);

                await table.close(me, before.id);

                if (before.conversation_id !== null)
                {
                    live?.chatChanged(before.conversation_id);
                }
                live?.tableChanged(before.id, people);
            },

            async setVoice(me, tableId, voice)
            {
                await table.setVoice(me, tableId, voice);
                const after = await mustTable(me, tableId);
                await ringTable(after);
                return asTable(after);
            }
        },

        calls: {
            state: async (me) => ({ calls: (await calls.mine(me)).map((row) => callRead(me, row)) }),

            async view(me, callId)
            {
                const row = await calls.one(me, callId);

                if (row === null)
                {
                    throw callRefusal('call-missing');
                }

                return callRead(me, row);
            },

            ring: async (me, room) => await callAnswer(me, await calls.ring(me, room)),
            join: async (me, callId) => await callAnswer(me, await calls.join(me, callId)),
            accept: async (me, callId) => await callAnswer(me, await calls.accept(me, callId)),
            decline: async (me, callId) => await callAnswer(me, await calls.decline(me, callId)),
            hangUp: async (me, callId) => await callAnswer(me, await calls.hangUp(me, callId)),
            end: async (me, callId) => await callAnswer(me, await calls.end(me, callId)),
            hand: async (me, callId, up) => await callAnswer(me, await calls.hand(me, callId, up)),
            hold: async (me, callId, handle, held) => await callAnswer(me, await calls.hold(me, callId, handle, held)),
            holdAll: async (me, callId) => await callAnswer(me, await calls.holdAll(me, callId)),
            remove: async (me, callId, handle) => await callAnswer(me, await calls.remove(me, callId, handle)),

            async room(me, room)
            {
                const found = await calls.ofRoom(me, room);

                if (found === null)
                {
                    throw new NotFoundError('No conversation with that id.');
                }

                return found.call === null ? {} : { call: found.call };
            },

            async history(me, cursor)
            {
                const page = await calls.history(me, cursor);

                return {
                    calls: page.rows.map((row) => ({
                        id: row.id,
                        room: row.room,
                        kind: row.kind,
                        ...(row.with === null ? {} : { with: row.with }),
                        ...(row.group === null ? {} : { group: row.group }),
                        out: row.out,
                        ending: row.ending,
                        at: row.at.toISOString(),
                        seconds: row.seconds
                    })),
                    ...(page.cursor === undefined ? {} : { cursor: page.cursor })
                };
            }
        },

        party: {
            state: (me) => party.state(me),

            async invite(me, handle, game)
            {
                teamed(await party.invite(me, handle, game));

                return party.state(me);
            },

            async accept(me, partyId)
            {
                teamed(await party.accept(me, partyId));

                return party.state(me);
            },

            async decline(me, partyId)
            {
                teamed(party.decline(me, partyId));
            },

            async leave(me, partyId)
            {
                teamed(party.leave(me, partyId));
            }
        },

        match: {
            view: async (me, matchId) =>
            {
                const load = await match.view(me, matchId);

                return load === null ? null : asMatch(load);
            },

            since: async (me, matchId, rev) =>
            {
                const found = await match.since(me, matchId, rev);

                if (found === null)
                {
                    return null;
                }

                return { match: asMatch(found.load), events: logged(found.events) };
            },

            start: async (me, tableId) =>
            {
                const seen = await table.byId(me, tableId);
                if (seen !== null && seen.stake === null && seen.tournament === null && seen.match_id === null)
                {
                    throw tableRefusal('gram-required', 'Every table is played for a stake. Pick a Gram amount.');
                }
                if (seen !== null && seen.stake !== null && seen.stake_currency === 'gram' && seen.match_id === null)
                {
                    // Manual retry of the Gram lock: debit and deal now if
                    // everybody is ready and funded, else say why not.
                    const locked = await gramBetting.lockIfReady(seen.id);
                    if (locked.locked === null && locked.reason === 'funds')
                    {
                        throw tableRefusal('gram-funds', 'Somebody at that table does not have the Gram stake in their balance.');
                    }
                    if (locked.locked === null && locked.reason === 'ineligible')
                    {
                        throw tableRefusal('gram-ineligible', 'Somebody at that table cannot play for Gram.');
                    }
                    if (locked.locked === null && locked.reason === 'unavailable')
                    {
                        throw tableRefusal('gram-off', 'Playing for Gram is not open here.');
                    }
                }
                const load = await startPushed(me, tableId);

                await courtesy('turn notice', () => nudgeTurn(load, me));

                return asMatch(load);
            },

            play: async (me, matchId, input) =>
                await played(me, matchId, { play: input.play, key: input.key, rev: input.rev }),

            resign: async (me, matchId, input) => await played(me, matchId, { play: null, key: input.key }),

            history: (me, cursor) => match.history(me, cursor),

            record: (handle) => achieve.recordOf(handle),
            ladder: (handle, game, family) => achieve.ladderOf(handle, game, family),

            leaderboard: (game, window, after) => achieve.leaderboardOf(game, window, after),

            /**
             * The game as it stands, for nobody's seat. What a watcher may see is the engine's view
             * and log for no seat, never a matter of when they look: a live board tells a watcher
             * strictly less than it tells any player, and anybody who wanted to coach a player could
             * watch that player's own screen, so the thirty seconds watchers were held back protected
             * nothing (`docs/design/2026-10-28-live-watch-donations-markets-design.md`).
             */
            async watch(me, matchId, rev)
            {
                const load = await match.peek(matchId);

                if (load === null)
                {
                    return null;
                }

                /**
                 * Checked whether or not the game is still going.
                 *
                 * It used to be `found.live && ...`, which read as an optimisation and was a hole:
                 * a match that had FINISHED skipped the table check entirely, so any signed-in
                 * caller holding a match id could read the final board of a game played at a
                 * private room table they were never in - the players, the positions and who won.
                 * A game being over does not make the room it was played in public.
                 */
                if (!await table.watchableTable(me, load.match.tableId))
                {
                    return null;
                }

                const shown = load.match.rev;
                const from = rev === null || !Number.isFinite(rev) ? shown : Math.min(Math.max(Math.trunc(rev), 0), shown);
                const events = shown - from > WATCH_TAIL ? [] : await match.told(load, from);

                return { match: asMatch(load), live: load.match.finishedAt === null, events: logged(events) };
            },

            async proof(me, matchId)
            {
                const played = await match.proof(me, matchId);
                const paid = played === null ? null : await stakes.proofOf(matchId);

                if (played === null || paid === null)
                {
                    return null;
                }

                const who = new Map(played.players.map((player) => [player.seat, player.who]));

                return {
                    game: played.match.game,
                    variant: played.match.variant,
                    seats: played.players.map((player) => player.seat),
                    target: played.table.target,
                    cube: played.table.cube,
                    blinds: played.table.blinds as MatchProof['blinds'],
                    chainId: paid.chainId,
                    vault: paid.vault,
                    amount: paid.escrow.amount,
                    feeBps: paid.escrow.feeBps,
                    state: paid.escrow.state,
                    players: paid.seats.map((seat) => ({
                        seat: seat.seat,
                        who: who.get(seat.seat) ?? '',
                        address: seat.address,
                        commit: seat.commitment,
                        secret: seat.secret,
                        nonce: seat.nonce,
                        deadline: Math.floor(seat.deadline.getTime() / 1000),
                        signature: seat.signature
                    })),
                    actions: played.actions.map((action) => ({
                        rev: action.rev,
                        seat: action.seat,
                        kind: action.kind,
                        payload: JSON.stringify(action.payload),
                        events: JSON.stringify(action.events)
                    })),
                    ...(paid.escrow.openTx === null ? {} : { openTx: paid.escrow.openTx }),
                    ...(paid.escrow.closeTx === null ? {} : { closeTx: paid.escrow.closeTx })
                };
            },

            async watchable(me, game)
            {
                const rows = await table.watchable(me, game, WATCHABLE_MAX);

                return {
                    tables: rows.map((row) => ({
                        id: row.id,
                        code: row.code,
                        game: row.game,
                        seats: row.seats,
                        players: row.players ?? [],
                        startedAt: row.started_at.toISOString()
                    }))
                };
            }
        },

        notify: {
            async page(me, cursor, notice)
            {
                const kinds = notice !== undefined && isNotice(notice)
                    ? Object.keys(NOTICE_OF).filter((kind) => NOTICE_OF[kind] === notice)
                    : null;
                const page = await notify.page(me, cursor, kinds);

                return {
                    items: page.items.map(asNotification),
                    hasMore: page.hasMore,
                    unread: await notify.unread(me),
                    ...(page.cursor === undefined ? {} : { cursor: page.cursor })
                };
            },

            async markRead(me, id)
            {
                await notify.markRead(me, id);
                live?.selfChanged(me, 'notifications');
            },

            async markAllRead(me)
            {
                await notify.markAllRead(me);
                live?.selfChanged(me, 'notifications');
            },

            async dismiss(me, id)
            {
                await notify.dismiss(me, id);
                live?.selfChanged(me, 'notifications');
            },

            pushKey: async () => (await keys().catch(() => null))?.publicKey,

            subscribe: (me, input) => notify.subscribe(me, input),
            unsubscribe: (me, endpoint) => notify.unsubscribe(me, endpoint)
        },

        device: {
            async list(me, sessionId)
            {
                const [devices, current] = await Promise.all([
                    device.list(me),
                    device.deviceOfSession(sessionId)
                ]);
                return { devices: devices.map(asDevice), ...(current === null ? {} : { current }) };
            },

            challenge: (me, deviceId) => device.challenge(me, deviceId),

            /**
             * Enrolling changes who this account can be sealed to, so it rings every room it is in:
             * a peer with the thread open re-reads the epoch, sees `stale`, and the next thing anybody
             * says is sealed to the new browser too.
             */
            async enrol(me, sessionId, input)
            {
                const row = await device.enrol(me, sessionId, input);

                await ringRooms(me);
                return asDevice(row);
            },

            async rename(me, deviceId, label)
            {
                const row = await device.rename(me, deviceId, label);
                live?.selfChanged(me, 'devices');
                return asDevice(row);
            },

            /**
             * Revoking has to REACH the device, not merely mark it.
             *
             * The sessions bound to it are revoked in the same transaction, and their sockets are
             * closed here - a revoked device holding a live connection is a device that has not
             * been revoked yet.
             */
            async revoke(me, deviceId)
            {
                const { device: row, sessions } = await device.revoke(me, deviceId);
                if (sessions.length > 0)
                {
                    live?.sessionsRevoked(sessions);
                }

                // The same doorbell, for the opposite reason: this device must stop being wrapped
                // to, and nobody else learns that until they read the epoch again.
                await ringRooms(me);
                return asDevice(row);
            },

            /* ------------------------------------------------------ recovery */

            async recovery(me)
            {
                const vault = await recovery.vaultOf(me);

                return vault === null
                    ? { configured: false }
                    : {
                        configured: true,
                        salt: vault.salt,
                        checkValue: vault.check_value,
                        createdAt: vault.created_at.toISOString()
                    };
            },

            async setRecovery(me, sessionId, input)
            {
                const vault = await recovery.setVault(me, await device.deviceOfSession(sessionId), input);

                return {
                    configured: true,
                    salt: vault.salt,
                    checkValue: vault.check_value,
                    createdAt: vault.created_at.toISOString()
                };
            },

            async clearRecovery(me, sessionId)
            {
                await recovery.clearVault(me, await device.deviceOfSession(sessionId));
            },

            async archive(me, input)
            {
                await recovery.archive(me, input.conversationId, input.epoch, input.wrapped);
            },

            async archived(me)
            {
                return {
                    entries: (await recovery.archived(me)).map((row) => ({
                        conversationId: row.conversation_id,
                        epoch: row.epoch,
                        wrapped: row.wrapped
                    }))
                };
            },

            async recoveryChallenge(me, deviceId)
            {
                return recovery.challenge(me, deviceId);
            },

            restore: (me, input) => recovery.restore(me, input.deviceId, input.nonce, input.signature)
        },

        chat: {
            async list(me, cursor)
            {
                const page = await chat.list(me, cursor);

                return {
                    conversations: page.rows.map(asConversation),
                    ...(page.cursor === undefined ? {} : { cursor: page.cursor })
                };
            },

            /**
             * Membership IS the authorisation, exactly as it is for reading the messages.
             *
             * `mustBeMember` throws the same NotFoundError a missing conversation does, so an id
             * cannot be probed for existence by asking who is in it.
             */
            async devices(me, conversationId)
            {
                await chat.mustBeMember(me, conversationId);
                return asConversationDevices(await peers.forConversation(conversationId));
            },

            /**
             * Who could have signed what is in this thread - including devices since revoked.
             *
             * The same guard, because it publishes the same class of fact. What it does NOT do is
             * filter by revocation: a device that signed in March and was signed out in April
             * still signed it, and a reader who cannot check that signature has a thread whose
             * provenance evaporated because somebody replaced a laptop.
             */
            async signers(me, conversationId)
            {
                await chat.mustBeMember(me, conversationId);

                const rows = await peers.signersFor(conversationId);

                return {
                    signers: rows.map((row) => ({
                        accountId: row.account_id,
                        handle: row.handle,
                        id: row.device_id,
                        exchangeKey: row.exchange_key,
                        signingKey: row.signing_key,
                        revoked: row.revoked,
                        attested: row.attested,
                        address: row.attested_address,
                        message: row.attested_message,
                        signature: row.attested_signature
                    }))
                };
            },

            async epoch(me, sessionId, conversationId, epoch, asDeviceId)
            {
                await chat.mustBeMember(me, conversationId);

                const wanted = epoch === undefined ? null : Number(epoch);

                if (wanted !== null && (!Number.isSafeInteger(wanted) || wanted < 1))
                {
                    throw new NotFoundError('That epoch does not exist in this conversation.');
                }

                // The caller names its device and this checks the device is theirs - the same
                // authorisation `mint` does. Falling back to the session's device keeps a browser
                // that has not said which one working, but it is no longer the only way to be
                // answered: a session created by signing in carries no device at all, and a browser
                // that already holds keys is never offered the enrolment that would set one.
                const asking = asDeviceId === undefined
                    ? await device.deviceOfSession(sessionId)
                    : asDeviceId;

                if (asking !== null && asDeviceId !== undefined && await epochs.mine(me, asking) === null)
                {
                    throw new NotFoundError('There is no device of yours under that id.');
                }

                const state = await epochs.state(conversationId, asking, wanted);

                return {
                    ...(state.epoch === null ? {} : {
                        epoch: state.epoch.epoch,
                        mintedBy: state.epoch.minted_by,
                        recipients: state.epoch.recipients,
                        signature: state.epoch.signature,
                        confirmation: state.epoch.confirmation
                    }),
                    ...(state.wrapped === null ? {} : {
                        wrapped: { ephemeralKey: state.wrapped.ephemeral_key, wrapped: state.wrapped.wrapped }
                    }),
                    nextSeq: state.nextSeq,
                    eligible: state.eligible,
                    stale: state.stale
                };
            },

            /**
             * Claims the next epoch for this conversation.
             *
             * Wallet sign-in does not bind a session to an existing device. The epoch service
             * instead verifies that the named device belongs to this account and signed the
             * commitment, proving possession of its private key.
             */
            async mint(me, conversationId, input)
            {
                await chat.mustBeMember(me, conversationId);

                const minted = await epochs.mint(me, conversationId, input);

                if (minted)
                {
                    // Everybody in the thread needs to know there is a new key to fetch before
                    // they can read the next line. The doorbell says the conversation changed;
                    // the store re-reads the epoch through the route that already exists.
                    live?.chatChanged(conversationId);
                }

                return { minted, epoch: input.epoch };
            },

            async messages(me, conversationId, cursor, limit)
            {
                const page = await chat.messages(me, conversationId, cursor, threadSize(limit));
                const reactions = asRelations(page.reactions);
                const edits = asRelations(page.edits);
                const takable = (row: MessageRow) => row.kind === 'text' || row.kind === 'voice' || row.kind === 'file';
                const staff = await group.staffIn(conversationId);
                const edited = (row: Parameters<typeof asMessage>[0]) =>
                {
                    const changed = edits.get(row.id);
                    const rank = !takable(row) || row.sender_account_id === null ? undefined : staff.get(row.sender_account_id);

                    return {
                        ...asMessage(row),
                        ...(changed === undefined ? {} : { edits: changed }),
                        ...(rank === undefined ? {} : { rank })
                    };
                };

                return {
                    messages: page.messages.map((row) =>
                    {
                        const on = reactions.get(row.id);
                        return { ...edited(row), ...(on === undefined ? {} : { reactions: on }) };
                    }),
                    hasMore: page.hasMore,
                    ...(page.cursor === undefined ? {} : { cursor: page.cursor }),
                    ...(page.pins === null ? {} : {
                        pins: page.pins.map((row) => ({
                            message: edited(row),
                            ...(row.pinned_by === null ? {} : { by: row.pinned_by }),
                            at: row.pinned_at.toISOString()
                        }))
                    })
                };
            },

            async send(me, sessionId, conversationId, input)
            {
                const message = asMessage(
                    await chat.send(me, conversationId, await device.deviceOfSession(sessionId), input)
                );

                // A reaction or an edit changes a line already in the room: everybody there reads it
                // again, and nobody is told anything new happened.
                if (input.kind === 'reaction' || input.kind === 'edit')
                {
                    live?.chatChanged(conversationId);
                    return message;
                }

                const told = await notify.tellAll(await chat.recipients(conversationId), {
                    kind: 'message',
                    actorId: me,
                    ref: { conversationId },
                    dedupeKey: `chat:${ conversationId }`
                });

                for (const recipient of told)
                {
                    live?.selfChanged(recipient, 'notifications');
                    wake(recipient);
                }

                live?.chatChanged(conversationId);
                return message;
            },

            async sendAlbum(me, sessionId, conversationId, input)
            {
                const rows = await chat.sendAlbum(me, conversationId, await device.deviceOfSession(sessionId), input.album, input.messages);
                const recipients = await chat.recipients(conversationId);
                const told = new Set<string>();

                // Each photo and video is a message, so the room's row counts every one of them.
                for (let item = 0; item < rows.length; item += 1)
                {
                    for (const recipient of await notify.tellAll(recipients, {
                        kind: 'message',
                        actorId: me,
                        ref: { conversationId },
                        dedupeKey: `chat:${ conversationId }`
                    }))
                    {
                        told.add(recipient);
                    }
                }

                for (const recipient of told)
                {
                    live?.selfChanged(recipient, 'notifications');
                    wake(recipient);
                }

                live?.chatChanged(conversationId);
                return { messages: rows.map(asMessage) };
            },

            async remove(me, conversationId, messageId)
            {
                await chat.remove(me, conversationId, messageId, group);
                live?.chatChanged(conversationId);
            },

            async removeAlbum(me, conversationId, album)
            {
                await chat.removeAlbum(me, conversationId, album, group);
                live?.chatChanged(conversationId);
            },

            async media(me, conversationId, kind, cursor)
            {
                const page = await chat.media(me, conversationId, kind, cursor);

                return { messages: page.messages.map(asMessage), ...(page.cursor === undefined ? {} : { cursor: page.cursor }) };
            },

            async pinLine(me, conversationId, messageId)
            {
                if (!await chat.pin(me, conversationId, messageId, true, group))
                {
                    return;
                }

                const groupId = await chat.groupOf(conversationId);
                const row = groupId === null ? null : await group.byId(me, groupId);
                if (row !== null)
                {
                    await announce(row, me, 'pinned', {});
                }
                live?.chatChanged(conversationId);
            },

            async unpinLine(me, conversationId, messageId)
            {
                if (await chat.pin(me, conversationId, messageId, false, group))
                {
                    live?.chatChanged(conversationId);
                }
            },

            storeVoice: (me, id, bytes) => chat.storeVoice(me, id, bytes),

            voiceFile: (me, id) => chat.voiceFile(me, id),

            storeFile: (me, id, bytes) => chat.storeFile(me, id, bytes),

            file: (me, id) => chat.file(me, id),

            async played(me, conversationId, messageId)
            {
                const play = await chat.played(me, conversationId, messageId);

                live?.chatSeen(conversationId, me);

                if (play.first && play.sender !== null && play.sender !== me)
                {
                    live?.chatSeen(conversationId, play.sender);
                }
            },

            /**
             * Changes how long messages in this room last, and SAYS SO in the thread.
             *
             * The line is the point. A rule about how long words survive is not something to alter
             * behind somebody's back, and a change nobody can see is one people discover by
             * noticing their history is shorter than they remember.
             */
            async setExpiry(me, conversationId, seconds)
            {
                const set = await chat.setExpiry(me, conversationId, seconds);

                await chat.post(
                    conversationId,
                    'system',
                    set === null
                        ? { key: 'chat.line.expiry.off', params: {} }
                        : { key: 'chat.line.expiry.on', params: { name: String(set) } },
                    me
                );

                live?.chatChanged(conversationId);
                return set;
            },

            async markRead(me, conversationId)
            {
                const read = await chat.markRead(me, conversationId);

                live?.chatSeen(conversationId, me);

                for (const sender of read.passed)
                {
                    live?.chatSeen(conversationId, sender);
                }

                await courtesy('message notice read', async () =>
                {
                    if (await notify.readUpTo(me, 'message', `chat:${ conversationId }`, read.at))
                    {
                        live?.selfChanged(me, 'notifications');
                    }
                });
            },

            async setPinned(me, conversationId, pinned)
            {
                await chat.setPinned(me, conversationId, pinned);
                live?.chatSeen(conversationId, me);
            },

            async openDirect(me, handle)
            {
                const other = await social.personByHandle(handle);
                if (other === null)
                {
                    throw new NotFoundError('No account with that name.');
                }
                const conversationId = await chat.openDirect(me, other.id);
                live?.chatChanged(conversationId);
                return conversationId;
            }
        }
    };
}
