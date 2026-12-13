import { Check, Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { User } from './user.entity.ts';

/**
 * A player's next provably-fair seed pair for the house-banked casino.
 *
 * `server_seed` is 32 random bytes, hex, kept server-side; only its
 * SHA-256 hash is shown (in the casino state) before a round is played.
 * Opening a round CONSUMES this seed - it is copied onto the round row
 * and replaced here with a fresh one in the same transaction - so the
 * seed a settled round reveals can never predict a later round, and an
 * instant game settling beside an open blackjack hand reveals nothing
 * about that hand's shoe. Because every round rotates, `nonce` is the
 * count of rounds dealt from the current seed, which is 0 for the seed
 * waiting here; it is carried on the round and in the derivation anyway,
 * so the fairness text a player verifies against is the standard
 * `clientSeed:nonce:game` shape. `client_seed` is the player's own text,
 * changeable between rounds; changing it never changes the server seed
 * whose hash was already shown.
 */
@Check('casino_seeds_network_known', `network in ('testnet', 'mainnet')`)
@Check('casino_seeds_seed_shape', `server_seed ~ '^[0-9a-f]{64}$'`)
@Check('casino_seeds_nonce_range', `nonce >= 0`)
@Entity('casino_seeds')
export class CasinoSeed
{
    @PrimaryColumn({ name: 'user_id', type: 'uuid' })
    userId!: string;

    @PrimaryColumn({ type: 'varchar', length: 8 })
    network!: 'testnet' | 'mainnet';

    /** The next round's server seed, hex. Never sent; only its hash is. */
    @Column({ name: 'server_seed', type: 'varchar', length: 64 })
    serverSeed!: string;

    @Column({ name: 'client_seed', type: 'varchar', length: 64 })
    clientSeed!: string;

    @Column({ type: 'integer', default: 0 })
    nonce!: number;

    @Column({ name: 'updated_at', type: 'timestamptz', default: () => 'now()' })
    updatedAt!: Date;

    @ManyToOne(() => User, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'user_id', referencedColumnName: 'id' })
    user!: User;
}
