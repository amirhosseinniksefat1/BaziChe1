import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { TABLE_REFUSALS } from '../src/domains/table/refusals.ts';
import { createTableService } from '../src/domains/table/service.ts';
import type { SocialService } from '../src/domains/social/service.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const sourceOf = (path: string) => readFileSync(join(HERE, '..', 'src', path), 'utf8');

/**
 * Tables are paid only (owner decision 2026-12-17). The guard sits at the top
 * of `quick` and `create`, before any database read, so a service built over
 * no database at all still refuses a free table - which is what makes these
 * tests possible without one, and what makes the rule unbypassable by API.
 */
const tables = () => createTableService({} as never, {} as SocialService);

const codeOf = async (run: Promise<unknown>) =>
{
    try
    {
        await run;
        return null;
    }
    catch (error)
    {
        return (error as { code?: string }).code ?? null;
    }
};

describe('paid-only tables', () =>
{
    it('refuses a free quick search, and a zero-stake one', async () =>
    {
        const present = () => new Set<string>();

        expect(await codeOf(tables().quick('me', { game: 'ludo', voice: 'off' }, present))).toBe('gram-required');
        expect(await codeOf(tables().quick('me', { game: 'ludo', voice: 'off', stake: '0', stakeCurrency: 'gram' }, present))).toBe('gram-required');
        expect(await codeOf(tables().quick('me', { game: 'ludo', voice: 'off', mode: 'turns' }, present))).toBe('gram-required');
    });

    it('refuses creating a free table, friends and invite tables included', async () =>
    {
        const base = {
            game: 'chess', seats: 2, mode: 'live' as const, target: 0, cube: false,
            blinds: 'low', chat: true, voice: 'off' as const, teams: false, invitees: []
        };

        expect(await codeOf(tables().create('me', { ...base, privacy: 'public' }))).toBe('gram-required');
        expect(await codeOf(tables().create('me', { ...base, privacy: 'friends', invitees: ['friend'] }))).toBe('gram-required');
        expect(await codeOf(tables().create('me', { ...base, privacy: 'invite', stake: '0', stakeCurrency: 'gram' }))).toBe('gram-required');
        expect(await codeOf(tables().create('me', { ...base, privacy: 'room', roomId: 'room-1' }))).toBe('gram-required');
    });

    it('answers gram-required as a request that was wrong', () =>
    {
        expect(TABLE_REFUSALS['gram-required']).toBe(422);
    });

    it('takes no new chairs, invites, readies or starts at a legacy free table, but leaves tournaments dealt', () =>
    {
        const table = sourceOf('domains/table/service.ts');
        const services = sourceOf('services.ts');

        // Joining and inviting check the stake; the tournament door is separate.
        expect(table).toContain("if (table.stake === null)\n            {\n                throw tableRefusal('gram-required'");
        expect(table).toContain("if (table.stake === null && table.tournament === null)");
        expect(table).toContain('async seatForTournament');

        // Readying up and starting check it too, tournament tables excepted, and
        // a game already running (match_id set) is never refused by the start guard.
        expect(services).toContain('if (ready && seen.tournament === null)');
        expect(services).toContain('seen.stake === null && seen.tournament === null && seen.match_id === null');
    });
});
