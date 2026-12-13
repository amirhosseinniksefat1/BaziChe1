import { NotFoundError } from '@azerothjs/http';
import { feature, reply } from '@azerothjs/http/api';

import { clearSessionCookie, offChain, readSessionToken, requireSession, sessionCookie } from './http/auth.ts';
import type { Ports } from './ports.ts';
import {
    achievementLadder,
    leaderboard,
    leaderboardQuery,
    adminRate,
    adminRateInput,
    adminTournament,
    adminTournamentRemove,
    adminTournamentSwitch,
    adminTournamentTime,
    adminTournaments,
    adminTournamentsQuery,
    tournamentCreateInput,
    tournamentKickInput,
    tournamentDetail,
    tournamentList,
    tournamentsQuery,
    liveCounts,
    matchHistory,
    personRecord,
    ladderQuery,
    ack,
    answerInput,
    voiceSwitch,
    vaultAmountInput,
    vaultGames,
    vaultGamesQuery,
    reclaimInput,
    stakeTerms,
    quickStakeInput,
    vaultBreakInput,
    vaultState,
    vaultTermsInput,
    shopBalance,
    shopChooseInput,
    shopCollection,
    shopEarnings,
    shopOrder,
    shopOrderInput,
    shopOrders,
    shopOrdersQuery,
    shopPurchase,
    shopSentInput,
    shopState,
    walletCall,
    donation,
    donationInput,
    donationPaying,
    donationPlayers,
    donationPlayersQuery,
    donations,
    donationsAcceptInput,
    donationsAccepting,
    donationsQuery,
    donationSentInput,
    donationsState,
    marketClaimInput,
    marketClaimSentInput,
    marketLook,
    marketPaying,
    marketPosition,
    marketPositionInput,
    marketPositions,
    marketPositionsQuery,
    marketSentInput,
    marketsState,
    adminClearInput,
    adminHistoryQuery,
    adminLiftInput,
    adminNoteInput,
    adminPeople,
    adminPeopleQuery,
    adminPerson,
    adminReport,
    adminReports,
    adminReportsQuery,
    adminReviewInput,
    reportsWaiting,
    adminGiveInput,
    adminTakeInput,
    adminShop,
    adminShopFeatureInput,
    adminShopRepriceInput,
    adminShopItemInput,
    adminMarkets,
    adminMinterAsked,
    adminMinterInput,
    adminMinters,
    adminMinterSentInput,
    adminShopMoney,
    adminShopOrders,
    adminShopOrdersQuery,
    adminShopRefundInput,
    adminCampaignInput,
    adminCampaignMove,
    adminCampaignsQuery,
    adminInviteCampaign,
    adminInviteCampaigns,
    adminInviteReward,
    adminInviteRewards,
    adminInvites,
    adminRewardDecision,
    adminRewardsQuery,
    adminPlay,
    adminGameInput,
    adminMatches,
    adminMatchesQuery,
    adminTables,
    adminTablesQuery,
    adminOverview,
    adminCheckClose,
    adminCheckClosed,
    adminChecks,
    adminChecksQuery,
    adminNotice,
    adminSeasons,
    adminSeasonStart,
    adminNoticeEnd,
    adminNoticeInput,
    adminLive,
    adminLiveQuery,
    adminVoidInput,
    adminCloseInput,
    adminSignOutInput,
    adminMinorInput,
    adminDeleteInput,
    adminDeleted,
    adminSuspendInput,
    adminVault,
    adminFeeInput,
    adminGameFeeInput,
    adminRefereeInput,
    adminPauseInput,
    staffInput,
    staffList,
    staffLog,
    staffLogQuery,
    chatMessage,
    archiveInput,
    archiveList,
    conversationDevices,
    conversationSigners,
    epochQuery,
    expiryInput,
    expiryResult,
    epochState,
    mintEpochInput,
    mintResult,
    conversationList,
    conversationRef,
    cursorQuery,
    notificationQuery,
    threadQuery,
    albumInput,
    albumSent,
    mediaPage,
    mediaQuery,
    chainPerson,
    chainProfileState,
    chainPublish,
    profileSponsorAsk,
    profileSponsored,
    profileSponsorInput,
    nftPage,
    nftQuery,
    rewardState,
    rewardQuestClaim,
    rewardClaimAll,
    rewardActivity,
    rewardWithdraw,
    rewardHistoryPage,
    challenge,
    challengeInput,
    langQuery,
    device,
    deviceLabelInput,
    recoveryChallengeInput,
    recoveryChallengeOut,
    recoveryRestoreInput,
    recoveryRestoreOut,
    recoveryState,
    recoveryVaultInput,
    deviceList,
    deviceRef,
    enrolInput,
    gameList,
    groupAddable,
    groupAnswerInput,
    groupBanned,
    groupCreateInput,
    channelFaceInput,
    channelList,
    channelMembers,
    channelPage,
    channelPageQuery,
    channelPost,
    channelPostInput,
    channelRoleInput,
    channelSummary,
    voteInput,
    groupEditInput,
    groupLinkFace,
    groupLinkInput,
    groupLinks,
    groupList,
    groupLog,
    groupMembers,
    groupMembersQuery,
    groupMuteInput,
    groupRequests,
    groupReport,
    groupReports,
    groupReportsQuery,
    groupReportCloseInput,
    groupRoleInput,
    groupSummary,
    groupSwitchesInput,
    account,
    avatarInput,
    avatarResult,
    handleInput,
    handleResult,
    profileInput,
    messagePage,
    muteInput,
    notificationPage,
    namesQuery,
    peopleQuery,
    personList,
    pinInput,
    personRef,
    pinLineInput,
    pushEndpoint,
    pushKey,
    pushSubscribeInput,
    personView,
    publicPerson,
    inviteBoard,
    inviteCard,
    inviteEarnings,
    inviteListed,
    inviteListedInput,
    inviteSummary,
    invitedPeople,
    invitedQuery,
    inviteVisitInput,
    privacy,
    privacyInput,
    reportInput,
    reportList,
    reportResult,
    requestResult,
    openQuery,
    leaveInput,
    readyInput,
    seatResult,
    sendInput,
    serverInfo,
    tableCreateInput,
    tableList,
    tableQuickInput,
    tableSummary,
    sessionState,
    signOutResult,
    telegramSignIn,
    telegramLaunchDiagnostic,
    telegramDiagnosticAck,
    gramState,
    gramChallenge,
    gramDepositInfo,
    gramLinkInput,
    gramClientDiagnostic,
    gramDiagnosticAck,
    gramWithdrawInfo,
    gramWithdrawInput,
    gramWithdrawal,
    gramHistory,
    adminGramRake,
    adminGramGrant,
    adminGramGrantInput,
    casinoState,
    casinoClientSeed,
    casinoClientSeedInput,
    casinoSlots,
    casinoSlotsInput,
    casinoRoulette,
    casinoRouletteInput,
    casinoBlackjack,
    casinoBlackjackInput,
    casinoBlackjackActionInput,
    casinoCrash,
    casinoCrashStart,
    casinoCrashInput,
    casinoCrashCashoutInput,
    casinoHistory,
    socialGraph,
    suggestionList,
    walletSignIn,
    matchView,
    matchWatch,
    matchProof,
    watchableTables,
    matchDelta,
    matchAck,
    matchActionInput,
    matchPlayInput,
    historyQuery,
    sinceQuery,
    partyInput,
    callInput,
    callHandInput,
    callHoldInput,
    callPersonInput,
    callView,
    callsState,
    callHistory,
    voiceChatState,
    partyState
} from './schemas.ts';
import { NAMES_MAX, PEOPLE_FOUND_MAX } from './domains/social/names.ts';

/**
 * The whole API, declared once.
 *
 * Every route name is written exactly once: it keys this object, the manifest, the browser's
 * `client.<feature>.<route>`, and the OpenAPI operation.
 *
 * Handlers are taken from `ports` rather than imported, which is what keeps this file - and
 * therefore the browser's typed client - clear of the server's decorated entities. See
 * `./ports.ts` for why that matters.
 */
/**
 * The leaderboard's cursor, which arrives as text because every query parameter does.
 *
 * Anything that is not a non-negative whole number is treated as no cursor at all rather than as an
 * error: a board asked for with a junk `after` is a board somebody should still get, from the top.
 * The ceiling keeps it away from the integer comparison it ends up in, where an out-of-range value
 * is a 22003 and reaches a person as a 500.
 */
function rankAfter(raw: string | undefined): number | undefined
{
    if (raw === undefined)
    {
        return undefined;
    }

    const after = Number(raw);

    return Number.isSafeInteger(after) && after >= 0 && after <= 1_000_000 ? after : undefined;
}

/** Whether a table's stake, as it arrives, asks for any NURA at all. */
const staked = (stake: string | undefined) => stake !== undefined && /[1-9]/.test(stake);

/** The account as its own session sees it: a guest session says so, and nothing else does. */
function asSignedIn<T extends object>(found: T, guest: boolean): T & { guest?: true }
{
    return guest ? { ...found, guest: true } : found;
}

export function buildApi(ports: Ports)
{
    const session = requireSession((request) => ports.identity.principal(request));

    const onlyAdmin = <T>(answer: T | null) =>
    {
        if (answer === null)
        {
            throw new NotFoundError('Nothing there.');
        }

        return answer;
    };

    return {
        meta: feature('/meta', (routes) => ({
            /**
             * What the client needs before it can decide anything: the wire version it must
             * speak. Deliberately unguarded and deliberately tiny.
             */
            info: routes.get('/', { output: serverInfo }, () => ports.meta.info())
        })),

        catalogue: feature('/catalogue', (routes) => ({
            /**
             * The game catalogue. Unguarded on purpose - the signed-out landing page lists games
             * too, and nothing here is anyone's private data.
             */
            games: routes.get('/games', { output: gameList }, () => ports.catalogue.games()),

            /** What is actually being played. Counted from open tables, never simulated. */
            live: routes.get('/live', { output: liveCounts }, () => ports.catalogue.live()),

            /**
             * The best ratings at one game.
             *
             * Unguarded with the rest of the catalogue: a rating is the aggregate a profile already
             * publishes, and a board nobody can see until they sign in is a board that cannot say
             * what the place is like.
             */
            leaderboard: routes.get('/games/:game/leaderboard', { output: leaderboard, query: leaderboardQuery }, (context) =>
                ports.match.leaderboard(context.params.game, context.query.window ?? 'all', rankAfter(context.query.after)))
        })),

        /**
         * Signing in. The feature carries NO guard - it is the way in - so each route says for
         * itself whether it needs one. `routes.with(session)` is the greppable inventory of the
         * ones that do.
         */
        auth: feature('/auth', (routes) => ({
            /**
             * Who is signed in, if anyone.
             *
             * Answers 200 with an absent account rather than 401, because "signed out" is a
             * normal state for this route and the client asks it on every boot. A 401 here would
             * make a perfectly healthy first visit look like a failure in the console.
             */
            me: routes.get('/me', { output: sessionState }, async (context) =>
            {
                const principal = await ports.identity.principal(context.request);
                if (principal === null)
                {
                    const ended = await ports.identity.ended(context.request);
                    return ended === null ? {} : { ended };
                }
                const found = await ports.identity.me(principal.userId);
                if (found === null)
                {
                    return {};
                }
                const account = asSignedIn(found, principal.guest === true);

                // The cookie is sent again, a whole lifetime from now, as the session row slides:
                // a cookie that ran out on day thirty would sign a daily player out all the same.
                const token = readSessionToken(context.request, ports.identity.secureCookies);
                return token === null
                    ? { account }
                    : reply(200, { account, token }, { 'set-cookie': sessionCookie(token, ports.identity.secureCookies) });
            }),

            /**
             * Issues the challenge a wallet must sign.
             *
             * POST, not GET: it writes a nonce row. A GET that mutates is a GET a browser will
             * happily prefetch.
             */
            challenge: routes.post(
                '/challenge',
                { input: challengeInput, output: challenge },
                (context) => ports.identity.challenge(context.input.address, context.input.device)
            ),

            /** Verifies the signature, burns the nonce, and sets the session cookie. */
            wallet: routes.post(
                '/wallet',
                { input: walletSignIn, output: sessionState },
                async (context) =>
                {
                    const established = await ports.identity.signInWithWallet({
                        address: context.input.address,
                        nonce: context.input.nonce,
                        signature: context.input.signature,
                        providerRdns: context.input.providerRdns,
                        userAgent: context.request.headers.get('user-agent') ?? '',
                        guest: context.input.guest,
                        invite: context.input.invite,
                        device: context.input.device
                    });

                    return reply(200, { account: asSignedIn(established.account, context.input.guest === true), token: established.token }, {
                        'set-cookie': sessionCookie(established.token, ports.identity.secureCookies)
                    });
                }
            ),

            /**
             * Verifies a Telegram Mini App launch (`initData`) and opens a session for that
             * Telegram account. The answer carries the token as well as setting the cookie:
             * inside Telegram's frame the cookie is never delivered back, so the token in the
             * body is the credential the client actually holds.
             */
            telegram: routes.post(
                '/telegram',
                { input: telegramSignIn, output: sessionState },
                async (context) =>
                {
                    const established = await ports.identity.signInWithTelegram({
                        initData: context.input.initData,
                        userAgent: context.request.headers.get('user-agent') ?? ''
                    });

                    return reply(200, { account: asSignedIn(established.account, true), token: established.token }, {
                        'set-cookie': sessionCookie(established.token, ports.identity.secureCookies)
                    });
                }
            ),

            /**
             * The launch diagnostic beacon: booleans and parameter names, logged and
             * forgotten. Unauthenticated because the launch it describes may have no
             * session - that is the point - and metered with the sign-in routes so the
             * log line cannot be bought in bulk.
             */
            telegramDiagnostic: routes.post(
                '/telegram-diagnostic',
                { input: telegramLaunchDiagnostic, output: telegramDiagnosticAck },
                (context) =>
                {
                    ports.identity.noteTelegramLaunch(context.input);
                    return {};
                }
            ),

            signOut: routes.with(session).post(
                '/sign-out',
                { output: signOutResult },
                async (context) =>
                {
                    await ports.identity.signOut(context.principal.sessionId);
                    return reply(200, { ended: 1 }, {
                        'set-cookie': clearSessionCookie(ports.identity.secureCookies)
                    });
                }
            ),

            /**
             * Ends every session for this account, this one included. What a person reaches for
             * after losing a laptop, so it must not leave the current device signed in.
             */
            signOutEverywhere: routes.with(session).post(
                '/sign-out-everywhere',
                { output: signOutResult },
                async (context) =>
                {
                    const ended = await ports.identity.signOutEverywhere(context.principal.userId);
                    return reply(200, { ended }, {
                        'set-cookie': clearSessionCookie(ports.identity.secureCookies)
                    });
                }
            ),

            claimHandle: routes.with(session).post(
                '/handle',
                { input: handleInput, output: handleResult },
                async (context) =>
                {
                    const handle = await ports.identity.claimHandle(context.principal.userId, context.input.handle);
                    return { handle };
                }
            ),

            /**
             * The display name and the bio, which are the account's to write.
             *
             * Separate from `/handle` because a handle is CLAIMED and can be refused, and one
             * request that half-succeeds leaves somebody unable to tell which half did.
             */
            profile: routes.with(session).post(
                '/profile',
                { input: profileInput, output: account },
                async (context) => asSignedIn(await ports.identity.setProfile(context.principal.userId, context.input), context.principal.guest === true)
            ),

            avatar: routes.with(session).post(
                '/avatar',
                { input: avatarInput, output: avatarResult },
                (context) => ports.identity.uploadAvatar(context.input.data)
            )
        })),

        /**
         * The social graph, and the privacy that governs it.
         *
         * Every route is guarded at the FEATURE, because there is no such thing as a signed-out
         * view of somebody's relationships. `guard()` here rather than `routes.with()` on each
         * one means a route added later is protected by default instead of by remembering.
         */
        /**
         * The NuraProfile registry, which is the ecosystem's identity and not this product's.
         *
         * Read here rather than in the browser because the ABI is already on this side for the
         * write path, and two descriptions of one contract are two things to keep in step. The
         * transactions come back UNSENT: composing calldata is this half's job, sending it is the
         * wallet's, and nothing on this server ever holds a key that could sign one.
         */
        /**
         * Profiles for somebody who has not connected a wallet, so a shared link opens for anyone.
         *
         * A public route publishes everything on it, so each read is the screen's and no more, and
         * every one asks `shown` first: a minor, a suspended account and a handle nobody holds are
         * one answer, the bytes of an account that does not exist.
         */
        public: feature('/public', (routes) =>
        {
            const shown = async (handle: string) =>
            {
                const person = await ports.social.shown(handle);

                if (person === null)
                {
                    throw new NotFoundError('No account with that name.');
                }

                return person;
            };

            return {
                person: routes.get('/people/:handle', { output: publicPerson }, (context) => shown(context.params.handle)),

                /** Who an invite link invites to. A link that no longer works is a page that is not there. */
                invite: routes.get('/invites/:code', { output: inviteCard }, (context) => ports.invites.card(context.params.code)),

                /** That a device opened a link: once a day, and never when its reader is the code's own owner. */
                visit: routes.post('/invites/:code/visit', { input: inviteVisitInput, output: ack }, async (context) =>
                {
                    const reader = await ports.identity.principal(context.request);

                    await ports.invites.visit(context.params.code, context.input.visitor, reader?.userId ?? null);

                    return { ok: true };
                }),

                face: routes.get('/people/:handle/face', { output: chainPerson, query: langQuery }, async (context) =>
                {
                    await shown(context.params.handle);
                    const face = await ports.chain.person(context.params.handle, context.query.lang ?? '');

                    return { configured: ports.chain.configured, ...(face === null || face === undefined ? {} : { profile: face }) };
                }),

                record: routes.get('/people/:handle/record', { output: personRecord }, async (context) =>
                {
                    await shown(context.params.handle);
                    const found = await ports.match.record(context.params.handle);

                    if (found === null)
                    {
                        throw new NotFoundError('No account with that name.');
                    }

                    return found;
                }),

                ladder: routes.get('/people/:handle/achievements/:family', { output: achievementLadder, query: ladderQuery }, async (context) =>
                {
                    await shown(context.params.handle);
                    const found = await ports.match.ladder(context.params.handle, context.query.game ?? null, context.params.family);

                    if (found === null)
                    {
                        throw new NotFoundError('No such achievements.');
                    }

                    return found;
                })
            };
        }),

        chain: feature('/chain', [session], (routes) => ({
            profile: routes.get('/profile', { output: chainProfileState, query: langQuery }, async (context) =>
            {
                if (context.principal.guest === true)
                {
                    return { configured: false, registry: '', chainId: '', record: '' };
                }

                const profile = await ports.chain.profile(context.principal.userId, context.query.lang ?? '');
                return {
                    configured: ports.chain.configured,
                    registry: ports.chain.registry,
                    chainId: ports.chain.chainId,
                    record: ports.chain.configured ? await ports.chain.record(context.principal.userId) : '',
                    ...(profile === null ? {} : { profile })
                };
            }),

            person: routes.get('/people/:handle', { output: chainPerson, query: langQuery }, async (context) =>
            {
                const face = await ports.chain.person(context.params.handle, context.query.lang ?? '');
                if (face === undefined)
                {
                    throw new NotFoundError('No account with that name.');
                }
                return { configured: ports.chain.configured, ...(face === null ? {} : { profile: face }) };
            }),

            publish: routes.post('/profile/publish', { output: chainPublish }, async (context) =>
            {
                offChain(context.principal);
                return { calls: await ports.chain.publish(context.principal.userId) };
            }),

            sponsor: routes.post('/profile/sponsor', { output: profileSponsorAsk }, (context) =>
            {
                offChain(context.principal);
                return ports.chain.sponsor(context.principal.userId);
            }),

            sponsored: routes.post('/profile/sponsor/send', { input: profileSponsorInput, output: profileSponsored }, (context) =>
            {
                offChain(context.principal);
                return ports.chain.sponsored(context.principal.userId, context.input);
            }),

            nfts: routes.get('/nfts', { output: nftPage, query: nftQuery }, (context) => context.principal.guest === true
                ? { configured: false, total: 0, items: [] }
                : ports.chain.nfts(
                    context.principal.userId,
                    Math.max(0, Number.parseInt(context.query.offset ?? '0', 10) || 0),
                    Math.min(48, Math.max(0, Number.parseInt(context.query.limit ?? '24', 10) || 0))
                ))
        })),

        admin: feature('/admin', [session], (routes) => ({
            vault: routes.get('/vault', { output: adminVault }, async (context) => onlyAdmin(await ports.admin.vault(context.principal.userId))),

            fee: routes.post('/vault/fee', { input: adminFeeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.fee(context.principal.userId, context.input.bps))),

            share: routes.post('/vault/share', { input: adminFeeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.share(context.principal.userId, context.input.bps))),

            gameFee: routes.post('/vault/game-fee', { input: adminGameFeeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.gameFee(context.principal.userId, context.input.game, context.input.bps))),

            referee: routes.post('/vault/referee', { input: adminRefereeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.referee(context.principal.userId, context.input.address))),

            ceiling: routes.post('/vault/ceiling', { input: vaultAmountInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.ceiling(context.principal.userId, context.input.amount))),

            fees: routes.post('/vault/fees', { input: vaultAmountInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.fees(context.principal.userId, context.input.amount))),

            pause: routes.post('/vault/pause', { input: adminPauseInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.pause(context.principal.userId, context.input.paused))),

            staff: routes.get('/staff', { output: staffList }, async (context) => onlyAdmin(await ports.admin.staff(context.principal.userId))),

            setStaff: routes.post('/staff', { input: staffInput, output: staffList },
                async (context) => onlyAdmin(await ports.admin.setStaff(context.principal.userId, context.input))),

            log: routes.get('/log', { query: staffLogQuery, output: staffLog },
                async (context) => onlyAdmin(await ports.admin.log(context.principal.userId, context.query))),

            people: routes.get('/people', { query: adminPeopleQuery, output: adminPeople },
                async (context) => onlyAdmin(await ports.admin.people(context.principal.userId, context.query))),

            person: routes.get('/people/:handle', { output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.person(context.principal.userId, context.params.handle))),

            history: routes.get('/people/:handle/history', { query: adminHistoryQuery, output: staffLog },
                async (context) => onlyAdmin(await ports.admin.history(context.principal.userId, context.params.handle, context.query.cursor ?? null))),

            note: routes.post('/people/:handle/notes', { input: adminNoteInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.note(context.principal.userId, context.params.handle, context.input))),

            suspend: routes.post('/people/:handle/suspend', { input: adminSuspendInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.suspend(context.principal.userId, context.params.handle, context.input))),

            lift: routes.post('/people/:handle/lift', { input: adminLiftInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.lift(context.principal.userId, context.params.handle, context.input))),

            clear: routes.post('/people/:handle/clear', { input: adminClearInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.clear(context.principal.userId, context.params.handle, context.input))),

            signOut: routes.post('/people/:handle/sign-out', { input: adminSignOutInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.signOut(context.principal.userId, context.params.handle, context.input))),

            minor: routes.post('/people/:handle/minor', { input: adminMinorInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.minor(context.principal.userId, context.params.handle, context.input))),

            deleteAccount: routes.post('/people/:handle/delete', { input: adminDeleteInput, output: adminDeleted },
                async (context) => onlyAdmin(await ports.admin.deleteAccount(context.principal.userId, context.params.handle, context.input))),

            giveLook: routes.post('/people/:handle/looks', { input: adminGiveInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.giveLook(context.principal.userId, context.params.handle, context.input))),

            takeLook: routes.post('/people/:handle/looks/:item/take', { input: adminTakeInput, output: adminPerson },
                async (context) => onlyAdmin(await ports.admin.takeLook(context.principal.userId, context.params.handle, context.params.item, context.input))),

            reports: routes.get('/reports', { query: adminReportsQuery, output: adminReports },
                async (context) => onlyAdmin(await ports.admin.reports(context.principal.userId, context.query))),

            reportsWaiting: routes.get('/reports/waiting', { output: reportsWaiting },
                async (context) => onlyAdmin(await ports.admin.reportsWaiting(context.principal.userId))),

            report: routes.get('/reports/:id', { output: adminReport },
                async (context) => onlyAdmin(await ports.admin.report(context.principal.userId, context.params.id))),

            review: routes.post('/reports/:id/review', { input: adminReviewInput, output: adminReport },
                async (context) => onlyAdmin(await ports.admin.review(context.principal.userId, context.params.id, context.input))),

            play: routes.get('/play', { output: adminPlay },
                async (context) => onlyAdmin(await ports.admin.play(context.principal.userId))),

            switchGame: routes.post('/play/games/:game', { input: adminGameInput, output: adminPlay },
                async (context) => onlyAdmin(await ports.admin.switchGame(context.principal.userId, context.params.game, context.input))),

            liveMatches: routes.get('/play/matches', { query: adminMatchesQuery, output: adminMatches },
                async (context) => onlyAdmin(await ports.admin.liveMatches(context.principal.userId, context.query))),

            waitingTables: routes.get('/play/tables', { query: adminTablesQuery, output: adminTables },
                async (context) => onlyAdmin(await ports.admin.waitingTables(context.principal.userId, context.query))),

            voidMatch: routes.post('/play/matches/:id/void', { input: adminVoidInput, output: adminPlay },
                async (context) => onlyAdmin(await ports.admin.voidMatch(context.principal.userId, context.params.id, context.input))),

            tournaments: routes.get('/tournaments', { query: adminTournamentsQuery, output: adminTournaments },
                async (context) => onlyAdmin(await ports.admin.tournaments(context.principal.userId, context.query))),

            tournament: routes.get('/tournaments/:code', { output: adminTournament },
                async (context) => onlyAdmin(await ports.admin.tournament(context.principal.userId, context.params.code))),

            cancelTournament: routes.post('/tournaments/:code/cancel', { input: adminCloseInput, output: adminTournament },
                async (context) => onlyAdmin(await ports.admin.cancelTournament(context.principal.userId, context.params.code, context.input))),

            startTournament: routes.post('/tournaments/:code/start', { input: adminCloseInput, output: adminTournament },
                async (context) => onlyAdmin(await ports.admin.startTournament(context.principal.userId, context.params.code, context.input))),

            moveTournament: routes.post('/tournaments/:code/time', { input: adminTournamentTime, output: adminTournament },
                async (context) => onlyAdmin(await ports.admin.moveTournament(context.principal.userId, context.params.code, context.input))),

            featureTournament: routes.post('/tournaments/:code/feature', { input: adminTournamentSwitch, output: adminTournament },
                async (context) => onlyAdmin(await ports.admin.featureTournament(context.principal.userId, context.params.code, context.input))),

            hideTournament: routes.post('/tournaments/:code/hide', { input: adminTournamentSwitch, output: adminTournament },
                async (context) => onlyAdmin(await ports.admin.hideTournament(context.principal.userId, context.params.code, context.input))),

            removeFromTournament: routes.post('/tournaments/:code/remove', { input: adminTournamentRemove, output: adminTournament },
                async (context) => onlyAdmin(await ports.admin.removeFromTournament(context.principal.userId, context.params.code, context.input))),

            closeTable: routes.post('/play/tables/:id/close', { input: adminCloseInput, output: adminPlay },
                async (context) => onlyAdmin(await ports.admin.closeTable(context.principal.userId, context.params.id, context.input))),

            overview: routes.get('/overview', { output: adminOverview },
                async (context) => onlyAdmin(await ports.admin.overview(context.principal.userId))),

            checks: routes.get('/checks', { query: adminChecksQuery, output: adminChecks },
                async (context) => onlyAdmin(await ports.admin.checks(context.principal.userId, context.query))),

            closeCheck: routes.post('/checks/:id/close', { input: adminCheckClose, output: adminCheckClosed },
                async (context) => onlyAdmin(await ports.admin.closeCheck(context.principal.userId, context.params.id, context.input))),

            live: routes.get('/live', { query: adminLiveQuery, output: adminLive },
                async (context) => onlyAdmin(await ports.admin.live(context.principal.userId, context.query))),

            notice: routes.get('/notice', { output: adminNotice },
                async (context) => onlyAdmin(await ports.admin.notice(context.principal.userId))),

            stakeRate: routes.get('/money/rate', { output: adminRate },
                async (context) => onlyAdmin(await ports.admin.stakeRate(context.principal.userId))),

            gramRake: routes.get('/money/gram-rake', { output: adminGramRake },
                async (context) => onlyAdmin(await ports.admin.gramRake(context.principal.userId))),

            gramGrant: routes.post('/money/gram-grant', { input: adminGramGrantInput, output: adminGramGrant },
                async (context) => onlyAdmin(await ports.admin.gramGrant(context.principal.userId, context.input))),

            setStakeRate: routes.post('/money/rate', { input: adminRateInput, output: adminRate },
                async (context) => onlyAdmin(await ports.admin.setStakeRate(context.principal.userId, context.input))),

            putNotice: routes.post('/notice', { input: adminNoticeInput, output: adminNotice },
                async (context) => onlyAdmin(await ports.admin.putNotice(context.principal.userId, context.input))),

            endNotice: routes.post('/notice/end', { input: adminNoticeEnd, output: adminNotice },
                async (context) => onlyAdmin(await ports.admin.endNotice(context.principal.userId, context.input))),

            seasons: routes.get('/seasons', { output: adminSeasons },
                async (context) => onlyAdmin(await ports.admin.seasons(context.principal.userId))),

            startSeason: routes.post('/seasons', { input: adminSeasonStart, output: adminSeasons },
                async (context) => onlyAdmin(await ports.admin.startSeason(context.principal.userId, context.input))),

            shop: routes.get('/shop', { output: adminShop },
                async (context) => onlyAdmin(await ports.admin.shop(context.principal.userId))),

            shopItem: routes.post('/shop/items/:id', { input: adminShopItemInput, output: adminShop },
                async (context) => onlyAdmin(await ports.admin.shopItem(context.principal.userId, context.params.id, context.input))),

            shopFeature: routes.post('/shop/featured', { input: adminShopFeatureInput, output: adminShop },
                async (context) => onlyAdmin(await ports.admin.shopFeature(context.principal.userId, context.input))),

            shopReprice: routes.post('/shop/reprice', { input: adminShopRepriceInput, output: adminShop },
                async (context) => onlyAdmin(await ports.admin.shopReprice(context.principal.userId, context.input))),

            shopOrders: routes.get('/shop/orders', { query: adminShopOrdersQuery, output: adminShopOrders },
                async (context) => onlyAdmin(await ports.admin.shopOrders(context.principal.userId, context.query))),

            shopRefund: routes.post('/shop/orders/:id/refund', { input: adminShopRefundInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.shopRefund(context.principal.userId, context.params.id, context.input))),

            shopMoney: routes.get('/shop/money', { output: adminShopMoney },
                async (context) => onlyAdmin(await ports.admin.shopMoney(context.principal.userId))),

            shopWithdraw: routes.post('/shop/money/withdraw', { input: vaultAmountInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.shopWithdraw(context.principal.userId, context.input.amount))),

            shopShare: routes.post('/shop/money/share', { input: adminFeeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.shopShare(context.principal.userId, context.input.bps))),

            shopSeller: routes.post('/shop/money/seller', { input: adminRefereeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.shopSeller(context.principal.userId, context.input.address))),

            marketsMoney: routes.get('/markets/money', { output: adminMarkets },
                async (context) => onlyAdmin(await ports.admin.marketsMoney(context.principal.userId))),

            marketsOperator: routes.post('/markets/money/operator', { input: adminRefereeInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.marketsOperator(context.principal.userId, context.input.address))),

            minters: routes.get('/minters', { output: adminMinters },
                async (context) => onlyAdmin(await ports.admin.minters(context.principal.userId))),

            minterGrant: routes.post('/minters/:contract/grant', { input: adminMinterInput, output: adminMinterAsked },
                async (context) => onlyAdmin(await ports.admin.minterGrant(context.principal.userId, context.params.contract, context.input))),

            minterRevoke: routes.post('/minters/:contract/revoke', { input: adminMinterInput, output: adminMinterAsked },
                async (context) => onlyAdmin(await ports.admin.minterRevoke(context.principal.userId, context.params.contract, context.input))),

            minterSent: routes.post('/minters/changes/:id/sent', { input: adminMinterSentInput, output: adminMinters },
                async (context) => onlyAdmin(await ports.admin.minterSent(context.principal.userId, context.params.id, context.input))),

            shopPause: routes.post('/shop/money/pause', { input: adminPauseInput, output: walletCall },
                async (context) => onlyAdmin(await ports.admin.shopPause(context.principal.userId, context.input.paused))),

            invites: routes.get('/invites', { output: adminInvites },
                async (context) => onlyAdmin(await ports.admin.invites(context.principal.userId))),

            campaigns: routes.get('/invites/campaigns', { query: adminCampaignsQuery, output: adminInviteCampaigns },
                async (context) => onlyAdmin(await ports.admin.campaigns(context.principal.userId, context.query))),

            writeCampaign: routes.post('/invites/campaigns', { input: adminCampaignInput, output: adminInviteCampaign },
                async (context) => onlyAdmin(await ports.admin.writeCampaign(context.principal.userId, context.input))),

            changeCampaign: routes.post('/invites/campaigns/:id', { input: adminCampaignInput, output: adminInviteCampaign },
                async (context) => onlyAdmin(await ports.admin.changeCampaign(context.principal.userId, context.params.id, context.input))),

            moveCampaign: routes.post('/invites/campaigns/:id/state', { input: adminCampaignMove, output: adminInviteCampaign },
                async (context) => onlyAdmin(await ports.admin.moveCampaign(context.principal.userId, context.params.id, context.input))),

            rewards: routes.get('/invites/rewards', { query: adminRewardsQuery, output: adminInviteRewards },
                async (context) => onlyAdmin(await ports.admin.rewards(context.principal.userId, context.query))),

            decideReward: routes.post('/invites/rewards/:id', { input: adminRewardDecision, output: adminInviteReward },
                async (context) => onlyAdmin(await ports.admin.decideReward(context.principal.userId, context.params.id, context.input)))
        })),

        vault: feature('/vault', [session], (routes) => ({
            // A guest session is told the vault is not here at all, so no stake is ever offered to it.
            state: routes.get('/', { output: vaultState }, (context) => context.principal.guest === true
                ? { configured: false as const }
                : ports.vault.state(context.principal.userId)),

            accept: routes.post('/terms', { input: vaultTermsInput, output: vaultState }, (context) =>
            {
                offChain(context.principal);
                return ports.vault.accept(context.principal.userId);
            }),

            rest: routes.post('/break', { input: vaultBreakInput, output: vaultState }, (context) =>
            {
                offChain(context.principal);
                return ports.vault.rest(context.principal.userId, context.input.days);
            }),

            deposit: routes.post('/deposit', { input: vaultAmountInput, output: walletCall }, (context) =>
            {
                offChain(context.principal);
                return ports.vault.deposit(context.principal.userId, context.input.amount);
            }),

            withdraw: routes.post('/withdraw', { input: vaultAmountInput, output: walletCall }, (context) =>
            {
                offChain(context.principal);
                return ports.vault.withdraw(context.principal.userId, context.input.amount);
            }),

            games: routes.get('/games', { query: vaultGamesQuery, output: vaultGames },
                (context) => ports.vault.games(context.principal.userId, context.query.cursor ?? null)),

            reclaim: routes.post('/reclaim', { input: reclaimInput, output: walletCall }, (context) =>
            {
                offChain(context.principal);
                return ports.vault.reclaim(context.principal.userId, context.input.id);
            })
        })),

        /**
         * Gram: the TON wallet linked by ton_proof, and the in-game balance it funds.
         * No `offChain` here, deliberately: a Telegram session is a guest session, and
         * linking a Gram wallet is how it stops being wallet-less. Deposits, betting
         * and withdrawals all move against the ledger behind these routes.
         */
        gram: feature('/gram', [session], (routes) => ({
            state: routes.get('/', { output: gramState }, (context) => ports.gram.state(context.principal.userId)),

            challenge: routes.post('/challenge', { output: gramChallenge },
                (context) => ports.gram.challenge(context.principal.userId)),

            link: routes.post('/link', { input: gramLinkInput, output: gramState },
                (context) => ports.gram.link(context.principal.userId, context.input)),

            depositInfo: routes.get('/deposit-info', { output: gramDepositInfo },
                (context) => ports.gram.depositInfo(context.principal.userId)),

            depositCheck: routes.post('/deposit-check', { output: gramState },
                (context) => ports.gram.checkDeposits(context.principal.userId)),

            withdrawInfo: routes.get('/withdraw-info', { output: gramWithdrawInfo },
                (context) => ports.gram.withdrawInfo(context.principal.userId)),

            withdraw: routes.post('/withdraw', { input: gramWithdrawInput, output: gramWithdrawal },
                (context) => ports.gram.withdraw(context.principal.userId, context.input)),

            history: routes.get('/history', { output: gramHistory },
                (context) => ports.gram.history(context.principal.userId)),

            /** The panel's stage beacon: logged and forgotten, like the launch one. */
            clientDiagnostic: routes.post('/client-diagnostic',
                { input: gramClientDiagnostic, output: gramDiagnosticAck },
                (context) =>
                {
                    ports.gram.noteClientDiagnostic(context.input);
                    return {};
                })
        })),

        /**
         * The house-banked casino against the Gram balance: slots, roulette,
         * blackjack and crash, bonus-first and provably fair. No `offChain`,
         * for the same reason as Gram - a Telegram session is exactly who
         * holds the balance these games stake.
         */
        casino: feature('/casino', [session], (routes) => ({
            state: routes.get('/state', { output: casinoState },
                (context) => ports.casino.state(context.principal.userId)),

            clientSeed: routes.post('/client-seed', { input: casinoClientSeedInput, output: casinoClientSeed },
                (context) => ports.casino.setClientSeed(context.principal.userId, context.input)),

            slots: routes.post('/slots', { input: casinoSlotsInput, output: casinoSlots },
                (context) => ports.casino.slots(context.principal.userId, context.input)),

            roulette: routes.post('/roulette', { input: casinoRouletteInput, output: casinoRoulette },
                (context) => ports.casino.roulette(context.principal.userId, context.input)),

            blackjack: routes.post('/blackjack', { input: casinoBlackjackInput, output: casinoBlackjack },
                (context) => ports.casino.blackjack(context.principal.userId, context.input)),

            blackjackAction: routes.post('/blackjack/:roundId/action',
                { input: casinoBlackjackActionInput, output: casinoBlackjack },
                (context) => ports.casino.blackjackAction(
                    context.principal.userId, context.params.roundId, context.input)),

            crash: routes.post('/crash', { input: casinoCrashInput, output: casinoCrashStart },
                (context) => ports.casino.crash(context.principal.userId, context.input)),

            crashState: routes.get('/crash/:roundId', { output: casinoCrash },
                (context) => ports.casino.crashState(context.principal.userId, context.params.roundId)),

            crashCashout: routes.post('/crash/:roundId/cashout',
                { input: casinoCrashCashoutInput, output: casinoCrash },
                (context) => ports.casino.crashCashout(
                    context.principal.userId, context.params.roundId, context.input)),

            history: routes.get('/history', { output: casinoHistory },
                (context) => ports.casino.history(context.principal.userId))
        })),

        /**
         * The reader's own invite code with what came of it, a new code in its place, the people they
         * invited, the top inviters, and whether the reader is shown among them.
         */
        invites: feature('/invites', [session], (routes) => ({
            summary: routes.get('/', { output: inviteSummary }, (context) => ports.invites.summary(context.principal.userId)),

            renew: routes.post('/code', { output: inviteSummary }, (context) => ports.invites.renew(context.principal.userId)),

            people: routes.get('/people', { query: invitedQuery, output: invitedPeople },
                (context) => ports.invites.people(context.principal.userId, context.query.cursor ?? null)),

            board: routes.get('/top', { output: inviteBoard }, (context) => ports.invites.board(context.principal.userId)),

            listed: routes.get('/listed', { output: inviteListed }, (context) => ports.invites.listed(context.principal.userId)),

            earnings: routes.get('/earnings', { output: inviteEarnings }, (context) => context.principal.guest === true
                ? { tables: false as const }
                : ports.invites.earnings(context.principal.userId)),

            list: routes.post('/listed', { input: inviteListedInput, output: inviteListed },
                (context) => ports.invites.list(context.principal.userId, context.input.on))
        })),

        rewards: feature('/rewards', [session], (routes) => ({
            state: routes.get('/', { output: rewardState }, (context) => ports.reward.state(context.principal.userId)),

            checkIn: routes.post('/check-in', { output: rewardState }, (context) => ports.reward.checkIn(context.principal.userId)),

            claimQuest: routes.post('/quests/:period/:id/claim', { output: rewardQuestClaim }, (context) =>
                ports.reward.claimQuest(context.principal.userId, context.params.period === 'daily' ? 'daily' : 'weekly', context.params.id)),

            withdraw: routes.post('/withdraw', { output: rewardWithdraw }, (context) => ports.reward.withdraw(context.principal.userId)),

            history: routes.get('/history', { query: historyQuery, output: rewardHistoryPage },
                (context) => ports.reward.history(context.principal.userId, context.query.cursor ?? null)),

            claimAll: routes.post('/quests/claim-all', { output: rewardClaimAll },
                (context) => ports.reward.claimAll(context.principal.userId)),

            activity: routes.get('/activity', { output: rewardActivity },
                (context) => ports.reward.activity(context.principal.userId))
        })),

        shop: feature('/shop', [session], (routes) => ({
            // A guest browses the shop as it does a closed one: the looks and their prices, nothing to pay with.
            state: routes.get('/', { output: shopState }, async (context) =>
            {
                const state = await ports.shop.state(context.principal.userId);

                return context.principal.guest === true && state.open
                    ? { open: false as const, items: state.items, featured: state.featured, may: state.may, ...(state.free === true ? { free: true as const } : {}) }
                    : state;
            }),

            balance: routes.get('/balance', { output: shopBalance }, (context) => ports.shop.balance(context.principal.userId)),

            collection: routes.get('/collection', { output: shopCollection }, (context) => ports.shop.collection(context.principal.userId)),

            choose: routes.post('/chosen', { input: shopChooseInput, output: shopCollection },
                (context) => ports.shop.choose(context.principal.userId, context.input.slot, context.input.item ?? null)),

            /**
             * An order, and the purchase the reader's wallet sends to pay it. Nothing is delivered
             * for the answer: the look arrives when `ArcadeShop` says the order was paid. The one
             * wallet whose own looks are free is given the look in the answer, and pays nothing.
             */
            order: routes.post('/orders', { input: shopOrderInput, output: shopPurchase }, (context) =>
            {
                offChain(context.principal);
                return ports.shop.purchase(context.principal.userId, context.input.item, context.input.for);
            }),

            orders: routes.get('/orders', { query: shopOrdersQuery, output: shopOrders },
                (context) => ports.shop.orders(context.principal.userId, context.query.cursor ?? null)),

            one: routes.get('/orders/:id', { output: shopOrder }, (context) => ports.shop.one(context.principal.userId, context.params.id)),

            sent: routes.post('/orders/:id/sent', { input: shopSentInput, output: shopOrder },
                (context) => ports.shop.sent(context.principal.userId, context.params.id, context.input.hash)),

            earnings: routes.get('/earnings', { output: shopEarnings }, (context) => ports.shop.earnings(context.principal.userId)),

            claim: routes.post('/earnings/claim', { output: walletCall }, (context) =>
            {
                offChain(context.principal);
                return ports.shop.claim(context.principal.userId);
            })
        })),

        donations: feature('/donations', [session], (routes) => ({
            state: routes.get('/', { output: donationsState }, (context) => context.principal.guest === true
                ? { open: false as const }
                : ports.donate.state(context.principal.userId)),

            accept: routes.post('/accepting', { input: donationsAcceptInput, output: donationsAccepting }, (context) =>
            {
                offChain(context.principal);
                return ports.donate.accept(context.principal.userId, context.input.on);
            }),

            players: routes.get('/players', { query: donationPlayersQuery, output: donationPlayers },
                (context) => ports.donate.players(context.principal.userId, context.query.match)),

            /**
             * A gift, and the call the reader's wallet sends to make it. Nothing is confirmed for the
             * answer: the gift is the player's when `ArcadeTips` holds it under the giver and its id.
             */
            give: routes.post('/', { input: donationInput, output: donationPaying }, (context) =>
            {
                offChain(context.principal);
                return ports.donate.prepare(context.principal.userId, context.input);
            }),

            history: routes.get('/history', { query: donationsQuery, output: donations },
                (context) => ports.donate.history(context.principal.userId, context.query.side, context.query.cursor ?? null)),

            one: routes.get('/:id', { output: donation }, (context) => ports.donate.one(context.principal.userId, context.params.id)),

            sent: routes.post('/:id/sent', { input: donationSentInput, output: donation },
                (context) => ports.donate.sent(context.principal.userId, context.params.id, context.input.hash))
        })),

        markets: feature('/markets', [session], (routes) => ({
            state: routes.get('/', { output: marketsState }, (context) => context.principal.guest === true
                ? { open: false as const }
                : ports.markets.state(context.principal.userId)),

            disclose: routes.post('/disclosure', { output: marketsState }, (context) =>
            {
                offChain(context.principal);
                return ports.markets.disclose(context.principal.userId);
            }),

            /** The market on a game the reader may watch, opened the first time anybody asks while it may take positions; none where there is none. */
            game: routes.get('/matches/:match', { output: marketLook }, (context) =>
                ports.markets.view(context.principal.userId, context.params.match)),

            /**
             * A position, and the call the reader's wallet sends to place it. Nothing is held for the
             * answer: the position counts once `ArcadeMarkets` holds it under its ticket.
             */
            place: routes.post('/:id/positions', { input: marketPositionInput, output: marketPaying }, (context) =>
            {
                offChain(context.principal);
                return ports.markets.place(context.principal.userId, context.params.id, context.input);
            }),

            positions: routes.get('/positions', { query: marketPositionsQuery, output: marketPositions },
                (context) => ports.markets.positions(context.principal.userId, context.query.cursor ?? null)),

            one: routes.get('/positions/:id', { output: marketPosition }, (context) => ports.markets.one(context.principal.userId, context.params.id)),

            sent: routes.post('/positions/:id/sent', { input: marketSentInput, output: marketPosition },
                (context) => ports.markets.sent(context.principal.userId, context.params.id, context.input.hash)),

            claim: routes.post('/claims', { input: marketClaimInput, output: walletCall }, (context) =>
            {
                offChain(context.principal);
                return ports.markets.claim(context.principal.userId, context.input.positions);
            }),

            claimSent: routes.post('/claims/sent', { input: marketClaimSentInput, output: marketPositions },
                (context) => ports.markets.claimSent(context.principal.userId, context.input.hash, context.input.positions))
        })),

        social: feature('/social', [session], (routes) => ({
            /** Everything about my own relationships: friends, both request directions, blocks, mutes. */
            graph: routes.get('/', { output: socialGraph }, (context) => ports.social.graph(context.principal.userId)),

            people: routes.get('/people', { output: personList }, async (context) => ({
                people: await ports.social.directory(context.principal.userId, 60)
            })),

            search: routes.get('/search', { output: personList, query: peopleQuery }, async (context) => ({
                people: await ports.social.search(context.principal.userId, context.query.q, PEOPLE_FOUND_MAX)
            })),

            /**
             * Names for a batch of handles, at most fifty: the display name, the bio and the hue a
             * screen needs to draw somebody it was only told the handle of. Deliberately no
             * presence and no relation - one request instead of one per unknown person, and
             * nothing in it a directory row does not already show.
             */
            names: routes.get('/names', { output: personList, query: namesQuery }, async (context) => ({
                people: await ports.social.names(context.query.handles.split(',').map((one) => one.trim()).filter(Boolean).slice(0, NAMES_MAX))
            })),

            suggestions: routes.get('/suggestions', { output: suggestionList }, async (context) => ({
                suggestions: await ports.social.suggestions(context.principal.userId, 20)
            })),

            /**
             * One profile, as this viewer may see it.
             *
             * By handle, because that is what the URL carries and what a person types. The answer
             * includes `refusal`, which is the server telling the client what it would do if the
             * client tried - so the compose box can be closed with a reason rather than open and
             * then rejected.
             */
            person: routes.get('/people/:handle', { output: personView }, async (context) =>
            {
                const view = await ports.social.view(context.principal.userId, context.params.handle);
                if (view === null)
                {
                    throw new NotFoundError('No account with that name.');
                }
                return view;
            }),

            /**
             * What somebody has played and what they have earned.
             *
             * Readable by any signed-in caller, like the person view beside it: discovery is public
             * in this product and a record is the aggregate a profile has always shown. The list of
             * individual games is NOT here - that is `/matches/history`, and it is a person's own.
             */
            record: routes.get('/people/:handle/record', { output: personRecord }, async (context) =>
            {
                const found = await ports.match.record(context.params.handle);

                if (found === null)
                {
                    throw new NotFoundError('No account with that name.');
                }

                return found;
            }),

            ladder: routes.get('/people/:handle/achievements/:family', { output: achievementLadder, query: ladderQuery }, async (context) =>
            {
                const found = await ports.match.ladder(context.params.handle, context.query.game ?? null, context.params.family);

                if (found === null)
                {
                    throw new NotFoundError('No such achievements.');
                }

                return found;
            }),

            request: routes.post('/requests', { input: personRef, output: requestResult },
                (context) => ports.social.sendRequest(context.principal.userId, context.input.id)),

            answer: routes.post('/requests/answer', { input: answerInput, output: ack },
                async (context) =>
                {
                    await ports.social.answerRequest(context.principal.userId, context.input.id, context.input.outcome);
                    return { ok: true };
                }),

            withdraw: routes.post('/requests/withdraw', { input: personRef, output: ack },
                async (context) =>
                {
                    await ports.social.withdrawRequest(context.principal.userId, context.input.id);
                    return { ok: true };
                }),

            unfriend: routes.post('/friends/remove', { input: personRef, output: ack },
                async (context) =>
                {
                    await ports.social.removeFriend(context.principal.userId, context.input.id);
                    return { ok: true };
                }),

            block: routes.post('/blocks', { input: personRef, output: ack },
                async (context) =>
                {
                    await ports.social.block(context.principal.userId, context.input.id);
                    return { ok: true };
                }),

            unblock: routes.post('/blocks/remove', { input: personRef, output: ack },
                async (context) =>
                {
                    await ports.social.unblock(context.principal.userId, context.input.id);
                    return { ok: true };
                }),

            /** One mute route for people, conversations and games. The subject kind is the argument. */
            mute: routes.post('/mutes', { input: muteInput, output: ack },
                async (context) =>
                {
                    await ports.social.setMute(context.principal.userId, context.input.kind, context.input.id, context.input.muted);
                    return { ok: true };
                }),

            report: routes.post('/reports', { input: reportInput, output: reportResult },
                async (context) => ({
                    id: await ports.social.report(
                        context.principal.userId,
                        context.input.id,
                        context.input.category,
                        context.input
                    )
                })),

            /** What I have reported, and where each one got to. Mine only - never anyone else's. */
            reports: routes.get('/reports', { output: reportList }, async (context) => ({
                reports: await ports.social.reports(context.principal.userId)
            })),

            privacy: routes.get('/privacy', { output: privacy },
                (context) => ports.social.privacy(context.principal.userId)),

            /**
             * Writes the two switches and answers with what was actually STORED.
             *
             * A minor asking for stranger messages gets `false` back, not an error and not a
             * silent success: the control then shows the truth on the next render rather than
             * lying until a reload.
             */
            setPrivacy: routes.post('/privacy', { input: privacyInput, output: privacy },
                (context) => ports.social.setPrivacy(context.principal.userId, context.input))
        })),

        /**
         * Groups.
         *
         * Guarded at the feature, like the rest of the signed-in product. Reads are open to any
         * signed-in account - a group is discoverable, which is the whole point of the discover
         * list - and every write is authorised by the caller's membership row.
         *
         * Names in and out are slugs and handles. A group this account cannot see answers exactly
         * as one that does not exist.
         */
        groups: feature('/groups', [session], (routes) => ({
            mine: routes.get('/', { output: groupList }, async (context) => ({
                groups: await ports.group.mine(context.principal.userId)
            })),

            discover: routes.get('/discover', { output: groupList }, async (context) => ({
                groups: await ports.group.discover(context.principal.userId, 24)
            })),

            create: routes.post('/', { input: groupCreateInput, output: groupSummary },
                (context) => ports.group.create(context.principal.userId, context.input)),

            view: routes.get('/:slug', { output: groupSummary }, async (context) =>
            {
                const group = await ports.group.view(context.principal.userId, context.params.slug);
                if (group === null)
                {
                    throw new NotFoundError('No group there.');
                }
                return group;
            }),

            edit: routes.post('/:slug', { input: groupEditInput, output: groupSummary },
                (context) => ports.group.edit(context.principal.userId, context.params.slug, context.input)),

            join: routes.post('/:slug/join', { output: groupSummary },
                (context) => ports.group.join(context.principal.userId, context.params.slug)),

            /**
             * Leaving answers 204, not the group.
             *
             * There may be nothing left to answer with - the last member out takes the group with
             * them - and a shape that is sometimes a group and sometimes nothing is a shape every
             * caller has to branch on.
             */
            leave: routes.post('/:slug/leave', { output: ack }, async (context) =>
            {
                await ports.group.leave(context.principal.userId, context.params.slug);
                return { ok: true };
            }),

            add: routes.post('/:slug/members', { input: personRef, output: groupSummary },
                (context) => ports.group.add(context.principal.userId, context.params.slug, context.input.id)),

            remove: routes.post('/:slug/members/remove', { input: personRef, output: groupSummary },
                (context) => ports.group.remove(context.principal.userId, context.params.slug, context.input.id)),

            transfer: routes.post('/:slug/owner', { input: personRef, output: groupSummary },
                (context) => ports.group.transfer(context.principal.userId, context.params.slug, context.input.id)),

            permissions: routes.post('/:slug/permissions', { input: groupSwitchesInput, output: groupSummary },
                (context) => ports.group.permissions(context.principal.userId, context.params.slug, context.input)),

            role: routes.post('/:slug/role', { input: groupRoleInput, output: groupSummary },
                (context) => ports.group.role(context.principal.userId, context.params.slug, context.input)),

            ban: routes.post('/:slug/ban', { input: personRef, output: groupSummary },
                (context) => ports.group.ban(context.principal.userId, context.params.slug, context.input.id)),

            unban: routes.post('/:slug/unban', { input: personRef, output: groupSummary },
                (context) => ports.group.unban(context.principal.userId, context.params.slug, context.input.id)),

            mute: routes.post('/:slug/mute', { input: groupMuteInput, output: groupSummary },
                (context) => ports.group.mute(context.principal.userId, context.params.slug, context.input)),

            unmute: routes.post('/:slug/unmute', { input: personRef, output: groupSummary },
                (context) => ports.group.unmute(context.principal.userId, context.params.slug, context.input.id)),

            members: routes.get('/:slug/members', { output: groupMembers, query: groupMembersQuery },
                (context) => ports.group.members(context.principal.userId, context.params.slug, context.query.q, context.query.cursor)),

            /** The group's log, and a page that is not there to anybody it is not for. */
            log: routes.get('/:slug/log', { output: groupLog, query: cursorQuery }, async (context) =>
            {
                const log = await ports.group.log(context.principal.userId, context.params.slug, context.query.cursor);
                if (log === null)
                {
                    throw new NotFoundError('No group there.');
                }
                return log;
            }),

            banned: routes.get('/:slug/banned', { output: groupBanned }, async (context) =>
            {
                const kept = await ports.group.banned(context.principal.userId, context.params.slug);
                if (kept === null)
                {
                    throw new NotFoundError('No group there.');
                }
                return kept;
            }),

            addable: routes.get('/:slug/addable', { output: groupAddable }, async (context) =>
            {
                const offered = await ports.group.addable(context.principal.userId, context.params.slug);
                if (offered === null)
                {
                    throw new NotFoundError('No group there.');
                }
                return offered;
            }),

            links: routes.get('/:slug/links', { output: groupLinks }, async (context) =>
            {
                const links = await ports.group.links(context.principal.userId, context.params.slug);
                if (links === null)
                {
                    throw new NotFoundError('No group there.');
                }
                return links;
            }),

            makeLink: routes.post('/:slug/links', { input: groupLinkInput, output: groupLinks },
                (context) => ports.group.makeLink(context.principal.userId, context.params.slug, context.input)),

            revokeLink: routes.post('/:slug/links/:linkId/revoke', { output: groupLinks },
                (context) => ports.group.revokeLink(context.principal.userId, context.params.slug, context.params.linkId)),

            /** Who waits to be let in, and a page that is not there to anybody who may not answer. */
            requests: routes.get('/:slug/requests', { output: groupRequests }, async (context) =>
            {
                const waiting = await ports.group.requests(context.principal.userId, context.params.slug);
                if (waiting === null)
                {
                    throw new NotFoundError('No group there.');
                }
                return waiting;
            }),

            answer: routes.post('/:slug/requests/answer', { input: groupAnswerInput, output: groupSummary },
                (context) => ports.group.answer(context.principal.userId, context.params.slug, context.input)),

            withdraw: routes.post('/:slug/requests/withdraw', { output: groupSummary },
                (context) => ports.group.withdraw(context.principal.userId, context.params.slug)),

            /** The reports about lines in its room the reader may work, and a page that is not there to anybody else. */
            reports: routes.get('/:slug/reports', { output: groupReports, query: groupReportsQuery }, async (context) =>
            {
                const found = await ports.group.reports(context.principal.userId, context.params.slug, context.query);
                if (found === null)
                {
                    throw new NotFoundError('No group there.');
                }
                return found;
            }),

            closeReport: routes.post('/:slug/reports/:id/close', { input: groupReportCloseInput, output: groupReport }, async (context) =>
            {
                const closed = await ports.group.closeReport(context.principal.userId, context.params.slug, context.params.id, context.input.outcome);
                if (closed === null)
                {
                    throw new NotFoundError('No report there.');
                }
                return closed;
            })
        })),

        /**
         * A group's invitation link, opened by somebody signed in.
         *
         * Apart from `/groups`, because a token is not a slug and the group it opens may be one its
         * holder could not otherwise see. A link that no longer works answers in one way whatever ended it.
         */
        groupLinks: feature('/group-links', [session], (routes) => ({
            face: routes.get('/:token', { output: groupLinkFace },
                (context) => ports.group.byLink(context.principal.userId, context.params.token)),

            join: routes.post('/:token/join', { output: groupLinkFace },
                (context) => ports.group.joinByLink(context.principal.userId, context.params.token)),

            withdraw: routes.post('/:token/withdraw', { output: groupLinkFace },
                (context) => ports.group.withdrawByLink(context.principal.userId, context.params.token))
        })),

        /**
         * Channels: broadcasts beside the sealed chats, readable by this server and said to be so.
         *
         * Names in and out are slugs and handles. A private channel this account is not in answers
         * exactly as one that is not there; a public one may be read before it is joined.
         */
        channels: feature('/channels', [session], (routes) => ({
            mine: routes.get('/', { output: channelList }, async (context) => ({
                channels: await ports.channels.mine(context.principal.userId)
            })),

            discover: routes.get('/discover', { output: channelList }, async (context) => ({
                channels: await ports.channels.discover(context.principal.userId, 24)
            })),

            create: routes.post('/', { input: channelFaceInput, output: channelSummary },
                (context) => ports.channels.create(context.principal.userId, context.input)),

            view: routes.get('/:slug', { output: channelSummary },
                (context) => ports.channels.view(context.principal.userId, context.params.slug)),

            edit: routes.post('/:slug', { input: channelFaceInput, output: channelSummary },
                (context) => ports.channels.edit(context.principal.userId, context.params.slug, context.input)),

            join: routes.post('/:slug/join', { output: channelSummary },
                (context) => ports.channels.join(context.principal.userId, context.params.slug)),

            /** Leaving answers 204, not the channel: the last one out takes it with them. */
            leave: routes.post('/:slug/leave', { output: ack }, async (context) =>
            {
                await ports.channels.leave(context.principal.userId, context.params.slug);
                return { ok: true };
            }),

            destroy: routes.post('/:slug/delete', { output: ack }, async (context) =>
            {
                await ports.channels.destroy(context.principal.userId, context.params.slug);
                return { ok: true };
            }),

            members: routes.get('/:slug/members', { output: channelMembers }, async (context) => ({
                members: await ports.channels.members(context.principal.userId, context.params.slug)
            })),

            invite: routes.post('/:slug/members', { input: personRef, output: channelSummary },
                (context) => ports.channels.invite(context.principal.userId, context.params.slug, context.input.id)),

            remove: routes.post('/:slug/members/remove', { input: personRef, output: channelSummary },
                (context) => ports.channels.remove(context.principal.userId, context.params.slug, context.input.id)),

            role: routes.post('/:slug/roles', { input: channelRoleInput, output: channelSummary },
                (context) => ports.channels.setRole(context.principal.userId, context.params.slug, context.input.id, context.input.role)),

            transfer: routes.post('/:slug/owner', { input: personRef, output: channelSummary },
                (context) => ports.channels.transfer(context.principal.userId, context.params.slug, context.input.id)),

            posts: routes.get('/:slug/posts', { output: channelPage, query: channelPageQuery },
                (context) => ports.channels.posts(context.principal.userId, context.params.slug, context.query.cursor)),

            read: routes.post('/:slug/read', { output: ack }, async (context) =>
            {
                await ports.channels.markRead(context.principal.userId, context.params.slug);
                return { ok: true };
            }),

            post: routes.post('/:slug/posts', { input: channelPostInput, output: channelPost },
                (context) => ports.channels.post(context.principal.userId, context.params.slug, context.input)),

            removePost: routes.post('/:slug/posts/:postId/delete', { output: ack }, async (context) =>
            {
                await ports.channels.removePost(context.principal.userId, context.params.slug, context.params.postId);
                return { ok: true };
            }),

            vote: routes.post('/:slug/posts/:postId/vote', { input: voteInput, output: channelPost },
                (context) => ports.channels.vote(context.principal.userId, context.params.slug, context.params.postId, context.input.choices)),

            close: routes.post('/:slug/posts/:postId/close', { output: channelPost },
                (context) => ports.channels.closePoll(context.principal.userId, context.params.slug, context.params.postId))
        })),

        /**
         * Tables.
         *
         * A table is a SEAT CONTAINER. Nothing here starts, plays or scores a game, and nothing
         * pretends to: the domain stops at the seam a game engine plugs into, so the furthest a
         * table gets is `ready` - every chair taken.
         *
         * Guarded at the feature. Reads are open to any signed-in account for a public table,
         * and a table this caller cannot see answers exactly as one that does not exist.
         */
        tournaments: feature('/tournaments', [session], (routes) =>
        {
            const found = <T>(view: T | null) =>
            {
                if (view === null)
                {
                    throw new NotFoundError('No tournament there.');
                }

                return view;
            };

            return {
                list: routes.get('/', { query: tournamentsQuery, output: tournamentList }, (context) =>
                    ports.tournament.list(context.principal.userId, context.query)),

                create: routes.post('/', { input: tournamentCreateInput, output: tournamentDetail }, async (context) =>
                    found(await ports.tournament.create(context.principal.userId, context.input))),

                view: routes.get('/:code', { output: tournamentDetail }, async (context) =>
                    found(await ports.tournament.detail(context.principal.userId, context.params.code))),

                join: routes.post('/:code/join', { output: tournamentDetail }, async (context) =>
                    found(await ports.tournament.join(context.principal.userId, context.params.code))),

                leave: routes.post('/:code/leave', { output: tournamentDetail }, async (context) =>
                    found(await ports.tournament.leave(context.principal.userId, context.params.code))),

                cancel: routes.post('/:code/cancel', { output: tournamentDetail }, async (context) =>
                    found(await ports.tournament.cancel(context.principal.userId, context.params.code))),

                kick: routes.post('/:code/kick', { input: tournamentKickInput, output: tournamentDetail }, async (context) =>
                    found(await ports.tournament.kick(context.principal.userId, context.params.code, context.input.who))),

                start: routes.post('/:code/start', { output: tournamentDetail }, async (context) =>
                    found(await ports.tournament.startNow(context.principal.userId, context.params.code)))
            };
        }),

        tables: feature('/tables', [session], (routes) => ({
            /** Where this account is already sitting. Survives a reload and a second device. */
            mine: routes.get('/mine', { output: tableList }, async (context) => ({
                tables: await ports.table.mine(context.principal.userId)
            })),

            // A NURA stake is signed for with the wallet, so a guest cannot play for it.
            // A Gram stake is in-game balance, which a Telegram session holds like
            // anybody else, so it does not pass through `offChain` at all.
            create: routes.post('/', { input: tableCreateInput, output: tableSummary }, (context) =>
            {
                if (staked(context.input.stake) && context.input.stakeCurrency !== 'gram')
                {
                    offChain(context.principal);
                }
                return ports.table.create(context.principal.userId, context.input);
            }),

            quick: routes.post('/quick', { input: tableQuickInput, output: tableSummary }, (context) =>
            {
                if (staked(context.input.stake) && context.input.stakeCurrency !== 'gram')
                {
                    offChain(context.principal);
                }
                return ports.table.quick(context.principal.userId, context.input);
            }),

            quickStake: routes.post('/quick/stake', { input: quickStakeInput, output: stakeTerms }, (context) =>
            {
                offChain(context.principal);
                return ports.table.quickStake(context.principal.userId, context.input.game, context.input.stake);
            }),

            /** Resolves the short code somebody pasted into a chat. */
            byCode: routes.get('/code/:code', { output: tableSummary }, async (context) =>
            {
                const table = await ports.table.byCode(context.principal.userId, context.params.code);
                if (table === null)
                {
                    throw new NotFoundError('No table there.');
                }
                return table;
            }),

            view: routes.get('/:id', { output: tableSummary }, async (context) =>
            {
                const table = await ports.table.view(context.principal.userId, context.params.id);
                if (table === null)
                {
                    throw new NotFoundError('No table there.');
                }
                return table;
            }),

            /**
             * Sits down.
             *
             * 200 either way, with `seat` absent when the table filled up first. Two people
             * reaching for the last chair is the ordinary case, not an exception - and an error
             * would make the loser's client show a failure for something that simply happened.
             */
            claim: routes.post('/:id/seat', { output: seatResult }, async (context) =>
            {
                const claimed = await ports.table.claim(context.principal.userId, context.params.id);
                return claimed.seat === null
                    ? { table: claimed.table }
                    : { table: claimed.table, seat: claimed.seat };
            }),

            leave: routes.post('/:id/leave', { input: leaveInput, output: ack }, async (context) =>
            {
                await ports.table.leave(context.principal.userId, context.params.id, context.input.forfeit);
                return { ok: true };
            }),

            ready: routes.post('/:id/ready', { input: readyInput, output: tableSummary },
                (context) => ports.table.setReady(context.principal.userId, context.params.id, context.input.ready, context.input.signature)),

            stake: routes.post('/:id/stake', { output: stakeTerms }, (context) =>
            {
                offChain(context.principal);
                return ports.table.stake(context.principal.userId, context.params.id);
            }),

            /**
             * Tables with a game running on them, declared BEFORE `/:id` so the literal is not
             * swallowed by the parameter pattern.
             */
            watchable: routes.get('/watching', { query: openQuery, output: watchableTables }, (context) =>
                ports.match.watchable(context.principal.userId, context.query.game ?? null)),

            invite: routes.post('/:id/invite', { input: personRef, output: tableSummary },
                (context) => ports.table.invite(context.principal.userId, context.params.id, context.input.id)),

            remove: routes.post('/:id/remove', { input: personRef, output: tableSummary },
                (context) => ports.table.remove(context.principal.userId, context.params.id, context.input.id)),

            close: routes.post('/:id/close', { output: ack }, async (context) =>
            {
                await ports.table.close(context.principal.userId, context.params.id);
                return { ok: true };
            }),

            voice: routes.post('/:id/voice', { input: voiceSwitch, output: tableSummary },
                (context) => ports.table.setVoice(context.principal.userId, context.params.id, context.input.voice)),

            /**
             * Deals the board.
             *
             * A table verb rather than a match one, because until this runs there is no match to
             * address. Any seated player may press it once every chair is taken and everybody is
             * ready: the precondition is already unanimous, so asking the host as well would be
             * ceremony that strands a table whose host closed the tab. Pressing it twice, or four
             * people pressing it at once, answers with the one match that exists.
             */
            start: routes.post('/:id/start', { output: matchView },
                (context) => ports.match.start(context.principal.userId, context.params.id))
        })),

        parties: feature('/parties', [session], (routes) => ({
            state: routes.get('/', { output: partyState }, (context) => ports.party.state(context.principal.userId)),

            invite: routes.post('/', { input: partyInput, output: partyState },
                (context) => ports.party.invite(context.principal.userId, context.input.id, context.input.game)),

            accept: routes.post('/:id/accept', { output: partyState },
                (context) => ports.party.accept(context.principal.userId, context.params.id)),

            decline: routes.post('/:id/decline', { output: ack }, async (context) =>
            {
                await ports.party.decline(context.principal.userId, context.params.id);
                return { ok: true };
            }),

            leave: routes.post('/:id/leave', { output: ack }, async (context) =>
            {
                await ports.party.leave(context.principal.userId, context.params.id);
                return { ok: true };
            })
        })),

        /**
         * Calls. A ring names the conversation it is in; every other verb names the call, and each
         * answers the call as the reader now stands in it, so a verb asked twice answers the same.
         */
        calls: feature('/calls', [session], (routes) => ({
            state: routes.get('/', { output: callsState }, (context) => ports.calls.state(context.principal.userId)),

            /** The reader's calls that have ended, for the Calls tab, newest first and thirty a page. */
            history: routes.get('/history', { query: cursorQuery, output: callHistory },
                (context) => ports.calls.history(context.principal.userId, context.query.cursor ?? null)),

            view: routes.get('/:id', { output: callView }, (context) => ports.calls.view(context.principal.userId, context.params.id)),

            ring: routes.post('/', { input: callInput, output: callView },
                (context) => ports.calls.ring(context.principal.userId, context.input.room)),

            /** The voice chat running in a group's room, for its head; a room the reader is not in is a page that is not there. */
            room: routes.get('/room/:room', { output: voiceChatState },
                (context) => ports.calls.room(context.principal.userId, context.params.room)),

            join: routes.post('/:id/join', { output: callView },
                (context) => ports.calls.join(context.principal.userId, context.params.id)),

            accept: routes.post('/:id/accept', { output: callView },
                (context) => ports.calls.accept(context.principal.userId, context.params.id)),

            decline: routes.post('/:id/decline', { output: callView },
                (context) => ports.calls.decline(context.principal.userId, context.params.id)),

            hangUp: routes.post('/:id/hang-up', { output: callView },
                (context) => ports.calls.hangUp(context.principal.userId, context.params.id)),

            end: routes.post('/:id/end', { output: callView },
                (context) => ports.calls.end(context.principal.userId, context.params.id)),

            hand: routes.post('/:id/hand', { input: callHandInput, output: callView },
                (context) => ports.calls.hand(context.principal.userId, context.params.id, context.input.up)),

            hold: routes.post('/:id/hold', { input: callHoldInput, output: callView },
                (context) => ports.calls.hold(context.principal.userId, context.params.id, context.input.id, context.input.held)),

            holdAll: routes.post('/:id/hold-all', { output: callView },
                (context) => ports.calls.holdAll(context.principal.userId, context.params.id)),

            remove: routes.post('/:id/remove', { input: callPersonInput, output: callView },
                (context) => ports.calls.remove(context.principal.userId, context.params.id, context.input.id))
        })),

        /**
         * A game being played.
         *
         * Two verbs, and neither names a destination. `roll` carries no value - the die is drawn on
         * this side, inside the transaction, after the caller has been authorised - and `move`
         * names one of the caller's own tokens, never a square. There is no route anywhere that
         * accepts a dice result, and `tests/ludo-dice.spec.ts` reads these declarations to prove it.
         *
         * A match this caller is not playing answers exactly as one that does not exist.
         */
        matches: feature('/matches', [session], (routes) => ({
            /**
             * Declared BEFORE `/:id`, because a literal that a parameter pattern also matches is a
             * route the parameter can swallow: `/matches/history` read as a match whose id is the
             * word `history` is a 404 nobody would ever attribute to route order.
             */
            history: routes.get('/history', { query: historyQuery, output: matchHistory }, (context) =>
                ports.match.history(context.principal.userId, context.query.cursor ?? null)),

            view: routes.get('/:id', { output: matchView }, async (context) =>
            {
                const found = await ports.match.view(context.principal.userId, context.params.id);

                if (found === null)
                {
                    throw new NotFoundError('No game there.');
                }

                return found;
            }),

            since: routes.get('/:id/since', { query: sinceQuery, output: matchDelta }, async (context) =>
            {
                const rev = Number.parseInt(context.query.rev ?? '0', 10);
                const found = await ports.match.since(context.principal.userId, context.params.id, Number.isFinite(rev) ? rev : 0);

                if (found === null)
                {
                    throw new NotFoundError('No game there.');
                }

                return found;
            }),

            watch: routes.get('/:id/watch', { query: sinceQuery, output: matchWatch }, async (context) =>
            {
                const asked = context.query.rev ?? '';
                const found = await ports.match.watch(context.principal.userId, context.params.id, /^\d{1,15}$/.test(asked) ? Number(asked) : null);

                if (found === null)
                {
                    throw new NotFoundError('No game to watch there.');
                }

                return found;
            }),

            proof: routes.get('/:id/proof', { output: matchProof }, async (context) =>
            {
                const found = await ports.match.proof(context.principal.userId, context.params.id);

                if (found === null)
                {
                    throw new NotFoundError('No game there.');
                }

                return found;
            }),

            play: routes.post('/:id/play', { input: matchPlayInput, output: matchAck },
                (context) => ports.match.play(context.principal.userId, context.params.id, context.input)),

            resign: routes.post('/:id/resign', { input: matchActionInput, output: matchAck },
                (context) => ports.match.resign(context.principal.userId, context.params.id, context.input))
        })),

        /**
         * Notifications, and the browsers that asked to be woken about them.
         *
         * Every route is mine-only, and the WHERE clause is the authorisation rather than a check
         * before it: a notification belonging to somebody else is not refused differently from one
         * that does not exist.
         */
        notifications: feature('/notifications', [session], (routes) => ({
            list: routes.get('/', { output: notificationPage, query: notificationQuery },
                (context) => ports.notify.page(context.principal.userId, context.query.cursor, context.query.notice)),

            read: routes.post('/:id/read', { output: ack }, async (context) =>
            {
                await ports.notify.markRead(context.principal.userId, context.params.id);
                return { ok: true };
            }),

            readAll: routes.post('/read-all', { output: ack }, async (context) =>
            {
                await ports.notify.markAllRead(context.principal.userId);
                return { ok: true };
            }),

            dismiss: routes.post('/:id/dismiss', { output: ack }, async (context) =>
            {
                await ports.notify.dismiss(context.principal.userId, context.params.id);
                return { ok: true };
            }),

            /**
             * The key a browser subscribes with.
             *
             * The server's own, made once and kept (`push-keys.ts`). Absent only while it cannot
             * reach the one it keeps, and the client then subscribes to nothing this time and asks
             * again on its next start.
             */
            pushKey: routes.get('/push', { output: pushKey }, async () =>
            {
                const key = await ports.notify.pushKey();
                return key === undefined ? {} : { key };
            }),

            subscribe: routes.post('/push', { input: pushSubscribeInput, output: ack }, async (context) =>
            {
                await ports.notify.subscribe(context.principal.userId, {
                    ...context.input,
                    userAgent: context.request.headers.get('user-agent') ?? ''
                });
                return { ok: true };
            }),

            unsubscribe: routes.post('/push/remove', { input: pushEndpoint, output: ack }, async (context) =>
            {
                await ports.notify.unsubscribe(context.principal.userId, context.input.endpoint);
                return { ok: true };
            })
        })),

        /**
         * Devices, which will hold keys.
         *
         * Mine-only at the feature, like the notification routes and for the same reason: there is
         * no signed-out view of a device list, and a route added here later should be protected by
         * default rather than by somebody remembering.
         *
         * The id in every path is the one the CLIENT derived from its own keys. The server
         * recomputes it at enrolment and refuses a mismatch, so a path parameter here names keys
         * the caller demonstrably published rather than a number this server handed out.
         */
        devices: feature('/devices', [session], (routes) => ({
            list: routes.get('/', { output: deviceList },
                (context) => ports.device.list(context.principal.userId, context.principal.sessionId)),

            /** The bytes a wallet signs to authorise a device. */
            challenge: routes.post('/challenge', { input: deviceRef, output: challenge },
                (context) => ports.device.challenge(context.principal.userId, context.input.id)),

            enrol: routes.post('/', { input: enrolInput, output: device }, (context) =>
                ports.device.enrol(context.principal.userId, context.principal.sessionId, {
                    ...context.input,
                    userAgent: context.request.headers.get('user-agent') ?? ''
                })),

            rename: routes.post('/:id/label', { input: deviceLabelInput, output: device },
                (context) => ports.device.rename(context.principal.userId, context.params.id, context.input.label)),

            revoke: routes.post('/:id/revoke', { output: device },
                (context) => ports.device.revoke(context.principal.userId, context.params.id)),

            /* ---------------------------------------------------------- recovery */

            /** Whether this account has a phrase, and the public halves of what using one needs. */
            recovery: routes.get('/recovery', { output: recoveryState },
                (context) => ports.device.recovery(context.principal.userId)),

            setRecovery: routes.post('/recovery', { input: recoveryVaultInput, output: recoveryState },
                (context) => ports.device.setRecovery(context.principal.userId, context.principal.sessionId, context.input)),

            clearRecovery: routes.post('/recovery/off', { output: ack }, async (context) =>
            {
                await ports.device.clearRecovery(context.principal.userId, context.principal.sessionId);
                return { ok: true };
            }),

            archive: routes.post('/recovery/archive', { input: archiveInput, output: ack }, async (context) =>
            {
                await ports.device.archive(context.principal.userId, context.input);
                return { ok: true };
            }),

            archived: routes.get('/recovery/archive', { output: archiveList },
                (context) => ports.device.archived(context.principal.userId)),

            recoveryChallenge: routes.post('/recovery/challenge', { input: recoveryChallengeInput, output: recoveryChallengeOut },
                (context) => ports.device.recoveryChallenge(context.principal.userId, context.input.deviceId)),

            restore: routes.post('/recovery/restore', { input: recoveryRestoreInput, output: recoveryRestoreOut },
                (context) => ports.device.restore(context.principal.userId, context.input))
        })),

        /**
         * Conversations and what was said in them.
         *
         * Guarded at the feature for the same reason the social routes are: there is no
         * signed-out view of a conversation, and a route added later should be protected by
         * default rather than by remembering.
         *
         * Nothing here takes a member list or an author - the session decides who is asking, and
         * membership decides what they may see. A conversation this account is not in answers
         * exactly as one that does not exist, so an id cannot be probed for existence.
         */
        chat: feature('/chat', [session], (routes) => ({
            list: routes.get('/', { output: conversationList, query: cursorQuery }, async (context) =>
                await ports.chat.list(context.principal.userId, context.query.cursor)),

            /**
             * The devices a message in this conversation could be sealed to.
             *
             * Guarded by membership like everything else here, and answering exactly as a
             * conversation that does not exist when you are not in it - so this cannot be used to
             * enumerate somebody's devices by guessing conversation ids.
             */
            devices: routes.get('/:id/devices', { output: conversationDevices },
                (context) => ports.chat.devices(context.principal.userId, context.params.id)),

            /**
             * Every device that could have signed in this conversation, revoked ones included.
             *
             * The same membership guard, a different question. `devices` answers who a key may go
             * to and must hide a revoked device; this answers who could have signed what is on the
             * screen, and must not - or replacing a laptop would make its own past unverifiable.
             */
            signers: routes.get('/:id/signers', { output: conversationSigners },
                (context) => ports.chat.signers(context.principal.userId, context.params.id)),

            /**
             * Where the key schedule has got to, for the device this session is signed in on.
             *
             * `epoch` names an older one, which is how history is read after a rotation: those
             * messages are sealed under the epoch that was current when they were written, and this
             * device can only be handed a key for an epoch it was a recipient of.
             */
            epoch: routes.get('/:id/epoch', { output: epochState, query: epochQuery },
                (context) => ports.chat.epoch(
                    context.principal.userId,
                    context.principal.sessionId,
                    context.params.id,
                    context.query.epoch,
                    context.query.device
                )),

            /**
             * Claims the next epoch.
             *
             * Answers 200 whether or not the claim succeeded, because losing is ordinary: two
             * devices noticing one membership change at the same moment compute the same number
             * and the primary key arbitrates. The loser refetches, and usually finds the set it
             * was going to mint already minted.
             */
            mint: routes.post('/:id/epoch', { input: mintEpochInput, output: mintResult },
                (context) => ports.chat.mint(context.principal.userId, context.params.id, context.input)),

            messages: routes.get(
                '/:id/messages',
                { output: messagePage, query: threadQuery },
                (context) => ports.chat.messages(context.principal.userId, context.params.id, context.query.cursor, context.query.limit)
            ),

            send: routes.post(
                '/:id/messages',
                { input: sendInput, output: chatMessage },
                (context) => ports.chat.send(
                    context.principal.userId,
                    context.principal.sessionId,
                    context.params.id,
                    context.input
                )
            ),

            /** Two to ten photos and videos sent together as one album (MS-D46). */
            album: routes.post(
                '/:id/album',
                { input: albumInput, output: albumSent },
                (context) => ports.chat.sendAlbum(context.principal.userId, context.principal.sessionId, context.params.id, context.input)
            ),

            /** Every photo and video of an album taken away at once, as its sender or the group's staff may. */
            removeAlbum: routes.del('/:id/albums/:album', { output: ack }, async (context) =>
            {
                await ports.chat.removeAlbum(context.principal.userId, context.params.id, context.params.album);
                return { ok: true };
            }),

            /** A conversation's photos and videos, its files or its voice messages, newest first (MS-D25). */
            media: routes.get(
                '/:id/media',
                { output: mediaPage, query: mediaQuery },
                (context) => ports.chat.media(context.principal.userId, context.params.id, context.query.kind, context.query.cursor)
            ),

            /** The reader has started a voice message. Nothing is sent: the path says which. */
            played: routes.post('/:id/messages/:messageId/played', { output: ack }, async (context) =>
            {
                await ports.chat.played(context.principal.userId, context.params.id, context.params.messageId);
                return { ok: true };
            }),

            pinLine: routes.post('/:id/pins', { input: pinLineInput, output: ack }, async (context) =>
            {
                await ports.chat.pinLine(context.principal.userId, context.params.id, context.input.messageId);
                return { ok: true as const };
            }),

            unpinLine: routes.del('/:id/pins/:messageId', { output: ack }, async (context) =>
            {
                await ports.chat.unpinLine(context.principal.userId, context.params.id, context.params.messageId);
                return { ok: true as const };
            }),

            remove: routes.del('/:id/messages/:messageId', { output: ack }, async (context) =>
            {
                await ports.chat.remove(context.principal.userId, context.params.id, context.params.messageId);
                return { ok: true };
            }),

            read: routes.post('/:id/read', { output: ack }, async (context) =>
            {
                await ports.chat.markRead(context.principal.userId, context.params.id);
                return { ok: true };
            }),

            /**
             * How long a message in this room lasts.
             *
             * Anybody in the conversation may change it, because it is a property of the room. It
             * applies to what is said NEXT and cannot reach back: every message already sent carries
             * its own expiry, signed by whoever wrote it.
             */
            expiry: routes.post('/:id/expiry', { input: expiryInput, output: expiryResult }, async (context) =>
            {
                const seconds = await ports.chat.setExpiry(
                    context.principal.userId,
                    context.params.id,
                    context.input.seconds ?? null
                );

                return seconds === null ? {} : { seconds };
            }),

            pin: routes.post('/:id/pin', { input: pinInput, output: ack }, async (context) =>
            {
                await ports.chat.setPinned(context.principal.userId, context.params.id, context.input.pinned);
                return { ok: true };
            }),

            /** Opens - or finds - the direct conversation with somebody, by handle. */
            direct: routes.post('/direct', { input: conversationRef, output: conversationRef }, async (context) => ({
                id: await ports.chat.openDirect(context.principal.userId, context.input.id)
            }))
        }))
    };
}

/** The shape the browser builds its client from. Types only - erased at build. */
export type Api = ReturnType<typeof buildApi>;
