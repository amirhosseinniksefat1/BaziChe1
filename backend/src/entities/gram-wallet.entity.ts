import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { User } from './user.entity.ts';

/**
 * A TON wallet bound to an account by a verified `ton_proof`, the way `telegram_accounts`
 * binds a Telegram id and `wallets` an EVM address.
 *
 * One row per (network, address) across the whole table: an address is one account's
 * deposit identity, never two accounts', or a deposit to it could be claimed twice. An
 * account may link a fresh address later; the newest row is the one deposits and
 * withdrawals use, and the old rows stay as the record of where money came from.
 *
 * The address is stored RAW (`<workchain>:<hex>`): the friendly spellings carry bounceable
 * and testnet flags that are presentation, and two spellings of one wallet must meet in
 * the unique index, not pass each other.
 */
@Check('gram_wallets_network_known', `network in ('testnet', 'mainnet')`)
@Check('gram_wallets_address_shape', `address ~ '^-?[0-9]+:[0-9a-f]{64}$'`)
@Unique('gram_wallets_network_address_once', ['network', 'address'])
@Index('gram_wallets_user_id_idx', ['userId'])
@Entity('gram_wallets')
export class GramWallet
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'user_id', type: 'uuid' })
    userId!: string;

    @Column({ type: 'varchar', length: 8 })
    network!: 'testnet' | 'mainnet';

    @Column({ type: 'varchar', length: 80 })
    address!: string;

    /** The Ed25519 key the proof was verified against, hex. Diagnostic; rotation re-links. */
    @Column({ name: 'public_key', type: 'varchar', length: 64 })
    publicKey!: string;

    /** Which wallet contract proved it: v3r2, v4, v5r1, wallet-tg, and the like. */
    @Column({ name: 'wallet_version', type: 'varchar', length: 16 })
    walletVersion!: string;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @Column({ name: 'last_used_at', type: 'timestamptz', nullable: true })
    lastUsedAt!: Date | null;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
    user!: User;
}
