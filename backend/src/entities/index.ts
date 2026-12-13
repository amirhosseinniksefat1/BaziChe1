import { Tournament } from './tournament.entity.ts';
import { TournamentEntry } from './tournament-entry.entity.ts';
import { TournamentGame } from './tournament-game.entity.ts';
import { Achievement } from './achievement.entity.ts';
import { Avatar } from './avatar.entity.ts';
import { Block } from './block.entity.ts';
import { ConversationEpoch } from './conversation-epoch.entity.ts';
import { ConversationMember } from './conversation-member.entity.ts';
import { ConversationPin } from './conversation-pin.entity.ts';
import { Device } from './device.entity.ts';
import { Discrepancy } from './discrepancy.entity.ts';
import { Donation } from './donation.entity.ts';
import { DonationsOff } from './donations-off.entity.ts';
import { EquippedItem } from './equipped-item.entity.ts';
import { EstablishedPlayer } from './established-player.entity.ts';
import { EscrowSeat } from './escrow-seat.entity.ts';
import { Escrow } from './escrow.entity.ts';
import { EpochArchive } from './epoch-archive.entity.ts';
import { EpochKey } from './epoch-key.entity.ts';
import { Call } from './call.entity.ts';
import { CallParticipant } from './call-participant.entity.ts';
import { ChatFile } from './chat-file.entity.ts';
import { NftToken } from './nft-token.entity.ts';
import { Channel } from './channel.entity.ts';
import { ChannelMember } from './channel-member.entity.ts';
import { ChannelPost } from './channel-post.entity.ts';
import { ChannelVote } from './channel-vote.entity.ts';
import { Conversation } from './conversation.entity.ts';
import { FriendRequest } from './friend-request.entity.ts';
import { Friendship } from './friendship.entity.ts';
import { PlayerStats } from './player-stats.entity.ts';
import { GameRule } from './game-rule.entity.ts';
import { GroupBan } from './group-ban.entity.ts';
import { GroupEvent } from './group-event.entity.ts';
import { GroupInvite } from './group-invite.entity.ts';
import { GroupMember } from './group-member.entity.ts';
import { GroupMute } from './group-mute.entity.ts';
import { GroupReport } from './group-report.entity.ts';
import { GroupRequest } from './group-request.entity.ts';
import { Group } from './group.entity.ts';
import { Game } from './game.entity.ts';
import { InviteBoardOff } from './invite-board-off.entity.ts';
import { InviteCampaign } from './invite-campaign.entity.ts';
import { InviteCode } from './invite-code.entity.ts';
import { InviteReward } from './invite-reward.entity.ts';
import { InviteVisit } from './invite-visit.entity.ts';
import { MarketDisclosure } from './market-disclosure.entity.ts';
import { MarketPosition } from './market-position.entity.ts';
import { Market } from './market.entity.ts';
import { MatchAction } from './match-action.entity.ts';
import { MatchPlayer } from './match-player.entity.ts';
import { Match } from './match.entity.ts';
import { Message } from './message.entity.ts';
import { MinterChange } from './minter-change.entity.ts';
import { QuickTable } from './quick-table.entity.ts';
import { TableRemoval } from './table-removal.entity.ts';
import { TableSeat } from './table-seat.entity.ts';
import { Table } from './table.entity.ts';
import { Mute } from './mute.entity.ts';
import { Notice } from './notice.entity.ts';
import { RewardCheckin } from './reward-checkin.entity.ts';
import { RewardCycleTotal } from './reward-cycle-total.entity.ts';
import { RewardGrant } from './reward-grant.entity.ts';
import { RewardPayout } from './reward-payout.entity.ts';
import { RewardQuestOpponent } from './reward-quest-opponent.entity.ts';
import { RewardQuestProgress } from './reward-quest-progress.entity.ts';
import { RewardStreak } from './reward-streak.entity.ts';
import { Setting } from './setting.entity.ts';
import { Notification } from './notification.entity.ts';
import { OwnedItem } from './owned-item.entity.ts';
import { PaidAccount } from './paid-account.entity.ts';
import { ProfileSponsorship } from './profile-sponsorship.entity.ts';
import { PushSubscription } from './push-subscription.entity.ts';
import { RecoveryNonce } from './recovery-nonce.entity.ts';
import { RecoveryVault } from './recovery-vault.entity.ts';
import { Referral } from './referral.entity.ts';
import { Report } from './report.entity.ts';
import { Season } from './season.entity.ts';
import { Session } from './session.entity.ts';
import { ShopCollection } from './shop-collection.entity.ts';
import { ShopItem } from './shop-item.entity.ts';
import { ShopOrder } from './shop-order.entity.ts';
import { SiweNonce } from './siwe-nonce.entity.ts';
import { StaffAction } from './staff-action.entity.ts';
import { StaffMember } from './staff-member.entity.ts';
import { StakeConsent } from './stake-consent.entity.ts';
import { Suspension } from './suspension.entity.ts';
import { TableStake } from './table-stake.entity.ts';
import { User } from './user.entity.ts';
import { UserAchievement } from './user-achievement.entity.ts';
import { VoiceNote } from './voice-note.entity.ts';
import { VoicePlay } from './voice-play.entity.ts';
import { Wallet } from './wallet.entity.ts';
import { TelegramAccount } from './telegram-account.entity.ts';
import { GramWallet } from './gram-wallet.entity.ts';
import { GramLedgerEntry } from './gram-ledger-entry.entity.ts';
import { GramProofChallenge } from './gram-proof-challenge.entity.ts';
import { GramDepositCode } from './gram-deposit-code.entity.ts';
import { GramBet } from './gram-bet.entity.ts';
import { GramWithdrawal } from './gram-withdrawal.entity.ts';
import { CasinoRound } from './casino-round.entity.ts';
import { CasinoSeed } from './casino-seed.entity.ts';

export {
    Achievement, Avatar, Block, Call, CallParticipant, Channel, ChannelMember, ChannelPost, ChannelVote, ChatFile, Conversation, ConversationEpoch, ConversationMember, ConversationPin, Device, Discrepancy, Donation, DonationsOff, EpochKey, EquippedItem, Escrow, EscrowSeat, EstablishedPlayer,
    EpochArchive, FriendRequest, Friendship,
    Tournament, TournamentEntry, TournamentGame,
    Game, GameRule, Group, GroupBan, GroupEvent, GroupInvite, GroupMember, GroupMute, GroupReport, GroupRequest, InviteBoardOff, InviteCampaign, InviteCode, InviteReward, InviteVisit, Market, MarketDisclosure, MarketPosition, Match, MatchAction, MatchPlayer, Message, MinterChange, Mute,
    NftToken, Notice, Notification, OwnedItem, PaidAccount, PlayerStats, ProfileSponsorship, PushSubscription,
    QuickTable, RecoveryNonce, RecoveryVault, Referral, Report, RewardCheckin, RewardCycleTotal, RewardGrant, RewardPayout, RewardQuestOpponent, RewardQuestProgress, RewardStreak, Season, Session, Setting, ShopCollection, ShopItem, ShopOrder, SiweNonce, StaffAction, StaffMember, StakeConsent, Suspension, Table, TableRemoval, TableSeat, TableStake, User,
    UserAchievement, VoiceNote, VoicePlay, Wallet, TelegramAccount, GramWallet, GramLedgerEntry, GramProofChallenge, GramDepositCode, GramBet, GramWithdrawal, CasinoRound, CasinoSeed
};

/**
 * Every entity, listed explicitly.
 *
 * Not a glob: TypeORM resolves glob patterns against `process.cwd()`, not against the file that
 * declares them, so a pattern that works under `npm run` yields nothing from anywhere else and
 * quietly resurrects the compiled remains of a deleted entity. Listing them also means a rename
 * fails `azeroth check` instead of failing at first query.
 *
 * The element type is TypeORM's own: a decorated class is a `Function` to it.
 */
export const entities: Function[] = [
    Game, GameRule, Achievement,
    User, Avatar, Wallet, TelegramAccount, GramWallet, GramLedgerEntry, GramProofChallenge, GramDepositCode, GramBet, GramWithdrawal, CasinoRound, CasinoSeed, Session, SiweNonce, Device, ProfileSponsorship,
    Friendship, FriendRequest, Block, Mute, Report,
    Conversation, ConversationMember, VoiceNote, ChatFile, Message, VoicePlay, ConversationPin, ConversationEpoch, EpochKey, EpochArchive,
    RecoveryVault, RecoveryNonce, InviteCode, InviteVisit, InviteCampaign, InviteReward, InviteBoardOff, Referral, EstablishedPlayer,
    Group, GroupMember, GroupBan, GroupMute, GroupInvite, GroupRequest, GroupEvent, GroupReport,
    Channel, ChannelMember, ChannelPost, ChannelVote,
    Call, CallParticipant,
    Tournament, TournamentEntry, TournamentGame,
    Table, TableSeat, TableRemoval, QuickTable,
    Match, MatchPlayer, MatchAction, PlayerStats, UserAchievement,
    Notification, PushSubscription,
    PaidAccount, TableStake, StakeConsent, Escrow, EscrowSeat,
    StaffMember, StaffAction, Suspension, Notice, Season, Setting,
    RewardStreak, RewardCheckin, RewardQuestProgress, RewardQuestOpponent, RewardGrant, RewardPayout, RewardCycleTotal,
    ShopItem, ShopCollection, ShopOrder, OwnedItem, EquippedItem, NftToken, MinterChange,
    Donation, DonationsOff,
    Market, MarketPosition, MarketDisclosure,
    Discrepancy
];
