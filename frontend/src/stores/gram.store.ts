import { createResource, createSignal, createStore, untrack, type Getter } from 'azerothjs';

import { client, type GramState } from '../api.ts';
import { coversGram } from '../lib/gram.ts';
import { useAccount } from './account.store.ts';
import { useRealtime } from './realtime.store.ts';

export interface GramApi
{
    state: Getter<GramState | null>;
    /** Gram tables may be opened here: a house wallet backs the balances. */
    betting: Getter<boolean>;
    /** The stake tiers on offer, nanoGram each, in offer order. */
    tiers: Getter<string[]>;
    /** The house's cut of a settled pot, basis points. */
    rakeBps: Getter<number>;
    /** Posted in-game balance, nanoGram. The withdrawable money. */
    balanceNano: Getter<string>;
    /** Virtual bonus balance, nanoGram: playable, never withdrawable itself. */
    bonusNano: Getter<string>;
    /** What a stake can be paid from: balance plus bonus, nanoGram. */
    playableNano: Getter<string>;
    linked: Getter<boolean>;
    loading: Getter<boolean>;
    failed: Getter<boolean>;
    error: Getter<unknown>;
    /** Whether the posted balance covers this nanoGram stake. */
    covers(stakeNano: string): boolean;
    /** The balance and rake `stakedOf` needs for a Gram table, or neither before the first read. */
    potTerms(): { balanceNano?: string; rakeBps?: number };
    refresh(): Promise<void>;
    /** Re-read on the realtime nudge while held; answers the release. */
    listen(): () => void;
    /** Take a fresher state the caller already holds (a link, a deposit check). */
    adopt(next: GramState): void;
    reset(): void;
}

/**
 * Gram, as the server holds it: the linked TON wallet, the in-game balance, and
 * whether Gram tables may be opened at all.
 *
 * Modelled on the vault store - one resource keyed by the signed-in account, a
 * `listen()` that re-reads on the `me` nudge - because the surfaces that read it
 * are the same shape: the create form and quick finder offer the tiers, the
 * lobby checks the balance against the stake, and the Wallet page shows the
 * whole of it. Before this each of those would have fetched its own copy and
 * disagreed with the others about what the player holds.
 *
 * Unlike the vault there is no guest carve-out: a Telegram session is a guest
 * session, and Gram is exactly how it stops being wallet-less, so the state is
 * read for every signed-in account. The TON Connect kit is NOT here - it stays
 * behind the Gram panel's lazy chunk; this store is only the ledger's word.
 */
export const useGram = createStore((): GramApi =>
{
    const account = useAccount();

    let holds = 0;

    let age = 0;

    let unring: (() => void) | null = null;

    const quiet = () =>
    {
        unring?.();
        unring = null;
        holds = 0;
        age += 1;
    };

    const state = createResource(
        () => account.user()?.id ?? null,
        () => client.gram.state(),
        { name: 'gram.state' }
    );

    // A state a caller already holds (the answer to a link or a deposit check) laid over the
    // resource until the next read, so adopting it never flashes the older balance first.
    const [adopted, setAdopted] = createSignal<GramState | null>(null);

    const held = () => adopted() ?? state.data() ?? null;

    return {
        state: held,
        betting: () => held()?.bettingAvailable === true,
        tiers: () => held()?.stakeTiersNano ?? [],
        rakeBps: () => held()?.rakeBps ?? 0,
        balanceNano: () => held()?.balanceNano ?? '0',
        bonusNano: () => held()?.bonusNano ?? '0',
        playableNano: () => (BigInt(held()?.balanceNano ?? '0') + BigInt(held()?.bonusNano ?? '0')).toString(),
        linked: () => held()?.wallet !== undefined,
        loading: () => state.loading(),
        failed: () => state.error() !== null,
        error: state.error,
        covers: (stakeNano) => coversGram((BigInt(held()?.balanceNano ?? '0') + BigInt(held()?.bonusNano ?? '0')).toString(), stakeNano),
        potTerms: () => held() === null ? {} : { balanceNano: (BigInt(held()!.balanceNano) + BigInt(held()!.bonusNano)).toString(), rakeBps: held()!.rakeBps },

        async refresh()
        {
            setAdopted(null);
            await state.refetch();
        },

        listen()
        {
            holds += 1;

            if (unring === null && untrack(() => state.data()) !== undefined && !untrack(() => state.loading()))
            {
                void state.refetch();
            }

            unring ??= useRealtime().onNudge((scope, id) =>
            {
                if (scope === 'me' && (id === undefined || id === 'gram' || id === 'vault') && untrack(() => account.user()) !== null)
                {
                    setAdopted(null);
                    void state.refetch();
                }
            });

            const from = age;
            let mine = true;

            return () =>
            {
                if (!mine || from !== age)
                {
                    return;
                }

                mine = false;
                holds -= 1;

                if (holds === 0)
                {
                    quiet();
                }
            };
        },

        adopt(next)
        {
            setAdopted(next);
        },

        reset()
        {
            quiet();
            setAdopted(null);
        }
    };
});
