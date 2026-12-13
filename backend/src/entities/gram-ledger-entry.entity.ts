import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from './user.entity.ts';

/**
 * The Gram balance ledger: every movement of a player's in-game balance, double-entry.
 *
 * THE MODEL (phase 1 writes no rows; deposits, withdrawals and betting arrive in later
 * phases against exactly this shape):
 *
 *  - Money is nanoGram, a signed bigint delta. No floats, ever: 1 GRAM is 10^9 nano.
 *  - Every movement is a PAIR of rows sharing `pair_id`, deltas summing to zero: the
 *    player's account (`account_key = 'user:<uuid>'`) against the house
 *    (`account_key = 'house'`), or two players through the house for a pot. The house row
 *    is what makes the books balance: the sum of every posted delta on a network is zero,
 *    and a drift from zero is a bug somebody can query for.
 *  - A balance is the SUM of posted deltas, never a stored number somebody updates. A
 *    cached balance would be a second source of truth, and the two would disagree on the
 *    worst possible day.
 *  - `kind` says why: deposit (chain -> balance), withdrawal (balance -> chain), bet
 *    (balance -> pot), payout (pot -> balance), refund (a bet given back), fee (the
 *    house's cut), bonus (virtual Gram granted: welcome bonus or an admin's gift,
 *    playable, converting to withdrawable balance once its wagering cycle
 *    and the deposit gate complete - see `policy.ts`), adjustment (a
 *    correction written by a person, or a bonus conversion, with the reason
 *    in `reference`).
 *  - `status` is pending -> posted, or reversed. Only posted rows count toward a balance.
 *    A deposit is pending until its transaction is confirmed on chain; a withdrawal is
 *    pending (and the balance already debited by its posted pair - see the withdrawal
 *    flow when it lands) until it is sent. A reversal is a NEW pair that undoes the old
 *    one, never an edit: rows here are append-only.
 *  - `idempotency_key` is unique across the table. A deposit carries its transaction hash,
 *    a bet its game and seat, a withdrawal its request id: replaying any of them - a
 *    restarted indexer, a retried request - meets the unique index instead of paying twice.
 *  - `reference` is the outside name of the thing: a transaction hash, a table id, a
 *    memo. It is for a person reconciling, not for a query the product runs.
 *
 * Custody note, because this table IS the custody: a posted balance is Gram the house
 * wallet holds and owes the player. The ledger is the record of that debt.
 */
@Check('gram_ledger_network_known', `network in ('testnet', 'mainnet')`)
@Check('gram_ledger_kind_known', `kind in ('deposit', 'withdrawal', 'bet', 'payout', 'refund', 'fee', 'bonus', 'adjustment')`)
@Check('gram_ledger_status_known', `status in ('pending', 'posted', 'reversed')`)
@Check('gram_ledger_delta_nonzero', `delta_nano <> 0`)
@Index('gram_ledger_account_idx', ['network', 'accountKey', 'status'])
@Index('gram_ledger_pair_idx', ['pairId'])
@Index('gram_ledger_user_idx', ['userId'])
@Entity('gram_ledger')
export class GramLedgerEntry
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    /** The two rows of one movement share this. */
    @Column({ name: 'pair_id', type: 'uuid' })
    pairId!: string;

    @Column({ type: 'varchar', length: 8 })
    network!: 'testnet' | 'mainnet';

    /** 'house', 'house:rake', 'house:bonus', 'house:casino', 'pot:<betId>', 'user:<uuid>' or 'bonus:<uuid>'. */
    @Column({ name: 'account_key', type: 'varchar', length: 48 })
    accountKey!: string;

    /** The player, for a user row; null on the house side of a pair. */
    @Column({ name: 'user_id', type: 'uuid', nullable: true })
    userId!: string | null;

    @Column({ type: 'varchar', length: 16 })
    kind!: 'deposit' | 'withdrawal' | 'bet' | 'payout' | 'refund' | 'fee' | 'bonus' | 'adjustment';

    @Column({ type: 'varchar', length: 8, default: 'posted' })
    status!: 'pending' | 'posted' | 'reversed';

    /** Signed nanoGram. Positive credits the account, negative debits it. */
    @Column({ name: 'delta_nano', type: 'bigint' })
    deltaNano!: string;

    /** Unique: the replay guard. A transaction hash, a game-and-seat, a request id. */
    @Column({ name: 'idempotency_key', type: 'varchar', length: 160, unique: true })
    idempotencyKey!: string;

    @Column({ type: 'varchar', length: 200, default: '' })
    reference!: string;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @Column({ name: 'posted_at', type: 'timestamptz', nullable: true })
    postedAt!: Date | null;

    @ManyToOne(() => User, { onDelete: 'SET NULL' })
    @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
    user!: User | null;
}
