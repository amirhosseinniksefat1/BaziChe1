import { describe, expect, it } from 'vitest';

import { bandExempt, bandForWait, ratingGap, withinBand } from '../src/domains/table/skill.ts';

describe('gram skill band', () =>
{
    it('pairs within the base band and refuses a pro farming a beginner', () =>
    {
        // Unrated beginner reads 1200; a 1900 pro is 700 away, far outside 200.
        expect(withinBand(200, 1900, [1200], 0)).toBe(false);
        expect(withinBand(200, 1350, [1200], 0)).toBe(true);
        expect(withinBand(200, 1200, [1200, 1399], 0)).toBe(true);
        // Every seated player must be in band, not just the closest.
        expect(withinBand(200, 1200, [1250, 1500], 0)).toBe(false);
        expect(ratingGap(1200, [1100, 1450])).toBe(250);
    });

    it('widens 100 per 30 seconds waited, capped at four times the base', () =>
    {
        expect(bandForWait(200, 0)).toBe(200);
        expect(bandForWait(200, 29)).toBe(200);
        expect(bandForWait(200, 30)).toBe(300);
        expect(bandForWait(200, 90)).toBe(500);
        expect(bandForWait(200, 10_000)).toBe(800);
        // The 700-gap pairing only happens after a long wait, never at once.
        expect(withinBand(200, 1900, [1200], 120)).toBe(false);
        expect(withinBand(200, 1900, [1200], 180)).toBe(true);
    });

    it('band 0 turns matchmaking banding off', () =>
    {
        expect(withinBand(0, 3000, [100], 0)).toBe(true);
    });

    it('exempts chosen games: non-public tables and an invited chair', () =>
    {
        expect(bandExempt('public', false)).toBe(false);
        expect(bandExempt('public', true)).toBe(true);
        expect(bandExempt('friends', false)).toBe(true);
        expect(bandExempt('invite', false)).toBe(true);
        expect(bandExempt('room', false)).toBe(true);
    });
});
