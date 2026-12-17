import { describe, expect, it } from 'vitest';

import {
    BET_TIERS_NANO,
    CasinoRefusal,
    ROULETTE_WHEEL,
    betProblem,
    canSplit,
    casinoRefusalKey,
    columnOf,
    crashElapsedOf,
    crashMultiplierBps,
    CrashDisplayClock,
    dozenOf,
    mergeRouletteBets,
    multiplierText,
    rouletteBetWins,
    rouletteColor,
    rouletteReturnBps,
    totalBetNano
} from '../src/lib/casino.ts';
import { en } from '../src/locales/en.ts';
import { fa } from '../src/locales/fa.ts';

const STATE = {
    minBetNano: '10000000',
    maxBetNano: '5000000000',
    balanceNano: '1000000000',
    bonusNano: '500000000'
};

describe('casino bet limits', () =>
{
    it('offers the five quick tiers in nanoGram', () =>
    {
        expect(BET_TIERS_NANO).toEqual(['10000000', '50000000', '100000000', '500000000', '1000000000']);
    });

    it('accepts a bet inside the limits and the playable balance', () =>
    {
        expect(betProblem(100_000_000n, STATE)).toBeNull();
        // Balance plus bonus together cover this one.
        expect(betProblem(1_500_000_000n, STATE)).toBeNull();
    });

    it('names the refusal for a bet outside them', () =>
    {
        expect(betProblem(null, STATE)).toBe('casino-bet-too-small');
        expect(betProblem(1n, STATE)).toBe('casino-bet-too-small');
        expect(betProblem(6_000_000_000n, STATE)).toBe('casino-bet-too-large');
        expect(betProblem(2_000_000_000n, STATE)).toBe('casino-insufficient');
    });
});

describe('casino refusal words', () =>
{
    it('has a sentence for every refusal code, in English and Persian', () =>
    {
        for (const code of [
            'casino-unavailable', 'casino-bet-too-small', 'casino-bet-too-large',
            'casino-insufficient', 'casino-house-limit', 'casino-not-eligible'
        ])
        {
            const key = casinoRefusalKey(new CasinoRefusal(code));
            expect(key, code).not.toBe('casino.refused.generic');
            expect(en[key], `en ${ key }`).toBeTruthy();
            expect(fa[key], `fa ${ key }`).toBeTruthy();
            expect(fa[key], `fa ${ key } translated`).not.toBe(en[key]);
        }
    });

    it('falls back for anything unnamed', () =>
    {
        expect(casinoRefusalKey(new CasinoRefusal('casino-mystery'))).toBe('casino.refused.generic');
        expect(casinoRefusalKey(new Error('boom'))).toBe('casino.refused.generic');
        expect(casinoRefusalKey('casino-insufficient')).toBe('casino.refused.insufficient');
    });
});

describe('multiplier figures', () =>
{
    it('reads basis points as a multiplier', () =>
    {
        expect(multiplierText(10_000)).toBe('1.00×');
        expect(multiplierText(25_000)).toBe('2.50×');
        expect(multiplierText(360_000)).toBe('36.00×');
        expect(multiplierText(-1)).toBe('0.00×');
    });

    it('grows the crash multiplier as exp(growth * t), floored', () =>
    {
        expect(crashMultiplierBps(0.0001, 0)).toBe(10_000);
        expect(crashMultiplierBps(0.0001, -500)).toBe(10_000);
        expect(crashMultiplierBps(0, 10_000)).toBe(10_000);
        // e^0.6931... is 2, so 6931ms at 0.0001/ms lands just under 2.00x.
        expect(crashMultiplierBps(0.0001, 6931)).toBe(19_999);
        expect(crashMultiplierBps(0.0001, 6932)).toBe(20_001);
        expect(crashMultiplierBps(0.001, 1000)).toBe(Math.floor(10_000 * Math.E));
    });
});


describe('the crash display clock', () =>
{
    const GROWTH = 0.00012;

    it('climbs smoothly from the server elapsed time, whatever the device clock says', () =>
    {
        // The production bug: the phone clock ran seconds behind the
        // server, so Date.now() - startedAtMs stayed negative and the
        // display sat at 1.00x while the round passed 1.50x. The clock
        // here never sees a wall clock at all - only the server's
        // elapsedMs and a local monotonic reading.
        const clock = new CrashDisplayClock(GROWTH);
        clock.anchor(40, 1_000_000);
        const seen: number[] = [];
        for (let at = 0; at <= 4_000; at += 100)
        {
            seen.push(clock.bpsAt(1_000_000 + at));
        }
        // No freeze at 1.00x, no jump: every step rises a little.
        expect(seen[1]).toBeGreaterThan(10_000);
        for (let at = 1; at < seen.length; at += 1)
        {
            expect(seen[at]).toBeGreaterThan(seen[at - 1]);
            expect(seen[at] - seen[at - 1]).toBeLessThan(400);
        }
        // Four seconds in, it reads what the server would settle on.
        expect(seen[seen.length - 1]).toBe(crashMultiplierBps(GROWTH, 4_040));
    });

    it('keeps climbing through a two-second poll gap', () =>
    {
        const clock = new CrashDisplayClock(GROWTH);
        clock.anchor(0, 0);
        clock.resync(250, 250);
        // No poll answer for two seconds (slow network, throttled tab).
        const during = [500, 1_000, 1_500, 2_000, 2_250].map((at) => clock.bpsAt(at));
        for (let at = 1; at < during.length; at += 1)
        {
            expect(during[at]).toBeGreaterThan(during[at - 1]);
        }
        expect(during[during.length - 1]).toBe(crashMultiplierBps(GROWTH, 2_250));
    });

    it('eases a resync correction in instead of jumping, and never goes backwards', () =>
    {
        const clock = new CrashDisplayClock(GROWTH);
        clock.anchor(0, 0);
        const before = clock.bpsAt(1_000);
        // The server is 600ms ahead of the display (transit lag).
        clock.resync(1_600, 1_000);
        const steps = [1_000, 1_100, 1_200, 1_400, 2_000].map((at) => clock.bpsAt(at));
        expect(steps[0]).toBe(before);
        for (let at = 1; at < steps.length; at += 1)
        {
            expect(steps[at]).toBeGreaterThan(steps[at - 1]);
        }
        // Caught up with the server by the end of the ease.
        expect(steps[steps.length - 1]).toBe(crashMultiplierBps(GROWTH, 2_600));
    });

    it('a stale poll answer slows the climb but cannot freeze or reverse it', () =>
    {
        const clock = new CrashDisplayClock(GROWTH);
        clock.anchor(0, 0);
        // Answer generated two seconds ago finally lands.
        clock.resync(1_000, 3_000);
        const steps = [3_000, 3_100, 3_200, 3_400, 4_000].map((at) => clock.bpsAt(at));
        for (let at = 1; at < steps.length; at += 1)
        {
            expect(steps[at]).toBeGreaterThan(steps[at - 1]);
        }
    });

    it('caps the display at the auto cashout point', () =>
    {
        const clock = new CrashDisplayClock(GROWTH);
        clock.anchor(0, 0, 20_000);
        expect(clock.bpsAt(60_000)).toBe(20_000);
    });

    it('reads server elapsed, falling back to the multiplier an older server sends', () =>
    {
        expect(crashElapsedOf({ elapsedMs: 1_234, growthPerMs: GROWTH })).toBe(1_234);
        expect(crashElapsedOf({ multiplierBps: 20_000, growthPerMs: GROWTH }))
            .toBeCloseTo(Math.log(2) / GROWTH);
        expect(crashElapsedOf({ growthPerMs: GROWTH })).toBe(0);
    });
});

describe('the roulette wheel and board', () =>
{
    it('holds every pocket once, zero first', () =>
    {
        expect(ROULETTE_WHEEL).toHaveLength(37);
        expect(new Set(ROULETTE_WHEEL).size).toBe(37);
        expect(ROULETTE_WHEEL[0]).toBe(0);
    });

    it('colours pockets the way a single-zero wheel does', () =>
    {
        expect(rouletteColor(0)).toBe('green');
        for (const red of [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36])
        {
            expect(rouletteColor(red), String(red)).toBe('red');
        }
        for (const black of [2, 4, 6, 8, 10, 11, 13, 15, 17, 20, 22, 24, 26, 28, 29, 31, 33, 35])
        {
            expect(rouletteColor(black), String(black)).toBe('black');
        }
    });

    it('places pockets in their dozen and column', () =>
    {
        expect(dozenOf(0)).toBe(0);
        expect(dozenOf(12)).toBe(1);
        expect(dozenOf(13)).toBe(2);
        expect(dozenOf(36)).toBe(3);
        expect(columnOf(0)).toBe(0);
        expect(columnOf(1)).toBe(1);
        expect(columnOf(2)).toBe(2);
        expect(columnOf(3)).toBe(3);
        expect(columnOf(36)).toBe(3);
    });

    it('settles outside bets, with zero losing them all', () =>
    {
        expect(rouletteBetWins({ type: 'red' }, 1)).toBe(true);
        expect(rouletteBetWins({ type: 'black' }, 1)).toBe(false);
        expect(rouletteBetWins({ type: 'even' }, 0)).toBe(false);
        expect(rouletteBetWins({ type: 'low' }, 0)).toBe(false);
        expect(rouletteBetWins({ type: 'high' }, 19)).toBe(true);
        expect(rouletteBetWins({ type: 'dozen2' }, 24)).toBe(true);
        expect(rouletteBetWins({ type: 'column1' }, 34)).toBe(true);
        expect(rouletteBetWins({ type: 'straight', number: 0 }, 0)).toBe(true);
        expect(rouletteBetWins({ type: 'straight', number: 7 }, 0)).toBe(false);
    });

    it('pays the standard returns, stake included', () =>
    {
        expect(rouletteReturnBps('red')).toBe(20_000);
        expect(rouletteReturnBps('dozen1')).toBe(30_000);
        expect(rouletteReturnBps('column3')).toBe(30_000);
        expect(rouletteReturnBps('straight')).toBe(360_000);
    });

    it('merges chips on the same spot and totals them exactly', () =>
    {
        const merged = mergeRouletteBets([
            { type: 'red', amountNano: '100000000' },
            { type: 'straight', number: 7, amountNano: '50000000' },
            { type: 'red', amountNano: '100000000' },
            { type: 'straight', number: 8, amountNano: '10000000' }
        ]);
        expect(merged).toEqual([
            { type: 'red', amountNano: '200000000' },
            { type: 'straight', number: 7, amountNano: '50000000' },
            { type: 'straight', number: 8, amountNano: '10000000' }
        ]);
        expect(totalBetNano(merged)).toBe(260_000_000n);
    });
});

describe('blackjack hands', () =>
{
    const hand = (ranks: number[]) => ({
        cards: ranks.map((rank) => ({ rank, suit: 0 })),
        total: 0,
        soft: false,
        betNano: '100000000',
        status: 'playing'
    });

    it('splits only a pair', () =>
    {
        expect(canSplit(hand([8, 8]))).toBe(true);
        expect(canSplit(hand([10, 13]))).toBe(true);
        expect(canSplit(hand([8, 9]))).toBe(false);
        expect(canSplit(hand([8, 8, 8]))).toBe(false);
        expect(canSplit(undefined)).toBe(false);
    });
});
