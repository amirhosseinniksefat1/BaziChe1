import { ConflictError, ForbiddenError, HttpError, NotFoundError, ValidationError } from '@azerothjs/http';
import { IsNull, Not, type DataSource, type EntityManager } from 'typeorm';

import { Conversation } from '../../entities/conversation.entity.ts';
import { Escrow } from '../../entities/escrow.entity.ts';
import { Game } from '../../entities/game.entity.ts';
import { GameRule } from '../../entities/game-rule.entity.ts';
import { Match } from '../../entities/match.entity.ts';
import { Table } from '../../entities/table.entity.ts';
import type { TableMode } from '../../entities/table.entity.ts';
import type { TablePrivacy, TableStatus } from '../../schemas.ts';
import { keyedQueue } from '../../lib/keyed-queue.ts';
import { firstRow } from '../../lib/rows.ts';
import { ConversationMember } from '../../entities/conversation-member.entity.ts';
import { QuickTable } from '../../entities/quick-table.entity.ts';
import { StakeConsent } from '../../entities/stake-consent.entity.ts';
import { TableStake, type StakeCurrency } from '../../entities/table-stake.entity.ts';
import { TableRemoval } from '../../entities/table-removal.entity.ts';
import { TableSeat } from '../../entities/table-seat.entity.ts';
import { User } from '../../entities/user.entity.ts';
import type { SocialService } from '../social/service.ts';
import { cubeLive } from '../match/backgammon/cube.ts';
import type { EscrowState } from '../stake/policy.ts';
import { chairFor, quickOf, type QuickAsk, type QuickFilter } from './quick.ts';
import { DEFAULT_RATING_BAND, UNRATED, bandExempt, ratingGap, withinBand } from './skill.ts';
import { TABLE_REFUSALS, type TableRefusal } from './refusals.ts';
import { clockFor, isClock } from './clocks.ts';
import { guestChairs, teamsOf, type Partners } from './teams.ts';
import { scopeFor, type VoiceScope } from './voices.ts';
import { readyBySql } from '../tournament/ready.ts';

/**
 * What the catalogue says a table of this game may be.
 *
 * Read here rather than taken on trust. `isValidTable` in the browser is a courtesy to the person
 * filling the form; the server is the authority on what a game IS, which is the whole point of the
 * split catalogue, and yet this route believed whatever it was handed. A caller could
 * open a three-seat hokm table, or a `turns` table for a game that only runs live, and the row was
 * perfectly valid to every later read: `status` is derived from seats taken against `t.seats`, so a
 * table with a seat count its game does not play is one nothing downstream can question.
 *
 * `cube` and `blinds` are NORMALIZED rather than refused. The form sends both on every table -
 * `blinds: 'low'` for hokm, `cube: false` for poker - because they are fields on one config object,
 * not claims about the game. Refusing them would reject the product's own create form; storing the
 * caller's value for a game that has no such concept would put a fact in the row that is not one.
 */
interface RulesRow
{
    seats: number[];
    modes: string[];
    targets: number[];
    partners: Partners;
    has_cube: boolean;
    has_blinds: boolean;
    clocks: string[];
}

export interface SeatRow
{
    seat: number;

    /** The occupant's handle, or null for an empty chair. */
    who: string | null;

    /** The handle this chair is held for, or null for one anybody may take. */
    invited: string | null;

    ready: boolean;
    host: boolean;

    /** Rating at this table's game, 1200 when unrated; null on an empty chair. */
    rating: number | null;
}

export interface MoneyRow
{
    state: EscrowState;
    feeBps: number;
    openTx: string | null;
    closeTx: string | null;
    winners: number | null;
    error: string | null;
    blame: string | null;
}

export interface GramMoneyRow
{
    state: 'open' | 'settled' | 'refunded';
    feeBps: number;
    amountNano: string;
    potNano: string;
    winners: number | null;
    matchId: string | null;
}

export interface TableRow
{
    id: string;
    code: string;
    game: string;
    seats: number;
    mode: TableMode;
    privacy: TablePrivacy;
    target: number;
    cube: boolean;
    blinds: string;
    clock: string | null;
    chat: boolean;
    voice: VoiceScope;
    teams: boolean;
    status: TableStatus;
    host: string | null;
    created_at: Date;

    /** The code of the tournament this table was dealt for, if any. */
    tournament: string | null;

    /** Until when a tournament table waits for its two players to say they are ready; null once dealt, and at any other table. */
    ready_by: Date | null;
    chairs: SeatRow[];
    taken: number;

    /**
     * The viewer's own seat number, or null when they are not sitting here.
     *
     * Carried on the row because every write needs it and `chairs` cannot answer it: the chairs
     * name people by HANDLE, which is the edge's identifier, while a caller is a uuid. Comparing
     * the two is the bug this column exists to make impossible.
     */
    mine: number | null;

    is_host: boolean;
    quick: boolean;
    conversation_id: string | null;

    /** The conversation this table was opened IN, or null for one opened from the games pages. */
    room_id: string | null;

    /** The game running here, or null when nobody has started one. */
    match_id: string | null;

    last_match_id: string | null;

    removed: boolean;

    closed_by_staff: boolean;

    kept_out: string[];

    stake: string | null;

    /** Which money `stake` is in; null exactly when `stake` is. */
    stake_currency: StakeCurrency | null;

    money: MoneyRow | null;

    /** The newest Gram bet at this table; null at a free or NURA table, and before the first game. */
    gram_money: GramMoneyRow | null;
}

/** The alphabet a table code is drawn from: no 0/O, no 1/I/l, so it survives being read aloud. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

const CODE_LENGTH = 6;

const CLAIM_ATTEMPTS = 6;

const QUICK_CANDIDATES = 32;

const UNIQUE_VIOLATION = '23505';

const DEADLOCK = '40P01';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CODE = /^[a-z2-9]{4,12}$/i;

function codeFrom(random: () => number)
{
    let out = '';
    for (let index = 0; index < CODE_LENGTH; index += 1)
    {
        out += ALPHABET[Math.floor(random() * ALPHABET.length)];
    }
    return out;
}

/**
 * Every table read, as one query builder parameterised by the viewer.
 *
 * The select list is correlated sub-queries rather than joins because each one answers a different
 * question about the same row, and folding them into joins would multiply the row out and need a
 * `group by` over every column to fold it back. A `QueryBuilder` says this perfectly well -
 * `addSelect` takes the sub-query while the FROM, the WHERE and the parameters stay TypeORM's - so
 * there is no reason for the raw `DataSource.query` this used to be.
 *
 * The `::text` casts are not decoration: handle is `citext`, and an aggregate over it hands node-pg
 * an OID it has no parser for - the members of a conversation arrived as the literal string
 * `{alex,sara.k}` once already.
 */
const tableQuery = (db: DataSource, me: string) => db.getRepository(Table)
    .createQueryBuilder('t')
    .select('t.id', 'id')
    .addSelect('t.code::text', 'code')
    .addSelect('t.game', 'game')
    .addSelect('t.seats', 'seats')
    .addSelect('t.mode', 'mode')
    .addSelect('t.privacy', 'privacy')
    .addSelect('t.target', 'target')
    .addSelect('t.cube', 'cube')
    .addSelect('t.blinds', 'blinds')
    .addSelect('t.clock', 'clock')
    .addSelect('t.chat', 'chat')
    .addSelect('t.voice', 'voice')
    .addSelect('t.teams', 'teams')
    .addSelect('t.room_id', 'room_id')
    .addSelect('t.created_at', 'created_at')
    .addSelect('(select k.code::text from tournaments k where k.id = t.tournament_id)', 'tournament')
    .addSelect(
        `(case when t.tournament_id is not null and t.status <> 'closed'
                 and not exists (select 1 from matches m where m.table_id = t.id)
            then ${ readyBySql('t.created_at') } end)`,
        'ready_by'
    )

    /**
     * Derived, never stored. A closed table is a decision somebody made and lives in the column;
     * everything else is a fact about the world right now, and a stored copy of one is a copy that
     * goes stale the first time it moves down a path that forgot to update it. Playing has two
     * such paths already - a win and a timeout cascade.
     */
    .addSelect(
        `case
            when t.status = 'closed' then 'closed'
            when exists (select 1 from matches m
                          where m.table_id = t.id and m.finished_at is null) then 'playing'
            when (select count(*) from table_seats s
                   where s.table_id = t.id and s.user_id is not null) >= t.seats then 'ready'
            else 'open'
         end`,
        'status'
    )
    .addSelect(
        `(select m.id from matches m where m.table_id = t.id and m.finished_at is null)`,
        'match_id'
    )
    .addSelect(
        `(select m.id from matches m
           where m.table_id = t.id
             and m.finished_at = (select max(x.finished_at) from matches x where x.table_id = t.id)
             and exists (select 1 from match_players p where p.match_id = m.id and p.user_id = :me)
           limit 1)`,
        'last_match_id'
    )
    .addSelect(`(select u.handle::text from users u where u.id = t.host_id)`, 'host')
    .addSelect(
        `(select s.seat from table_seats s where s.table_id = t.id and s.user_id = :me)`,
        'mine'
    )
    .addSelect('coalesce(t.host_id = :me, false)', 'is_host')
    .addSelect('(exists (select 1 from quick_tables q where q.table_id = t.id))', 'quick')
    .addSelect(
        `(select count(*)::int from table_seats s where s.table_id = t.id and s.user_id is not null)`,
        'taken'
    )
    .addSelect(
        `(select c.id from conversations c where c.table_id = t.id and c.kind = 'game')`,
        'conversation_id'
    )
    .addSelect(
        `(exists (select 1 from table_removals r where r.table_id = t.id and r.user_id = :me))`,
        'removed'
    )
    .addSelect(
        `(t.status = 'closed' and exists (select 1 from staff_actions a where a.kind = 'close' and a.details ->> 'id' = t.id::text))`,
        'closed_by_staff'
    )
    .addSelect(
        `(select coalesce(jsonb_agg(u.handle::text order by r.removed_at desc, u.handle::text), '[]'::jsonb)
            from table_removals r join users u on u.id = r.user_id
           where r.table_id = t.id
             and t.host_id = :me
             and exists (select 1 from table_seats s where s.table_id = t.id and s.user_id = :me)
             and u.is_suspended = false
             and not exists (select 1 from blocks b
                              where (b.user_id = :me and b.blocked_id = u.id)
                                 or (b.user_id = u.id and b.blocked_id = :me)))`,
        'kept_out'
    )
    .addSelect('(select k.amount::text from table_stakes k where k.table_id = t.id)', 'stake')
    .addSelect('(select k.currency from table_stakes k where k.table_id = t.id)', 'stake_currency')
    .addSelect(
        `(select jsonb_build_object(
                   'state',      b.state,
                   'feeBps',     b.fee_bps,
                   'amountNano', b.amount_nano::text,
                   'potNano',    (b.amount_nano * t.seats)::text,
                   'winners',    b.winners,
                   'matchId',    b.match_id)
            from gram_bets b where b.table_id = t.id
           order by b.created_at desc limit 1)`,
        'gram_money'
    )
    .addSelect(
        `(select jsonb_build_object(
                   'state',   e.state,
                   'feeBps',  e.fee_bps,
                   'openTx',  e.open_tx,
                   'closeTx', e.close_tx,
                   'winners', e.winners,
                   'error',   e.error,
                   'blame',   (select u.handle::text from escrow_seats es join users u on u.id = es.user_id
                                where es.escrow_id = e.id and es.seat = e.failed_seat))
            from escrows e where e.table_id = t.id
           order by e.created_at desc limit 1)`,
        'money'
    )
    .addSelect(
        `(select coalesce(
                   jsonb_agg(jsonb_build_object(
                       'seat',    s.seat,
                       'who',     (select u.handle::text from users u where u.id = s.user_id),
                       'invited', (select u.handle::text from users u where u.id = s.invited_id),
                       'ready',   s.ready,
                       'host',    coalesce(s.user_id = t.host_id, false),
                       'rating',  case when s.user_id is null then null
                                       else coalesce((select ps.rating from player_stats ps
                                                       where ps.user_id = s.user_id and ps.game = t.game), 1200) end
                   ) order by s.seat),
                   '[]'::jsonb)
            from table_seats s where s.table_id = t.id)`,
        'chairs'
    )
    .setParameter('me', me);

/**
 * Whether this viewer may see - and therefore sit at - this table.
 *
 * Parameterised by the SPELLING of the viewer rather than hard-coding `$1`, because the same
 * predicate is shared by four reads and a string-replace at one of them is one that breaks the
 * day somebody writes a `$10`.
 *
 * One predicate, shared by every read that takes a table id, for the reason `VISIBLE_TO` is shared
 * by the group domain's two reads: a rule applied to one read and forgotten on the next is a rule
 * that holds until somebody follows a link. It held for nothing at all here, because `byId` had no
 * privacy check whatsoever - an "Invite only" table was joinable by anybody who was handed the
 * code, which is the opposite of what the form promised the person who picked it.
 *
 * A table you are already sitting at is always visible. That is not generosity: a group can close,
 * a friendship can end and an invitation can be withdrawn while somebody is in the chair, and the
 * alternative is a player whose own game 404s underneath them mid-hand.
 *
 * A refusal is a 404 rather than a 403, the same as a private group, because a 403 confirms the
 * table is there and the whole point is that a stranger cannot tell a closed door from a typo.
 */
const visibleTo = (viewer: string) => `(
        t.privacy = 'public'
     or exists (select 1 from table_seats s where s.table_id = t.id and s.user_id = ${ viewer })
     or (t.privacy = 'friends' and exists (select 1 from friendships f
                                            where f.user_id = ${ viewer } and f.friend_id = t.host_id))
     or (t.privacy = 'invite' and exists (select 1 from table_seats s
                                           where s.table_id = t.id and s.invited_id = ${ viewer }))
     or (t.privacy = 'room' and exists (select 1 from conversation_members cm
                                         where cm.conversation_id = t.room_id and cm.user_id = ${ viewer }))
)`;

/** Who may watch the game at table `t`: the table is open, they may see it, and neither they nor its host blocked the other. */
const watchable = (viewer: string) => `t.status <> 'closed' and ${ visibleTo(viewer) }
     and not exists (select 1 from blocks b
                      where (b.user_id = ${ viewer } and b.blocked_id = t.host_id)
                         or (b.user_id = t.host_id and b.blocked_id = ${ viewer }))`;

/** A game of a link-only tournament is for whoever holds the link, so the list of live games leaves it out. */
const ON_SHOW = `t.status <> 'closed' and t.privacy = 'public'
    and not exists (select 1 from tournaments k where k.id = t.tournament_id and not k.listed)`;

export const SEATED_MAX = 50;

export const tableRefusal = (word: TableRefusal, message: string) =>
    new HttpError(TABLE_REFUSALS[word], message, { code: word });

export const noInvitee = () => tableRefusal('no-invitee', 'No one by that name can be invited.');

export const lockTable = async (tx: EntityManager, tableId: string) =>
{
    await tx.query('select pg_advisory_xact_lock(hashtext($1::uuid::text))', [tableId]);
};

export const stillLocking = () => tableRefusal('paid-locking', 'The stakes are being locked on NuraChain. Wait a moment.');

export const gameOff = () => tableRefusal('game-off', 'That game is paused, so no game can start here for now.');

export const gameOn = (tx: EntityManager, tableId: string) =>
    tx.getRepository(Table).createQueryBuilder('t')
        .innerJoin(Game, 'g', `g.id = t.game and g.status = 'available'`)
        .where('t.id = :tableId', { tableId })
        .getExists();

export const lockingAt = (tx: EntityManager, tableId: string) =>
    tx.getRepository(Escrow).existsBy({ tableId, state: 'locking' });

const NOT_LOCKING = `not exists (select 1 from escrows e where e.table_id = t.id and e.state = 'locking')`;

/**
 * An open table nobody has played at for an hour: opened over an hour ago, no game running, none
 * ended within the hour, and no stake on its way to or from NuraChain. Read under the table's lock
 * as well as by the sweep that finds it, so a game that starts in between keeps the table.
 */
const IDLE = `t.status = 'open'
    and t.created_at < now() - interval '1 hour'
    and not exists (select 1 from matches m where m.table_id = t.id
                      and (m.finished_at is null or m.finished_at > now() - interval '1 hour'))
    and not exists (select 1 from escrows e where e.table_id = t.id
                      and e.state in ('locking', 'open', 'settling', 'refunding'))
    and not exists (select 1 from gram_bets b where b.table_id = t.id and b.state = 'open')`;

const standUp = async (tx: EntityManager, tableId: string, userId: string) =>
{
    const freed = await tx.getRepository(TableSeat)
        .update({ tableId, userId }, { userId: null, joinedAt: null, ready: false });

    if ((freed.affected ?? 0) === 0)
    {
        return { left: false, closed: false };
    }

    await tx.getRepository(StakeConsent).delete({ tableId, userId });

    await tx.createQueryBuilder()
        .delete()
        .from(ConversationMember)
        .where('user_id = :userId', { userId })
        .andWhere(
            `conversation_id in (select c.id from conversations c
                                  where c.table_id = :tableId and c.kind = 'game')`,
            { tableId }
        )
        .execute();

    const remaining = await tx.getRepository(TableSeat).countBy({ tableId, userId: Not(IsNull()) });

    if (remaining === 0)
    {
        await tx.getRepository(Table).update(
            { id: tableId, status: Not('closed') },
            { status: 'closed', closedAt: () => 'now()' }
        );
        return { left: true, closed: true };
    }

    return { left: true, closed: false };
};

interface Opening
{
    game: string;
    seats: number;
    mode: TableMode;
    privacy: TablePrivacy;
    target: number;
    cube: boolean;
    blinds: string;
    clock: string | null;
    chat: boolean;
    voice: VoiceScope;
    teams: boolean;
    roomId: string | null;
}

const openRow = async (tx: EntityManager, host: string, opening: Opening, guests: readonly string[], ready: boolean) =>
{
    const inserted = await tx.getRepository(Table).insert({ ...opening, code: codeFrom(Math.random), hostId: host });
    const id = inserted.identifiers[0].id as string;

    /**
     * Raw, and one of the few that stays that way: it is an `INSERT ... SELECT`
     * over `generate_series` joined to `unnest`, which builds every chair and
     * deals the invitations out across them in one statement. A repository can
     * only insert rows a caller has already built, and building these in Node
     * would be the same statement with a round trip in the middle.
     */
    await tx.query(
        `insert into table_seats (table_id, seat, user_id, invited_id, joined_at, ready)
         select $1, gs.seat, case when gs.seat = 0 then $2::uuid else null end,
                guests.who, case when gs.seat = 0 then now() else null end, gs.seat = 0 and $6::boolean
         from generate_series(0, $3::int - 1) as gs(seat)
         left join (
             select g.seat as at, u.id as who
             from unnest($4::uuid[], $5::int[]) as g(id, seat)
             join users u on u.id = g.id
         ) guests on guests.at = gs.seat`,
        [id, host, opening.seats, guests, guestChairs(opening.seats, opening.teams).slice(0, guests.length), ready]
    );

    const conversation = await tx.getRepository(Conversation).insert({
        kind: 'game',
        tableId: id,
        game: opening.game
    });
    await tx.getRepository(ConversationMember).insert({
        conversationId: conversation.identifiers[0].id as string,
        userId: host
    });

    return id;
};

const OCCUPANTS = 'select s.user_id from table_seats s where s.table_id = t.id and s.user_id is not null';

const passedOver = (away: number, missed: number) => away + missed === 0 ? {} : { passed: { away, missed } };

const compatible = (tx: EntityManager, lead: string, game: string, filter: QuickFilter, stake: string | null, currency: StakeCurrency = 'nura') => tx.getRepository(Table)
    .createQueryBuilder('t')
    .where(`t.game = :game and t.status = 'open' and t.mode = :mode and t.tournament_id is null`, { game, mode: filter.mode })
    .andWhere(
        `(t.privacy = 'public'
          or (t.privacy = 'friends' and exists (select 1 from friendships f
                                                 where f.user_id = :lead and f.friend_id = t.host_id)))`,
        { lead }
    )
    .andWhere('(cast(:seats as int) is null or t.seats = :seats)', { seats: filter.seats })
    .andWhere('(cast(:target as int) is null or t.target = :target)', { target: filter.target })
    .andWhere('(cast(:blinds as varchar) is null or t.blinds = :blinds)', { blinds: filter.blinds })
    .andWhere('(cast(:cube as boolean) is null or t.cube = :cube)', { cube: filter.cube })
    .andWhere('(cast(:teams as boolean) is null or t.teams = :teams)', { teams: filter.teams })
    .andWhere('(cast(:clock as varchar) is null or t.clock = :clock)', { clock: filter.clock })
    .andWhere('not exists (select 1 from matches m where m.table_id = t.id and m.finished_at is null)')
    .andWhere(
        `(case when cast(:stake as numeric) is null
               then not exists (select 1 from table_stakes k where k.table_id = t.id)
               else exists (select 1 from table_stakes k where k.table_id = t.id
                             and k.amount = cast(:stake as numeric) and k.currency = :currency)
          end)`,
        { stake, currency }
    )
    .andWhere('not exists (select 1 from table_removals r where r.table_id = t.id and r.user_id = :lead)')
    .andWhere(
        `not exists (select 1 from blocks b
                      where (b.user_id = :lead and (b.blocked_id = t.host_id or b.blocked_id in (${ OCCUPANTS })))
                         or (b.blocked_id = :lead and (b.user_id = t.host_id or b.user_id in (${ OCCUPANTS }))))`
    );

const waitingChairs = (from: DataSource | EntityManager) => from.getRepository(TableSeat)
    .createQueryBuilder('s')
    .innerJoin(Table, 't', `t.id = s.table_id and t.status = 'open' and t.mode = 'live' and t.privacy in ('public', 'friends') and t.tournament_id is null`)
    .where('s.user_id is not null')
    .andWhere('not exists (select 1 from matches m where m.table_id = t.id and m.finished_at is null)')
    .andWhere(NOT_LOCKING);

const sit = async (tx: EntityManager, tableId: string, teams: boolean, lead: string) =>
{
    await lockTable(tx, tableId);

    const chairs = tx.getRepository(TableSeat);

    const free = await chairs.find({
        where: [{ tableId, userId: IsNull(), invitedId: IsNull() }, { tableId, userId: IsNull(), invitedId: lead }],
        lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' }
    });
    const held = free.filter((chair) => chair.invitedId === lead);
    const taken = await chairs.find({ select: { tableId: true, seat: true }, where: { tableId, userId: Not(IsNull()) } });
    const seat = chairFor((held.length > 0 ? held : free).map((chair) => chair.seat), taken.map((chair) => chair.seat), teams);

    if (seat === null)
    {
        return false;
    }

    const sat = await chairs
        .createQueryBuilder()
        .update(TableSeat)
        .set({ userId: lead, joinedAt: () => 'now()', ready: true })
        .where('table_id = :tableId and seat = :seat and user_id is null', { tableId, seat })
        .andWhere(`exists (select 1 from tables t where t.id = :tableId and t.status = 'open')`)
        .andWhere('not exists (select 1 from matches m where m.table_id = :tableId and m.finished_at is null)')
        .execute();

    if (sat.affected !== 1)
    {
        return false;
    }

    const thread = await tx.getRepository(Conversation).findOne({ select: { id: true }, where: { tableId, kind: 'game' } });

    if (thread !== null)
    {
        await tx.getRepository(ConversationMember)
            .createQueryBuilder()
            .insert()
            .values({ conversationId: thread.id, userId: lead })
            .orIgnore()
            .execute();
    }

    return true;
};

const letGo = async (tx: EntityManager, lead: string) =>
{
    const waits = await tx.getRepository(TableSeat)
        .createQueryBuilder('s')
        .innerJoin(QuickTable, 'q', 'q.table_id = s.table_id')
        .innerJoin(Table, 't', `t.id = s.table_id and t.mode = 'live'`)
        .select('s.table_id', 'id')
        .where('s.user_id = :lead', { lead })
        .orderBy('s.table_id')
        .getRawMany<{ id: string }>();
    const left: { tableId: string; conversationId: string | null; closed: boolean }[] = [];

    for (const { id } of waits)
    {
        await lockTable(tx, id);

        const still = await tx.getRepository(TableSeat)
            .createQueryBuilder('s')
            .where('s.table_id = :id and s.user_id = :lead and s.ready', { id, lead })
            .andWhere('not exists (select 1 from matches m where m.table_id = s.table_id and m.finished_at is null)')
            .andWhere(`not exists (select 1 from escrows e where e.table_id = s.table_id and e.state = 'locking')`)
            .getExists();

        if (!still)
        {
            continue;
        }

        const thread = await tx.getRepository(Conversation).findOne({ select: { id: true }, where: { tableId: id, kind: 'game' } });
        const stood = await standUp(tx, id, lead);

        if (stood.left)
        {
            left.push({ tableId: id, conversationId: thread?.id ?? null, closed: stood.closed });
        }
    }

    return left;
};

export function createTableService(db: DataSource, social: SocialService, options: { gramRatingBand?: number } = {})
{
    const ratingBand = options.gramRatingBand ?? DEFAULT_RATING_BAND;
    const searches = keyedQueue();

    const mustHaveRoom = async (me: string, from: DataSource | EntityManager = db) =>
    {
        const seated = await from.getRepository(TableSeat)
            .createQueryBuilder('seat')
            .innerJoin(Table, 't', `t.id = seat.table_id and t.status <> 'closed'`)
            .where('seat.user_id = :me', { me })
            .getCount();

        if (seated >= SEATED_MAX)
        {
            throw tableRefusal('seated-max', `You are already sitting at ${ SEATED_MAX } tables. Leave one first.`);
        }
    };

    const mustInvite = async (me: string, otherId: string) =>
    {
        try
        {
            if (await social.mayMessage(me, otherId) === null)
            {
                return;
            }
        }
        catch (error)
        {
            if (!(error instanceof NotFoundError))
            {
                throw error;
            }
        }

        throw noInvitee();
    };

    const rulesOf = async (game: string) =>
        await db.getRepository(GameRule)
            .createQueryBuilder('r')
            .innerJoin(Game, 'g', `g.id = r.game_id and g.status = 'available'`)
            .select('r.seats', 'seats')
            .addSelect('r.modes', 'modes')
            .addSelect('r.targets', 'targets')
            .addSelect('r.partners', 'partners')
            .addSelect('r.hasCube', 'has_cube')
            .addSelect('r.hasBlinds', 'has_blinds')
            .addSelect('r.clocks', 'clocks')
            .where('r.game_id = :game', { game })
            .getRawOne<RulesRow>() ?? null;

    const one = async (me: string, tableId: string): Promise<TableRow | null> =>
    {
        if (!UUID.test(tableId))
        {
            return null;
        }
        return await tableQuery(db, me)
            .where('t.id = :tableId', { tableId })
            .andWhere(visibleTo(':me'))
            .getRawOne<TableRow>() ?? null;
    };

    const byCode = async (me: string, code: string): Promise<TableRow | null> =>
    {
        if (!CODE.test(code))
        {
            return null;
        }
        return await tableQuery(db, me)
            .where('t.code = :code', { code })
            .andWhere(visibleTo(':me'))
            .getRawOne<TableRow>() ?? null;
    };

    /**
     * Whether SOMEBODY ELSE can see this table. The same predicate, asked about a third party.
     *
     * `visibleTo` has always been able to answer this - it takes a viewer - and nothing ever asked
     * it about anyone but the caller, which is how `invite` came to hold a chair for a person the
     * table would answer 404 to.
     */
    const canSee = async (who: string, tableId: string) =>
        db.getRepository(Table)
            .createQueryBuilder('t')
            .where('t.id = :tableId', { tableId })
            .andWhere(visibleTo(':who'), { who })
            .getExists();

    const mustSee = async (me: string, tableId: string) =>
    {
        const table = await one(me, tableId);
        if (table === null)
        {
            throw new NotFoundError('No table there.');
        }
        return table;
    };

    return {
        byId: one,
        byCode,

        async quick(
            lead: string,
            ask: QuickAsk & { game: string; voice: VoiceScope; stake?: string; stakeCurrency?: StakeCurrency },
            present: (userIds: readonly string[]) => ReadonlySet<string>,
            playing: (tx: EntityManager) => Promise<string | null> = async () => null,
            attach: (tx: EntityManager, tableId: string) => Promise<void> = async () => undefined
        )
        {
            const stake = ask.stake ?? null;

            // Every table is played for a stake. A free search is refused here, at
            // the domain, so no caller can route around the form that no longer
            // offers it. Tournament tables are dealt by `seatForTournament`, never
            // through quick play, so they are untouched.
            if (stake === null || stake === '0')
            {
                throw tableRefusal('gram-required', 'Every table is played for a stake. Pick a Gram amount.');
            }

            const rules = await rulesOf(ask.game);

            if (rules === null)
            {
                throw tableRefusal('quick-game', 'That game cannot be played right now.');
            }

            const want = quickOf({ ...rules, hasCube: rules.has_cube, hasBlinds: rules.has_blinds, clocks: rules.clocks.filter(isClock) }, ask);

            if (!want.ok)
            {
                throw tableRefusal('quick-options', 'That is not a table this game makes.');
            }

            const search = async (tx: EntityManager) =>
            {
                await tx.query(`select pg_advisory_xact_lock(hashtext('quick:who'), hashtext($1))`, [lead]);

                const busy = want.filter.mode === 'live' ? await playing(tx) : null;

                if (busy !== null)
                {
                    return { id: busy, seated: false };
                }

                await tx.query(`select pg_advisory_xact_lock(hashtext('quick'), hashtext($1))`, [ask.game]);

                const waiting = await compatible(tx, lead, ask.game, want.filter, stake, ask.stakeCurrency ?? 'nura')
                    .innerJoin(TableSeat, 'mine', 'mine.table_id = t.id and mine.user_id = :lead and mine.ready')
                    .select('t.id', 'id')
                    .orderBy('mine.joined_at', 'DESC')
                    .limit(1)
                    .getRawOne<{ id: string }>();

                if (waiting !== undefined)
                {
                    return { id: waiting.id, seated: false };
                }

                const begun = want.filter.mode === 'live' ? await playing(tx) : null;

                if (begun !== null)
                {
                    return { id: begun, seated: false };
                }

                await mustHaveRoom(lead, tx);

                const left = want.filter.mode === 'live' ? await letGo(tx, lead) : [];
                const gone = left.length === 0 ? {} : { left };

                const banded = stake !== null && ask.stakeCurrency === 'gram' && ratingBand > 0;
                const myRating = banded
                    ? (await tx.query(
                        `select coalesce((select rating from player_stats where user_id = $1 and game = $2), ${ UNRATED }) as rating`,
                        [lead, ask.game]
                    ))[0].rating as number
                    : UNRATED;

                const found = await compatible(tx, lead, ask.game, want.filter, stake, ask.stakeCurrency ?? 'nura')
                    .select('t.id', 'id')
                    .addSelect('t.teams', 'teams')
                    .addSelect(`(select coalesce(array_agg(s.user_id::text), '{}') from table_seats s where s.table_id = t.id and s.user_id is not null)`, 'occupants')
                    .addSelect(
                        `(select coalesce(array_agg(coalesce(ps.rating, ${ UNRATED }) order by s.seat), '{}')
                            from table_seats s
                            left join player_stats ps on ps.user_id = s.user_id and ps.game = t.game
                           where s.table_id = t.id and s.user_id is not null)`,
                        'ratings'
                    )
                    .addSelect(
                        `(select coalesce(floor(extract(epoch from now() - min(s.joined_at)))::int, 0)
                            from table_seats s where s.table_id = t.id and s.user_id is not null)`,
                        'waited'
                    )
                    .andWhere('not exists (select 1 from table_seats s where s.table_id = t.id and s.user_id = :lead)')
                    .andWhere(
                        `exists (select 1 from table_seats s
                                  where s.table_id = t.id and s.user_id is null
                                    and (s.invited_id is null or s.invited_id = :lead))`
                    )
                    .andWhere(
                        `not exists (select 1 from table_seats s
                                       join users o on o.id = s.user_id
                                      where s.table_id = t.id
                                        and o.is_minor <> (select u.is_minor from users u where u.id = :lead)
                                        and not exists (select 1 from friendships f
                                                         where f.user_id = :lead and f.friend_id = o.id))`
                    )
                    .orderBy('(select count(*) from table_seats s where s.table_id = t.id and s.user_id is null)', 'ASC')
                    .addOrderBy('(select count(*) from table_seats s where s.table_id = t.id and s.user_id is not null and not s.ready)', 'ASC')
                    .addOrderBy('t.created_at', 'ASC')
                    .limit(banded ? QUICK_CANDIDATES * 4 : QUICK_CANDIDATES)
                    .getRawMany<{ id: string; teams: boolean; occupants: string[]; ratings: number[]; waited: number }>();

                /**
                 * Gram quick play is skill-banded (`skill.ts`): a table only
                 * takes the searcher when everybody seated is within the band
                 * for how long that table has waited, and the closest rating
                 * match is tried first. Free and NURA searches are untouched.
                 */
                const candidates = banded
                    ? found
                        .filter((candidate) => withinBand(ratingBand, myRating, candidate.ratings, candidate.waited))
                        .sort((a, b) => ratingGap(myRating, a.ratings) - ratingGap(myRating, b.ratings))
                    : found;

                const here = want.filter.mode === 'live' ? present(candidates.flatMap((candidate) => candidate.occupants)) : null;
                let away = 0;
                let missed = 0;

                for (const candidate of candidates)
                {
                    if (here !== null && !candidate.occupants.every((occupant) => here.has(occupant)))
                    {
                        away += 1;
                    }
                    else if (await sit(tx, candidate.id, candidate.teams, lead))
                    {
                        await attach(tx, candidate.id);

                        return { id: candidate.id, seated: true, ...gone, ...passedOver(away, missed) };
                    }
                    else
                    {
                        missed += 1;
                    }
                }

                const opened = await openRow(tx, lead, {
                    ...want.make,
                    game: ask.game,
                    privacy: 'public',
                    chat: true,
                    voice: scopeFor(ask.voice, want.make.teams),
                    roomId: null
                }, [], true);

                await tx.getRepository(QuickTable).insert({ tableId: opened });

                if (stake !== null)
                {
                    await tx.getRepository(TableStake).insert({ tableId: opened, amount: stake, currency: ask.stakeCurrency ?? 'nura' });
                }

                await attach(tx, opened);

                return { id: opened, seated: true, ...gone, ...passedOver(away, missed) };
            };

            return await searches.run(ask.game, async () =>
            {
                for (let attempt = 0; attempt < CLAIM_ATTEMPTS; attempt += 1)
                {
                    try
                    {
                        return await db.transaction(search);
                    }
                    catch (error)
                    {
                        const code = (error as { code?: string }).code;

                        if (code !== UNIQUE_VIOLATION && code !== DEADLOCK)
                        {
                            throw error;
                        }
                    }
                }

                throw new ConflictError('Could not open a table just now. Try again.');
            });
        },

        /**
         * Public tables with a game running on them, for somebody looking for one to watch.
         *
         * PUBLIC strictly, which is the same rule a private group follows: a table somebody opened
         * for their friends is not a thing a stranger gets to look at, and a 404 rather than a 403
         * is what stops a stranger telling a closed door from a typo.
         *
         * A block hides it in both directions, like every other read - watching somebody who blocked
         * you is a way of following them around, which is what a block is for.
         */
        async watchable(me: string, game: string | null, limit: number)
        {
            return await db.getRepository(Table)
                .createQueryBuilder('t')
                .innerJoin(Match, 'm', 'm.table_id = t.id and m.finished_at is null')
                .select('t.id', 'id')
                .addSelect('t.code::text', 'code')
                .addSelect('t.game', 'game')
                .addSelect('t.seats', 'seats')
                .addSelect('m.started_at', 'started_at')

                /**
                 * `array_agg` in seat order, so a watcher reads the table the way it is sat at. A
                 * repository cannot say this: it is an aggregate over a second table folded into
                 * one column of this one, which is the shape `LEFT JOIN LATERAL` handles elsewhere
                 * in this server for the same reason.
                 */
                .addSelect(
                    `(select array_agg(u.handle::text order by p.seat)
                        from match_players p join users u on u.id = p.user_id
                       where p.match_id = m.id)`,
                    'players'
                )
                .where(ON_SHOW)
                .andWhere('(cast(:game as varchar) is null or t.game = :game)', { game })
                .andWhere(
                    `not exists (select 1 from blocks b
                                  where (b.user_id = :me and b.blocked_id = t.host_id)
                                     or (b.user_id = t.host_id and b.blocked_id = :me))`,
                    { me }
                )
                .orderBy('m.started_at', 'DESC')
                .limit(limit)
                .getRawMany<{
                    id: string;
                    code: string;
                    game: string;
                    seats: number;
                    players: string[];
                    started_at: Date;
                }>();
        },

        async watchingMark()
        {
            const found = await db.getRepository(Table)
                .createQueryBuilder('t')
                .innerJoin(Match, 'm', 'm.table_id = t.id and m.finished_at is null')
                .select(`md5(coalesce(string_agg(m.id::text, ',' order by m.id), ''))`, 'mark')
                .where(ON_SHOW)
                .getRawOne<{ mark: string }>();

            return found?.mark ?? '';
        },

        /**
         * Whether this reader may watch what is happening at this table.
         *
         * Visible to them, not closed, and not either side of a block.
         *
         * The same `visibleTo` every other read by id uses, which is what lets the six people in a
         * group watch the four of them playing: a room table is visible to the room, so the two
         * who could not get a chair are not shut out of their own group's game. The list above
         * stays public-only, because that one is global discovery.
         *
         * The block half is worth stating: watching somebody's games is a way of following them
         * around, which is precisely what a block is for - and the list already filters on it, so
         * a direct link that did not would be the hole the list exists to close.
         */
        async watchableTable(me: string, tableId: string)
        {
            return await db.getRepository(Table)
                .createQueryBuilder('t')
                .where('t.id = :tableId', { tableId })
                .andWhere(watchable(':me'), { me })
                .getExists();
        },

        /**
         * Of the people looking at a table, those who may still watch its game, asked as the watch
         * route asks one of them. A move is pushed to them with its board, and somebody can stop
         * being allowed between opening the table and its next move: a block with its host, a room
         * they left, a table closed for friends.
         */
        async mayWatch(tableId: string, userIds: readonly string[])
        {
            if (userIds.length === 0)
            {
                return [];
            }

            const rows = await db.getRepository(User)
                .createQueryBuilder('w')
                .select('w.id', 'id')
                .where('w.id = any(:userIds::uuid[])', { userIds })
                .andWhere(`exists (select 1 from tables t where t.id = :tableId and ${ watchable('w.id') })`, { tableId })
                .getRawMany<{ id: string }>();

            return rows.map((row) => row.id);
        },

        /** The tables this account is sitting at right now. */
        async mine(me: string)
        {
            return await tableQuery(db, me)
                .innerJoin(TableSeat, 'seat', 'seat.table_id = t.id and seat.user_id = :me')
                .where(`t.status <> 'closed'`)
                .orderBy('t.created_at', 'DESC')
                .limit(SEATED_MAX)
                .getRawMany<TableRow>();
        },

        /**
         * Opens a table and seats the host in chair zero.
         *
         * The code is claimed by INSERT against the unique index, the same shape as a handle and a
         * group slug. Every chair is created here, empty, because a seat that already exists is a
         * seat a single UPDATE can claim.
         */
        async create(me: string, input: {
            game: string;
            seats: number;
            mode: TableMode;
            privacy: TablePrivacy;
            target: number;
            cube: boolean;
            blinds: string;
            clock?: string | null;
            chat: boolean;
            voice: VoiceScope;
            teams: boolean;
            invitees: string[];
            roomId?: string | null;
            stake?: string | null;
            stakeCurrency?: StakeCurrency;
        })
        {
            const stake = input.stake ?? null;

            // Paid only, friends and invite tables included: a table with no
            // stake is not opened, whatever door the request came through.
            if (stake === null || stake === '0')
            {
                throw tableRefusal('gram-required', 'Every table is played for a stake. Pick a Gram amount.');
            }

            await mustHaveRoom(me);

            const guests = [...new Set(input.invitees)];

            const rules = await rulesOf(input.game);

            if (rules === null)
            {
                throw new ValidationError({ game: 'No such game.' }, 'That game cannot be opened.');
            }
            if (!rules.seats.includes(input.seats))
            {
                throw new ValidationError({ seats: 'Not a seat count this game plays.' }, 'That is not a table this game makes.');
            }
            if (!rules.modes.includes(input.mode))
            {
                throw new ValidationError({ mode: 'Not a mode this game plays.' }, 'That is not a table this game makes.');
            }
            if (input.target !== 0 && !rules.targets.includes(input.target))
            {
                throw new ValidationError({ target: 'Not a target this game plays to.' }, 'That is not a table this game makes.');
            }

            /**
             * A room decides the privacy rather than travelling beside it.
             *
             * The two are one fact - a table opened in a conversation is joinable by that
             * conversation and by definition not by the world - so letting a caller send them
             * separately is letting them send a `public` table with a room, or a `room` table with
             * none. The second of those is a row `tables_room_is_private` refuses, which would
             * surface as a 500 rather than as the refusal it is; the first is a table announced in
             * a private group that the whole product can then join.
             *
             * Membership is checked HERE and nowhere else in the create path, because from that
             * point on the room IS the guest list and `visibleTo` reads it directly. Refusing with
             * a 404 rather than a 403, the same as every other read of a conversation somebody is
             * not in: a 403 tells a stranger the conversation exists.
             */
            const roomId = input.roomId ?? null;

            if (roomId !== null)
            {
                /**
                 * The SHAPE first, because `conversation_members.conversation_id` is a uuid and
                 * Postgres raises 22P02 when something that is not one is compared against it -
                 * which reaches a caller as a 500. `membership()` in the chat domain checks the same
                 * thing for the same reason, and this field arrives from a wire string bounded only
                 * by its length. A typo in a request must not be a server error.
                 */
                if (!UUID.test(roomId))
                {
                    throw new NotFoundError('No such conversation.');
                }

                const seated = await db.getRepository(ConversationMember).existsBy({ conversationId: roomId, userId: me });
                if (!seated)
                {
                    throw new NotFoundError('No such conversation.');
                }

                /**
                 * And every guest has to be in the room too.
                 *
                 * A chair held for somebody the finished table will answer 404 to is a chair
                 * nothing can free - the same defect `invite` had, arriving through the other door.
                 * Refused rather than silently dropped, because a caller who asked for four
                 * specific people and got a table seating one of them has been told nothing.
                 */
                /**
                 * The room's head count is the table's ceiling, and the SERVER says so.
                 *
                 * The sheet already refuses to offer a seat count the room cannot fill, and that
                 * was the only place it was enforced - so the group page's "Play together", which
                 * composes its own config from `catalogue.defaults` and takes the game's LARGEST
                 * seat count, opened a four-seat ludo table for a group of three. Nobody outside
                 * the room can ever take the fourth chair, so `ready` never arrives and the table
                 * can never be started: a dead table, from the primary button on the page.
                 *
                 * This is the same argument `create` already makes about seats, modes and targets.
                 * A courtesy in a form is not a rule; the rule lives where the row is written.
                 */
                const inRoom = await db.getRepository(ConversationMember).countBy({ conversationId: roomId });

                if (input.seats > inRoom)
                {
                    throw new ValidationError(
                        { seats: 'More chairs than people who can sit in them.' },
                        'A table opened here cannot have more chairs than this conversation has people.'
                    );
                }

                if (guests.length > 0)
                {
                    const inside = await db.getRepository(ConversationMember)
                        .createQueryBuilder('cm')
                        .where('cm.conversation_id = :roomId', { roomId })
                        .andWhere('cm.user_id in (:...guests)', { guests })
                        .getCount();

                    if (inside !== guests.length)
                    {
                        throw new ValidationError(
                            { invitees: 'Not everybody there is in this conversation.' },
                            'A table opened here can only hold a chair for somebody in this conversation.'
                        );
                    }
                }
            }

            const privacy: TablePrivacy = roomId === null
                ? (input.privacy === 'room' ? 'invite' : input.privacy)
                : 'room';

            const cube = cubeLive(input.target, rules.has_cube && input.cube);
            const blinds = rules.has_blinds ? input.blinds : 'low';
            const clock = clockFor(rules.clocks, input.mode, input.clock);
            const teams = teamsOf(rules.partners, input.seats, input.teams);

            if (input.voice === 'team' && !teams)
            {
                throw new ValidationError({ voice: 'A call for one side needs a table of two sides.' }, 'That is not a table this game makes.');
            }

            if (guests.length > input.seats - 1)
            {
                throw new ValidationError({ invitees: 'More guests than chairs.' }, 'That is more people than seats.');
            }

            const friends = privacy === 'friends' ? (await social.edgesFor(me))?.friends ?? new Set<string>() : null;

            for (const guest of guests)
            {
                await mustInvite(me, guest);

                if (friends !== null && !friends.has(guest))
                {
                    throw new ForbiddenError('They cannot reach that table.');
                }
            }

            for (let attempt = 0; attempt < CLAIM_ATTEMPTS; attempt += 1)
            {
                try
                {
                    const tableId = await db.transaction(async (tx) =>
                    {
                        const opened = await openRow(tx, me, {
                            game: input.game,
                            seats: input.seats,
                            mode: input.mode,
                            privacy,
                            target: input.target,
                            cube,
                            blinds,
                            clock,
                            chat: input.chat,
                            voice: input.voice,
                            teams,
                            roomId
                        }, guests, false);

                        if (stake !== null)
                        {
                            await tx.getRepository(TableStake).insert({ tableId: opened, amount: stake, currency: input.stakeCurrency ?? 'nura' });
                        }

                        return opened;
                    });

                    return await mustSee(me, tableId);
                }
                catch (error)
                {
                    if ((error as { code?: string }).code !== UNIQUE_VIOLATION)
                    {
                        throw error;
                    }
                }
            }

            throw new ConflictError('Could not open a table just now. Try again.');
        },

        /**
         * Takes a seat, and lets the DATABASE decide which one.
         *
         * The whole claim is one statement. The inner select locks the lowest free chair with
         * `for update skip locked`, so two people arriving at the same instant lock DIFFERENT
         * rows - both succeed while two chairs are free, exactly one succeeds when one is. The
         * outer `user_id is null` is the belt: a row that was taken between the lock and the write
         * simply matches nothing.
         *
         * Deciding the seat in application code and then writing it is the same race with extra
         * steps, and the symptom is two people in the last chair.
         */
        async claimSeat(me: string, tableId: string): Promise<number | null>
        {
            const table = await mustSee(me, tableId);
            if (table.status === 'closed')
            {
                throw tableRefusal('table-closed', 'That table has closed.');
            }

            // Already sitting here: hand back the chair they have. A second request from a
            // double-tap must not cost somebody else a seat.
            if (table.mine !== null)
            {
                return table.mine;
            }

            if (table.status === 'playing')
            {
                throw tableRefusal('playing', 'A game is being played at that table.');
            }

            if (table.tournament !== null)
            {
                throw tableRefusal('table-closed', 'That table is part of a tournament.');
            }

            // A free table opened before tables went paid-only takes no new
            // chairs. Whoever is already seated keeps their chair (above), and a
            // game already running is untouched; it simply cannot fill up or
            // start again for free.
            if (table.stake === null)
            {
                throw tableRefusal('gram-required', 'Every table is played for a stake. Pick a Gram amount.');
            }

            /**
             * Joining a public Gram table by hand is matchmaking too, so the
             * skill band applies with the widening the table's age has earned.
             * Non-public tables and a chair held for this joiner are exempt
             * (`skill.ts`): an invited game is chosen, not farmed.
             */
            if (ratingBand > 0 && table.stake !== null && table.stake_currency === 'gram')
            {
                const row = (await db.query(
                    `select
                        exists (select 1 from table_seats s where s.table_id = $1 and s.invited_id = $2) as invited,
                        coalesce((select rating from player_stats where user_id = $2 and game = $3), ${ UNRATED }) as mine,
                        coalesce((select array_agg(coalesce(ps.rating, ${ UNRATED }) order by s.seat)
                                    from table_seats s
                                    left join player_stats ps on ps.user_id = s.user_id and ps.game = $3
                                   where s.table_id = $1 and s.user_id is not null), '{}') as ratings`,
                    [tableId, me, table.game]
                ))[0] as { invited: boolean; mine: number; ratings: number[] };
                const waited = Math.max(0, (Date.now() - new Date(table.created_at).getTime()) / 1000);
                if (!bandExempt(table.privacy, row.invited) && !withinBand(ratingBand, row.mine, row.ratings, waited))
                {
                    throw tableRefusal('gram-rating', 'The rating gap at this table is too large for Gram play. Quick play will pair you with players near your rating.');
                }
            }

            await mustHaveRoom(me);

            if (table.host !== null)
            {
                const host = await social.personByHandle(table.host);
                if (host !== null && await social.mayMessage(me, host.id) === 'blocked')
                {
                    throw new ForbiddenError('You cannot reach that table.');
                }
            }

            const attempt = async (): Promise<number | null> =>
                db.transaction(async (tx) =>
                {
                    // Two requests from ONE person serialise here, and nowhere else. Different
                    // people at the same table never contend - that is the whole point of
                    // `skip locked` below - but one person racing themselves is a different
                    // problem: their second request can find every free chair momentarily locked
                    // by their first and conclude the table is full. The lock is released with
                    // the transaction, whichever way it ends.
                    await tx.query('select pg_advisory_xact_lock(hashtext($1), hashtext($2))', [tableId, me]);

                    // `tx`, not a global repository: this read has to happen inside the advisory
                    // lock taken above, and a repository off the DataSource would check out a
                    // different pooled connection that holds no lock at all.
                    const existing = await tx.getRepository(TableSeat).findOne({
                        select: { seat: true },
                        where: { tableId, userId: me }
                    });
                    if (existing !== null)
                    {
                        return existing.seat;
                    }

                    if (await tx.getRepository(TableRemoval).existsBy({ tableId, userId: me }))
                    {
                        throw tableRefusal('kept-out', 'The host took you out of that table.');
                    }

                    const claimed = await tx.query(
                        `update table_seats
                            set user_id = $2, joined_at = now()
                          where table_id = $1
                            and seat = (select s.seat from table_seats s
                                         where s.table_id = $1
                                           and s.user_id is null
                                           and (s.invited_id is null or s.invited_id = $2)
                                         order by (s.invited_id = $2) desc nulls last, s.seat
                                         limit 1
                                         for update skip locked)
                            and user_id is null
                            and not exists (select 1 from matches m
                                             where m.table_id = $1 and m.finished_at is null)
                          returning seat`,
                        [tableId, me]
                    );

                    const seat = firstRow<{ seat: number }>(claimed);
                    if (seat === null)
                    {
                        return null;
                    }

                    /**
                     * `INSERT ... SELECT ... ON CONFLICT DO NOTHING`, which is one statement rather
                     * than a read of the table's thread followed by a write into it. The read would
                     * be a second round trip inside the advisory lock for a value the insert can
                     * find itself, and `do nothing` is what makes a second claim from one person
                     * land silently rather than as a primary key violation.
                     */
                    await tx.query(
                        `insert into conversation_members (conversation_id, user_id)
                         select c.id, $2::uuid from conversations c
                          where c.table_id = $1 and c.kind = 'game'
                         on conflict do nothing`,
                        [tableId, me]
                    );

                    return seat.seat;
                });

            /**
             * Both ways the claim can come back empty-handed mean the same thing here: LOOK AGAIN.
             *
             * `skip locked` reports no chair when every free one is momentarily locked by somebody
             * else's attempt - including this same person's other in-flight request - and a
             * 23505 is `table_seats_one_per_person` refusing a second chair to somebody who now
             * has one. Neither is "the table is full" until a fresh read says so, and a double tap
             * must answer with the chair they are sitting in rather than with a refusal.
             */
            let claimed: number | null;
            try
            {
                claimed = await attempt();
            }
            catch (error)
            {
                if ((error as { code?: string }).code !== UNIQUE_VIOLATION)
                {
                    throw error;
                }
                claimed = null;
            }

            return claimed ?? (await one(me, tableId))?.mine ?? null;
        },

        /** Gives the chair back. A table nobody is sitting at closes itself. */
        async leave<Walked>(
            me: string,
            tableId: string,
            forfeit: (tx: EntityManager) => Promise<Walked | null>
        ): Promise<{ left: boolean; closed: boolean; walked: Walked | null }>
        {
            await mustSee(me, tableId);

            return db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);

                if (await lockingAt(tx, tableId))
                {
                    throw stillLocking();
                }

                const walked = await forfeit(tx);

                return { ...await standUp(tx, tableId, me), walked };
            });
        },

        async waitingByGame()
        {
            return await db.getRepository(TableSeat)
                .createQueryBuilder('s')
                .innerJoin(Table, 't', `t.id = s.table_id and t.status = 'open' and t.privacy in ('public', 'friends') and t.tournament_id is null`)
                .select('t.game', 'game')
                .addSelect('t.mode', 'mode')
                .addSelect('count(*)::int', 'players')
                .addSelect('count(distinct t.id)::int', 'tables')
                .addSelect('floor(extract(epoch from now() - min(s.joined_at)))::int', 'oldest')
                .where('s.ready')
                .andWhere('not exists (select 1 from matches m where m.table_id = t.id and m.finished_at is null)')
                .groupBy('t.game')
                .addGroupBy('t.mode')
                .orderBy('t.game')
                .addOrderBy('t.mode')
                .getRawMany<{ game: string; mode: string; players: number; tables: number; oldest: number }>();
        },

        async waitingSeats(limit: number)
        {
            const rows = await waitingChairs(db)
                .select('s.table_id', 'table_id')
                .addSelect('s.user_id', 'user_id')
                .orderBy('s.joined_at', 'ASC')
                .addOrderBy('s.table_id', 'ASC')
                .addOrderBy('s.seat', 'ASC')
                .limit(limit)
                .getRawMany<{ table_id: string; user_id: string }>();

            return rows.map((row) => ({ tableId: row.table_id, userId: row.user_id }));
        },

        async vacate(tableId: string, userId: string, present: (userIds: readonly string[]) => ReadonlySet<string>)
        {
            return await db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);

                const waiting = await waitingChairs(tx)
                    .select(`(select c.id from conversations c where c.table_id = t.id and c.kind = 'game')`, 'conversation_id')
                    .andWhere('s.table_id = :tableId and s.user_id = :userId', { tableId, userId })
                    .getRawOne<{ conversation_id: string | null }>();

                if (waiting === undefined || present([userId]).has(userId))
                {
                    return null;
                }

                const stood = await standUp(tx, tableId, userId);

                return stood.left ? { closed: stood.closed, conversationId: waiting.conversation_id } : null;
            });
        },

        /**
         * Opens the table a tournament game is played at, with both players already sitting and
         * neither ready: each says so, and the tournament deals the game once both have, or settles
         * it when `READY_MS` runs out (`tournament/ready.ts`). Public so anybody can watch; no chat
         * and no voice, because the two were paired by a draw and may have blocked one another.
         */
        async seatForTournament(tx: EntityManager, tournamentId: string, game: string, players: readonly [string, string])
        {
            const rules = await rulesOf(game);

            if (rules === null)
            {
                throw new ValidationError({ game: 'No such game.' }, 'That game cannot be opened.');
            }

            const inserted = await tx.getRepository(Table).insert({
                code: codeFrom(Math.random),
                game,
                seats: 2,
                mode: 'live',
                privacy: 'public',
                target: rules.targets[0] ?? 0,
                cube: false,
                blinds: 'low',
                clock: clockFor(rules.clocks, 'live'),
                chat: false,
                voice: 'off',
                teams: false,
                hostId: null,
                roomId: null,
                tournamentId
            });
            const id = inserted.identifiers[0].id as string;

            await tx.getRepository(TableSeat).insert(players.map((userId, seat) => ({ tableId: id, seat, userId, joinedAt: () => 'now()', ready: false })));

            const conversation = await tx.getRepository(Conversation).insert({ kind: 'game', tableId: id, game });

            await tx.getRepository(ConversationMember).insert(players.map((userId) => ({ conversationId: conversation.identifiers[0].id as string, userId })));

            return id;
        },

        /** Tables idle for an hour, oldest first: empty, never started, or left after a game. */
        async idle(limit: number)
        {
            const rows = await db.getRepository(Table).createQueryBuilder('t')
                .select('t.id', 'id')
                .where(IDLE)
                .orderBy('t.created_at', 'ASC')
                .limit(limit)
                .getRawMany<{ id: string }>();

            return rows.map((row) => row.id);
        },

        /** Closes a table that is still idle once it is locked; null when it is not, or is gone. */
        async retire(tableId: string)
        {
            return await db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);

                const closed = await tx.getRepository(Table).createQueryBuilder()
                    .update(Table)
                    .set({ status: 'closed', closedAt: () => 'now()' })
                    .where(`id = :tableId and exists (select 1 from tables t where t.id = :tableId and ${ IDLE })`, { tableId })
                    .execute();

                if ((closed.affected ?? 0) === 0)
                {
                    return null;
                }

                const thread = await tx.getRepository(Conversation).findOne({ select: { id: true }, where: { tableId, kind: 'game' } });

                return { conversationId: thread?.id ?? null };
            });
        },

        /** Says whether this seat is ready. Only the person in it may say. */
        async setReady(me: string, tableId: string, ready: boolean)
        {
            await mustSee(me, tableId);
            await db.getRepository(TableSeat).update({ tableId, userId: me }, { ready });
        },

        async invite(me: string, tableId: string, otherId: string): Promise<boolean>
        {
            const table = await mustSee(me, tableId);
            if (table.mine === null)
            {
                throw new ForbiddenError('You are not at that table.');
            }

            await mustInvite(me, otherId);

            if (table.privacy !== 'invite' && !await canSee(otherId, tableId))
            {
                throw new ForbiddenError('They cannot reach that table.');
            }

            if (table.stake === null && table.tournament === null)
            {
                throw tableRefusal('gram-required', 'Every table is played for a stake. Pick a Gram amount.');
            }

            return await db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);

                const kept = tx.getRepository(TableRemoval);

                if (table.is_host)
                {
                    await kept.delete({ tableId, userId: otherId });
                }
                else if (await kept.existsBy({ tableId, userId: otherId }))
                {
                    throw noInvitee();
                }

                /**
                 * Raw, because the chair is chosen by a `for update skip locked` inside a scalar
                 * sub-query - the same shape as the seat claim and for the same reason.
                 */
                const held = await tx.query(
                    `update table_seats
                        set invited_id = $2
                      where table_id = $1
                        and seat = (select s.seat from table_seats s
                                     where s.table_id = $1 and s.user_id is null and s.invited_id is null
                                     order by s.seat limit 1
                                     for update skip locked)
                      returning seat`,
                    [tableId, otherId]
                );

                return firstRow<{ seat: number }>(held) !== null;
            });
        },

        async remove(me: string, tableId: string, handle: string)
        {
            const seen = await mustSee(me, tableId);

            if (!seen.is_host || seen.mine === null || seen.quick)
            {
                throw new NotFoundError('No table there.');
            }

            return await db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);

                const chairs = tx.getRepository(TableSeat);
                const table = await tx.getRepository(Table).findOne({ select: { id: true, hostId: true, status: true }, where: { id: tableId } });

                if (table === null || table.hostId !== me || !await chairs.existsBy({ tableId, userId: me }))
                {
                    throw new NotFoundError('No table there.');
                }

                if (table.status === 'closed')
                {
                    throw tableRefusal('table-closed', 'That table has closed.');
                }

                if (await tx.getRepository(Match).existsBy({ tableId, finishedAt: IsNull() }))
                {
                    throw tableRefusal('playing', 'A game is being played at that table.');
                }

                if (await lockingAt(tx, tableId))
                {
                    throw stillLocking();
                }

                const occupant = await chairs
                    .createQueryBuilder('s')
                    .innerJoin(User, 'u', 'u.id = s.user_id')
                    .select('s.user_id', 'id')
                    .where('s.table_id = :tableId and u.handle = :handle', { tableId, handle })
                    .getRawOne<{ id: string }>();

                if (occupant === undefined || occupant.id === me)
                {
                    throw new NotFoundError('No table there.');
                }

                const thread = await tx.getRepository(Conversation).findOne({ select: { id: true }, where: { tableId, kind: 'game' } });

                await tx.getRepository(TableRemoval).upsert({ tableId, userId: occupant.id }, ['tableId', 'userId']);
                await chairs.update({ tableId, invitedId: occupant.id }, { invitedId: null });
                await standUp(tx, tableId, occupant.id);

                return { userId: occupant.id, conversationId: thread?.id ?? null };
            });
        },

        /** Ends the table. The host's call. */
        async close(me: string, tableId: string)
        {
            const table = await mustSee(me, tableId);
            if (!table.is_host)
            {
                throw new ForbiddenError('Only the host can close a table.');
            }

            await db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);

                if (await lockingAt(tx, tableId))
                {
                    throw stillLocking();
                }

                const closed = await tx.getRepository(Table)
                    .createQueryBuilder()
                    .update(Table)
                    .set({ status: 'closed', closedAt: () => 'now()' })
                    .where('id = :tableId and status <> \'closed\' and host_id = :me', { tableId, me })
                    .andWhere('not exists (select 1 from matches m where m.table_id = :tableId and m.finished_at is null)')
                    .execute();

                if (closed.affected === 0 && await tx.getRepository(Match).existsBy({ tableId, finishedAt: IsNull() }))
                {
                    throw tableRefusal('playing', 'Finish or resign the game first.');
                }
            });
        },

        async shutIn(tx: EntityManager, tableId: string)
        {
            await lockTable(tx, tableId);

            const held = await tx.getRepository(Table).findOne({ select: { id: true, code: true, game: true, status: true }, where: { id: tableId } });

            if (held === null)
            {
                return null;
            }

            if (held.status === 'closed')
            {
                return 'closed' as const;
            }

            if (await lockingAt(tx, tableId) || await tx.getRepository(Match).existsBy({ tableId, finishedAt: IsNull() }))
            {
                return 'playing' as const;
            }

            await tx.getRepository(Table).update({ id: tableId }, { status: 'closed', closedAt: () => 'now()' });

            const thread = await tx.getRepository(Conversation).findOne({ select: { id: true }, where: { tableId, kind: 'game' } });

            return { code: held.code, game: held.game, conversationId: thread?.id ?? null };
        },

        async setVoice(me: string, tableId: string, voice: VoiceScope)
        {
            const table = await mustSee(me, tableId);
            if (!table.is_host || table.mine === null)
            {
                throw new ForbiddenError('Only the host can turn voice on or off.');
            }

            if (voice === 'team' && !table.teams)
            {
                throw new ValidationError({ voice: 'A call for one side needs a table of two sides.' }, 'That is not a table this game makes.');
            }

            await db.transaction(async (tx) =>
            {
                await lockTable(tx, tableId);

                const held = await tx.getRepository(Table).findOne({ select: { id: true, voice: true, teams: true, status: true }, where: { id: tableId, hostId: me } });

                if (held === null || held.status === 'closed')
                {
                    throw tableRefusal('table-closed', 'That table has closed.');
                }

                if (held.voice === voice)
                {
                    return;
                }

                if (held.teams && await tx.getRepository(Match).existsBy({ tableId: held.id, finishedAt: IsNull() }))
                {
                    throw tableRefusal('playing', 'The call a game began under stays until it ends.');
                }

                if ((held.voice === 'team' || voice === 'team') && await lockingAt(tx, held.id))
                {
                    throw stillLocking();
                }

                await tx.getRepository(Table).update({ id: held.id }, { voice });

                if (held.voice === 'team' || voice === 'team')
                {
                    await tx.getRepository(TableSeat).update({ tableId: held.id }, { ready: false });
                    await tx.getRepository(StakeConsent).delete({ tableId: held.id });
                }
            });
        },

        /**
         * The table's own thread and how long a turn lasts there, for callers with no viewer.
         *
         * `byId` takes a reader because half of what it returns is shaped for one - the chair they
         * are in, whether they host it, which seats are held for them. The turn sweep has no reader
         * at all and the result line is written by the server rather than by anybody, so this is the
         * two facts they need with nobody's name on them.
         */
        async roomOf(tableId: string): Promise<{ conversationId: string | null; mode: TableMode } | null>
        {
            const row = await db.getRepository(Table)
                .createQueryBuilder('t')
                .select('t.mode', 'mode')
                .addSelect(
                    `(select c.id from conversations c where c.table_id = t.id and c.kind = 'game')`,
                    'conversation_id'
                )
                .where('t.id = :tableId', { tableId })
                .getRawOne<{ mode: TableMode; conversation_id: string | null }>();

            return row === undefined ? null : { conversationId: row.conversation_id, mode: row.mode };
        },

        async peopleAt(tableId: string): Promise<string[]>
        {
            const rows = await db.getRepository(TableSeat).find({
                select: { userId: true, invitedId: true },
                where: [{ tableId, userId: Not(IsNull()) }, { tableId, invitedId: Not(IsNull()) }]
            });
            return [...new Set(rows.flatMap((row) => [row.userId, row.invitedId]).filter((id): id is string => id !== null))];
        }
    };
}
