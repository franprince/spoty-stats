import { includeReportInsights } from '../analytics/filters';
import type { Database } from 'bun:sqlite';
import { parseFilters } from '../analytics';
import { parseRankingRequest } from '../analytics/rankings';
import { parseWeeklyFavoritesRequest } from '../analytics/weekly';
import { normalize } from '../importer';
import {
  analyticalPaths,
  type CalculationKind,
  dependsOnDay,
  pathPolicy,
} from '../../shared/analytics-cache';
export { analyticalPaths, type CalculationKind };
import { contextView } from '../../shared/explore-context';
import { parseDay } from '../on-this-day';
import { spokenEpisodeParams } from '../spoken';
import { favoriteSelection } from '../favorite-stories';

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
  if (kind === '/api/soundtrack') {
    const tz = url.searchParams.get('timezone') || 'UTC';
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
    } catch {
      throw new Error('Choose a valid timezone.');
    }
    const params = new URLSearchParams({ timezone: tz });
    const policy = pathPolicy(kind);
    return {
      kind,
      query: params.toString(),
      timezone: tz,
      catalog: policy.catalog,
      clock: dependsOnDay(policy, params),
    };
  }
  const filters = parseFilters(url.searchParams);
  const params = new URLSearchParams(
    Object.entries(filters).map(([k, v]) => [k, String(v)]),
  );
  if (kind === '/api/report' && !includeReportInsights(url.searchParams))
    params.set('insights', '0');
  if (kind === '/api/weekly-favorites') {
    const { limit, fullFirst } = parseWeeklyFavoritesRequest(url.searchParams);
    params.set('limit', String(limit));
    params.set('full_first', fullFirst ? '1' : '0');
  }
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
  const policy = pathPolicy(kind);
  if (policy.clock === 'ignore-period') {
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
    catalog: policy.catalog,
    clock: dependsOnDay(policy, params),
  };
}
