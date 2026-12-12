import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { User } from './user.entity.ts';

export type GramWithdrawalState = 'pending' | 'sent' | 'failed';

/**
 * One withdrawal of in-game Gram balance to the player's linked wallet.
 *
 * THE MONEY ORDER, because it is the whole safety story:
 *
 *  1. In one transaction the balance is debited by a POSTED ledger pair
 *     (user -> house, kind `withdrawal`) and this row is inserted `pending`.
 *     Posted, not pending: a balance is the sum of posted rows, so a pending
 *     debit would leave the money spendable while it is on its way out.
 *  2. The house wallet's external message is built and signed, its hash is
 *     stored here (`tx_hash`, the external-message hash) BEFORE broadcast, and
 *     only then is it sent. A crash between the two leaves a `pending` row
 *     naming the exact message that may or may not have reached the chain.
 *  3. Broadcast accepted: `sent`, no further ledger rows - the debit already
 *     happened. Broadcast definitively refused (never left this process, or
 *     the chain rejected the message itself): a reversal pair (house -> user)
 *     posts and the row is `failed`, so the balance is whole again.
 *  4. Anything ambiguous - a `pending` row with a hash and no verdict - is
 *     NEVER auto-reversed and never resent. The sweep asks TonAPI for that
 *     message hash: found means `sent`; not found after the recovery window
 *     means it never landed and only then is it reversed. Until one of those
 *     is known the money stays debited and the row stays `pending`, which is
 *     the conservative side to be wrong on.
 *
 * `id` is the client's request id: `(user_id, id)` is the primary key shape the
 * API takes, so a retried request meets its own row instead of debiting twice.
 * `destination` is the raw address snapshot at request time - the linked wallet
 * then, whatever the account links later. `amount_nano` is what left the
 * balance; the wallet receives `amount_nano - fee_nano`.
 */
@Check('gram_withdrawals_network_known', `network in ('testnet', 'mainnet')`)
@Check('gram_withdrawals_state_known', `state in ('pending', 'sent', 'failed')`)
@Check('gram_withdrawals_amount_positive', `amount_nano > 0`)
@Check('gram_withdrawals_fee_range', `fee_nano >= 0 and fee_nano < amount_nano`)
@Check('gram_withdrawals_destination_shape', `destination ~ '^-?[0-9]+:[0-9a-f]{64}$'`)
@Unique('gram_withdrawals_user_request_once', ['userId', 'id'])
@Index('gram_withdrawals_user_idx', ['userId'])
@Index('gram_withdrawals_pending', ['state', 'createdAt'])
@Entity('gram_withdrawals')
export class GramWithdrawal
{
    /** The client-generated request id, a uuid. Unique per user, see above. */
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'user_id', type: 'uuid' })
    userId!: string;

    @Column({ type: 'varchar', length: 8 })
    network!: 'testnet' | 'mainnet';

    /** What left the balance, nanoGram. The wallet receives this minus the fee. */
    @Column({ name: 'amount_nano', type: 'bigint' })
    amountNano!: string;

    @Column({ name: 'fee_nano', type: 'bigint' })
    feeNano!: string;

    /** Raw address snapshot of the linked wallet the money goes to. */
    @Column({ type: 'varchar', length: 80 })
    destination!: string;

    @Column({ type: 'varchar', length: 16 })
    state!: GramWithdrawalState;

    /**
     * The external message's hash, hex, stored before broadcast. It is what the
     * recovery sweep looks up on chain; the transaction that executes it carries
     * the same hash as its incoming message.
     */
    @Column({ name: 'tx_hash', type: 'varchar', length: 64, nullable: true })
    txHash!: string | null;

    /** Why it failed, a short machine word; null unless `failed`. Never a secret. */
    @Column({ type: 'varchar', length: 64, nullable: true })
    error!: string | null;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
    updatedAt!: Date;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
    user!: User;
}
