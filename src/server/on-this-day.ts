import type { Database } from 'bun:sqlite';
import { isLeapYear, isValidIsoDate } from '../shared/calendar';
import type { Filters, Observation } from '../shared/types';
import type { StoryMedia } from '../shared/listening-stories';
import type {
  OnThisDay,
  OnThisDayEntry,
  OnThisDayNearest,
  OnThisDayYear,
} from '../shared/on-this-day';
import type { Analytics } from './explore/shared';
import { MS_PER_DAY } from './analytics/calendar';
import { artistProfileMap } from './artists';
import { createCatalog } from './catalog';
import { lowerBound, upperBound } from './observation-bounds';
import { createStoryArtwork } from './story-artwork';

const TOP = 3;
const LEAP_MONTH_OFFSETS = [
  0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335,
] as const;
const LEAP_YEAR_DAYS = 366;

function leapDayIndex(monthDay: string): number {
  const month = Number(monthDay.slice(0, 2));
  const day = Number(monthDay.slice(3, 5));
  return LEAP_MONTH_OFFSETS[month - 1] + (day - 1);
}

/**
 * Find the nearest previous and next earlier-year recorded month-days (`MM-DD`)
 * around `day` across the 366-day leap-year cycle, wrapping across Dec 31 and Jan 1.
 * February 29 is only returned when actually recorded in an earlier leap year.
 */
export function computeNearestRecordedMonthDays(
  rows: readonly Observation[],
  day: string,
  local: (timestamp: number) => { day: string },
  beforeYear = Number(day.slice(0, 4)),
): OnThisDayNearest | undefined {
  if (rows.length === 0) return undefined;
  const cutoffYear = Math.min(Number(day.slice(0, 4)), beforeYear);
  const firstYear = Number(local(rows[0].occurred_at).day.slice(0, 4));
  if (firstYear >= cutoffYear) return undefined;
  const targetIndex = leapDayIndex(day.slice(5));
  const hi = upperBound(rows, Date.UTC(cutoffYear, 0, 1) + MS_PER_DAY);
  let prevDist = LEAP_YEAR_DAYS;
  let nextDist = LEAP_YEAR_DAYS;
  let previous: string | null = null;
  let next: string | null = null;
  let lastLocalDay = '';
  for (let i = 0; i < hi; i++) {
    const localDay = local(rows[i].occurred_at).day;
    if (localDay === lastLocalDay) continue;
    lastLocalDay = localDay;
    if (Number(localDay.slice(0, 4)) >= cutoffYear) break;
    const monthDay = localDay.slice(5);
    const index = leapDayIndex(monthDay);
    if (index === targetIndex) continue;
    const back = (targetIndex - index + LEAP_YEAR_DAYS) % LEAP_YEAR_DAYS;
    if (back < prevDist) {
      prevDist = back;
      previous = monthDay;
    }
    const forward = (index - targetIndex + LEAP_YEAR_DAYS) % LEAP_YEAR_DAYS;
    if (forward < nextDist) {
      nextDist = forward;
      next = monthDay;
    }
    if (prevDist === 1 && nextDist === 1) break;
  }
  if (!previous && !next) return undefined;
  return { previous, next };
}

/** A real calendar date between 1900 and 2100, or null when none was sent. */
export function parseDay(value: string | null): string | null {
  if (!value) return null;
  const year = Number(value.slice(0, 4));
  if (!isValidIsoDate(value) || year < 1900 || year > 2100)
    throw new Error('Day must be a valid YYYY-MM-DD date.');
  return value;
}

export const identifiedArtist = (key: string) =>
  !!key && key !== 'unidentified artist';
/** Most listens, then most measured time, then name and key so ties never move. */
export const byListens = (a: OnThisDayEntry, b: OnThisDayEntry) =>
  b.events - a.events ||
  b.measured_ms - a.measured_ms ||
  a.name.localeCompare(b.name) ||
  a.key.localeCompare(b.key);

/**
 * Pure, artwork-free top-three calculation for a month-and-day in all years
 * before `day`'s year. Shared by Moments' `/api/on-this-day` and the entity
 * details index.
 */
export function computeOnThisDayYears(
  rows: readonly Observation[],
  day: string,
  local: (timestamp: number) => { day: string },
  resolveArtist: (row: Observation) => { key: string; name: string },
  keyForTrack: (row: Observation) => string,
  onMusicRow?: (
    row: Observation,
    artist: { key: string; name: string },
    trackKey: string,
  ) => void,
): OnThisDayYear[] {
  if (rows.length === 0) return [];
  const targetYear = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const dayOfMonth = Number(day.slice(8, 10));
  const monthDay = day.slice(5);
  const firstYear = Number(local(rows[0].occurred_at).day.slice(0, 4));
  if (firstYear >= targetYear) return [];
  const lastYear = Math.min(
    targetYear - 1,
    Number(local(rows[rows.length - 1].occurred_at).day.slice(0, 4)),
  );
  type Bucket = Omit<OnThisDayYear, 'artists' | 'songs'> & {
    artists: Map<string, OnThisDayEntry>;
    songs: Map<string, OnThisDayEntry>;
  };
  const buckets: Bucket[] = [];
  const count = (
    map: Map<string, OnThisDayEntry>,
    entry: OnThisDayEntry,
    ms: number | null,
  ) => {
    const item = map.get(entry.key) ?? entry;
    item.events++;
    item.measured_ms += ms ?? 0;
    item.measured_events += Number(ms !== null);
    map.set(entry.key, item);
  };
  // Iterate years ascending so onMusicRow callbacks fire in chronological order.
  for (let year = firstYear; year <= lastYear; year++) {
    if (month === 2 && dayOfMonth === 29 && !isLeapYear(year)) continue;
    const targetLocalDay = `${String(year).padStart(4, '0')}-${monthDay}`;
    const utcMidnight = Date.UTC(year, month - 1, dayOfMonth);
    const lo = lowerBound(rows, utcMidnight - MS_PER_DAY);
    const hi = upperBound(rows, utcMidnight + 2 * MS_PER_DAY);
    let bucket: Bucket | null = null;
    for (let i = lo; i < hi; i++) {
      const row = rows[i];
      if (local(row.occurred_at).day !== targetLocalDay) continue;
      if (!bucket) {
        bucket = {
          year,
          day: targetLocalDay,
          events: 0,
          measured_ms: 0,
          measured_events: 0,
          artists: new Map(),
          songs: new Map(),
        };
      }
      bucket.events++;
      bucket.measured_ms += row.ms_played ?? 0;
      bucket.measured_events += Number(row.ms_played !== null);
      const artist = resolveArtist(row);
      if (identifiedArtist(artist.key))
        count(
          bucket.artists,
          {
            key: artist.key,
            name: artist.name,
            events: 0,
            measured_ms: 0,
            measured_events: 0,
          },
          row.ms_played,
        );
      if (row.content_type !== 'music') continue;
      const trackKey = keyForTrack(row);
      onMusicRow?.(row, artist, trackKey);
      count(
        bucket.songs,
        {
          key: trackKey,
          name: row.title,
          artist: row.artist,
          events: 0,
          measured_ms: 0,
          measured_events: 0,
        },
        row.ms_played,
      );
    }
    if (bucket) buckets.push(bucket);
  }
  const top = (map: Map<string, OnThisDayEntry>) =>
    [...map.values()].sort(byListens).slice(0, TOP);
  return buckets
    .sort((a, b) => b.year - a.year)
    .map((bucket) => ({
      ...bucket,
      artists: top(bucket.artists),
      songs: top(bucket.songs),
    }));
}

/** What was counted on a month-and-day in the selected period's years before the given date. */
export function createOnThisDay(
  db: Database,
  analytics: Analytics,
  clock: () => number = Date.now,
  catalog = createCatalog(db),
) {
  return (filters: Filters, requested: string | null = null): OnThisDay => {
    const data = analytics.exploreData(filters);
    const rows = data.rows;
    const todayDay = requested === null ? data.local(clock()).day : null;
    const day = requested ?? todayDay!;
    const art = createStoryArtwork(catalog, artistProfileMap(db));
    const years = computeOnThisDayYears(
      rows,
      day,
      data.local,
      data.resolveArtist,
      data.keyForTrack,
      (row, artist, trackKey) => art.music(row, artist, trackKey),
    );
    const nearest =
      years.length === 0
        ? computeNearestRecordedMonthDays(
            rows,
            day,
            data.local,
            Math.min(
              Number(day.slice(0, 4)),
              Number((todayDay ?? data.local(clock()).day).slice(0, 4)),
            ),
          )
        : undefined;
    const media: Record<string, StoryMedia> = {};
    const keep = (prefix: string, items: OnThisDayEntry[]) => {
      for (const item of items) {
        const found = art.media.get(prefix + item.key);
        if (found) media[prefix + item.key] = found;
      }
      return items;
    };
    return {
      day,
      today: requested === null,
      content: filters.content,
      first_day: rows.length ? data.local(rows[0].occurred_at).day : null,
      years: years.map((bucket) => ({
        ...bucket,
        artists: keep('artist:', bucket.artists),
        songs: keep('track:', bucket.songs),
      })),
      media,
      ...(nearest ? { nearest } : {}),
    };
  };
}
