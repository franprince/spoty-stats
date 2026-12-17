import type { WeeklyFavorite } from '../shared/types';
import {
  artistRun,
  consecutive,
  runMayContinue,
  WEEKLY_LIMIT,
} from './weekly-runs';
/** The board shows at most this many characters of a title, then "…". */
const FLAP_LIMIT = 40;
export const WEEK_MS = 7 * 86_400_000;

const shortDate = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
export const dateList = new Intl.ListFormat('en', { type: 'conjunction' });
const ordinalRules = new Intl.PluralRules('en', { type: 'ordinal' });
const suffixes: Partial<Record<Intl.LDMLPluralRule, string>> = {
  one: 'st',
  two: 'nd',
  few: 'rd',
};
const ordinal = (n: number) =>
  `${n}${suffixes[ordinalRules.select(n)] ?? 'th'}`;
export const weekDate = (week: string) =>
  shortDate.format(new Date(`${week}T12:00:00Z`));
export const artistName = (week: WeeklyFavorite) =>
  week.artist || 'Unknown artist';
export const weeksWord = (n: number) => (n === 1 ? 'week' : 'weeks');

/**
 * The title as flap words: spaces collapsed and at most `FLAP_LIMIT`
 * characters, counted with `Array.from` so a CJK character or an emoji is one.
 */
export function flapWords(title: string): string[] {
  const characters = Array.from(title.replace(/\s+/gu, ' ').trim());
  const text =
    characters.length > FLAP_LIMIT
      ? `${characters.slice(0, FLAP_LIMIT).join('').trimEnd()}…`
      : characters.join('') || 'Untitled';
  return text.split(' ').filter(Boolean);
}

/** One line about the week at `index` of `weeks` (newest first), in words. */
export function weekFact(
  weeks: readonly WeeklyFavorite[],
  index: number,
): string {
  const week = weeks[index];
  const older = weeks[index + 1];
  const songWeeks = weeks
    .slice(index)
    .filter((other) => other.key === week.key).length;
  const run = artistRun(weeks, index);
  const facts: string[] = [];
  if (songWeeks > 1)
    facts.push(
      `This song’s ${ordinal(songWeeks)} week at number one in these ${weeks.length} weeks.`,
    );
  if (run > 1)
    facts.push(
      // The list holds the latest weeks only: a run back to the oldest of a
      // full list may be longer still.
      runMayContinue(weeks, index, run)
        ? `At least ${artistName(week)}’s ${ordinal(run)} week in a row.`
        : `${artistName(week)}’s ${ordinal(run)} week in a row.`,
    );
  if (!facts.length)
    facts.push(
      !older
        ? 'The oldest week shown here.'
        : consecutive(older.week, week.week)
          ? `Took the top spot from ${artistName(older)}.`
          : // A week without records is missing from the list.
            'No recorded events the week before.',
    );
  if (week.tied_tracks > 1) {
    const others = week.tied_tracks - 1;
    facts.push(`Tied with ${others} other ${others === 1 ? 'song' : 'songs'}.`);
  }
  if (week.daily.some((day) => !day.in_period)) facts.push('Partial week.');
  return facts.join(' ');
}

/** Maximum number of weekly tiles rendered in one desktop run band. */
export const RUN_BAND_SIZE = 6;

export interface ArtistRunSegment {
  from: number;
  to: number;
  key: string;
  text: string;
  continuesFromPrevious: boolean;
  continuesToNext: boolean;
  /** Whether this segment carries the label: the run's longest, earliest on ties. */
  primary: boolean;
}

export interface RunBand {
  offset: number;
  weeks: WeeklyFavorite[];
  brackets: ArtistRunSegment[];
}

/** Runs of two or more consecutive weeks by one artist, oldest first. */
export function artistRuns(oldest: readonly WeeklyFavorite[]) {
  const runs: { from: number; to: number; key: string; text: string }[] = [];
  for (let from = 0; from < oldest.length;) {
    let to = from;
    while (
      to + 1 < oldest.length &&
      oldest[to + 1].artist_key === oldest[from].artist_key &&
      consecutive(oldest[to].week, oldest[to + 1].week)
    )
      to++;
    if (to > from)
      runs.push({
        from,
        to,
        key: oldest[from].artist_key,
        text: `${artistName(oldest[to])}, ${from === 0 && oldest.length >= WEEKLY_LIMIT ? 'at least ' : ''}${to - from + 1} weeks in a row`,
      });
    from = to + 1;
  }
  return runs;
}

/**
 * Split oldest-first weeks into fixed-width bands and slice streak brackets
 * into per-band segments with local 0-based column indices and continuation flags.
 */
export function runBands(
  oldest: readonly WeeklyFavorite[],
  size = RUN_BAND_SIZE,
): RunBand[] {
  if (!oldest.length) return [];
  const bandSize = Math.max(1, Math.floor(size));
  const runs = artistRuns(oldest);
  // A run's label (and its accessible name) goes on its longest segment, so
  // it isn't clipped on a sliver; ties keep the earliest segment.
  const labelOffsets = runs.map((run) => {
    let best = -1;
    let bestLength = 0;
    for (
      let offset = run.from - (run.from % bandSize);
      offset <= run.to;
      offset += bandSize
    ) {
      const length =
        Math.min(run.to, offset + bandSize - 1) -
        Math.max(run.from, offset) +
        1;
      if (length > bestLength) {
        best = offset;
        bestLength = length;
      }
    }
    return best;
  });
  const bands: RunBand[] = [];
  for (let offset = 0; offset < oldest.length; offset += bandSize) {
    const weeks = oldest.slice(offset, offset + bandSize);
    const bandEnd = offset + weeks.length - 1;
    const brackets: ArtistRunSegment[] = [];
    for (const [index, run] of runs.entries()) {
      if (run.to < offset || run.from > bandEnd) continue;
      const continuesFromPrevious = run.from < offset;
      const continuesToNext = run.to > bandEnd;
      brackets.push({
        from: Math.max(run.from, offset) - offset,
        to: Math.min(run.to, bandEnd) - offset,
        key: run.key,
        text: run.text,
        continuesFromPrevious,
        continuesToNext,
        primary: labelOffsets[index] === offset,
      });
    }
    bands.push({ offset, weeks, brackets });
  }
  return bands;
}

/** Weeks at the top per artist, most first; ties keep the newest first. */
export function artistTallies(weeks: readonly WeeklyFavorite[]) {
  const tallies = new Map<string, { name: string; count: number }>();
  for (const week of weeks) {
    const tally = tallies.get(week.artist_key);
    if (tally) tally.count++;
    else tallies.set(week.artist_key, { name: artistName(week), count: 1 });
  }
  return [...tallies]
    .map(([key, tally]) => ({ key, ...tally }))
    .sort((a, b) => b.count - a.count);
}

/** The song with the most weeks at the top, oldest week first, if it had two. */
export function topSong(weeks: readonly WeeklyFavorite[]) {
  const songs = new Map<string, WeeklyFavorite[]>();
  for (const week of weeks)
    songs.set(week.key, [week, ...(songs.get(week.key) ?? [])]);
  const [best] = [...songs.values()].sort((a, b) => b.length - a.length);
  return best && best.length > 1 ? best : null;
}
