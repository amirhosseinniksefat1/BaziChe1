import { Check, Column, Entity, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { Table } from './table.entity.ts';

/**
 * What a table is played for, and in which money.
 *
 * `currency` is the discriminator every stake reader must branch on: `nura` is
 * wei in the vault, signed for by each seat (the original and the default, so
 * every row written before Gram existed reads as what it always was); `gram`
 * is nanoGram of in-game balance, debited by the server when the game starts.
 * The amount's unit follows the currency - wei for `nura`, nanoGram for
 * `gram` - and the two are never compared, matched in quick play, or settled
 * by each other's machinery.
 */
export type StakeCurrency = 'nura' | 'gram';

@Check('table_stakes_amount_positive', `amount > 0`)
@Check('table_stakes_currency_known', `currency in ('nura', 'gram')`)
@Entity('table_stakes')
export class TableStake
{
    @PrimaryColumn({ name: 'table_id', type: 'uuid' })
    tableId!: string;

    @Column({ type: 'numeric', precision: 40, scale: 0 })
    amount!: string;

    @Column({ type: 'varchar', length: 8, default: 'nura' })
    currency!: StakeCurrency;

    @ManyToOne(() => Table, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'table_id', referencedColumnName: 'id' })
    table!: Table;
}
