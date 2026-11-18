import type { CatalogKind, Ranking } from '../../shared/types';
import { hours, number } from '../../api';

export type PanelProps = {
  query: string;
  timezone: string;
  /** False while the monthly timeline is still loading, so it always goes first. */
  ready: boolean;
};
export type PanelDetail = { kind: CatalogKind; item: Ranking; query: string };

/** Home panels read full history: only the timezone and content filters apply. */
export function panelQuery(query: string) {
  const params = new URLSearchParams(query);
  return new URLSearchParams({
    content: params.get('content') || 'music',
    timezone: params.get('timezone') || 'UTC',
  }).toString();
}
/** Scope entity details to full history, or to one local day of it. */
export const historyQuery = (base: string, day?: string) =>
  day ? `${base}&range=custom&from=${day}&to=${day}` : `${base}&range=all`;
export const contentLabel = (content: string | null) =>
  ({
    music: 'Music',
    podcast: 'Podcasts',
    audiobook: 'Audiobooks',
    all: 'All content',
    unknown: 'Unidentified content',
  })[content ?? 'music'] ?? 'Music';
export const listens = (n: number) =>
  `${number(n)} ${n === 1 ? 'listen' : 'listens'}`;
/** Measured time only. No measured listens means unknown, never zero. */
export const measuredTime = (ms: number, measuredEvents: number) =>
  measuredEvents === 0
    ? 'measured time unknown'
    : ms < 3600000
      ? `${number(Math.round(ms / 60000))} measured min`
      : `${hours(ms)} measured hours`;
export const ranking = (row: {
  key: string;
  name: string;
  artist?: string;
  events?: number;
  measured_ms?: number;
  measured_events?: number;
}): Ranking => ({
  key: row.key,
  name: row.name,
  artist: row.artist ?? '',
  uri: null,
  count: row.events ?? 0,
  measured_ms: row.measured_ms ?? 0,
  measured_events: row.measured_events ?? 0,
  first_observed: '',
});

const leap = (year: number) =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const pad = (n: number) => String(n).padStart(2, '0');
/** Step through the 366 month-and-day labels of a leap year, wrapping at the ends. */
export function shiftMonthDay(monthDay: string, amount: number) {
  const [month, day] = monthDay.split('-').map(Number);
  const date = new Date(Date.UTC(2024, month - 1, day + amount));
  return `${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}
/**
 * The date to request for a month-and-day seen from `year`. 29 February is
 * requested in the next leap year, which has the same earlier years.
 */
export function dayIn(year: number, monthDay: string) {
  if (monthDay === '02-29') while (!leap(year)) year++;
  return `${year}-${monthDay}`;
}
const monthDayFormat = new Intl.DateTimeFormat('en', {
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});
const weekdayFormat = new Intl.DateTimeFormat('en', {
  weekday: 'long',
  timeZone: 'UTC',
});
const dayFormat = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});
const utc = (day: string) => new Date(day + 'T00:00:00Z');
/** Days are local calendar labels already, so format them in UTC. */
export const monthDayName = (monthDay: string) =>
  monthDayFormat.format(utc('2024-' + monthDay));
export const weekday = (day: string) => weekdayFormat.format(utc(day));
export const dayName = (day: string) => dayFormat.format(utc(day));
