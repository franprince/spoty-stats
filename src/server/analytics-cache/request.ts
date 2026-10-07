import { includeReportInsights } from '../analytics/filters';
import type { Database } from 'bun:sqlite';
import { parseFilters } from '../analytics';
import { normalize } from '../importer';
import { rollingRanges } from '../../shared/types';

export const analyticalPaths = [
  '/api/report',
  '/api/entity',
  '/api/history',
  '/api/listening-stories',
  '/api/home-timeline',
  '/api/explore/compare',
  '/api/explore/rediscovery',
  '/api/explore/coverage',
  '/api/explore/journeys',
  '/api/explore/context',
] as const;
export type CalculationKind = (typeof analyticalPaths)[number];
export interface Calculation {
  kind: CalculationKind;
  query: string;
  timezone: string;
  catalog: boolean;
  clock: boolean;
}
export interface Stamp {
  revision: number;
  catalog_revision: number;
}
export function readStamp(db: Database): Stamp {
  const rows = db
    .query<{ key: string; value: string }, []>(
      "SELECT key,value FROM state WHERE key IN ('revision','catalog_revision')",
    )
    .all();
  return Object.fromEntries(
    rows.map(({ key, value }) => [key, Number(value)]),
  ) as unknown as Stamp;
}
export function sameStamp(a: Stamp, b: Stamp, catalog: boolean) {
  return (
    a.revision === b.revision &&
    (!catalog || a.catalog_revision === b.catalog_revision)
  );
}
/** Validate before storage lookup; canonicalize only where response semantics agree. */
export function calculationFor(url: URL): Calculation | null {
  if (!analyticalPaths.includes(url.pathname as CalculationKind)) return null;
  if (url.href.length > 8192)
    throw new Error('Analytical request URL is too long.');
  const kind = url.pathname as CalculationKind;
  const filters = parseFilters(url.searchParams);
  const params = new URLSearchParams(
    Object.entries(filters).map(([k, v]) => [k, String(v)]),
  );
  if (kind === '/api/report' && !includeReportInsights(url.searchParams))
    params.set('insights', '0');
  if (kind === '/api/entity') {
    const entity = url.searchParams.get('kind') || '';
    if (!['track', 'artist', 'album'].includes(entity))
      throw new Error('Invalid entity kind.');
    params.set('kind', entity);
    params.set('key', url.searchParams.get('key') || '');
  }
  if (kind === '/api/history') {
    const offset = Number(url.searchParams.get('offset') || 0);
    const limit = Number(url.searchParams.get('limit') || 50);
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 200
    )
      throw new Error('Invalid pagination.');
    params.set('offset', String(offset));
    params.set('limit', String(limit));
    params.set('search', normalize(url.searchParams.get('search') || ''));
  }
  if (kind === '/api/explore/compare') {
    for (const prefix of ['earlier', 'later']) {
      const from = url.searchParams.get(prefix + '_from') || '';
      const to = url.searchParams.get(prefix + '_to') || '';
      parseFilters(new URLSearchParams({ range: 'custom', from, to }));
      params.set(prefix + '_from', from);
      params.set(prefix + '_to', to);
    }
  }
  if (kind === '/api/explore/coverage') {
    const year = Number(url.searchParams.get('year'));
    if (!Number.isSafeInteger(year) || year < 1900 || year > 2100)
      throw new Error('Invalid coverage year.');
    params.set('year', String(year));
  }
  if (kind === '/api/explore/journeys') {
    const search = url.searchParams.get('search') || '';
    if (search.length > 100) throw new Error('Artist search is too long.');
    params.set('search', search.trim().toLocaleLowerCase());
    params.set('key', url.searchParams.get('key') || '');
  }
  // These calculations deliberately ignore dashboard date/minimum-duration filters.
  if (
    [
      '/api/explore/rediscovery',
      '/api/explore/journeys',
      '/api/explore/coverage',
      '/api/explore/compare',
    ].includes(kind)
  ) {
    for (const key of ['range', 'anchor', 'from', 'to']) params.delete(key);
    if (kind !== '/api/explore/compare') params.delete('minimum_ms');
    if (kind === '/api/explore/rediscovery' || kind === '/api/explore/coverage')
      params.delete('content');
  }
  params.sort();
  return {
    kind,
    query: params.toString(),
    timezone: filters.timezone,
    catalog: !['/api/explore/coverage', '/api/explore/context'].includes(kind),
    clock:
      params.has('range') &&
      (rollingRanges as readonly string[]).includes(filters.range),
  };
}
