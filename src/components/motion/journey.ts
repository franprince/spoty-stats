import type { Journey } from '../../shared/explore';

export function calendarJourney(months: Journey['months']) {
  if (!months.length) return [];
  const recorded = new Map(months.map((month) => [month.month, month.events]));
  const keys = [...recorded.keys()].sort();
  const start = keys[0].split('-').map(Number);
  const end = keys[keys.length - 1].split('-').map(Number);
  const result: Journey['months'] = [];
  for (
    let n = start[0] * 12 + start[1] - 1;
    n <= end[0] * 12 + end[1] - 1;
    n++
  ) {
    const month = `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`;
    result.push({ month, events: recorded.get(month) ?? 0 });
  }
  return result;
}
