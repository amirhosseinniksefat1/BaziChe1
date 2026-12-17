import { describe, expect, it, vi } from 'vitest';
import { render } from 'azerothjs';

/**
 * The casino pages, rendered through the router the way the app reaches
 * them. Regression: the hub's fragment root (two sibling <Show>s) broke
 * the router's range insertion and the page died on open in production
 * ("This page stopped working") while every unit test passed, because
 * nothing rendered the page. These render hub and each game with the
 * state loaded, and would have caught it. The crash-round test below is
 * the second production crash: settling a round and starting the next
 * cleared `result`, and the result banner re-read `result!` in the
 * flush that unmounted it, throwing to the error boundary.
 */

const state = {
    available: true,
    balanceNano: '390000000',
    bonusNano: '2000000000',
    minBetNano: '10000000',
    maxBetNano: '1000000000',
    maxPayoutNano: '20000000000',
    serverSeedHash: 'abc',
    clientSeed: 'seed',
    nonce: 0
};

vi.stubGlobal('fetch', async (input: unknown) =>
{
    const url = String((input as Request).url ?? input);
    const body = url.includes('/casino/history') ? { rounds: [] }
        : url.includes('/casino/state') ? state
        : {};
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
});

describe('casino pages render through the router', () =>
{
    it.each([
        ['/app/casino', 'Slots'],
        ['/app/casino/slots', 'Slots'],
        ['/app/casino/roulette', 'Roulette'],
        ['/app/casino/blackjack', 'Blackjack'],
        ['/app/casino/crash', 'Crash']
    ])('%s shows %s with the balance header', async (url, title) =>
    {
        const { default: Harness } = await import('./casino-harness.azeroth');
        const host = document.createElement('div');
        document.body.append(host);
        render(() => Harness({ url }), host);
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(host.textContent).toContain(title);
        expect(host.textContent).toContain('0.39');
        host.remove();
    }, 20_000);

    it('crash rounds settle and restart back to back without the page dying', async () =>
    {
        const fairness = {
            serverSeedHash: 'a'.repeat(64), serverSeed: 'b'.repeat(64), clientSeed: 'seed', nonce: 0
        };
        vi.stubGlobal('fetch', async (input: unknown) =>
        {
            const url = String((input as Request).url ?? input);
            let body: unknown = {};
            if (url.includes('/casino/history'))
            {
                body = { rounds: [] };
            }
            else if (url.includes('/casino/state'))
            {
                body = state;
            }
            else if (url.endsWith('/casino/crash'))
            {
                body = {
                    roundId: 'r1', status: 'running', startedAtMs: Date.now() - 800, elapsedMs: 800,
                    growthPerMs: 0.00012, serverSeedHash: fairness.serverSeedHash,
                    clientSeed: 'seed', nonce: 0,
                    balanceNano: state.balanceNano, bonusNano: '1500000000'
                };
            }
            else if (url.includes('/casino/crash/'))
            {
                body = {
                    roundId: 'r1', status: 'crashed', multiplierBps: 10_900, crashPointBps: 10_900,
                    payoutNano: '0', startedAtMs: Date.now() - 800, elapsedMs: 800, growthPerMs: 0.00012,
                    fairness, balanceNano: state.balanceNano, bonusNano: '1500000000'
                };
            }
            return new Response(JSON.stringify(body), {
                status: 200, headers: { 'content-type': 'application/json' }
            });
        });
        const { default: Harness } = await import('./casino-harness.azeroth');
        const host = document.createElement('div');
        document.body.append(host);
        render(() => Harness({ url: '/app/casino/crash' }), host);
        const until = async (text: string) =>
        {
            for (let at = 0; at < 60 && !host.textContent?.includes(text); at += 1)
            {
                await new Promise((resolve) => setTimeout(resolve, 100));
            }
            expect(host.textContent).toContain(text);
        };
        await until('Start');
        for (let round = 0; round < 4; round += 1)
        {
            const start = [...host.querySelectorAll('button')]
                .find((button) => button.textContent?.trim() === 'Start');
            expect(start).toBeTruthy();
            start!.click();
            await until('Crashed at 1.09');
            expect(host.textContent).not.toContain('stopped working');
        }
        // The revealed seed landed in the fairness panel, not a crash.
        expect(host.textContent).toContain('b'.repeat(64));
        host.remove();
    }, 30_000);


    it('crash climbs smoothly even when the device clock lags the server, cashout label included', async () =>
    {
        // Production bug (user video 2026-12-17): the phone clock ran
        // seconds behind the server, the display sat at 1.00x while the
        // round passed 1.50x, then jumped to the settled number. Here
        // startedAtMs is six seconds in this device's future; only the
        // server elapsedMs may drive the climb.
        const fairness = {
            serverSeedHash: 'a'.repeat(64), serverSeed: 'b'.repeat(64), clientSeed: 'seed', nonce: 0
        };
        let startedReal = 0;
        const elapsed = () => Math.max(0, Date.now() - startedReal);
        const bps = () => Math.floor(10_000 * Math.exp(0.00012 * elapsed()));
        vi.stubGlobal('fetch', async (input: unknown) =>
        {
            const url = String((input as Request).url ?? input);
            let body: unknown = {};
            if (url.includes('/casino/history'))
            {
                body = { rounds: [] };
            }
            else if (url.includes('/casino/state'))
            {
                body = state;
            }
            else if (url.endsWith('/casino/crash'))
            {
                startedReal = Date.now();
                body = {
                    roundId: 'r1', status: 'running',
                    startedAtMs: Date.now() + 6_000, elapsedMs: 0,
                    growthPerMs: 0.00012, serverSeedHash: fairness.serverSeedHash,
                    clientSeed: 'seed', nonce: 0,
                    balanceNano: state.balanceNano, bonusNano: '1500000000'
                };
            }
            else if (url.includes('/cashout'))
            {
                // Slow answer: the label must keep climbing meanwhile.
                await new Promise((resolve) => setTimeout(resolve, 1_500));
                body = {
                    roundId: 'r1', status: 'cashed', multiplierBps: bps(), crashPointBps: null,
                    payoutNano: '150000000', startedAtMs: Date.now() + 6_000,
                    elapsedMs: elapsed(), growthPerMs: 0.00012,
                    fairness, balanceNano: state.balanceNano, bonusNano: '1600000000'
                };
            }
            else if (url.includes('/casino/crash/'))
            {
                body = {
                    roundId: 'r1', status: 'running', multiplierBps: bps(), crashPointBps: null,
                    payoutNano: '0', startedAtMs: Date.now() + 6_000,
                    elapsedMs: elapsed(), growthPerMs: 0.00012,
                    fairness, balanceNano: state.balanceNano, bonusNano: '1500000000'
                };
            }
            return new Response(JSON.stringify(body), {
                status: 200, headers: { 'content-type': 'application/json' }
            });
        });
        const { default: Harness } = await import('./casino-harness.azeroth');
        const host = document.createElement('div');
        document.body.append(host);
        render(() => Harness({ url: '/app/casino/crash' }), host);
        const until = async (text: string) =>
        {
            for (let at = 0; at < 60 && !host.textContent?.includes(text); at += 1)
            {
                await new Promise((resolve) => setTimeout(resolve, 100));
            }
            expect(host.textContent).toContain(text);
        };
        const cashoutButton = () => [...host.querySelectorAll('button')]
            .find((button) => button.textContent?.includes('Cash out'));
        const shown = () =>
        {
            const match = /([0-9]+\.[0-9]+)×/.exec(cashoutButton()?.textContent ?? '');
            return match === null ? null : Number(match[1]);
        };
        await until('Start');
        [...host.querySelectorAll('button')]
            .find((button) => button.textContent?.trim() === 'Start')!.click();
        await until('Cash out');
        await new Promise((resolve) => setTimeout(resolve, 600));
        const early = shown();
        expect(early).not.toBeNull();
        expect(early!).toBeGreaterThan(1.0);
        cashoutButton()!.click();
        await new Promise((resolve) => setTimeout(resolve, 700));
        const during = shown();
        expect(during).not.toBeNull();
        expect(during!).toBeGreaterThan(early!);
        await until('Cashed out at');
        expect(host.textContent).not.toContain('stopped working');
        host.remove();
    }, 30_000);

    it('the Games list carries the four house games as cards', async () =>
    {
        const { default: Harness } = await import('./casino-harness.azeroth');
        const host = document.createElement('div');
        document.body.append(host);
        render(() => Harness({ url: '/app/games' }), host);
        await new Promise((resolve) => setTimeout(resolve, 300));
        for (const title of ['Slots', 'Roulette', 'Blackjack', 'Crash'])
        {
            expect(host.textContent).toContain(title);
        }
        const hrefs = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
        for (const game of ['slots', 'roulette', 'blackjack', 'crash'])
        {
            expect(hrefs).toContain(`/app/casino/${ game }`);
        }
        host.remove();
    }, 20_000);
});
