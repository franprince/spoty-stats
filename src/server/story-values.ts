import type { StoryValue } from '../shared/listening-stories';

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
  const v = map.get(key) ?? blank(key, name);
  v.events += events;
  v.measured_ms += ms;
  map.set(key, v);
}
export function values(map: Values, events: number, ms: number): StoryValue[] {
  return [...map.values()]
    .map((v) => ({
      ...v,
      share: events ? v.events / events : 0,
      time_share: ms ? v.measured_ms / ms : 0,
    }))
    .sort((a, b) => b.events - a.events || a.key.localeCompare(b.key));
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
