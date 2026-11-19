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
  return period.range === 'custom' && period.from && period.to
    ? `${period.from} – ${period.to}`
    : null;
}

/**
 * The selected period as sentences and headings name it, from a filter query
 * string: "All history", "Last 6 months", "2023", "2023-01-01 – 2023-03-03".
 */
export function selectionLabel(query: string): string {
  const params = new URLSearchParams(query);
  const range = params.get('range') ?? 'all';
  const period: Period = {
    range: Object.hasOwn(labels, range) ? (range as Filters['range']) : 'all',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
  };
  return datedPeriod(period) ?? labels[period.range];
}
