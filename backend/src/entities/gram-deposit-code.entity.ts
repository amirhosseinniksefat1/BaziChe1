import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { User } from './user.entity.ts';

/**
 * A player's deposit memo: the comment a transfer to the house wallet carries so the
 * deposit scanner knows whose balance to credit.
 *
 * One stable random code per (account, network), shown only to that account. It is not
 * a password - anyone who learns it can deposit INTO that account, never out of it -
 * but it is unguessable (12 base32 characters from a CSPRNG), so a stranger cannot
 * attribute their transfer to a victim or probe which codes exist. A deposit with no
 * memo is still credited when it comes from the account's linked wallet; a memo that
 * matches nobody is ignored, never guessed at.
 */
@Check('gram_deposit_codes_network_known', `network in ('testnet', 'mainnet')`)
@Unique('gram_deposit_codes_user_network_once', ['userId', 'network'])
@Unique('gram_deposit_codes_code_once', ['network', 'code'])
@Index('gram_deposit_codes_user_id_idx', ['userId'])
@Entity('gram_deposit_codes')
export class GramDepositCode
{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @Column({ name: 'user_id', type: 'uuid' })
    userId!: string;

    @Column({ type: 'varchar', length: 8 })
    network!: 'testnet' | 'mainnet';

    /** The memo itself, e.g. `baziche-7K3QX9M2PD4R`. */
    @Column({ type: 'varchar', length: 32 })
    code!: string;

    @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
    createdAt!: Date;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
    user!: User;
}
