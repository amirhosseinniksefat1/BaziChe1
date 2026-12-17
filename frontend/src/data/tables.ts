import type { GameId } from './games.ts';
import { SEATS } from './seats.ts';
import { CLOCK_DEFAULT, type ClockId } from '../../../backend/src/domains/table/clocks.ts';
import { teamsOf, type Partners } from '../../../backend/src/domains/table/teams.ts';
import type { VoiceScope } from '../../../backend/src/domains/table/voices.ts';

export type TableMode = 'live' | 'turns';

/**
 * Who may sit down, and every level does something.
 *
 * `invite` is what `private` was called while it did nothing: the server had no privacy check on a
 * read by id, so a table offered as "Only people you invite can sit down" was joinable by anybody
 * with the code. `friends` was equally empty - the open list filtered on `public` strictly, so a
 * friends table was invisible to friends too.
 *
 * `room` is not offered in the create form and cannot be chosen there. A table gets it by being
 * opened FROM a conversation, which is a different door.
 */
export type TablePrivacy = 'invite' | 'room' | 'friends' | 'public';

export type Stakes = 'none' | 'play-money';

export type Blinds = 'low' | 'mid' | 'high';

/**
 * The stake every table opens at unless the player picks another tier: 0.1 GRAM,
 * nanoGram. Tables are paid only - there is no free option - and the welcome
 * bonus is spent first, so a new player plays this stake with virtual Gram.
 */
export const DEFAULT_GRAM_STAKE_NANO = '100000000';

export interface TableConfig
{
    game: GameId;
    seats: number;
    mode: TableMode;
    privacy: TablePrivacy;
    target: number;
    cube: boolean;
    blinds: Blinds;
    chat: boolean;
    voice: VoiceScope;
    teams: boolean;

    /**
     * The conversation to open this table in, making its members the guest list.
     *
     * Absent for a table opened from the games pages. Present for one opened from a chat thread or
     * a group, and it decides the privacy - the server ignores `privacy` when this is here, because
     * the two are one fact and a caller able to send them apart is a caller able to announce a
     * public table in a private group.
     */
    roomId?: string;

    stake?: string;

    /**
     * Which money `stake` is in. `gram` makes it nanoGram of in-game balance at a configured
     * tier, taken from the balance when the game starts - no wallet signature, and a guest
     * (Telegram) account may play. Absent is NURA wei, as it always was.
     */
    stakeCurrency?: 'nura' | 'gram';

    clock?: ClockId;
}

export interface TableRules
{
    seats: readonly number[];
    modes: readonly TableMode[];
    targets: readonly number[];
    stakes: Stakes;
    partners: Partners;
    hasCube: boolean;
    hasBlinds: boolean;
    clocks: readonly ClockId[];
}

export const TABLE_RULES: Record<GameId, TableRules> = {
    hokm: { seats: SEATS.hokm, modes: ['live', 'turns'], targets: [7, 13], stakes: 'none', partners: 'required', hasCube: false, hasBlinds: false, clocks: [] },
    poker: { seats: SEATS.poker, modes: ['live'], targets: [], stakes: 'play-money', partners: 'none', hasCube: false, hasBlinds: true, clocks: [] },
    backgammon: { seats: SEATS.backgammon, modes: ['live', 'turns'], targets: [1, 3, 5], stakes: 'none', partners: 'none', hasCube: true, hasBlinds: false, clocks: [] },
    ludo: { seats: SEATS.ludo, modes: ['live', 'turns'], targets: [], stakes: 'none', partners: 'optional', hasCube: false, hasBlinds: false, clocks: [] },
    chess: { seats: SEATS.chess, modes: ['live', 'turns'], targets: [], stakes: 'none', partners: 'none', hasCube: false, hasBlinds: false, clocks: ['3+2', '5+0', '10+0', '15+10', '30+0'] }
};

export function defaultTable(game: GameId): TableConfig
{
    const rules = TABLE_RULES[game];
    const seats = rules.seats[rules.seats.length - 1];

    return {
        game,
        seats,
        mode: 'live',
        privacy: 'invite',
        target: rules.targets[0] ?? 0,
        cube: rules.hasCube,
        blinds: 'low',
        chat: true,
        voice: 'off',
        teams: teamsOf(rules.partners, seats, false),
        stake: DEFAULT_GRAM_STAKE_NANO,
        stakeCurrency: 'gram',
        ...(rules.clocks.length === 0 ? {} : { clock: rules.clocks.includes(CLOCK_DEFAULT) ? CLOCK_DEFAULT : rules.clocks[0] })
    };
}

export function formatsOf(rules: Pick<TableRules, 'seats' | 'partners'>)
{
    return rules.seats.flatMap((seats) =>
    {
        const plain = teamsOf(rules.partners, seats, false);
        const paired = teamsOf(rules.partners, seats, true);

        return plain === paired ? [{ seats, teams: plain }] : [{ seats, teams: plain }, { seats, teams: paired }];
    });
}

export type TableFormat = ReturnType<typeof formatsOf>[number];

export const formatsWithin = (rules: Pick<TableRules, 'seats' | 'partners'>, heads: number) =>
    formatsOf(rules).filter((format) => format.seats <= heads);

export const TEAMS_HINT: Partial<Record<GameId, 'create.teamsHint.hokm' | 'create.teamsHint.ludo'>> = {
    hokm: 'create.teamsHint.hokm',
    ludo: 'create.teamsHint.ludo'
};

export function isValidTable(config: TableConfig, rules: TableRules)
{
    return formatsOf(rules).some((format) => format.seats === config.seats && format.teams === config.teams)
        && rules.modes.includes(config.mode)
        && (rules.targets.length === 0 || rules.targets.includes(config.target))
        && (config.clock === undefined || rules.clocks.includes(config.clock));
}
