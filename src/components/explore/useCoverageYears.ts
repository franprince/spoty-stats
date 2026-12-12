import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { api } from '../../api';
import type { DashboardReport } from '../../shared/types';
import { yearTape, type CoverageDay, type YearTape } from './coverage-tape';
import { yearOf } from './format';
type Coverage = {
  year: number;
  first: string | null;
  last: string | null;
  days: CoverageDay[];
};
/**
 * Years read at once. The analytics service takes nine calculations at a
 * time, for the whole app, and answers any more "busy"; a long archive has
 * more years than that.
 */
const YEARS_AT_ONCE = 4;
/** Runs at most `limit` of the reads it is given at once, in the order asked. */
function turns(limit: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(read: () => Promise<T>): Promise<T> => {
    // A read that waited is handed its slot by the one that finished.
    if (running < limit) running++;
    else await new Promise<void>((turn) => waiting.push(turn));
    try {
      return await read();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}
const day10 = (value: string | null | undefined) => value?.slice(0, 10) || null;
/** Every year from `last` down to `first`, newest first. */
const span = (first: number, last: number) =>
  Array.from({ length: Math.max(1, last - first + 1) }, (_, i) => last - i);
/**
 * The years an instant can fall in: its UTC year and its local year in
 * `timezone`, the way the server counts days (or the years either side, if
 * the zone can't be read here).
 */
function yearsOf(instant: string | null, timezone: string) {
  const utc = yearOf(instant);
  if (!instant) return [utc];
  try {
    const local = Number(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: timezone,
        year: 'numeric',
      }).format(new Date(instant)),
    );
    if (Number.isInteger(local)) return [utc, local];
  } catch {
    // An unknown zone: ask for the years either side as well.
  }
  return [utc - 1, utc, utc + 1];
}
export function useCoverageYears(report: DashboardReport, active: boolean) {
  const timezone = report.filters.timezone;
  // The report's first and last are UTC instants; the tape runs between the
  // archive's local days. Ask for every year either could fall in, and for
  // the archive's own years once an answer says them.
  const reportFirst = yearsOf(report.coverage.first, timezone);
  const reportLast = yearsOf(report.coverage.last, timezone);
  const [archive, setArchive] = useState<[number, number] | null>(null);
  const asked = span(
    Math.min(...reportFirst, archive?.[0] ?? Infinity),
    Math.max(...reportLast, archive?.[1] ?? -Infinity),
  );
  const [inTurn] = useState(() => turns(YEARS_AT_ONCE));
  const queries = useQueries({
    queries: asked.map((item) => {
      const params = new URLSearchParams({ timezone, year: String(item) });
      return {
        queryKey: ['explore-coverage', params.toString()],
        queryFn: () =>
          inTurn(() => api<Coverage>('/api/explore/coverage?' + params)),
        enabled: active,
      };
    }),
  });
  const queryOf = (item: number) =>
    queries[asked.indexOf(item)] as (typeof queries)[number] | undefined;
  // Every answer carries the archive's own first and last local days.
  const answered = queries.find((query) => query.data)?.data;
  const first = day10(answered ? answered.first : report.coverage.first);
  const last = day10(answered ? answered.last : report.coverage.last);
  const own: [number, number] | null =
    answered?.first && answered.last
      ? [yearOf(answered.first), yearOf(answered.last)]
      : null;
  if (own && (own[0] !== archive?.[0] || own[1] !== archive?.[1]))
    setArchive(own);
  // The tower holds the archive's own years once known; until then, every
  // year asked (none is drawn before its answer is in).
  const firstYear = own?.[0] ?? asked.at(-1)!;
  const lastYear = own?.[1] ?? asked[0];
  const years = span(firstYear, lastYear);
  const tapes: (YearTape | null)[] = years.map((item) => {
    const data = queryOf(item)?.data;
    return data ? yearTape(item, data.days, first, last) : null;
  });
  // The tower is drawn once every year is read (or failed), so no year shows
  // blank before its answer is in. Once drawn it stays: a year asked again
  // (a retry, a new year after an import) reads as unread meanwhile.
  const settled = years.every((item) => {
    const query = queryOf(item);
    return !!query && (query.data !== undefined || query.isError);
  });
  return {
    initialYear: Math.max(...reportLast),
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
