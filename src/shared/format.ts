import { isValidIsoDate } from './calendar';
import { createFormatterCache } from './intl-cache';

const ISO_MONTH_RE = /^\d{4}-\d{2}$/;
const BYTE_UNITS = ['B', 'KB', 'MB', 'GB'] as const;

type DateFormatKind =
  'date' | 'month-day' | 'month-short' | 'month-long' | 'utc-datetime';

const dateFormatters = createFormatterCache<
  DateFormatKind,
  Intl.DateTimeFormat
>((kind) => {
  switch (kind) {
    case 'date':
      return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
    case 'month-day':
      return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      });
    case 'month-short':
      return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    case 'month-long':
      return new Intl.DateTimeFormat('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
    case 'utc-datetime':
      return new Intl.DateTimeFormat('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        timeZone: 'UTC',
        timeZoneName: 'short',
      });
  }
});

const numberFormatters = createFormatterCache<0 | 1, Intl.NumberFormat>(
  (maximumFractionDigits) =>
    new Intl.NumberFormat('en-US', { maximumFractionDigits }),
);

/** Formats a `YYYY-MM-DD` local calendar date in UTC, e.g. `Jan 1, 2025`. */
export function formatCalendarDate(value: string): string {
  if (!isValidIsoDate(value)) return value;
  return dateFormatters.get('date').format(new Date(`${value}T12:00:00Z`));
}

/** Formats a `YYYY-MM-DD` local calendar date without year in UTC, e.g. `Jan 1`. */
export function formatCalendarMonthDay(value: string): string {
  if (!isValidIsoDate(value)) return value;
  return dateFormatters.get('month-day').format(new Date(`${value}T12:00:00Z`));
}

/** Formats a `YYYY-MM` local calendar month in UTC, e.g. `Jan 2022` or `January 2022`. */
export function formatCalendarMonth(
  value: string,
  style: 'short' | 'long' = 'short',
): string {
  if (!ISO_MONTH_RE.test(value) || !isValidIsoDate(`${value}-01`)) return value;
  return dateFormatters
    .get(style === 'long' ? 'month-long' : 'month-short')
    .format(new Date(`${value}-15T12:00:00Z`));
}

/**
 * Formats bounded or open-ended `YYYY-MM-DD` calendar date ranges in UTC.
 * Omits the repeated year when both bounds fall in the same calendar year so
 * single-line SVG poster headers stay concise.
 */
export function formatDateRange(
  from?: string | null,
  to?: string | null,
  fallback = 'All recorded history',
): string {
  if (from && to) {
    if (from === to) return formatCalendarDate(from);
    if (
      isValidIsoDate(from) &&
      isValidIsoDate(to) &&
      from.slice(0, 4) === to.slice(0, 4)
    ) {
      return `${formatCalendarMonthDay(from)} – ${formatCalendarDate(to)}`;
    }
    return `${formatCalendarDate(from)} – ${formatCalendarDate(to)}`;
  }
  if (from) return `Since ${formatCalendarDate(from)}`;
  if (to) return `Through ${formatCalendarDate(to)}`;
  return fallback;
}

/** Formats an ISO timestamp in UTC, e.g. `Jan 1, 2099, 12:00 UTC`. */
export function formatUtcDateTime(value: string): string {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return dateFormatters.get('utc-datetime').format(new Date(parsed));
}

/** Formats a byte count into human-readable units (`B`, `KB`, `MB`, `GB`). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024;
    unitIndex++;
  }
  if (
    unitIndex > 0 &&
    Math.round(value * 10) / 10 >= 1024 &&
    unitIndex < BYTE_UNITS.length - 1
  ) {
    value /= 1024;
    unitIndex++;
  }
  const formatter = numberFormatters.get(unitIndex === 0 ? 0 : 1);
  return `${formatter.format(unitIndex === 0 ? Math.round(value) : value)} ${BYTE_UNITS[unitIndex]}`;
}
