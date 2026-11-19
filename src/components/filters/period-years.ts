import type { AnalyticsRevision } from '../../shared/analytics-cache';
import type { Filters } from '../../shared/types';

/** Recorded span and today, as local days in the selected timezone. */
export type RecordedSpan = Partial<
  Pick<AnalyticsRevision, 'day' | 'first_day' | 'last_day'>
>;
export interface YearChoice {
  year: number;
  label: string;
  /** Why the year is not a full year of records; null when the span covers it. */
  note: string | null;
}

const validDay = (day: unknown): day is string =>
  typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day);

export const yearDates = (year: number) => ({
  from: `${year}-01-01`,
  to: `${year}-12-31`,
});

/** The calendar year a custom range covers exactly, or null. */
export function selectedYear(
  filters: Pick<Filters, 'range' | 'from' | 'to'>,
): number | null {
  const match =
    filters.range === 'custom' && /^(\d{4})-01-01$/.exec(filters.from);
  return match && filters.to === `${match[1]}-12-31` ? Number(match[1]) : null;
}

/** Newest first: every year from the first to the last recorded local day. */
export function yearChoices(
  span: RecordedSpan | undefined,
  selected: number | null = null,
): YearChoice[] {
  const first = span?.first_day;
  const last = span?.last_day;
  const choices: YearChoice[] = [];
  if (validDay(first) && validDay(last) && first <= last) {
    const firstYear = Number(first.slice(0, 4));
    const lastYear = Number(last.slice(0, 4));
    const today = validDay(span?.day) ? Number(span.day.slice(0, 4)) : null;
    for (let year = lastYear; year >= firstYear; year--) {
      const startsLate = year === firstYear && first > `${year}-01-01`;
      const endsEarly = year === lastYear && last < `${year}-12-31`;
      const inProgress = endsEarly && year === today;
      choices.push({
        year,
        label: inProgress
          ? `${year} · so far`
          : startsLate || endsEarly
            ? `${year} · partial`
            : String(year),
        note:
          startsLate && endsEarly
            ? `Records for ${year} run from ${first} to ${last}${inProgress ? ' so far' : ''}.`
            : startsLate
              ? `Records for ${year} start on ${first}.`
              : endsEarly
                ? `Records for ${year} run through ${last}${inProgress ? ' so far' : ''}.`
                : null,
      });
    }
  }
  // A year typed as custom dates stays selectable outside the recorded span.
  if (selected !== null && !choices.some((choice) => choice.year === selected))
    choices.push({ year: selected, label: String(selected), note: null });
  return choices.sort((a, b) => b.year - a.year);
}
