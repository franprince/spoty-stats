const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;
const BUCKET_MS = 900_000;
const DST_DAY = Number.NaN;

function twoGenerationCache<K, V>(maxEntries: number) {
  const generationLimit = Math.max(1, Math.floor(maxEntries / 2));
  let current = new Map<K, V>();
  let previous = new Map<K, V>();
  const set = (key: K, value: V) => {
    if (current.size >= generationLimit) {
      previous = current;
      current = new Map();
    }
    current.set(key, value);
  };
  const get = (key: K): V | undefined => {
    let value = current.get(key);
    if (value !== undefined) return value;
    value = previous.get(key);
    if (value !== undefined) {
      set(key, value);
      return value;
    }
    return undefined;
  };
  return { get, set };
}

function formatUtcDay(dayIndex: number) {
  return new Date(dayIndex * MS_PER_DAY).toISOString().slice(0, 10);
}

function formatParts(format: Intl.DateTimeFormat, timestamp: number) {
  let year = '';
  let month = '';
  let day = '';
  let hour = '';
  let minute = '';
  for (const part of format.formatToParts(timestamp)) {
    switch (part.type) {
      case 'year':
        year = part.value;
        break;
      case 'month':
        month = part.value;
        break;
      case 'day':
        day = part.value;
        break;
      case 'hour':
        hour = part.value;
        break;
      case 'minute':
        minute = part.value;
        break;
    }
  }
  return { year, month, day, hour, minute };
}

function offsetMinutesAt(format: Intl.DateTimeFormat, timestamp: number) {
  const parts = formatParts(format, timestamp);
  const localUtcMs = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
  );
  const utcMinuteMs = Math.floor(timestamp / MS_PER_MINUTE) * MS_PER_MINUTE;
  return (localUtcMs - utcMinuteMs) / MS_PER_MINUTE;
}

export function calendar(timezone: string, maxEntries = 32000) {
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const dayLabels = twoGenerationCache<number, string>(maxEntries);
  const dayLabel = (dayIndex: number) => {
    let label = dayLabels.get(dayIndex);
    if (label === undefined) {
      label = formatUtcDay(dayIndex);
      dayLabels.set(dayIndex, label);
    }
    return label;
  };
  if (format.resolvedOptions().timeZone === 'UTC') {
    return (timestamp: number) => {
      const dayIndex = Math.floor(timestamp / MS_PER_DAY);
      const hour = Math.floor(
        (timestamp - dayIndex * MS_PER_DAY) / MS_PER_HOUR,
      );
      return { day: dayLabel(dayIndex), hour };
    };
  }
  const dayOffsets = twoGenerationCache<number, number>(maxEntries);
  const buckets = twoGenerationCache<number, { day: string; hour: number }>(
    maxEntries,
  );
  return (timestamp: number) => {
    const utcDayIndex = Math.floor(timestamp / MS_PER_DAY);
    let offset = dayOffsets.get(utcDayIndex);
    if (offset === undefined) {
      const utcDayStart = utcDayIndex * MS_PER_DAY;
      const startOffset = offsetMinutesAt(format, utcDayStart);
      const endOffset = offsetMinutesAt(format, utcDayStart + MS_PER_DAY - 1);
      offset = startOffset === endOffset ? startOffset : DST_DAY;
      dayOffsets.set(utcDayIndex, offset);
    }
    if (!Number.isNaN(offset)) {
      const shifted = timestamp + offset * MS_PER_MINUTE;
      const localDayIndex = Math.floor(shifted / MS_PER_DAY);
      const hour = Math.floor(
        (shifted - localDayIndex * MS_PER_DAY) / MS_PER_HOUR,
      );
      return { day: dayLabel(localDayIndex), hour };
    }
    // 15-minute buckets handle half/quarter-hour timezone offsets and DST transitions.
    const bucket = Math.floor(timestamp / BUCKET_MS);
    let result = buckets.get(bucket);
    if (result !== undefined) return result;
    const parts = formatParts(format, timestamp);
    result = {
      day: `${parts.year}-${parts.month}-${parts.day}`,
      hour: Number(parts.hour),
    };
    buckets.set(bucket, result);
    return result;
  };
}

const sharedCalendars = twoGenerationCache<string, ReturnType<typeof calendar>>(
  16,
);

export function sharedCalendar(timezone: string) {
  let local = sharedCalendars.get(timezone);
  if (local === undefined) {
    local = calendar(timezone);
    sharedCalendars.set(timezone, local);
  }
  return local;
}
export function shiftDay(day: string, amount: number) {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}
export function monthsBefore(day: string, months: number) {
  const date = new Date(day + 'T12:00:00Z');
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const last = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(originalDay, last));
  return date.toISOString().slice(0, 10);
}
export function formatLocalDay(
  timezone: string,
  timestamp = Date.now(),
): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(timestamp);
}
export const sixMonthsBefore = (day: string) => monthsBefore(day, 6);
