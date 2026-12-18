import type {
  CatalogKind,
  EntityDetailItem,
  Filters,
} from '../../shared/types';
import type { RecordedSpan } from '../filters/period-years';
import { isLeapYear } from '../../shared/calendar';
import { hours, number } from '../../api';
export { MONTHS } from '../../shared/calendar';
export { listens } from '../../api';

export type PanelProps = {
  query: string;
  filters?: Filters;
  archive?: RecordedSpan;
  timezone: string;
  archiveEmpty?: boolean;
  onOpenImport?: () => void;
  onAllHistory?: () => void;
  onAnchorLatest?: () => void;
  onClearMinimumMs?: () => void;
  onShowAllMusic?: () => void;
  onResetFilters?: () => void;
};
export type PanelDetail = {
  kind: CatalogKind;
  item: EntityDetailItem;
  query: string;
};

/**
 * Scope entity details to the selection as it is, or to one local day of it:
 * the day replaces the period and keeps every other filter.
 */
export function historyQuery(base: string, day?: string) {
  if (!day) return base;
  const params = new URLSearchParams(base);
  for (const name of ['range', 'from', 'to']) params.delete(name);
  params.set('range', 'custom');
  params.set('from', day);
  params.set('to', day);
  return params.toString();
}
export const contentLabel = (content: string | null) =>
  ({
    music: 'Music',
    podcast: 'Podcasts',
    audiobook: 'Audiobooks',
    all: 'All content',
    unknown: 'Unidentified content',
  })[content ?? 'music'] ?? 'Music';
/** Measured time only. No measured listens means unknown, never zero. */
export const measuredTime = (ms: number, measuredEvents: number) =>
  measuredEvents === 0
    ? 'measured time unknown'
    : ms < 3600000
      ? `${number(Math.round(ms / 60000))} measured min`
      : `${hours(ms)} measured hours`;

const pad = (n: number) => String(n).padStart(2, '0');
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
/** Maximum valid day for a 1-indexed month (February includes leap day 29). */
export const daysInMonth = (month: number) =>
  MONTH_DAYS[Math.min(12, Math.max(1, month)) - 1];
/** Format a 1-indexed month and day as `MM-DD`, clamping day to the month. */
export const formatMonthDay = (month: number, day: number) => {
  const m = Math.min(12, Math.max(1, month));
  const d = Math.min(daysInMonth(m), Math.max(1, day));
  return `${pad(m)}-${pad(d)}`;
};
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
  if (monthDay === '02-29') while (!isLeapYear(year)) year++;
  return `${year}-${monthDay}`;
}
const monthDayFormat = new Intl.DateTimeFormat('en', {
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});
const shortMonthDayFormat = new Intl.DateTimeFormat('en', {
  month: 'short',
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
export const shortMonthDayName = (monthDay: string) =>
  shortMonthDayFormat.format(utc('2024-' + monthDay));
export const weekday = (day: string) => weekdayFormat.format(utc(day));
export const dayName = (day: string) => dayFormat.format(utc(day));
