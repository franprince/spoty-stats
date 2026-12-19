import type { Database } from 'bun:sqlite';
import type { Filters, Observation } from '../shared/types';
import type { StoryMedia } from '../shared/listening-stories';
import type {
  OnThisDay,
  OnThisDayEntry,
  OnThisDayYear,
} from '../shared/on-this-day';
import type { Analytics } from './explore/shared';
import { createCatalog } from './catalog';
import { artistProfileMap } from './artists';
import { createStoryArtwork } from './story-artwork';

const TOP = 3;

/** A real calendar date between 1900 and 2100, or null when none was sent. */
export function parseDay(value: string | null): string | null {
  if (!value) return null;
  const year = Number(value.slice(0, 4));
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value ||
    year < 1900 ||
    year > 2100
  )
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
  const monthDay = day.slice(5),
    before = day.slice(0, 4);
  type Bucket = Omit<OnThisDayYear, 'artists' | 'songs'> & {
    artists: Map<string, OnThisDayEntry>;
    songs: Map<string, OnThisDayEntry>;
  };
  const buckets = new Map<string, Bucket>();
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
  for (const row of rows) {
    const localDay = local(row.occurred_at).day;
    // Local days never decrease, so nothing from the given year on can match.
    if (localDay.slice(0, 4) >= before) break;
    if (localDay.slice(5) !== monthDay) continue;
    let bucket = buckets.get(localDay);
    if (!bucket) {
      bucket = {
        year: Number(localDay.slice(0, 4)),
        day: localDay,
        events: 0,
        measured_ms: 0,
        measured_events: 0,
        artists: new Map(),
        songs: new Map(),
      };
      buckets.set(localDay, bucket);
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
  const top = (map: Map<string, OnThisDayEntry>) =>
    [...map.values()].sort(byListens).slice(0, TOP);
  return [...buckets.values()]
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
    const day = requested ?? data.local(clock()).day;
    const art = createStoryArtwork(catalog, artistProfileMap(db));
    const years = computeOnThisDayYears(
      rows,
      day,
      data.local,
      data.resolveArtist,
      data.keyForTrack,
      (row, artist, trackKey) => art.music(row, artist, trackKey),
    );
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
    };
  };
}
