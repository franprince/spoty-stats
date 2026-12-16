import type { Source } from '../../shared/types';
import { parseFilters } from '../analytics';
import type { Analytics } from './shared';

export type CoverageDayRecord = {
  day: string;
  total: number;
  sources: Record<Source, number>;
};

export type YearCoverage = {
  year: number;
  days: CoverageDayRecord[];
  first: string | null;
  last: string | null;
};

export type ArchiveCoverage = {
  first: string | null;
  last: string | null;
  years: Record<string, CoverageDayRecord[]>;
};

export function validateCoverageYear(year: number) {
  if (!Number.isSafeInteger(year) || year < 1900 || year > 2100)
    throw new Error('Invalid coverage year.');
  return year;
}

export function parseCoverageYear(params: URLSearchParams) {
  return validateCoverageYear(Number(params.get('year')));
}

export function parseOptionalCoverageYear(
  params: URLSearchParams,
): number | undefined {
  if (!params.has('year')) return undefined;
  return parseCoverageYear(params);
}

export function coverage(
  analytics: Analytics,
  timezone: string,
  year: number,
): YearCoverage;
export function coverage(
  analytics: Analytics,
  timezone: string,
  year?: undefined,
): ArchiveCoverage;
export function coverage(
  analytics: Analytics,
  timezone: string,
  year?: number,
): YearCoverage | ArchiveCoverage;
export function coverage(
  analytics: Analytics,
  timezone: string,
  year?: number,
): YearCoverage | ArchiveCoverage {
  if (year !== undefined) validateCoverageYear(year);
  const data = analytics.exploreData(
    parseFilters(new URLSearchParams({ timezone, content: 'all' })),
  );
  const local = data.local;
  const first = data.all.length ? local(data.all[0].occurred_at).day : null;
  const last = data.all.length ? local(data.all.at(-1)!.occurred_at).day : null;
  if (year !== undefined) {
    const prefix = String(year) + '-';
    const days = new Map<string, CoverageDayRecord>();
    for (const row of data.all) {
      const day = local(row.occurred_at).day;
      if (!day.startsWith(prefix)) continue;
      let item = days.get(day);
      if (!item) {
        item = {
          day,
          total: 0,
          sources: { extended: 0, standard: 0, recent: 0 },
        };
        days.set(day, item);
      }
      item.total++;
      item.sources[row.source]++;
    }
    return {
      year,
      days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)),
      first,
      last,
    };
  }
  const byYear = new Map<string, Map<string, CoverageDayRecord>>();
  for (const row of data.all) {
    const day = local(row.occurred_at).day;
    const yearKey = day.slice(0, 4);
    let yearDays = byYear.get(yearKey);
    if (!yearDays) {
      yearDays = new Map();
      byYear.set(yearKey, yearDays);
    }
    let item = yearDays.get(day);
    if (!item) {
      item = {
        day,
        total: 0,
        sources: { extended: 0, standard: 0, recent: 0 },
      };
      yearDays.set(day, item);
    }
    item.total++;
    item.sources[row.source]++;
  }
  const years: Record<string, CoverageDayRecord[]> = {};
  if (first && last) {
    const startYear = Number(first.slice(0, 4));
    const endYear = Number(last.slice(0, 4));
    for (let y = startYear; y <= endYear; y++) {
      const key = String(y);
      const yearDays = byYear.get(key);
      years[key] = yearDays
        ? [...yearDays.values()].sort((a, b) => a.day.localeCompare(b.day))
        : [];
    }
  }
  return { first, last, years };
}
