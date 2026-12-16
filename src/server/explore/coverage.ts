import type { Source } from '../../shared/types';
import { calendar, parseFilters } from '../analytics';
import type { Analytics } from './shared';

export function validateCoverageYear(year: number) {
  if (!Number.isSafeInteger(year) || year < 1900 || year > 2100)
    throw new Error('Invalid coverage year.');
  return year;
}

export function parseCoverageYear(params: URLSearchParams) {
  return validateCoverageYear(Number(params.get('year')));
}

export function coverage(analytics: Analytics, timezone: string, year: number) {
  validateCoverageYear(year);
  const local = calendar(timezone);
  const data = analytics.exploreData(
    parseFilters(new URLSearchParams({ timezone, content: 'all' })),
  );
  const days = new Map<
    string,
    { day: string; total: number; sources: Record<Source, number> }
  >();
  for (const row of data.all) {
    const day = local(row.occurred_at).day;
    if (!day.startsWith(String(year) + '-')) continue;
    const item = days.get(day) ?? {
      day,
      total: 0,
      sources: { extended: 0, standard: 0, recent: 0 },
    };
    item.total++;
    item.sources[row.source]++;
    days.set(day, item);
  }
  return {
    year,
    days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
    first: data.all.length ? local(data.all[0].occurred_at).day : null,
    last: data.all.length ? local(data.all.at(-1)!.occurred_at).day : null,
  };
}
