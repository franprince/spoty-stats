import { useMemo } from 'react';
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '../../api';
import type {
  CompactArchiveCoverage,
  CoverageYearSummary,
  YearCoverage,
} from '../../shared/explore';
import { createFormatterCache } from '../../shared/intl-cache';
import type { DashboardReport } from '../../shared/types';
import type { RecordedSpan } from '../filters/period-years';
import { yearTape, type YearTape } from './coverage-tape';
import { yearOf } from './format';

const ZERO_MONTHS = Array<number>(12).fill(0);
const offTapeSummary = (year: number): CoverageYearSummary => ({
  year,
  onTape: 0,
  recorded: 0,
  records: 0,
  monthOnTape: ZERO_MONTHS,
  monthRecorded: ZERO_MONTHS,
  gapCount: 0,
  longestGap: null,
});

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
  selectedYear: number | null,
) {
  const queryClient = useQueryClient();
  const timezone = source.timezone ?? source.report?.filters.timezone ?? 'UTC';
  const boundFirst =
    source.archive?.first_day ?? source.report?.coverage.first ?? null;
  const boundLast =
    source.archive?.last_day ?? source.report?.coverage.last ?? null;
  const summaryQueryKey = ['explore-coverage', timezone, 'compact'] as const;
  const summaryQuery = useQuery({
    queryKey: summaryQueryKey,
    queryFn: async ({ signal }) => {
      const compactParams = new URLSearchParams({ timezone, compact: '1' });
      if (
        !queryClient.getQueryData(summaryQueryKey) &&
        selectedYear !== null &&
        Number.isSafeInteger(selectedYear) &&
        selectedYear >= 1900 &&
        selectedYear <= 2100
      ) {
        compactParams.set('year', String(selectedYear));
      }
      const data = await api<CompactArchiveCoverage>(
        '/api/explore/coverage?' + compactParams,
        { signal },
      );
      if (data.year !== null) {
        queryClient.setQueryData<YearCoverage>(
          ['explore-coverage', timezone, data.year],
          {
            year: data.year,
            days: data.days,
            first: data.first,
            last: data.last,
          },
        );
      }
      return data;
    },
    enabled: active,
  });
  const answered = summaryQuery.data;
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

  const shown =
    selectedYear === null
      ? lastYear
      : Math.min(lastYear, Math.max(firstYear, selectedYear));
  const isInitialActiveYear =
    answered !== undefined &&
    (answered.year === null || shown === answered.year);
  const yearParams = new URLSearchParams({ timezone, year: String(shown) });
  const yearQuery = useQuery({
    queryKey: ['explore-coverage', timezone, shown],
    queryFn: ({ signal }) =>
      api<YearCoverage>('/api/explore/coverage?' + yearParams, { signal }),
    enabled: active && answered !== undefined && !isInitialActiveYear,
    placeholderData: keepPreviousData,
    staleTime: Infinity,
  });

  const summaries = useMemo<(CoverageYearSummary | null)[]>(() => {
    if (!answered) return years.map(() => null);
    const byYear = new Map(
      answered.yearSummaries.map((item) => [item.year, item]),
    );
    return years.map((item) => byYear.get(item) ?? offTapeSummary(item));
  }, [answered, years]);

  const loadedData = useMemo<YearCoverage | undefined>(() => {
    if (!answered) return undefined;
    if (isInitialActiveYear) {
      return {
        year: shown,
        first: answered.first,
        last: answered.last,
        days: answered.year === null ? [] : answered.days,
      };
    }
    return yearQuery.data;
  }, [answered, isInitialActiveYear, shown, yearQuery.data]);

  const activeTape = useMemo<YearTape | null>(
    () =>
      loadedData
        ? yearTape(loadedData.year, loadedData.days, first, last)
        : null,
    [loadedData, first, last],
  );

  const settled = summaryQuery.data !== undefined || summaryQuery.isError;
  const summaryError = summaryQuery.isError && !summaryQuery.isFetching;
  const summaryFeedback = {
    data: summaryQuery.data,
    error: summaryQuery.error ?? null,
    isFetching: summaryQuery.isFetching,
    isPaused: summaryQuery.isPaused,
    refetch: summaryQuery.refetch,
  };
  const loaded =
    isInitialActiveYear || !answered
      ? {
          data: loadedData,
          error: null,
          isError: false,
          isFetching: false,
          isPaused: false,
          isPlaceholderData: false,
          refetch: summaryQuery.refetch,
        }
      : {
          data: loadedData,
          error: yearQuery.error ?? null,
          isError: yearQuery.isError && !yearQuery.isFetching,
          isFetching: yearQuery.isFetching,
          isPaused: yearQuery.isPaused,
          isPlaceholderData: yearQuery.isPlaceholderData,
          refetch: yearQuery.refetch,
        };

  return {
    first,
    last,
    firstYear,
    lastYear,
    shown,
    years,
    summaries,
    activeTape,
    settled,
    summaryError,
    summaryFeedback,
    loaded,
  };
}
