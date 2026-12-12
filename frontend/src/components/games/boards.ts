import type { MountNode } from 'azerothjs';

import type { MatchView, TableGramMoney, TableMoney, TableSummary } from '../../api.ts';
import { chunk } from '../../lib/chunks.ts';
import type { EventBatch } from '../../stores/match.store.ts';

export interface Rematch
{
    ready: boolean;
    waiting: string[];
    empty: number;
}

export function rematchOf(table: TableSummary): Rematch
{
    const settled = table.matchId === undefined;
    const mine = table.chairs.find((chair) => chair.seat === table.mine);

    return {
        ready: settled && mine?.ready === true,
        waiting: settled
            ? table.chairs.flatMap((chair) => (chair.who === undefined || chair.seat === table.mine || chair.ready ? [] : [chair.who]))
            : [],
        empty: table.chairs.filter((chair) => chair.who === undefined).length
    };
}

export interface Staked
{
    /** Which money the stake is in. `gram` is nanoGram of balance; `nura` is wei in the vault. */
    currency: 'nura' | 'gram';
    amount: string;
    /** The cut of the pot, basis points: the vault fee for NURA, the rake for Gram. */
    fee: number;
    chainId: number;
    money?: TableMoney;
    gramMoney?: TableGramMoney;
    /** The free balance, present exactly when it does not cover the stake. */
    short?: string;
}

const IN_FLIGHT = new Set(['locking', 'settling', 'refunding']);

/**
 * A table's stake as the board and the result need it, in whichever money it is.
 *
 * `fee`/`chainId`/`free` are the vault's word for a NURA table; `gram` is the
 * Gram store's word for a Gram one (the rake on offer and the posted balance).
 * A Gram stake already locked in an open pot is not "short" - the balance was
 * debited when the game started, so comparing what is left against the stake
 * would warn a player mid-game that they cannot afford the game they are in.
 * Once the pot settles or refunds, the next game needs the stake again and the
 * short check speaks again.
 */
export function stakedOf(
    table: TableSummary,
    fee: number,
    chainId: number,
    free?: string,
    gram?: { balanceNano?: string; rakeBps?: number }
): Staked | undefined
{
    if (table.stake === undefined)
    {
        return undefined;
    }

    if (table.stakeCurrency === 'gram')
    {
        const balance = gram?.balanceNano;
        const locked = table.gramMoney?.state === 'open';
        const short = !locked && balance !== undefined && BigInt(balance) < BigInt(table.stake);

        return {
            currency: 'gram',
            amount: table.stake,
            fee: table.gramMoney?.feeBps ?? gram?.rakeBps ?? 0,
            chainId: 0,
            ...(table.gramMoney === undefined ? {} : { gramMoney: table.gramMoney }),
            ...(short ? { short: balance } : {})
        };
    }

    const still = table.money === undefined || !IN_FLIGHT.has(table.money.state);
    const short = still && free !== undefined && BigInt(free) < BigInt(table.stake);

    return {
        currency: 'nura',
        amount: table.stake,
        fee: table.money?.feeBps ?? fee,
        chainId,
        ...(table.money === undefined ? {} : { money: table.money }),
        ...(short ? { short: free } : {})
    };
}

export interface BoardProps
{
    match: MatchView;
    events: EventBatch;
    starting?: boolean;
    onAgain?: () => void;
    rematch?: Rematch;
    stake?: Staked;
    speech?: Record<string, string>;
    turnMs?: number;
    onPresenting?: (busy: boolean) => void;
}

export type BoardComponent = (props: BoardProps) => MountNode;

export const BOARDS: Readonly<Record<string, () => Promise<{ default: BoardComponent }>>> = {
    ludo: chunk(() => import('./match-board.component.azeroth')),
    hokm: chunk(() => import('./hokm-board.component.azeroth')),
    backgammon: chunk(() => import('./backgammon-board.component.azeroth')),
    poker: chunk(() => import('./poker-board.component.azeroth')),
    chess: chunk(() => import('./chess-board.component.azeroth'))
};

export const drawable = (game: string) => Object.hasOwn(BOARDS, game);
