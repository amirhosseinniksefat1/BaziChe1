import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { User } from './user.entity.ts';

/**
 * A Telegram account bound to an account, the way `wallets` binds an address.
 *
 * A TABLE rather than a `users.telegram_id` column, for the same reason wallets are one: a
 * person may one day link Telegram to the account their wallet made, and that is a row here
 * rather than a migration of every query that assumed one identity per account.
 *
 * The id is `bigint` held as text in TypeScript: Telegram ids run past 32 bits, and a JS number
 * would round the large ones into somebody else.
 */
@Check('telegram_accounts_id_shape', `telegram_id > 0`)
@Index('telegram_accounts_user_id_idx', ['userId'])
@Entity('telegram_accounts')
export class TelegramAccount
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'user_id', type: 'uuid' })
    userId!: string;

    /** Unique across the whole table: one Telegram account is one account here, never two. */
    @Column({ name: 'telegram_id', type: 'bigint', unique: true })
    telegramId!: string;

    /** The @username Telegram last showed for them. Diagnostic only; it can change hands. */
    @Column({ type: 'varchar', length: 64, default: '' })
    username!: string;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @Column({ name: 'last_used_at', type: 'timestamptz', nullable: true })
    lastUsedAt!: Date | null;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
    user!: User;
}
