import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Match } from './match.entity.ts';
import { Table } from './table.entity.ts';

export type GramBetState = 'open' | 'settled' | 'refunded';

/**
 * One Gram-staked game: the pot the ledger holds for it, from debit to payout.
 *
 * The row is written in the SAME transaction that debits every seat into the pot
 * account (`pot:<betId>` in `gram_ledger`) and deals the match, so there is no
 * moment where money is taken and no game exists, and no game whose stakes were
 * not taken. `match_id` is therefore set in that same transaction; it is nullable
 * only so the insert can precede the deal inside it. Who sat where is
 * `match_players`, written by the deal in the same transaction - no seat snapshot
 * is kept here because a bet can never exist without its match once committed.
 *
 * Settlement is the conditional `open -> settled|refunded` update in the match
 * finish transaction, with the payout/refund/fee ledger pairs beside it: exactly
 * once, because a second finish finds no `open` row and the ledger idempotency
 * keys (`payout:<betId>:<seat>` and friends) refuse a replay anyway.
 *
 * `winners` is the seat mask, the same shape `escrows.winners` carries; null
 * until settled, and null on a refund (nobody won, everybody was repaid).
 * `fee_bps` is copied from configuration at debit time, so changing the rake
 * never reprices a game already paid for.
 */
@Check('gram_bets_network_known', `network in ('testnet', 'mainnet')`)
@Check('gram_bets_state_known', `state in ('open', 'settled', 'refunded')`)
@Check('gram_bets_amount_positive', `amount_nano > 0`)
@Check('gram_bets_fee_range', `fee_bps between 0 and 2000`)
@Check('gram_bets_winners_when_settled', `(state = 'settled') = (winners is not null)`)
@Check('gram_bets_winners_positive', `winners is null or winners > 0`)
@Index('gram_bets_one_live', ['tableId'], { unique: true, where: `state = 'open'` })
@Index('gram_bets_match', ['matchId'], { unique: true, where: 'match_id is not null' })
@Index('gram_bets_table', ['tableId'])
@Entity('gram_bets')
export class GramBet
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'table_id', type: 'uuid' })
    tableId!: string;

    @Column({ name: 'match_id', type: 'uuid', nullable: true })
    matchId!: string | null;

    @Column({ type: 'varchar', length: 32 })
    game!: string;

    @Column({ type: 'varchar', length: 8 })
    network!: 'testnet' | 'mainnet';

    /** One seat's stake, nanoGram. The pot is this times the seat count. */
    @Column({ name: 'amount_nano', type: 'bigint' })
    amountNano!: string;

    @Column({ name: 'fee_bps', type: 'smallint' })
    feeBps!: number;

    @Column({ type: 'varchar', length: 16 })
    state!: GramBetState;

    /** Seat mask of the winners, once settled; null while open and on a refund. */
    @Column({ type: 'integer', nullable: true })
    winners!: number | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
    updatedAt!: Date;

    @ManyToOne(() => Table, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'table_id', referencedColumnName: 'id' })
    table!: Table;

    @ManyToOne(() => Match, { onDelete: 'SET NULL', nullable: true })
    @JoinColumn({ name: 'match_id', referencedColumnName: 'id' })
    match!: Match | null;
}
