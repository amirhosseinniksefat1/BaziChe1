import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { DEFAULT_GRAM_STAKE_NANO, TABLE_RULES, defaultTable } from '../src/data/tables.ts';
import { fitted } from '../src/lib/quick-asks.ts';
import { en } from '../src/locales/en.ts';
import { fa } from '../src/locales/fa.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const sourceOf = (path: string) => readFileSync(join(HERE, '..', 'src', path), 'utf8');

describe('paid-only tables in the client', () =>
{
    it('opens every game at the 0.1 GRAM default stake', () =>
    {
        expect(DEFAULT_GRAM_STAKE_NANO).toBe('100000000');

        for (const game of ['hokm', 'poker', 'backgammon', 'ludo', 'chess'] as const)
        {
            expect(defaultTable(game), game).toMatchObject({ stake: '100000000', stakeCurrency: 'gram', mode: 'live' });
        }
    });

    it('offers no Free chip in quick play or the create form, and starts both at the default tier', () =>
    {
        for (const path of ['components/games/quick-finder.component.azeroth', 'components/games/create-game-form.component.azeroth'])
        {
            const source = sourceOf(path);

            expect(source, path).not.toContain('create.stake.free');
            expect(source, path).toContain('DEFAULT_GRAM_STAKE_NANO');
            // No pace picker: a paid table is live, so turn-based is not offered.
            expect(source, path).not.toContain('games.mode.turns');
        }
    });

    it('reads a remembered turn-based quick ask as live', () =>
    {
        expect(fitted({ mode: 'turns' }, TABLE_RULES.ludo).mode).toBe('live');
        expect(fitted({}, TABLE_RULES.chess).mode).toBe('live');
    });

    it('has no Free stake word left, and says why a free table is refused in English and Persian', () =>
    {
        expect(Object.hasOwn(en, 'create.stake.free')).toBe(false);
        expect(Object.hasOwn(fa, 'create.stake.free')).toBe(false);
        expect(en['tables.refused.gram-required']).toBeTruthy();
        expect(fa['tables.refused.gram-required']).toBeTruthy();
        expect(fa['tables.refused.gram-required']).not.toBe(en['tables.refused.gram-required']);
    });
});
