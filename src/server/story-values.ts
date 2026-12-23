import type { StoryAlbum, StoryValue } from '../shared/listening-stories';
import type { Filters, Observation } from '../shared/types';
import type { Analytics } from './explore/shared';
import { topK } from './top-k';

const MS_PER_DAY = 86_400_000;

export function lowerBound(
  rows: readonly Pick<Observation, 'occurred_at'>[],
  target: number,
): number {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].occurred_at < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function upperBound(
  rows: readonly Pick<Observation, 'occurred_at'>[],
  target: number,
): number {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].occurred_at <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export type Values = Map<string, StoryValue>;
export const blank = (key: string, name: string): StoryValue => ({
  key,
  name,
  events: 0,
  measured_ms: 0,
  share: 0,
  time_share: 0,
});
export function add(
  map: Values,
  key: string,
  name: string,
  events: number,
  ms: number,
) {
  let v = map.get(key);
  if (!v) {
    v = blank(key, name);
    map.set(key, v);
  }
  v.events += events;
  v.measured_ms += ms;
}
function compareByEvents(
  a: { key: string; events: number },
  b: { key: string; events: number },
) {
  return b.events - a.events || a.key.localeCompare(b.key);
}
export function topKByEvents<T extends { key: string; events: number }>(
  items: Iterable<T>,
  limit: number,
): T[] {
  return topK(items, limit, compareByEvents);
}
export function topValues(
  map: Values,
  events: number,
  ms: number,
  limit: number,
): StoryValue[] {
  return topKByEvents(map.values(), limit).map((v) => ({
    ...v,
    share: events ? v.events / events : 0,
    time_share: ms ? v.measured_ms / ms : 0,
  }));
}
export function values(map: Values, events: number, ms: number): StoryValue[] {
  return [...map.values()]
    .map((v) => ({
      ...v,
      share: events ? v.events / events : 0,
      time_share: ms ? v.measured_ms / ms : 0,
    }))
    .sort(compareByEvents);
}
export const nextMonth = (month: string, delta = 1) => {
  const d = new Date(month + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
};
/**
 * UTC-padded [start, end) row bounds for a calendar month (YYYY-MM).
 * Padding by 24h on each side covers all IANA offsets (UTC-12 to UTC+14) and DST shifts.
 */
export function monthRowBounds(
  rows: readonly Pick<Observation, 'occurred_at'>[],
  month: string,
): { start: number; end: number } {
  const monthStartUtc = Date.parse(month + '-01T00:00:00Z');
  const nextMonthStartUtc = Date.parse(nextMonth(month) + '-01T00:00:00Z');
  if (!Number.isFinite(monthStartUtc) || !Number.isFinite(nextMonthStartUtc)) {
    return { start: 0, end: rows.length };
  }
  return {
    start: lowerBound(rows, monthStartUtc - MS_PER_DAY),
    end: upperBound(rows, nextMonthStartUtc + MS_PER_DAY),
  };
}
export const MAX_MONTHS = 240;
/** First month shown: the archive start, or the latest MAX_MONTHS months. */
export function monthWindow(first: string | null, last: string | null) {
  if (!first || !last) return null;
  const earliest = nextMonth(last.slice(0, 7), -(MAX_MONTHS - 1));
  return first.slice(0, 7) < earliest ? earliest : first.slice(0, 7);
}
export function windowMonths(
  start: string | null,
  last: string | null,
): string[] {
  const first = monthWindow(start, last);
  if (!first || !last) return [];
  const end = last.slice(0, 7);
  const months: string[] = [];
  for (let month = first; month <= end; month = nextMonth(month))
    months.push(month);
  return months;
}
export function loadStoryWindow(
  analytics: Pick<Analytics, 'exploreData'>,
  filters: Filters,
) {
  const data = analytics.exploreData(filters);
  const rows = data.rows;
  const first = rows.length ? data.local(rows[0].occurred_at).day : null;
  const last = rows.length ? data.local(rows.at(-1)!.occurred_at).day : null;
  const start = monthWindow(first, last);
  return { data, rows, first, last, start };
}
export function recordStoryAlbum(
  albums: Map<string, StoryAlbum>,
  albumLabels: Map<string, { name: string; artist: string }>,
  key: string,
  name: string,
  artist: string,
  ms: number,
) {
  let album = albums.get(key);
  if (!album) {
    album = {
      key,
      name,
      artist,
      image: null,
      events: 0,
      measured_ms: 0,
    };
    albums.set(key, album);
    albumLabels.set(key, { name, artist });
  }
  album.events++;
  album.measured_ms += ms;
}
/** Boundary months are partial unless the selection covers the whole month. */
export function isPartialMonth(
  month: string,
  first: string | null,
  last: string | null,
) {
  return (
    (month === first?.slice(0, 7) && first !== month + '-01') ||
    (month === last?.slice(0, 7) &&
      last !==
        new Date(Date.parse(nextMonth(month) + '-01') - 86400000)
          .toISOString()
          .slice(0, 10))
  );
}
export const MIN_SUPPORTED_MONTH_EVENTS = 40;
export const MIN_SUPPORTED_MONTH_ACTIVE_DAYS = 7;
export function isSupportedMonth(
  partial: boolean,
  events: number,
  activeDays: number,
): boolean {
  return (
    !partial &&
    events >= MIN_SUPPORTED_MONTH_EVENTS &&
    activeDays >= MIN_SUPPORTED_MONTH_ACTIVE_DAYS
  );
}
