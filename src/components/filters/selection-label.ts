import type { Filters } from '../../shared/types';
import { selectedYear } from './period-years';

type Period = Pick<Filters, 'range' | 'from' | 'to'>;

const labels: Record<Filters['range'], string> = {
  all: 'All history',
  '12m': 'Last 12 months',
  '6m': 'Last 6 months',
  '28d': 'Last 28 days',
  custom: 'Custom dates',
};

/** A calendar year or chosen custom dates in words; null for any other period. */
export function datedPeriod(period: Period): string | null {
  const year = selectedYear(period);
  if (year !== null) return String(year);
  return period.range === 'custom' &&
    period.from &&
    period.to &&
    period.from <= period.to
    ? `${period.from} – ${period.to}`
    : null;
}

/**
 * The selected period as sentences and headings name it, from a filter query
 * string: "All history", "Last 6 months", "2023", "2023-01-01 – 2023-03-03".
 */
export function selectionLabel(query: string): string {
  const period = periodOf(query);
  return datedPeriod(period) ?? labels[period.range];
}

function periodOf(query: string): Period {
  const params = new URLSearchParams(query);
  const range = params.get('range') ?? 'all';
  return {
    range: Object.hasOwn(labels, range) ? (range as Filters['range']) : 'all',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
  };
}

/** Whether the selection is the whole history (range "all" or none given). */
export function isAllHistory(query: string): boolean {
  return periodOf(query).range === 'all';
}

const phrases: Partial<Record<Filters['range'], string>> = {
  all: 'your whole history',
  '12m': 'the last 12 months',
  '6m': 'the last 6 months',
  '28d': 'the last 28 days',
};

/**
 * The selection as it reads in the middle of a sentence: "your whole history"
 * (or "the whole shared history" when read-only), "the last 12 months", "2023".
 * Sentences that start with it capitalize it.
 */
export function selectionPhrase(
  query: string,
  options?: { readOnly?: boolean },
): string {
  const period = periodOf(query);
  const dated = datedPeriod(period);
  if (dated !== null) return dated;
  if (period.range === 'all' && options?.readOnly)
    return 'the whole shared history';
  const phrase = phrases[period.range];
  if (phrase) return phrase;
  const label = labels[period.range];
  return label.startsWith('Custom') ? label.toLowerCase() : label;
}
