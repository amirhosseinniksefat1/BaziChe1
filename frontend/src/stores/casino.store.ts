import { createSignal, createStore, type Getter } from 'azerothjs';

import {
    casinoApi,
    type CasinoFairness,
    type CasinoHistoryRound,
    type CasinoState
} from '../lib/casino.ts';

export interface CasinoApi
{
    state: Getter<CasinoState | null>;
    loading: Getter<boolean>;
    failed: Getter<boolean>;
    /** The last settled round's fairness record, for the verify panel. */
    lastFairness: Getter<CasinoFairness | null>;
    history: Getter<CasinoHistoryRound[] | null>;
    historyFailed: Getter<boolean>;
    refresh(): Promise<void>;
    loadHistory(): Promise<void>;
    /** Lay a fresher balance over the state a round already answered with. */
    adopt(balanceNano: string, bonusNano: string, fairness?: CasinoFairness): void;
    adoptSeed(clientSeed: string, serverSeedHash: string, nonce: number): void;
}

/**
 * The casino's shared word: limits, balance and bonus, the fairness seeds,
 * and recent rounds. Only the lazy casino pages import this store, so it
 * never rides the initial bundle. Balances are adopted from each round's
 * answer rather than re-fetched, so the header moves with the result.
 */
export const useCasino = createStore((): CasinoApi =>
{
    const [state, setState] = createSignal<CasinoState | null>(null);
    const [loading, setLoading] = createSignal(false);
    const [failed, setFailed] = createSignal(false);
    const [lastFairness, setLastFairness] = createSignal<CasinoFairness | null>(null);
    const [history, setHistory] = createSignal<CasinoHistoryRound[] | null>(null);
    const [historyFailed, setHistoryFailed] = createSignal(false);

    return {
        state,
        loading,
        failed,
        lastFairness,
        history,
        historyFailed,

        async refresh()
        {
            setLoading(true);
            try
            {
                setState(await casinoApi.state());
                setFailed(false);
            }
            catch
            {
                setFailed(true);
            }
            finally
            {
                setLoading(false);
            }
        },

        async loadHistory()
        {
            try
            {
                const read = await casinoApi.history();
                setHistory(read.rounds);
                setHistoryFailed(false);
            }
            catch
            {
                setHistoryFailed(true);
            }
        },

        adopt(balanceNano, bonusNano, fairness)
        {
            const held = state();
            if (held !== null)
            {
                setState({ ...held, balanceNano, bonusNano });
            }
            if (fairness !== undefined && fairness.serverSeed !== null)
            {
                setLastFairness(fairness);
            }
        },

        adoptSeed(clientSeed, serverSeedHash, nonce)
        {
            const held = state();
            if (held !== null)
            {
                setState({ ...held, clientSeed, serverSeedHash, nonce });
            }
        }
    };
});
