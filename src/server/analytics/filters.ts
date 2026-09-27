import type { Filters } from '../../shared/types';

export function parseFilters(params: URLSearchParams): Filters {
  const timezone = params.get('timezone') || 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
  } catch {
    throw new Error('Invalid timezone.');
  }
  const range = params.get('range') || 'all';
  const anchor = params.get('anchor') || 'latest';
  const content = params.get('content') || 'music';
  if (
    !['all', '28d', '6m', 'custom'].includes(range) ||
    !['latest', 'today'].includes(anchor) ||
    !['all', 'music', 'podcast', 'audiobook', 'unknown'].includes(content)
  )
    throw new Error('Invalid report filter.');
  const minimum = Number(params.get('minimum_ms') || 0);
  if (![0, 30000].includes(minimum))
    throw new Error('Minimum duration must be 0 or 30000.');
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  if (range === 'custom') {
    for (const date of [from, to]) {
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date
      )
        throw new Error('Custom dates must be valid YYYY-MM-DD values.');
    }
    if (from > to) throw new Error('Start date must precede end date.');
  }
  return {
    timezone,
    range: range as Filters['range'],
    anchor: anchor as Filters['anchor'],
    content: content as Filters['content'],
    minimum_ms: minimum,
    from,
    to,
  };
}
