import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { User } from './user.entity.ts';

export type CasinoGame = 'slots' | 'roulette' | 'blackjack' | 'crash';

export type CasinoRoundStatus = 'settled' | 'playing' | 'running' | 'cashed' | 'crashed';

/**
 * One house-banked casino round: the stake the ledger took for it, the
 * provably-fair seed it was dealt from, and what it paid.
 *
 * The row is written in the SAME transaction that debits the stake
 * (bonus-first: `bonus:<user> -> house:bonus` for the virtual part,
 * `user:<user> -> house:casino` for the real part, both kind `bet` with
 * this round's id as the ledger reference, so bonus wagering counts it
 * exactly like a table stake). Settlement is the conditional status
 * update (`playing|running -> settled|cashed|crashed`) beside the payout
 * pairs (`house:casino -> user:<user>` and `house:bonus -> bonus:<user>`,
 * kind `payout`, split in the stake's bonus:real proportion): exactly
 * once, because a second settle finds no open row and the ledger
 * idempotency keys (`casino-payout:<roundId>:real|bonus`) refuse a replay
 * anyway. Slots and roulette are born `settled` in their creation
 * transaction; blackjack rests at `playing`, crash at `running`.
 *
 * `request_id` is the client's idempotency id: unique per user and
 * network, so a retried bet answers the round already made instead of
 * debiting twice. `bet_nano` is the TOTAL staked, which grows when a
 * blackjack hand doubles or splits; `bonus_bet_nano + real_bet_nano`
 * always equals it, and that composition is what the payout splits by.
 * `max_payout_nano` is the most this round can ever pay, fixed at
 * creation (for crash it is the payout cap the crash point was truncated
 * to): the house-cover check reserves it while the round is open, so an
 * open round's worst case is already spoken for.
 *
 * `server_seed` is this round's own seed, consumed from `casino_seeds`
 * and replaced there in the creation transaction, so revealing it at
 * settlement predicts nothing. It is never sent while the round is open.
 * `detail` is the game state as JSON (reels, pocket, hands and shoe,
 * crash point and start time): server-side truth, of which the API
 * answers only the parts the contract names - the shoe and the dealer's
 * hole card live here and nowhere on the wire while they are secret.
 */
@Check('casino_rounds_network_known', `network in ('testnet', 'mainnet')`)
@Check('casino_rounds_game_known', `game in ('slots', 'roulette', 'blackjack', 'crash')`)
@Check('casino_rounds_status_known', `status in ('settled', 'playing', 'running', 'cashed', 'crashed')`)
@Check('casino_rounds_status_game', `(game in ('slots', 'roulette') and status = 'settled')
    or (game = 'blackjack' and status in ('playing', 'settled'))
    or (game = 'crash' and status in ('running', 'cashed', 'crashed'))`)
@Check('casino_rounds_bet_positive', `bet_nano > 0`)
@Check('casino_rounds_composition', `bonus_bet_nano >= 0 and real_bet_nano >= 0 and bonus_bet_nano + real_bet_nano = bet_nano`)
@Check('casino_rounds_payout_range', `payout_nano >= 0 and payout_nano <= max_payout_nano`)
@Check('casino_rounds_max_payout_positive', `max_payout_nano > 0`)
@Check('casino_rounds_seed_shape', `server_seed ~ '^[0-9a-f]{64}$' and server_seed_hash ~ '^[0-9a-f]{64}$'`)
@Check('casino_rounds_nonce_range', `nonce >= 0`)
@Check('casino_rounds_request_shape', `request_id ~ '^[A-Za-z0-9_-]{1,64}$'`)
@Unique('casino_rounds_user_request_once', ['userId', 'network', 'requestId'])
@Index('casino_rounds_user_history', ['userId', 'network', 'createdAt'])
@Index('casino_rounds_open', ['network', 'status'])
@Entity('casino_rounds')
export class CasinoRound
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'user_id', type: 'uuid' })
    userId!: string;

    @Column({ type: 'varchar', length: 8 })
    network!: 'testnet' | 'mainnet';

    @Column({ type: 'varchar', length: 16 })
    game!: CasinoGame;

    @Column({ type: 'varchar', length: 16 })
    status!: CasinoRoundStatus;

    /** The client's idempotency id for the bet that opened this round: a uuid from any modern client, any short word from an old webview without randomUUID. */
    @Column({ name: 'request_id', type: 'varchar', length: 64 })
    requestId!: string;

    /** Total staked, nanoGram; grows with blackjack doubles and splits. */
    @Column({ name: 'bet_nano', type: 'bigint' })
    betNano!: string;

    /** How much of the stake was virtual bonus, nanoGram. */
    @Column({ name: 'bonus_bet_nano', type: 'bigint' })
    bonusBetNano!: string;

    /** How much of the stake was real balance, nanoGram. */
    @Column({ name: 'real_bet_nano', type: 'bigint' })
    realBetNano!: string;

    /** Total returned to the player, stake included, nanoGram; 0 until settled. */
    @Column({ name: 'payout_nano', type: 'bigint', default: 0 })
    payoutNano!: string;

    /** The most this round can pay, fixed at creation; the cover reservation. */
    @Column({ name: 'max_payout_nano', type: 'bigint' })
    maxPayoutNano!: string;

    /** This round's server seed, hex; revealed only once the round is finished. */
    @Column({ name: 'server_seed', type: 'varchar', length: 64 })
    serverSeed!: string;

    /** SHA-256 of the seed's UTF-8 hex text, shown to the player before the round. */
    @Column({ name: 'server_seed_hash', type: 'varchar', length: 64 })
    serverSeedHash!: string;

    @Column({ name: 'client_seed', type: 'varchar', length: 64 })
    clientSeed!: string;

    @Column({ type: 'integer', default: 0 })
    nonce!: number;

    /** Game state as JSON; the API answers a sanitised view of it, never this whole. */
    @Column({ type: 'jsonb' })
    detail!: Record<string, unknown>;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
    updatedAt!: Date;

    @Column({ name: 'settled_at', type: 'timestamptz', nullable: true })
    settledAt!: Date | null;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
    user!: User;
}
