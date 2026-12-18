import type { StoryAlbum, StoryValue } from '../shared/listening-stories';
import type { Filters } from '../shared/types';
import type { Analytics } from './explore/shared';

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
  const k = Math.floor(limit);
  if (!(k > 0)) return [];
  const top: T[] = [];
  for (const item of items) {
    if (top.length < k) {
      top.push(item);
      if (top.length === k) top.sort(compareByEvents);
      continue;
    }
    const last = top[k - 1];
    if (item.events < last.events) continue;
    if (item.events === last.events && item.key.localeCompare(last.key) >= 0) {
      continue;
    }
    let pos = k - 1;
    while (pos > 0) {
      const prev = top[pos - 1];
      if (
        item.events < prev.events ||
        (item.events === prev.events && item.key.localeCompare(prev.key) >= 0)
      ) {
        break;
      }
      top[pos] = prev;
      pos--;
    }
    top[pos] = item;
  }
  if (top.length < k) top.sort(compareByEvents);
  return top;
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
export const MAX_MONTHS = 240;
/** First month shown: the archive start, or the latest MAX_MONTHS months. */
export function monthWindow(first: string | null, last: string | null) {
  if (!first || !last) return null;
  const earliest = nextMonth(last.slice(0, 7), -(MAX_MONTHS - 1));
  return first.slice(0, 7) < earliest ? earliest : first.slice(0, 7);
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
  last: string,
) {
  return (
    (month === first?.slice(0, 7) && first !== month + '-01') ||
    (month === last.slice(0, 7) &&
      last !==
        new Date(Date.parse(nextMonth(month) + '-01') - 86400000)
          .toISOString()
          .slice(0, 10))
  );
}
