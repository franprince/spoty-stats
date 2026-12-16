import type { Observation, WeeklyFavorite } from '../../shared/types';
import type { artistResolver } from '../artists';
import { calendar, shiftDay } from './calendar';

export const WEEKLY_FAVORITES_DEFAULT_LIMIT = 12;
export const WEEKLY_FAVORITES_MAX_LIMIT = 12;

export type WeeklyBucketItem = Omit<
  WeeklyFavorite,
  'week' | 'daily' | 'tied_tracks'
> & {
  days: Map<string, number>;
};

export type WeeklyBuckets = Map<string, Map<string, WeeklyBucketItem>>;

export function parseWeeklyFavoritesRequest(params: URLSearchParams): {
  limit: number;
  fullFirst: boolean;
} {
  const rawLimit = params.get('limit');
  let limit = WEEKLY_FAVORITES_DEFAULT_LIMIT;
  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit))
      throw new Error('Weekly favorites limit must be between 1 and 12.');
    limit = Number(rawLimit);
    if (limit < 1 || limit > WEEKLY_FAVORITES_MAX_LIMIT)
      throw new Error('Weekly favorites limit must be between 1 and 12.');
  }
  const rawFullFirst = params.get('full_first') ?? '0';
  if (rawFullFirst !== '0' && rawFullFirst !== '1')
    throw new Error('Invalid weekly favorites full_first option.');
  return { limit, fullFirst: rawFullFirst === '1' };
}

export function weekStart(day: string): string {
  const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
  return shiftDay(day, -((weekday + 6) % 7));
}

export function isFullWeek(
  week: string,
  firstDay: string,
  lastDay: string,
): boolean {
  return week >= firstDay && shiftDay(week, 6) <= lastDay;
}

export function addWeeklyRow(
  weeks: WeeklyBuckets,
  week: string,
  day: string,
  row: Observation,
  key: string,
  artistKey: string,
  preferIncomingMetadata = false,
): void {
  let items = weeks.get(week);
  if (!items) {
    items = new Map();
    weeks.set(week, items);
  }
  let item = items.get(key);
  if (!item) {
    item = {
      key,
      title: row.title,
      artist: row.artist,
      artist_key: artistKey,
      album: row.album,
      music: row.content_type === 'music',
      count: 0,
      days: new Map<string, number>(),
    };
    items.set(key, item);
  } else if (preferIncomingMetadata) {
    // When scanning newest-to-oldest, earlier rows overwrite metadata so the
    // final entry matches the earliest row in the week just like a forward scan.
    item.title = row.title;
    item.artist = row.artist;
    item.artist_key = artistKey;
    item.album = row.album;
    item.music = row.content_type === 'music';
  }
  item.count++;
  item.days.set(day, (item.days.get(day) || 0) + 1);
}

export function finalizeWeeklyBucket(
  week: string,
  items: Map<string, WeeklyBucketItem>,
  firstDay: string,
  lastDay: string,
): WeeklyFavorite {
  const ordered = [...items.values()].sort(
    (a, b) =>
      b.count - a.count ||
      a.title.localeCompare(b.title) ||
      a.key.localeCompare(b.key),
  );
  const { days: trackDays, ...winner } = ordered[0];
  return {
    week,
    ...winner,
    tied_tracks: ordered.filter((item) => item.count === winner.count).length,
    daily: Array.from({ length: 7 }, (_, i) => {
      const date = shiftDay(week, i);
      return {
        date,
        count: trackDays.get(date) || 0,
        in_period: date >= firstDay && date <= lastDay,
      };
    }),
  };
}

export function buildWeeklyFavorites({
  rows,
  local,
  from,
  to,
  keyForTrack,
  resolveArtist,
  limit = WEEKLY_FAVORITES_DEFAULT_LIMIT,
  fullFirst = false,
}: {
  rows: Observation[];
  local: ReturnType<typeof calendar>;
  from: string | null;
  to: string | null;
  keyForTrack: (row: Observation) => string;
  resolveArtist: ReturnType<typeof artistResolver>;
  limit?: number;
  fullFirst?: boolean;
}): WeeklyFavorite[] {
  if (!rows.length) return [];
  const firstDay = from || local(rows[0].occurred_at).day;
  const lastDay = to || local(rows[rows.length - 1].occurred_at).day;
  const weeks: WeeklyBuckets = new Map();
  let fullWeeks = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    const day = local(row.occurred_at).day;
    const week = weekStart(day);
    if (!weeks.has(week)) {
      if (fullFirst ? fullWeeks >= limit : weeks.size >= limit) break;
      if (isFullWeek(week, firstDay, lastDay)) fullWeeks++;
    }
    const artist = resolveArtist(row);
    addWeeklyRow(weeks, week, day, row, keyForTrack(row), artist.key, true);
  }
  const all = [...weeks.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([week, items]) =>
      finalizeWeeklyBucket(week, items, firstDay, lastDay),
    );
  if (fullFirst) {
    const full = all.filter((item) => item.daily.every((day) => day.in_period));
    return (full.length ? full : all).slice(0, limit);
  }
  return all.slice(0, limit);
}
