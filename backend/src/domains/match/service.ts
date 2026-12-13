import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@azerothjs/http';
import { Between, IsNull, type DataSource, type EntityManager } from 'typeorm';

import { EscrowSeat } from '../../entities/escrow-seat.entity.ts';
import { Escrow } from '../../entities/escrow.entity.ts';
import { MatchAction } from '../../entities/match-action.entity.ts';
import { MatchPlayer, type MatchResult } from '../../entities/match-player.entity.ts';
import { Match } from '../../entities/match.entity.ts';
import { Table } from '../../entities/table.entity.ts';
import { TableSeat } from '../../entities/table-seat.entity.ts';
import { TableStake } from '../../entities/table-stake.entity.ts';
import { User } from '../../entities/user.entity.ts';
import { maskOf } from '../stake/policy.ts';
import { refundGramIn, settleGramIn } from '../gram/betting.ts';
import type { BonusGates } from '../gram/policy.ts';
import { clockOf } from '../table/clocks.ts';
import { gameOff, gameOn, lockTable, stillLocking, tableRefusal } from '../table/service.ts';
import { hmacSha256, keccak, pickBelow } from '../../lib/crypto.ts';
import { cursorOf, keyOf, keysetAfter, olderThan, type Keyed } from '../../lib/keyset.ts';
import type { AchieveService } from '../achieve/service.ts';
import type { QuestProgressHook, RewardFinishEffects } from '../reward/progress.ts';
import { firstRow } from '../../lib/rows.ts';
import { createRecorder } from './record.ts';
import { envelopeOf } from './envelope.ts';
import { OPENING, drawsOf, seedOf } from './fair.ts';
import { backgammonEngine } from './engines/backgammon.ts';
import { chessEngine } from './engines/chess.ts';
import { hokmEngine } from './engines/hokm.ts';
import { ludoEngine } from './engines/ludo.ts';
import { pokerEngine } from './engines/poker.ts';
import { REFUSALS, isRefusal, type RefusalWord } from './refusals.ts';
import { variantOf } from './sides.ts';
import { nextMissForfeits, turnMs } from './turns.ts';
import type { MatchLog } from '../../schemas.ts';
import type { MatchHistory } from '../../schemas.ts';
import type { Draws, Engine, ForfeitReason, Moment, TableConfig } from './engine.ts';
import type { MatchPlay } from '../../schemas.ts';
import type { LooksReader, TableLook } from '../shop/service.ts';

/** One page of somebody's history. Big enough to be worth a request, small enough to render. */
const HISTORY_PAGE = 20;

interface HistoryRow extends Keyed
{
    id: string;
    game: string;
    finished_at: Date;
    result: MatchResult;
    rating_before: number | null;
    rating_after: number | null;
    players: string[] | null;
}

const UNIQUE_VIOLATION = '23505';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Applied = 'now' | 'already' | 'stale';

export type Expired =
    | { matchId: string; game: string; played: true; before: number; rewardEffects: RewardFinishEffects }
    | { matchId: string; game: string; played: false; reason: string };

export interface MatchSeatRow
{
    seat: number;
    who: string;

    /**
     * The account behind the chair. `who` is the handle, which is what the wire speaks - but a
     * notification is addressed to an id, and looking it up again from the handle would be a second
     * query for something this join already had in its hand.
     */
    user_id: string;

    colour: number;
    timeouts: number | null;
    result: MatchResult | null;
    exit: ForfeitReason | null;
    rating_before: number | null;
    rating_after: number | null;

    /** What the seat's player had chosen for this game as it started, by kind. */
    look: TableLook;
}

export interface MatchLoad
{
    match: Match;

    /**
     * The engine's own state, opaque here on purpose: the only thing this layer may assume about it
     * is the `rev` the schema's own CHECK reads, and everything else goes through the engine.
     */
    state: unknown;
    players: MatchSeatRow[];
    mine: number;
}

/**
 * One action, as a viewer may be told about it.
 *
 * `log` is already COMPOSED - the engine turned its own events into the wire shape for this
 * viewer's seat before the entry was built. It used to be the raw `GameEvent[]` off the row, which
 * left `services.ts` casting it into the wire type and therefore deciding what an event looks like
 * on a route every game shares. Handing the projector a finished value is what stops it having an
 * opinion, exactly as `asMatch` stopped having one about the board.
 */
export interface ActionLog
{
    rev: number;
    seat: number;
    at: Date;
    log: MatchLog;
}

const SAYS: Record<RefusalWord, string> = {
    'not-your-turn': 'It is not your turn.',
    'not-playing': 'You are not in this game.',
    'not-the-hakem': 'Only the Hakem names trump.',
    'already-rolled': 'You have already rolled.',
    'must-roll-first': 'Roll the dice first.',
    'illegal-move': 'That move is not allowed.',
    'game-over': 'This game has finished.',
    'trump-already-set': 'Trump has already been named.',
    'tricks-not-started': 'The cards are not being played yet.',
    'not-discarding': 'This is not the moment to put cards face down.',
    'discard-count': 'The Hakem puts three cards face down and the other player two.',
    'not-drawing': 'There is no card to keep or pass right now.',
    'must-follow-suit': 'You have to follow suit.',
    'no-such-card': 'That card is not in your hand.',
    'cannot-double': 'You cannot offer a double now.',
    'no-double': 'Nobody has offered a double.',
    'double-pending': 'Answer the double first.',
    'cannot-check': 'There is a bet to call, so you cannot check.',
    'nothing-to-call': 'There is nothing to call.',
    'cannot-raise': 'You cannot raise now.',
    'raise-too-small': 'That raise is below the minimum.',
    'raise-too-large': 'You do not have that many chips.',
    'promotion-needed': 'Choose the piece the pawn becomes.',
    'no-draw-offer': 'Nobody has offered a draw.',
    'draw-offered': 'You have offered a draw already; make a move before offering again.',
    'time-up': 'Your time ran out before that move arrived.',
    'time-left': 'There is still time on that clock.',
    'unplayable': 'This game cannot go on from where it stands.'
};

export function refuse(reason: string): never
{
    const word = isRefusal(reason) ? reason : 'illegal-move';

    throw REFUSALS[word] === 'forbidden'
        ? new ForbiddenError(SAYS[word], { code: word })
        : new ConflictError(SAYS[word], { code: word });
}

/**
 * The one thing this layer may read out of an engine's state, and the schema already insists on it.
 *
 * The opening insert used to write the literal `0` beside the state the engine had just built, which
 * is this layer deciding a number the engine owns - and `matches_rev_matches_state` caught it the
 * first time an engine opened at anything else, as a 500 on Start rather than as anything readable.
 *
 * `matches_rev_matches_state` is `CHECK ((state ->> 'rev')::int = rev)`, so a state without a
 * top-level `rev` is a row Postgres refuses - which makes this assertion one the database enforces
 * rather than one this file hopes about. It is stated in `engine.ts` as a contract for the same
 * reason.
 */
function revOf(state: unknown)
{
    return (state as { rev: number }).rev;
}

function stateOf(match: Match)
{
    return match.state;
}

export const ENGINES: readonly Engine[] = [ludoEngine, hokmEngine, backgammonEngine, pokerEngine, chessEngine];

export const FOLD_MAX = 8;

const NO_REWARD_EFFECTS: RewardFinishEffects = { changed: [], ready: [] };

export const VOIDED = { seat: -1, kind: 'forfeit', verb: 'void' } as const;

export const voidedOf = (state: unknown) => (state as { voided?: unknown }).voided === true;

const isVoided = (action: Pick<MatchAction, 'seat' | 'kind'>) => action.seat === VOIDED.seat && action.kind === VOIDED.kind;

export const sameTurn = (engine: Engine, before: unknown, after: unknown) =>
    engine.turnOf(before) === engine.turnOf(after) && engine.turnKey(before) === engine.turnKey(after);

/** Nobody chose anything: every seat plays in Classic. */
const CLASSIC: LooksReader = async (_runner, _game, userIds) => new Map(userIds.map((id) => [id, {}]));

export function createMatchService(db: DataSource, achieve: AchieveService, engines: readonly Engine[] = ENGINES, looksOf: LooksReader = CLASSIC, reward?: QuestProgressHook, gramGates: BonusGates = {})
{
    const recorder = createRecorder(achieve, reward);

    const byGame = new Map(engines.map((engine) => [engine.id, engine]));

    const engineFor = (game: string) => byGame.get(game) ?? null;

    /**
     * The one source of randomness in this domain, handed to engines rather than taken by them.
     *
     * `pickBelow` is `randomInt` from `node:crypto` - never `randomBytes(1) % sides`, which quietly
     * favours the low faces - and it is the same generator that used to be called `rollDie` here and
     * `pickBelow` beside it. An engine imports nothing and cannot reach either, which is what makes
     * "there is no randomness inside an engine to subvert" structural rather than a review comment.
     */
    const draws: Draws = { die: (sides: number) => pickBelow(sides) + 1 };

    const seeded = (seats: readonly { secret: string; signature: string }[]) =>
        seats.length === 0 ? null : seedOf(keccak, seats.map((seat) => seat.secret), seats.map((seat) => seat.signature));

    const seedOfMatch = async (runner: EntityManager | DataSource, matchId: string) => seeded(await runner.getRepository(EscrowSeat)
        .createQueryBuilder('s')
        .innerJoin(Escrow, 'e', 'e.id = s.escrow_id')
        .select('s.secret', 'secret')
        .addSelect('s.signature', 'signature')
        .where('e.match_id = :matchId', { matchId })
        .orderBy('s.seat', 'ASC')
        .getRawMany<{ secret: string; signature: string }>());

    const drawsAt = (seed: Uint8Array | null, rev: number) => seed === null ? draws : drawsOf(hmacSha256, seed, rev);

    const deal = async (tx: EntityManager, table: Table, chairs: TableSeat[], dice: Draws) =>
    {
        /**
         * Whether anything here knows how to play it, rather than whether it is called ludo.
         *
         * `games.status` says `coming-soon` for a game with no engine and `table.create` refuses
         * to open a table for one, so this is the second lock on the same door - and it is the
         * one that holds if a status is ever wrong, because it asks the thing that would have to
         * do the work.
         */
        const engine = engineFor(table.game);

        if (engine === null)
        {
            throw new ValidationError({ game: 'No engine yet.' }, 'That game cannot be played here yet.');
        }

        const variant = variantOf(table.teams);

        if (!engine.formats.some((format) => format.seats === table.seats && format.variant === variant))
        {
            throw new ValidationError({ format: 'Not a format this game plays.' }, 'That game cannot be played here yet.');
        }

        if (chairs.some((chair) => chair.userId === null))
        {
            throw tableRefusal('chairs-empty', 'Every chair has to be taken first.');
        }

        if (chairs.some((chair) => !chair.ready))
        {
            throw tableRefusal('not-ready', 'Everybody has to be ready first.');
        }

        const seats = chairs.map((chair) => chair.seat);
        const { state, events } = engine.create(seats, dice, {
            target: table.target,
            cube: table.cube,
            blinds: table.blinds as TableConfig['blinds'],
            variant,
            clock: clockOf(table.clock)
        });

        const inserted = firstRow<{ id: string }>(await tx.query(
            `insert into matches (table_id, game, variant, seats, state, rev, deadline_at)
             select $1, $2, $8, $3::smallint, $4::jsonb, $7::int, now() + ($5 || ' milliseconds')::interval
              where not exists (select 1 from matches where table_id = $1 and finished_at is null)
                and (select count(*) from table_seats s where s.table_id = $1 and s.user_id is not null) = $6::bigint
                and not exists (select 1 from table_seats s where s.table_id = $1 and s.ready = false)
             returning id`,
            [table.id, table.game, table.seats, JSON.stringify(state), limitOf(engine, state, table.mode), table.seats, revOf(state), variant]
        ));

        if (inserted === null)
        {
            return null;
        }

        const looks = await looksOf(tx, table.game, chairs.map((chair) => chair.userId as string));

        await tx.getRepository(MatchPlayer).insert(chairs.map((chair) => ({
            matchId: inserted.id,
            seat: chair.seat,
            userId: chair.userId as string,
            look: looks.get(chair.userId as string) ?? {}
        })));

        await tx.getRepository(MatchAction).insert({
            matchId: inserted.id,
            rev: revOf(state),
            seat: -1,
            userId: null,
            kind: 'open',
            payload: {},
            events: events as Record<string, unknown>[],
            state: state as Record<string, unknown>,
            idempotencyKey: null
        });

        return inserted.id;
    };

    const seatsOf = async (runner: EntityManager | DataSource, matchId: string) =>
        await runner.getRepository(MatchPlayer)
            .createQueryBuilder('p')
            .innerJoin('users', 'u', 'u.id = p.user_id')
            .select('p.seat', 'seat')
            .addSelect('u.handle::text', 'who')
            .addSelect('p.user_id', 'user_id')
            .addSelect('p.timeouts', 'timeouts')
            .addSelect('p.result', 'result')
            .addSelect(
                `(select a.payload ->> 'verb' from match_actions a
                   where a.match_id = p.match_id and a.kind = 'forfeit' and a.seat = p.seat
                   order by a.rev desc limit 1)`,
                'exit'
            )
            .addSelect('p.rating_before', 'rating_before')
            .addSelect('p.rating_after', 'rating_after')
            .addSelect('p.look', 'look')
            .where('p.match_id = :matchId', { matchId })
            .orderBy('p.seat', 'ASC')
            .getRawMany<MatchSeatRow>();

    /**
     * The match row, its seats and its events as one moment of the game.
     *
     * Read one after another they were three: a finish committed between the row and its seats
     * handed a live board with a winner and ratings beside it, and a move committed between the row
     * and its events handed events past the board. In a snapshot every read sees what the first saw.
     */
    const atOnce = async <T>(look: (tx: EntityManager) => Promise<T>) => await db.transaction('REPEATABLE READ', look);

    const gameAt = async (tx: EntityManager, matchId: string) =>
    {
        const found = await tx.getRepository(Match).findOne({ where: { id: matchId } });

        return found === null ? null : { match: found, state: stateOf(found), players: await seatsOf(tx, matchId), mine: -1 };
    };

    const read = async (me: string, matchId: string): Promise<MatchLoad | null> =>
    {
        if (!UUID.test(matchId))
        {
            return null;
        }

        const match = await db.getRepository(Match).findOne({ where: { id: matchId } });

        if (match === null)
        {
            return null;
        }

        const seat = await db.getRepository(MatchPlayer).findOne({
            select: { seat: true },
            where: { matchId, userId: me }
        });

        if (seat === null)
        {
            return null;
        }

        return { match, state: stateOf(match), players: await seatsOf(db, matchId), mine: seat.seat };
    };

    const told = async (load: MatchLoad, rev: number): Promise<ActionLog[]> =>
    {
        const engine = engineFor(load.match.game);
        const from = Number.isFinite(rev) ? Math.min(Math.max(Math.trunc(rev), 0), load.match.rev) : load.match.rev;

        if (engine === null || from >= load.match.rev)
        {
            return [];
        }

        const rows = await db.getRepository(MatchAction).find({
            select: { rev: true, seat: true, createdAt: true, events: true },
            where: { matchId: load.match.id, rev: Between(from + 1, load.match.rev) },
            order: { rev: 'ASC' }
        });
        const reader = load.mine < 0 ? null : load.mine;

        return rows.map((row) => ({
            rev: row.rev,
            seat: row.seat,
            at: row.createdAt,
            log: engine.log((row.events ?? []) as unknown[], reader)
        }));
    };

    const dealtIn = async (me: string, matchId: string) =>
    {
        const mine = await read(me, matchId);

        if (mine === null)
        {
            throw new NotFoundError('No table there.');
        }

        return mine;
    };

    const deadlineFrom = (ms: number): () => string =>
        () => `now() + make_interval(secs => ${ ms / 1000 })`;

    const limitOf = (engine: Engine, state: unknown, mode: string) => engine.bank?.(state) ?? turnMs(mode);

    /**
     * What the side to move has left at this instant, by `clock_timestamp()` and not by `now()`,
     * which is when the transaction began: a play can have waited for the row's lock.
     */
    const momentOf = async (tx: EntityManager, matchId: string): Promise<Moment> =>
    {
        const row = await tx.getRepository(Match)
            .createQueryBuilder('m')
            .select('(extract(epoch from (m.deadline_at - clock_timestamp())) * 1000)::float8', 'left')
            .where('m.id = :matchId', { matchId })
            .getRawOne<{ left: number | null }>();

        return { left: row?.left ?? 0 };
    };

    const postpone = async (tx: EntityManager, matchId: string, mode: string) =>
    {
        await tx.getRepository(Match).update({ id: matchId, finishedAt: IsNull() }, { deadlineAt: deadlineFrom(turnMs(mode)) });
    };

    const modeOf = async (tx: EntityManager, tableId: string): Promise<string> =>
        (await tx.getRepository(Table).findOne({ select: { mode: true }, where: { id: tableId } }))?.mode ?? 'live';

    const commit = async (
        tx: EntityManager,
        match: Match,
        engine: Engine,
        next: unknown,
        events: unknown[],
        action: { seat: number; userId: string | null; kind: MatchAction['kind']; payload: Record<string, unknown>; key: string | null },
        mode: string
    ) =>
    {
        const ending = engine.finish(next);
        const rearm = ending === null && !sameTurn(engine, match.state, next);
        let rewardEffects = NO_REWARD_EFFECTS;

        const written = await tx.getRepository(Match).update(
            { id: match.id, rev: match.rev },
            {
                state: next as Record<string, unknown>,
                rev: revOf(next),
                ...(rearm ? { deadlineAt: deadlineFrom(limitOf(engine, next, mode) + (engine.pause?.(events) ?? 0)) } : {})
            }
        );

        if (written.affected === 0)
        {
            throw new ConflictError('That game moved on while you were deciding.');
        }

        await tx.getRepository(MatchAction).insert({
            matchId: match.id,
            rev: revOf(next),
            seat: action.seat,
            userId: action.userId,
            kind: action.kind,
            payload: action.payload,
            events: events as Record<string, unknown>[],
            state: next as Record<string, unknown>,
            idempotencyKey: action.key
        });

        const players = tx.getRepository(MatchPlayer);

        if (action.userId !== null)
        {
            await players.update({ matchId: match.id, seat: action.seat }, { timeouts: 0 });
        }

        if (action.kind === 'forfeit')
        {
            await players.update({ matchId: match.id, seat: action.seat, result: IsNull() }, { result: 'abandoned' });
        }

        if (ending !== null)
        {
            rewardEffects = await recorder.finish(tx, match, engine, next, ending);
            await tx.getRepository(TableSeat).update({ tableId: match.tableId, ready: true }, { ready: false });
            await tx.getRepository(Escrow).update(
                { matchId: match.id, state: 'open' },
                ending.winners.length > 0
                    ? { state: 'settling', winners: maskOf(ending.winners), updatedAt: () => 'now()' }
                    : { state: 'refunding', updatedAt: () => 'now()' }
            );

            // A Gram bet settles here, in the finish's own transaction: payout,
            // refund and rake pairs beside the result, exactly once. A match
            // with no Gram bet answers null and moves nothing.
            await settleGramIn(tx, match.id, ending.winners, gramGates);
        }

        return rewardEffects;
    };

    return {
        view: async (me: string, matchId: string) => await read(me, matchId),

        /**
         * A person's own finished games, newest first, by keyset over `(finished_at, id)`.
         *
         * Keyset rather than OFFSET: a game finishing while somebody is paging back would repeat or
         * skip a row every time.
         */
        async history(me: string, cursor: string | null): Promise<MatchHistory>
        {
            const after = keysetAfter(cursor);
            const query = db.getRepository(MatchPlayer).createQueryBuilder('p')
                .innerJoin(Match, 'm', 'm.id = p.match_id')
                .select('m.id', 'id')
                .addSelect('m.game', 'game')
                .addSelect('m.finished_at', 'finished_at')
                .addSelect(keyOf('m.finished_at'), 'at_key')
                .addSelect('p.result', 'result')
                .addSelect('p.rating_before', 'rating_before')
                .addSelect('p.rating_after', 'rating_after')
                .addSelect('(select array_agg(u.handle::text order by o.seat) from match_players o join users u on u.id = o.user_id where o.match_id = m.id)', 'players')
                .where('p.user_id = :me', { me })
                .andWhere('m.finished_at is not null')
                .andWhere('p.result is not null');

            if (after !== null)
            {
                query.andWhere(olderThan('m.finished_at', 'm.id'), after);
            }

            const rows = await query
                .orderBy('m.finished_at', 'DESC')
                .addOrderBy('m.id', 'DESC')
                .limit(HISTORY_PAGE + 1)
                .getRawMany<HistoryRow>();
            const page = rows.slice(0, HISTORY_PAGE);

            return {
                matches: page.map((row) => ({
                    id: row.id,
                    game: row.game,
                    finishedAt: new Date(row.finished_at).toISOString(),
                    result: row.result,
                    players: row.players ?? [],
                    ...(row.rating_before === null ? {} : { ratingBefore: row.rating_before }),
                    ...(row.rating_after === null ? {} : { ratingAfter: row.rating_after })
                })),
                ...cursorOf(rows, HISTORY_PAGE)
            };
        },

        feed: async (matchId: string, rev: number): Promise<{ load: MatchLoad; events: (seat: number | null) => ActionLog[] } | null> => await atOnce(async (tx) =>
        {
            const load = await gameAt(tx, matchId);
            const engine = load === null ? null : engineFor(load.match.game);

            if (load === null || engine === null)
            {
                return null;
            }

            const rows = await tx.getRepository(MatchAction).find({
                select: { rev: true, seat: true, createdAt: true, events: true },
                where: { matchId, rev: Between(rev + 1, load.match.rev) },
                order: { rev: 'ASC' }
            });

            return {
                load,
                events: (seat) => rows.map((row) => ({
                    rev: row.rev,
                    seat: row.seat,
                    at: row.createdAt,
                    log: engine.log((row.events ?? []) as unknown[], seat)
                }))
            };
        }),

        since: async (me: string, matchId: string, rev: number): Promise<{ load: MatchLoad; events: ActionLog[] } | null> =>
        {
            const dealt = await read(me, matchId);

            if (dealt === null)
            {
                return null;
            }

            if (engineFor(dealt.match.game) === null)
            {
                return null;
            }

            return { load: dealt, events: await told(dealt, rev) };
        },

        told,

        start: async (me: string, tableId: string) =>
        {
            if (!UUID.test(tableId))
            {
                throw new NotFoundError('No table there.');
            }

            if (!await db.getRepository(TableSeat).existsBy({ tableId, userId: me }))
            {
                throw new NotFoundError('No table there.');
            }

            const matchId = await db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);

                const table = await tx.getRepository(Table).findOne({ where: { id: tableId } });
                const chairs = await tx.getRepository(TableSeat).find({ where: { tableId }, order: { seat: 'ASC' } });

                if (table === null || !chairs.some((chair) => chair.userId === me))
                {
                    throw new NotFoundError('No table there.');
                }

                const live = await tx.getRepository(Match).findOne({
                    select: { id: true },
                    where: { tableId, finishedAt: IsNull() }
                });

                if (live !== null)
                {
                    return live.id;
                }

                if (table.status === 'closed' || table.tournamentId !== null)
                {
                    throw tableRefusal('table-closed', 'That table has closed.');
                }

                if (!await gameOn(tx, tableId))
                {
                    throw gameOff();
                }

                const stake = await tx.getRepository(TableStake).findOne({ where: { tableId } });

                if (stake !== null)
                {
                    if (chairs.some((chair) => chair.userId === null))
                    {
                        throw tableRefusal('chairs-empty', 'Every chair has to be taken first.');
                    }

                    if (chairs.some((chair) => !chair.ready))
                    {
                        throw tableRefusal('not-ready', 'Everybody has to be ready first.');
                    }

                    // A Gram table is dealt by the betting service, which debits
                    // every seat in the dealing transaction; the API layer
                    // attempts that lock before calling start, so reaching here
                    // means the lock did not happen and no game may be dealt
                    // for free. A NURA table waits for its vault lock as before.
                    throw stake.currency === 'gram'
                        ? tableRefusal('gram-locking', 'The Gram stakes could not be locked for that game. Ready up and try again.')
                        : stillLocking();
                }

                return await deal(tx, table, chairs, draws);
            }).catch((error: unknown) =>
            {
                if (typeof error === 'object' && error !== null && 'code' in error && error.code === UNIQUE_VIOLATION)
                {
                    return null;
                }

                throw error;
            });

            if (matchId === null)
            {
                const raced = await db.getRepository(Match).findOne({
                    select: { id: true },
                    where: { tableId, finishedAt: IsNull() }
                });

                if (raced === null)
                {
                    throw tableRefusal('not-ready', 'That table is not ready to start.');
                }

                return dealtIn(me, raced.id);
            }

            return dealtIn(me, matchId);
        },

        /** Deals a tournament's game in the transaction that opened its table. Nobody pressed anything. */
        dealTournament: async (tx: EntityManager, tableId: string) =>
        {
            await lockTable(tx, tableId);

            const table = await tx.getRepository(Table).findOneOrFail({ where: { id: tableId } });
            const chairs = await tx.getRepository(TableSeat).find({ where: { tableId }, order: { seat: 'ASC' } });

            return await deal(tx, table, chairs, draws);
        },

        /**
         * Deals in the caller's transaction, for the Gram betting lock: the
         * debits and the deal commit together or not at all. Same dealing as a
         * tournament's, minus the tournament.
         */
        dealIn: async (tx: EntityManager, tableId: string) =>
        {
            await lockTable(tx, tableId);

            const table = await tx.getRepository(Table).findOneOrFail({ where: { id: tableId } });
            const chairs = await tx.getRepository(TableSeat).find({ where: { tableId }, order: { seat: 'ASC' } });

            return await deal(tx, table, chairs, draws);
        },

        begin: async (escrowId: string) =>
        {
            const held = await db.getRepository(Escrow).findOne({ select: { id: true, tableId: true }, where: { id: escrowId } });

            if (held === null)
            {
                return null;
            }

            return await db.transaction(async (tx) =>
            {
                await lockTable(tx, held.tableId);

                const escrow = await tx.getRepository(Escrow).findOne({ select: { id: true }, where: { id: escrowId, state: 'locking' } });

                if (escrow === null)
                {
                    return null;
                }

                const table = await tx.getRepository(Table).findOne({ where: { id: held.tableId } });
                const chairs = await tx.getRepository(TableSeat).find({ where: { tableId: held.tableId }, order: { seat: 'ASC' } });
                const staked = await tx.getRepository(EscrowSeat).find({ select: { seat: true, userId: true, secret: true, signature: true }, where: { escrowId }, order: { seat: 'ASC' } });
                const same = table !== null
                    && table.status !== 'closed'
                    && chairs.length === staked.length
                    && chairs.every((chair, index) => chair.seat === staked[index].seat && chair.userId === staked[index].userId && chair.ready)
                    && !await tx.getRepository(User).createQueryBuilder('u')
                        .where('u.id in (:...ids)', { ids: staked.map((one) => one.userId) })
                        .andWhere('(u.is_minor or u.is_suspended)')
                        .getExists();
                const matchId = same ? await deal(tx, table, chairs, drawsAt(seeded(staked), OPENING)) : null;

                await tx.getRepository(Escrow).update(
                    { id: escrowId },
                    matchId === null ? { state: 'refunding', updatedAt: () => 'now()' } : { state: 'open', matchId, updatedAt: () => 'now()' }
                );

                return matchId;
            });
        },

        act: async (
            me: string,
            matchId: string,
            want: { play: MatchPlay | null; rev?: number; key: string }
        ): Promise<{ load: MatchLoad; applied: Applied; before: number; rewardEffects: RewardFinishEffects }> =>
        {
            if (!UUID.test(matchId))
            {
                throw new NotFoundError('No game there.');
            }

            let before = -1;
            let rewardEffects = NO_REWARD_EFFECTS;

            const applied = await db.transaction(async (tx): Promise<Applied> =>
            {
                const match = await tx.getRepository(Match).findOne({
                    where: { id: matchId },
                    lock: { mode: 'pessimistic_write' }
                });

                if (match === null)
                {
                    throw new NotFoundError('No game there.');
                }

                before = match.rev;

                const seat = await tx.getRepository(MatchPlayer).findOne({
                    select: { seat: true },
                    where: { matchId, userId: me }
                });

                if (seat === null)
                {
                    throw new NotFoundError('No game there.');
                }

                const engine = engineFor(match.game);

                if (engine === null)
                {
                    throw new ValidationError({ game: 'No engine yet.' }, 'That game cannot be played here yet.');
                }

                const done = await tx.getRepository(MatchAction).findOne({
                    select: { rev: true },
                    where: { matchId, userId: me, idempotencyKey: want.key }
                });

                if (done !== null)
                {
                    return 'already';
                }

                if (match.finishedAt !== null)
                {
                    refuse('game-over');
                }

                if (want.rev !== undefined && want.rev !== match.rev)
                {
                    return 'stale';
                }

                /**
                 * `null` is resigning, which is the platform's verb rather than a game's: every
                 * engine has it and none of them spells it its own way, so it never crosses the
                 * wire as a play. A game that scores a resignation itself concedes it as one of
                 * its own plays; every other game takes it as a forfeit.
                 */
                const conceded = want.play === null ? engine.concede?.(seat.seat) ?? null : null;
                const action = want.play === null
                    ? conceded ?? engine.forfeit(seat.seat, 'resign')
                    : engine.parse(want.play, seat.seat);

                if (action === null)
                {
                    throw new ValidationError({ play: 'Not a play this game knows.' }, 'That is not a move in this game.');
                }

                const moment = engine.bank === undefined ? undefined : await momentOf(tx, match.id);
                const outcome = engine.apply(stateOf(match), action, drawsAt(await seedOfMatch(tx, match.id), match.rev + 1), moment);

                if (!outcome.ok)
                {
                    refuse(outcome.reason);
                }

                /**
                 * The payload is WHAT WAS ASKED FOR, verbatim, and nothing about what happened.
                 *
                 * It used to be `{ die }` - the number the service had just drawn - which put the
                 * one value a player must not choose into the column a player's request writes.
                 * What the die came up is in `events`, where the engine put it, and the ledger reads
                 * the same either way.
                 */
                rewardEffects = await commit(tx, match, engine, outcome.state, outcome.events, {
                    seat: seat.seat,
                    userId: me,
                    kind: want.play === null && conceded === null ? 'forfeit' : 'play',
                    payload: want.play === null ? { verb: 'resign' } : { ...want.play },
                    key: want.key
                }, await modeOf(tx, match.tableId));

                return 'now';
            }).catch((error: unknown) =>
            {
                if (typeof error === 'object' && error !== null && 'code' in error && error.code === UNIQUE_VIOLATION)
                {
                    return 'already' as Applied;
                }

                throw error;
            });

            return { load: (await read(me, matchId)) as MatchLoad, applied, before, rewardEffects };
        },

        proof: async (me: string, matchId: string) =>
        {
            if (!UUID.test(matchId))
            {
                return null;
            }

            const match = await db.getRepository(Match).findOne({ where: { id: matchId } });

            if (match === null || match.finishedAt === null || !await db.getRepository(MatchPlayer).existsBy({ matchId, userId: me }))
            {
                return null;
            }

            const table = await db.getRepository(Table).findOne({ select: { target: true, cube: true, blinds: true }, where: { id: match.tableId } });

            if (table === null)
            {
                return null;
            }

            const actions = await db.getRepository(MatchAction).find({
                select: { rev: true, seat: true, kind: true, payload: true, events: true },
                where: { matchId },
                order: { rev: 'ASC' }
            });

            return { match, table, players: await seatsOf(db, matchId), actions: actions.filter((action) => !isVoided(action)) };
        },

        playingAt: async (tx: EntityManager, me: string) =>
        {
            const seats = await tx.getRepository(MatchPlayer)
                .createQueryBuilder('p')
                .innerJoin(Match, 'm', 'm.id = p.match_id and m.finished_at is null')
                .innerJoin(Table, 't', `t.id = m.table_id and t.mode = 'live'`)
                .select('p.match_id', 'matchId')
                .addSelect('p.seat', 'seat')
                .where('p.user_id = :me', { me })
                .getRawMany<{ matchId: string; seat: number }>();

            for (const { matchId, seat } of seats)
            {
                const match = await tx.getRepository(Match).findOneByOrFail({ id: matchId });
                const engine = engineFor(match.game);

                if (engine !== null && engine.apply(stateOf(match), engine.forfeit(seat, 'left'), draws).ok)
                {
                    return match.tableId;
                }
            }

            return null;
        },

        walkOut: async (tx: EntityManager, me: string, tableId: string, mayForfeit: boolean) =>
        {
            const match = await tx.getRepository(Match).findOne({
                where: { tableId, finishedAt: IsNull() },
                lock: { mode: 'pessimistic_write' }
            });

            if (match === null)
            {
                return null;
            }

            const seat = await tx.getRepository(MatchPlayer).findOne({
                select: { seat: true, result: true },
                where: { matchId: match.id, userId: me }
            });
            const engine = engineFor(match.game);

            if (seat === null || seat.result !== null || engine === null)
            {
                return null;
            }

            const outcome = engine.apply(stateOf(match), engine.forfeit(seat.seat, 'left'), drawsAt(await seedOfMatch(tx, match.id), match.rev + 1));

            if (!outcome.ok)
            {
                return null;
            }

            if (!mayForfeit)
            {
                throw tableRefusal('playing', 'A game has started at that table, and leaving it now is a forfeit.');
            }

            const rewardEffects = await commit(tx, match, engine, outcome.state, outcome.events, {
                seat: seat.seat,
                userId: me,
                kind: 'forfeit',
                payload: { verb: 'left' },
                key: null
            }, await modeOf(tx, match.tableId));

            return { matchId: match.id, before: match.rev, rewardEffects };
        },

        /**
         * The board as ONE viewer may see it, from whichever engine is playing this game.
         *
         * It was `legal(state, seat)` answering ludo piece indices, because that is the only
         * viewer-dependent thing a ludo board has. Every other game has more: a hand, a stack, two
         * cards. So the question the projector asks is the wider one, and the engine answers it.
         */
        /**
         * Whose turn it is, as a SEAT, for the two callers outside this file that need to know.
         *
         * `asMatch` used to read `state.players[state.turn].seat` and the turn notification the
         * same - both reaching into an engine's state to turn its internal index into a chair. The
         * engine is the only thing that knows which is which, and `turnOf` already said so.
         */
        turnOf: (game: string, state: unknown): number | null =>
            engineFor(game)?.turnOf(state) ?? null,

        turnsAt: async (me: string, ids: readonly string[]): Promise<Map<string, boolean>> =>
        {
            if (ids.length === 0)
            {
                return new Map();
            }

            const live = await db.getRepository(Match)
                .createQueryBuilder('m')
                .innerJoin(MatchPlayer, 'p', 'p.match_id = m.id and p.user_id = :me', { me })
                .select('m.id', 'id')
                .addSelect('m.game', 'game')
                .addSelect('m.state', 'state')
                .addSelect('p.seat', 'seat')
                .where('m.id in (:...ids) and m.finished_at is null', { ids: [...ids] })
                .getRawMany<{ id: string; game: string; state: unknown; seat: number }>();

            return new Map(live.map((row) => [row.id, engineFor(row.game)?.turnOf(row.state) === row.seat]));
        },

        board: (game: string, state: unknown, seat: number | null) =>
        {
            const engine = engineFor(game);

            if (engine === null)
            {
                throw new ValidationError({ game: 'No engine yet.' }, 'That game cannot be played here yet.');
            }

            return engine.view(state, seat);
        },

        envelope: (load: MatchLoad) =>
            envelopeOf(
                engineFor(load.match.game),
                load.state,
                load.players,
                load.match.finishedAt !== null,
                { seats: load.match.seats, variant: load.match.variant }
            ),

        /**
         * The board with nobody looking at it.
         *
         * `view` resolves the CALLER's chair and refuses anybody who has none, which is right for a
         * request and useless to the turn sweep - that has no caller at all. `mine` is -1 here for
         * the same reason: there is no seat to name, and a number nothing reads is better than a
         * seat belonging to whoever happened to trigger the tick.
         */
        peek: async (matchId: string): Promise<MatchLoad | null> =>
            UUID.test(matchId) ? await atOnce(async (tx) => await gameAt(tx, matchId)) : null,

        voidIn: async (tx: EntityManager, matchId: string) =>
        {
            const held = await tx.getRepository(Match).findOne({ where: { id: matchId }, lock: { mode: 'pessimistic_write' } });

            if (held === null)
            {
                return null;
            }

            if (held.finishedAt !== null)
            {
                return 'over' as const;
            }

            const rev = held.rev + 1;
            const state = { ...(stateOf(held) as Record<string, unknown>), rev, voided: true };

            await tx.getRepository(Match).update(
                { id: matchId },
                { state, rev, finishedAt: () => 'now()', deadlineAt: null, outcome: 'abandoned', winnerSeat: null }
            );
            await tx.getRepository(MatchAction).insert({
                matchId,
                rev,
                seat: VOIDED.seat,
                userId: null,
                kind: VOIDED.kind,
                payload: { verb: VOIDED.verb },
                events: [],
                state,
                idempotencyKey: null
            });
            await tx.getRepository(MatchPlayer).update({ matchId }, { result: 'void', xp: 0 });
            await tx.getRepository(TableSeat).update({ tableId: held.tableId, ready: true }, { ready: false });
            await tx.getRepository(Escrow).update({ matchId, state: 'open' }, { state: 'refunding', updatedAt: () => 'now()' });
            await refundGramIn(tx, matchId, gramGates);

            return { tableId: held.tableId, game: held.game, before: held.rev };
        },

        expireNext: async (): Promise<Expired | null> =>
        {
            let picked: Match | null = null;

            try
            {
                return await db.transaction(async (tx): Promise<Expired | null> =>
                {
                    let rewardEffects = NO_REWARD_EFFECTS;
                    const match = await tx.getRepository(Match)
                        .createQueryBuilder('m')
                        .where('m.finished_at is null and m.deadline_at < now()')
                        .orderBy('m.deadline_at', 'ASC')
                        .limit(1)
                        .setLock('pessimistic_write')
                        .setOnLocked('skip_locked')
                        .getOne();

                    if (match === null)
                    {
                        return null;
                    }

                    picked = match;

                    const mode = await modeOf(tx, match.tableId);

                    const stuck = async (reason: string): Promise<Expired> =>
                    {
                        await postpone(tx, match.id, mode);

                        return { matchId: match.id, game: match.game, played: false, reason };
                    };

                    const engine = engineFor(match.game);

                    if (engine === null)
                    {
                        return await stuck('no-engine');
                    }

                    const state = stateOf(match);
                    const seat = engine.turnOf(state);

                    if (seat === null)
                    {
                        return await stuck('no-turn');
                    }

                    const chair = await tx.getRepository(MatchPlayer).findOne({
                        select: { timeouts: true },
                        where: { matchId: match.id, seat }
                    });

                    const forfeiting = nextMissForfeits(chair?.timeouts ?? 0);

                    const seed = await seedOfMatch(tx, match.id);

                    const dice = drawsAt(seed, match.rev + 1);

                    const action = forfeiting
                        ? engine.forfeit(seat, 'timeout')
                        : engine.autoplay(state, seat, dice);

                    if (action === null)
                    {
                        return await stuck('no-autoplay');
                    }

                    const outcome = engine.apply(state, action, dice);

                    if (!outcome.ok)
                    {
                        return await stuck(`refused:${ outcome.reason }`);
                    }

                    await tx.getRepository(MatchPlayer).increment({ matchId: match.id, seat }, 'timeouts', 1);

                    const step = async (at: Match, next: unknown, events: unknown[]) =>
                    {
                        rewardEffects = await commit(tx, at, engine, next, events, {
                            seat,
                            userId: null,
                            kind: forfeiting ? 'forfeit' : 'play',
                            payload: { verb: forfeiting ? 'timeout' : 'auto' },
                            key: null
                        }, mode);

                        return { ...at, rev: revOf(next), state: next };
                    };

                    const turnGoesOn = (at: Match) => engine.finish(at.state) === null && sameTurn(engine, state, at.state);

                    let current = await step(match, outcome.state, outcome.events);

                    for (let steps = 1; !forfeiting && steps < FOLD_MAX && turnGoesOn(current); steps += 1)
                    {
                        const rolled = drawsAt(seed, current.rev + 1);
                        const auto = engine.autoplay(current.state, seat, rolled);
                        const folded = auto === null ? null : engine.apply(current.state, auto, rolled);

                        if (folded === null || !folded.ok)
                        {
                            break;
                        }

                        current = await step(current, folded.state, folded.events);
                    }

                    if (turnGoesOn(current))
                    {
                        await postpone(tx, match.id, mode);
                    }

                    return { matchId: match.id, game: match.game, played: true, before: match.rev, rewardEffects };
                });
            }
            catch (error: unknown)
            {
                const failed = picked as Match | null;

                if (failed === null)
                {
                    throw error;
                }

                await db.transaction(async (tx) => await postpone(tx, failed.id, await modeOf(tx, failed.tableId)));

                return {
                    matchId: failed.id,
                    game: failed.game,
                    played: false,
                    reason: `threw:${ error instanceof Error ? error.message : String(error) }`
                };
            }
        }
    };
}
