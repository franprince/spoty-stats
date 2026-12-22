import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api';
import { createFormatterCache } from '../../shared/intl-cache';
import type { DashboardReport } from '../../shared/types';
import type { RecordedSpan } from '../filters/period-years';
import { yearTape, type CoverageDay, type YearTape } from './coverage-tape';
import { yearOf } from './format';

type ArchiveCoverage = {
  first: string | null;
  last: string | null;
  years: Record<string, CoverageDay[]>;
};

const day10 = (value: string | null | undefined) => value?.slice(0, 10) || null;
/** Every year from `last` down to `first`, newest first. */
const span = (first: number, last: number) =>
  Array.from({ length: Math.max(1, last - first + 1) }, (_, i) => last - i);
const yearFormat = createFormatterCache(
  (timeZone: string) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
    }),
);

/**
 * The years an instant can fall in: its UTC year and its local year in
 * `timezone`, the way the server counts days (or the years either side, if
 * the zone can't be read here). Local YYYY-MM-DD bounds already belong to
 * `timezone`.
 */
function yearsOf(instant: string | null, timezone: string) {
  const utc = yearOf(instant);
  if (!instant || /^\d{4}-\d{2}-\d{2}$/.test(instant)) return [utc];
  try {
    const local = Number(yearFormat.get(timezone).format(new Date(instant)));
    if (Number.isInteger(local)) return [utc, local];
  } catch {
    // An unknown zone: ask for the years either side as well.
  }
  return [utc - 1, utc, utc + 1];
}

export function useCoverageYears(
  source: {
    report?: DashboardReport;
    archive?: RecordedSpan;
    timezone?: string;
  },
  active: boolean,
) {
  const timezone = source.timezone ?? source.report?.filters.timezone ?? 'UTC';
  const boundFirst =
    source.archive?.first_day ?? source.report?.coverage.first ?? null;
  const boundLast =
    source.archive?.last_day ?? source.report?.coverage.last ?? null;
  const params = new URLSearchParams({ timezone });
  const query = useQuery({
    queryKey: ['explore-coverage', params.toString()],
    queryFn: () => api<ArchiveCoverage>('/api/explore/coverage?' + params),
    enabled: active,
  });
  const answered = query.data;
  const initialYear = Math.max(...yearsOf(boundLast, timezone));
  const { first, last, firstYear, lastYear, years } = useMemo(() => {
    const first = day10(answered ? answered.first : boundFirst);
    const last = day10(answered ? answered.last : boundLast);
    const own: [number, number] | null =
      answered?.first && answered.last
        ? [yearOf(answered.first), yearOf(answered.last)]
        : null;
    const firstYear = own?.[0] ?? Math.min(...yearsOf(boundFirst, timezone));
    const lastYear = own?.[1] ?? Math.max(...yearsOf(boundLast, timezone));
    return {
      first,
      last,
      firstYear,
      lastYear,
      years: span(firstYear, lastYear),
    };
  }, [answered, boundFirst, boundLast, timezone]);

  const tapes = useMemo<(YearTape | null)[]>(
    () =>
      years.map((item) =>
        answered
          ? yearTape(item, answered.years[String(item)] ?? [], first, last)
          : null,
      ),
    [answered, first, last, years],
  );

  const settled = query.data !== undefined || query.isError;
  const queryOf = (item: number) => ({
    data: answered
      ? {
          year: item,
          first: answered.first,
          last: answered.last,
          days: answered.years[String(item)] ?? [],
        }
      : undefined,
    error: query.error,
    isError: query.isError && !query.isFetching,
    isFetching: query.isFetching,
    isPaused: query.isPaused,
    refetch: query.refetch,
  });

  return {
    initialYear,
    first,
    last,
    firstYear,
    lastYear,
    years,
    tapes,
    settled,
    queryOf,
  };
}
