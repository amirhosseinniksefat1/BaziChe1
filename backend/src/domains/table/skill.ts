/**
 * Skill banding for Gram-staked play, so a strong player cannot farm beginners
 * and their welcome bonus.
 *
 * Ratings are the per-game Elo in `player_stats` (start 1200; a player with no
 * row yet is unrated and reads as 1200, the beginner band). A Gram quick-play
 * search only seats the searcher at a waiting table where EVERY seated
 * player's rating is within the band of the searcher's. The band widens the
 * longer that table has been waiting - 100 points per 30 seconds, up to four
 * times the base - so a thin queue still pairs eventually instead of stalling
 * forever. Among eligible tables the closest rating match wins.
 *
 * The same widened band guards joining a PUBLIC Gram table by hand. Tables
 * that are not public (friends, invite-only, room) and a chair held for the
 * joiner by name are exempt: friends who invite each other may play whatever
 * the gap, because both sides chose it.
 *
 * Base band is env `GRAM_RATING_BAND`, default 200; 0 turns banding off.
 */

export const DEFAULT_RATING_BAND = 200;

export const UNRATED = 1200;

const WIDEN_EVERY_SECONDS = 30;

const WIDEN_STEP = 100;

const WIDEN_CAP_MULTIPLE = 4;

/** The band in force for a table that has been waiting `waitedSeconds`. */
export function bandForWait(baseBand: number, waitedSeconds: number): number
{
    if (baseBand <= 0)
    {
        return Number.POSITIVE_INFINITY;
    }

    const steps = Math.floor(Math.max(0, waitedSeconds) / WIDEN_EVERY_SECONDS);

    return Math.min(baseBand * WIDEN_CAP_MULTIPLE, baseBand + steps * WIDEN_STEP);
}

/** Largest rating gap between the searcher and anybody already seated. */
export function ratingGap(searcher: number, seated: readonly number[]): number
{
    return seated.reduce((worst, rating) => Math.max(worst, Math.abs(rating - searcher)), 0);
}

/** Whether this table may take the searcher under the band for its wait. */
export function withinBand(baseBand: number, searcher: number, seated: readonly number[], waitedSeconds: number): boolean
{
    return ratingGap(searcher, seated) <= bandForWait(baseBand, waitedSeconds);
}

/**
 * Whether joining by hand is exempt from the band: anything that is not a
 * public table, or a chair held for this joiner by name, is a chosen game
 * between people who know each other, not matchmaking.
 */
export function bandExempt(privacy: string, invitedChair: boolean): boolean
{
    return privacy !== 'public' || invitedChair;
}
