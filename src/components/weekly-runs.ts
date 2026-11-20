import type { WeeklyFavorite } from '../shared/types';

const DAY_MS = 86_400_000;

/** Whether week `later` starts exactly 7 days after week `earlier` (Mondays, YYYY-MM-DD). */
export function consecutive(earlier: string, later: string): boolean {
  return (
    Date.parse(`${later}T12:00:00Z`) - Date.parse(`${earlier}T12:00:00Z`) ===
    7 * DAY_MS
  );
}

/**
 * How many weeks in a row the artist of `weeks[index]` held the top spot,
 * ending with that week. `weeks` is newest first, as in `report.weekly`; a
 * week without records breaks the run, since it is missing from the list.
 */
export function artistRun(
  weeks: readonly WeeklyFavorite[],
  index: number,
): number {
  let run = 1;
  while (
    index + run < weeks.length &&
    weeks[index + run].artist_key === weeks[index].artist_key &&
    consecutive(weeks[index + run].week, weeks[index + run - 1].week)
  )
    run++;
  return run;
}

/** The report keeps this many of the latest weeks (`report.weekly`). */
export const WEEKLY_LIMIT = 12;

/**
 * Whether a run of `run` weeks ending at `weeks[index]` may go back further
 * than the list shows: it reaches the oldest week of a full list.
 */
export function runMayContinue(
  weeks: readonly WeeklyFavorite[],
  index: number,
  run: number,
): boolean {
  return weeks.length >= WEEKLY_LIMIT && index + run === weeks.length;
}
