import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from './user.entity.ts';

/**
 * A single-use `ton_proof` payload, issued to one signed-in account.
 *
 * The payload is the nonce the wallet signs; without a server-issued one, a captured proof
 * could be replayed to link the same wallet again (or to another account) for as long as
 * its timestamp stayed fresh. Only the payload's HASH is stored, so reading this table
 * does not hand anybody a payload worth signing. Consumed exactly once by a conditional
 * UPDATE, the way `siwe_nonces` are.
 */
@Index('gram_proof_challenges_expires_at_idx', ['expiresAt'])
@Entity('gram_proof_challenges')
export class GramProofChallenge
{
    /** sha256 of the payload, hex. The payload itself is never stored. */
    @PrimaryColumn({ name: 'payload_hash', type: 'varchar', length: 64 })
    payloadHash!: string;

    /** The account this challenge was issued to; a proof for it links nobody else. */
    @Column({ name: 'user_id', type: 'uuid' })
    userId!: string;

    @Column({ name: 'issued_at', type: 'timestamptz', default: () => 'now()' })
    issuedAt!: Date;

    @Column({ name: 'expires_at', type: 'timestamptz' })
    expiresAt!: Date;

    @Column({ name: 'consumed_at', type: 'timestamptz', nullable: true })
    consumedAt!: Date | null;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
    user!: User;
}
