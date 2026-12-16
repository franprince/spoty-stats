export function calendar(timezone: string, maxEntries = 32000) {
  const format = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  });
  const generationLimit = Math.max(1, Math.floor(maxEntries / 2));
  let current = new Map<number, { day: string; hour: number }>();
  let previous = new Map<number, { day: string; hour: number }>();
  const set = (bucket: number, value: { day: string; hour: number }) => {
    if (current.size >= generationLimit) {
      previous = current;
      current = new Map();
    }
    current.set(bucket, value);
  };
  return (timestamp: number) => {
    // 15-minute buckets also handle half/quarter-hour timezone offsets and DST transitions.
    const bucket = Math.floor(timestamp / 900000);
    let result = current.get(bucket);
    if (result) return result;
    result = previous.get(bucket);
    if (result) {
      set(bucket, result);
      return result;
    }
    const parts = Object.fromEntries(
      format.formatToParts(timestamp).map((p) => [p.type, p.value]),
    );
    result = {
      day: `${parts.year}-${parts.month}-${parts.day}`,
      hour: Number(parts.hour),
    };
    set(bucket, result);
    return result;
  };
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
export const sixMonthsBefore = (day: string) => monthsBefore(day, 6);
