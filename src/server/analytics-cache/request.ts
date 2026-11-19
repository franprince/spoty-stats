import { includeReportInsights } from '../analytics/filters';
import type { Database } from 'bun:sqlite';
import { parseFilters } from '../analytics';
import { parseRankingRequest } from '../analytics/rankings';
import { normalize } from '../importer';
import { rollingRanges } from '../../shared/types';
import { contextView } from '../../shared/explore-context';
import { parseDay } from '../on-this-day';
import { spokenEpisodeParams } from '../spoken';
import { favoriteSelection } from '../favorite-stories';

export const analyticalPaths = [
  '/api/report',
  '/api/entity',
  '/api/history',
  '/api/listening-stories',
  '/api/listening-stories/favorites',
  '/api/home-timeline',
  '/api/explore/compare',
  '/api/explore/rediscovery',
  '/api/explore/coverage',
  '/api/explore/journeys',
  '/api/explore/context',
  '/api/rankings',
  '/api/on-this-day',
  '/api/milestones',
  '/api/explore/sessions',
  '/api/spoken',
  '/api/spoken/episodes',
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
  /** Random tokens rotated with every counter change; durable cache identity. */
  revision_lineage?: string;
  catalog_lineage?: string;
}
export function readStamp(db: Database): Stamp {
  const rows = db
    .query<{ key: string; value: string }, []>(
      "SELECT key,value FROM state WHERE key IN ('revision','catalog_revision','revision_lineage','catalog_lineage')",
    )
    .all();
  const state = Object.fromEntries(rows.map(({ key, value }) => [key, value]));
  return {
    revision: Number(state.revision),
    catalog_revision: Number(state.catalog_revision),
    revision_lineage: state.revision_lineage,
    catalog_lineage: state.catalog_lineage,
  };
}
export function sameStamp(a: Stamp, b: Stamp, catalog: boolean) {
  return (
    a.revision === b.revision &&
    a.revision_lineage === b.revision_lineage &&
    (!catalog ||
      (a.catalog_revision === b.catalog_revision &&
        a.catalog_lineage === b.catalog_lineage))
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
  if (kind === '/api/rankings')
    for (const [key, value] of Object.entries(
      parseRankingRequest(url.searchParams),
    ))
      params.set(key, String(value));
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
  if (kind === '/api/explore/context') {
    const view = contextView(url.searchParams);
    if (view) params.set('view', view);
  }
  if (kind === '/api/listening-stories/favorites')
    for (const [name, value] of Object.entries(
      favoriteSelection(url.searchParams),
    ))
      params.set(name, value);
  if (kind === '/api/on-this-day') {
    const day = parseDay(url.searchParams.get('day'));
    if (day) params.set('day', day);
  }
  if (kind === '/api/spoken' || kind === '/api/spoken/episodes') {
    // Spoken content is selected server-side; every Content value shares one entry.
    params.set('content', 'all');
    if (kind === '/api/spoken/episodes')
      for (const [name, value] of Object.entries(
        spokenEpisodeParams(url.searchParams),
      ))
        params.set(name, String(value));
  }
  // These calculations deliberately ignore dashboard date/minimum-duration filters.
  if (
    [
      '/api/explore/rediscovery',
      '/api/explore/journeys',
      '/api/explore/coverage',
      '/api/explore/compare',
      '/api/on-this-day',
      '/api/milestones',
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
    catalog: ![
      '/api/explore/coverage',
      '/api/explore/context',
      '/api/spoken',
      '/api/spoken/episodes',
    ].includes(kind),
    clock:
      // Without a day, On this day means today in the selected timezone.
      (kind === '/api/on-this-day' && !params.has('day')) ||
      // Upcoming anniversaries are counted from today.
      kind === '/api/milestones' ||
      (params.has('range') &&
        (rollingRanges as readonly string[]).includes(filters.range)),
  };
}
