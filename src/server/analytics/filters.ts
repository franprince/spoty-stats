import {
  rollingRanges,
  type CatalogKind,
  type Filters,
} from '../../shared/types';
import { normalize } from '../importer';

export function parseFilters(params: URLSearchParams): Filters {
  let timezone = params.get('timezone') || 'UTC';
  try {
    timezone = new Intl.DateTimeFormat('en', {
      timeZone: timezone,
    }).resolvedOptions().timeZone;
  } catch {
    throw new Error('Invalid timezone.');
  }
  // Bun preserves supplied IANA aliases in resolvedOptions(). This pair is
  // used by browsers for the same zone: https://data.iana.org/time-zones/tzdb/backward
  if (/^America\/(?:Argentina\/)?Buenos_Aires$/i.test(timezone))
    timezone = 'America/Argentina/Buenos_Aires';
  const range = params.get('range') || 'all';
  const anchor = params.get('anchor') || 'latest';
  const content = params.get('content') || 'music';
  if (
    !['all', 'custom', ...rollingRanges].includes(range) ||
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

export function includeReportInsights(params: URLSearchParams) {
  const value = params.get('insights') ?? '1';
  if (value !== '0' && value !== '1')
    throw new Error('Invalid report insights option.');
  return value === '1';
}

export function parsePagination(
  params: URLSearchParams,
  defaultLimit: number,
  maxLimit: number,
) {
  const offset = Number(params.get('offset') || 0);
  const limit = Number(params.get('limit') || defaultLimit);
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > maxLimit
  )
    throw new Error('Invalid pagination.');
  return { offset, limit };
}

export function parseEntityRequest(params: URLSearchParams): {
  kind: CatalogKind;
  key: string;
} {
  const kind = params.get('kind') || '';
  if (!['track', 'artist', 'album'].includes(kind))
    throw new Error('Invalid entity kind.');
  return { kind: kind as CatalogKind, key: params.get('key') || '' };
}

export function parseHistoryRequest(params: URLSearchParams) {
  const { offset, limit } = parsePagination(params, 50, 200);
  return {
    offset,
    limit,
    search: normalize(params.get('search') || ''),
  };
}
