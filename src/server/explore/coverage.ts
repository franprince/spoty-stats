import type { Observation, Source } from '../../shared/types';
import { parseFilters } from '../analytics';
import type { Analytics } from './shared';

export type CoverageDayRecord = {
  day: string;
  total: number;
  sources: Record<Source, number>;
};

export type CoverageGap = {
  from: string;
  to: string;
  days: number;
};

export type CoverageYearSummary = {
  year: number;
  onTape: number;
  recorded: number;
  records: number;
  monthOnTape: number[];
  monthRecorded: number[];
  gapCount: number;
  longestGap: CoverageGap | null;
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

export type CompactArchiveCoverage = {
  first: string | null;
  last: string | null;
  year: number | null;
  days: CoverageDayRecord[];
  yearSummaries: CoverageYearSummary[];
};

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function daysInMonth(year: number, month: number): number {
  if (
    month === 1 &&
    ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0)
  ) {
    return 29;
  }
  return MONTH_DAYS[month];
}

function pad2(value: number): string {
  return value < 10 ? '0' + value : String(value);
}

function formatDay(year: number, month: number, day: number): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)}`;
}

function parseDayCode(day: string): number {
  const y =
    (day.charCodeAt(0) - 48) * 1000 +
    (day.charCodeAt(1) - 48) * 100 +
    (day.charCodeAt(2) - 48) * 10 +
    (day.charCodeAt(3) - 48);
  const m = (day.charCodeAt(5) - 48) * 10 + (day.charCodeAt(6) - 48) - 1;
  const d = (day.charCodeAt(8) - 48) * 10 + (day.charCodeAt(9) - 48);
  return y * 10000 + m * 100 + d;
}

function lowerBound(rows: readonly Observation[], target: number): number {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].occurred_at < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function upperBound(rows: readonly Observation[], target: number): number {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].occurred_at <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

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

export function parseCoverageCompact(params: URLSearchParams): boolean {
  const raw = params.get('compact');
  if (raw === null || raw === '' || raw === '0' || raw === 'false')
    return false;
  if (raw === '1' || raw === 'true') return true;
  throw new Error('Invalid coverage mode.');
}

export function coverageCompact(
  analytics: Analytics,
  timezone: string,
): CompactArchiveCoverage {
  const data = analytics.exploreData(
    parseFilters(new URLSearchParams({ timezone, content: 'all' })),
  );
  const all = data.all;
  if (!all.length) {
    return { first: null, last: null, year: null, days: [], yearSummaries: [] };
  }
  const local = data.local;
  const first = local(all[0].occurred_at).day;
  const last = local(all.at(-1)!.occurred_at).day;
  const firstCode = parseDayCode(first);
  const lastCode = parseDayCode(last);
  const startYear = Math.floor(firstCode / 10000);
  const endYear = Math.floor(lastCode / 10000);
  const activeYear = endYear;
  const yearCount = endYear - startYear + 1;

  const recordedBits: Uint8Array[] = Array.from(
    { length: yearCount },
    () => new Uint8Array(372),
  );
  const yearRecords = new Float64Array(yearCount);
  const activeDays = new Map<string, CoverageDayRecord>();

  for (let i = 0; i < all.length; i++) {
    const row = all[i];
    const day = local(row.occurred_at).day;
    const y =
      (day.charCodeAt(0) - 48) * 1000 +
      (day.charCodeAt(1) - 48) * 100 +
      (day.charCodeAt(2) - 48) * 10 +
      (day.charCodeAt(3) - 48);
    const m = (day.charCodeAt(5) - 48) * 10 + (day.charCodeAt(6) - 48) - 1;
    const d = (day.charCodeAt(8) - 48) * 10 + (day.charCodeAt(9) - 48);
    const yi = y - startYear;
    if (yi >= 0 && yi < yearCount) {
      yearRecords[yi]++;
      recordedBits[yi][m * 31 + (d - 1)] = 1;
    }
    if (y === activeYear) {
      let item = activeDays.get(day);
      if (!item) {
        item = {
          day,
          total: 0,
          sources: { extended: 0, standard: 0, recent: 0 },
        };
        activeDays.set(day, item);
      }
      item.total++;
      item.sources[row.source]++;
    }
  }

  const yearSummaries: CoverageYearSummary[] = new Array(yearCount);
  for (let yi = 0; yi < yearCount; yi++) {
    const y = startYear + yi;
    const bits = recordedBits[yi];
    const monthOnTape = new Array<number>(12);
    const monthRecorded = new Array<number>(12);
    let yOnTape = 0;
    let yRecorded = 0;
    let gapCount = 0;
    let curGapDays = 0;
    let curGapStartM = 0;
    let curGapStartD = 0;
    let bestGapDays = 0;
    let bestStartM = 0;
    let bestStartD = 0;
    let bestEndM = 0;
    let bestEndD = 0;

    for (let m = 0; m < 12; m++) {
      const length = daysInMonth(y, m);
      const baseIndex = m * 31;
      const monthCodeBase = y * 10000 + m * 100;
      let mOnTape = 0;
      let mRecorded = 0;
      for (let d = 1; d <= length; d++) {
        const isRec = bits[baseIndex + (d - 1)] === 1;
        const code = monthCodeBase + d;
        if (isRec) {
          mOnTape++;
          mRecorded++;
          curGapDays = 0;
        } else if (code >= firstCode && code <= lastCode) {
          mOnTape++;
          if (code > firstCode && code < lastCode) {
            if (curGapDays === 0) {
              gapCount++;
              curGapStartM = m;
              curGapStartD = d;
            }
            curGapDays++;
            if (curGapDays > bestGapDays) {
              bestGapDays = curGapDays;
              bestStartM = curGapStartM;
              bestStartD = curGapStartD;
              bestEndM = m;
              bestEndD = d;
            }
          } else {
            curGapDays = 0;
          }
        } else {
          curGapDays = 0;
        }
      }
      monthOnTape[m] = mOnTape;
      monthRecorded[m] = mRecorded;
      yOnTape += mOnTape;
      yRecorded += mRecorded;
    }

    yearSummaries[yi] = {
      year: y,
      onTape: yOnTape,
      recorded: yRecorded,
      records: yearRecords[yi],
      monthOnTape,
      monthRecorded,
      gapCount,
      longestGap:
        bestGapDays > 0
          ? {
              from: formatDay(y, bestStartM, bestStartD),
              to: formatDay(y, bestEndM, bestEndD),
              days: bestGapDays,
            }
          : null,
    };
  }

  return {
    first,
    last,
    year: activeYear,
    days: [...activeDays.values()].sort((a, b) => a.day.localeCompare(b.day)),
    yearSummaries,
  };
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
    const start = lowerBound(data.all, Date.UTC(year - 1, 11, 30));
    const end = upperBound(data.all, Date.UTC(year + 1, 0, 2));
    for (let i = start; i < end; i++) {
      const row = data.all[i];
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
