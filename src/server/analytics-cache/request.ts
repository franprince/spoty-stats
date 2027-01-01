import { parseEntityRequest, parseHistoryRequest } from '../analytics/filters';
import type { Database } from 'bun:sqlite';
import { parseFilters } from '../analytics';
import { parseRankingRequest, parseSearchRequest } from '../analytics/rankings';
import { parseWeeklyFavoritesRequest } from '../analytics/weekly';
import { parseComparePeriods } from '../explore/compare';
import {
  parseCoverageCompact,
  parseOptionalCoverageYear,
} from '../explore/coverage';
import { parseJourneyRequest } from '../explore/journeys';
import {
  analyticalPaths,
  type CalculationKind,
  dependsOnDay,
  pathPolicy,
} from '../../shared/analytics-cache';
export { analyticalPaths, type CalculationKind };
import { contextView } from '../../shared/explore-context';
import { homeTimelineSelection } from '../../shared/home-timeline';
import { parseDay } from '../on-this-day';
import { spokenEpisodeParams } from '../spoken';
import { favoriteSelection } from '../favorite-stories';
import { genreArtistsSelection } from '../listening-stories';
import { originArtistSelection } from '../listening-stories-origins';
import { normalize } from '../importer';
import { readRevisionState } from '../database';

export interface Calculation {
  kind: CalculationKind;
  query: string;
  timezone: string;
  catalog: boolean;
  stories: boolean;
  clock: boolean;
}
export interface Stamp {
  revision: number;
  catalog_revision: number;
  stories_revision?: number;
  /** Random tokens rotated with every counter change; durable cache identity. */
  revision_lineage?: string;
  catalog_lineage?: string;
  stories_lineage?: string;
}
export function readStamp(db: Database): Stamp {
  const state = readRevisionState(db);
  return {
    revision: Number(state.revision),
    catalog_revision: Number(state.catalog_revision),
    stories_revision: Number(state.stories_revision ?? 0),
    revision_lineage: state.revision_lineage,
    catalog_lineage: state.catalog_lineage,
    stories_lineage: state.stories_lineage,
  };
}
export function sameStamp(
  a: Stamp,
  b: Stamp,
  catalog: boolean,
  stories = false,
) {
  return (
    a.revision === b.revision &&
    a.revision_lineage === b.revision_lineage &&
    (!catalog ||
      (a.catalog_revision === b.catalog_revision &&
        a.catalog_lineage === b.catalog_lineage)) &&
    (!stories ||
      (a.stories_revision === b.stories_revision &&
        a.stories_lineage === b.stories_lineage))
  );
}
export const DEFAULT_TRACK_GROUPS_LIMIT = 20;
export const MAX_TRACK_GROUPS_LIMIT = 100;

export type TrackGroupsMode = 'suggestions' | 'groups';

export interface ParsedTrackGroupsRequest {
  uri?: string;
  paginated: boolean;
  mode: TrackGroupsMode;
  search: string;
  page: number;
  limit: number;
}

export function parseTrackGroupsRequest(
  params: URLSearchParams,
): ParsedTrackGroupsRequest {
  const uri = params.get('uri') || undefined;
  const paginated =
    params.has('mode') ||
    params.has('search') ||
    params.has('page') ||
    params.has('limit');
  const rawMode = params.get('mode');
  let mode: TrackGroupsMode = 'suggestions';
  if (rawMode !== null && rawMode !== '') {
    if (rawMode !== 'suggestions' && rawMode !== 'groups')
      throw new Error('Invalid track groups mode.');
    mode = rawMode;
  }
  const search = (params.get('search') ?? '')
    .normalize('NFC')
    .trim()
    .toLowerCase();
  const rawPage = params.get('page');
  let page = 0;
  if (rawPage !== null && rawPage.trim() !== '') {
    const parsedPage = Number(rawPage);
    if (!Number.isSafeInteger(parsedPage) || parsedPage < 0)
      throw new Error('Invalid pagination.');
    page = parsedPage;
  }
  const rawLimit = params.get('limit');
  let limit = DEFAULT_TRACK_GROUPS_LIMIT;
  if (rawLimit !== null && rawLimit.trim() !== '') {
    const parsedLimit = Number(rawLimit);
    if (!Number.isFinite(parsedLimit) || !Number.isInteger(parsedLimit))
      throw new Error('Invalid pagination.');
    limit = Math.min(MAX_TRACK_GROUPS_LIMIT, Math.max(1, parsedLimit));
  }
  return { uri, paginated, mode, search, page, limit };
}

function buildCalculation(
  kind: CalculationKind,
  params: URLSearchParams,
  options?: { timezone?: string; stripIgnoredPeriod?: boolean },
): Calculation {
  const policy = pathPolicy(kind);
  if (options?.stripIgnoredPeriod && policy.clock === 'ignore-period') {
    // These calculations deliberately ignore dashboard date/minimum-duration filters.
    for (const key of ['range', 'anchor', 'from', 'to']) params.delete(key);
    if (kind !== '/api/explore/compare') params.delete('minimum_ms');
    if (kind === '/api/explore/rediscovery' || kind === '/api/explore/coverage')
      params.delete('content');
  }
  params.sort();
  return {
    kind,
    query: params.toString(),
    timezone: options?.timezone ?? 'UTC',
    catalog: policy.catalog,
    stories: policy.stories,
    clock: dependsOnDay(policy, params),
  };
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
    return buildCalculation(kind, params, { timezone: tz });
  }
  if (kind === '/api/soundtrack/choices') {
    return buildCalculation(kind, new URLSearchParams());
  }
  if (kind === '/api/track-groups') {
    const parsed = parseTrackGroupsRequest(url.searchParams);
    const params = new URLSearchParams();
    if (parsed.uri) params.set('uri', parsed.uri);
    if (parsed.paginated) {
      params.set('mode', parsed.mode);
      params.set('page', String(parsed.page));
      params.set('limit', String(parsed.limit));
      if (parsed.search) params.set('search', parsed.search);
    }
    return buildCalculation(kind, params);
  }
  if (kind === '/api/artists') {
    const params = new URLSearchParams();
    const search = normalize(url.searchParams.get('search') || '');
    if (search) params.set('search', search);
    return buildCalculation(kind, params);
  }
  if (kind === '/api/archive/coverage') {
    return buildCalculation(kind, new URLSearchParams());
  }
  const filters = parseFilters(url.searchParams);
  const params = new URLSearchParams(
    Object.entries(filters).map(([k, v]) => [k, String(v)]),
  );
  if (kind === '/api/weekly-favorites') {
    const { limit, fullFirst } = parseWeeklyFavoritesRequest(url.searchParams);
    params.set('limit', String(limit));
    params.set('full_first', fullFirst ? '1' : '0');
  }
  if (kind === '/api/entity') {
    const entity = parseEntityRequest(url.searchParams);
    params.set('kind', entity.kind);
    params.set('key', entity.key);
  }
  if (kind === '/api/history')
    for (const [key, value] of Object.entries(
      parseHistoryRequest(url.searchParams),
    ))
      params.set(key, String(value));
  if (kind === '/api/rankings')
    for (const [key, value] of Object.entries(
      parseRankingRequest(url.searchParams),
    ))
      params.set(key, String(value));
  if (kind === '/api/search') {
    const search = parseSearchRequest(url.searchParams);
    if (search.scope === 'all') {
      params.set('range', 'all');
      params.set('anchor', 'latest');
      params.set('from', '');
      params.set('to', '');
      params.set('minimum_ms', '0');
    }
    params.set('q', search.q);
    params.set('scope', search.scope);
    params.set('limit', String(search.limit));
  }
  if (kind === '/api/explore/compare')
    for (const [key, value] of Object.entries(
      parseComparePeriods(url.searchParams),
    ))
      params.set(key, value);
  if (kind === '/api/explore/coverage') {
    const year = parseOptionalCoverageYear(url.searchParams);
    const compact = parseCoverageCompact(url.searchParams);
    if (compact) params.set('compact', '1');
    if (year !== undefined) params.set('year', String(year));
  }
  if (kind === '/api/explore/journeys')
    for (const [key, value] of Object.entries(
      parseJourneyRequest(url.searchParams),
    ))
      params.set(key, value);
  if (kind === '/api/explore/context') {
    const view = contextView(url.searchParams);
    if (view) params.set('view', view);
  }
  if (kind === '/api/listening-stories/favorites')
    for (const [name, value] of Object.entries(
      favoriteSelection(url.searchParams),
    ))
      params.set(name, value);
  if (kind === '/api/listening-stories/genre-artists') {
    const selection = genreArtistsSelection(url.searchParams);
    params.set('genre', selection.genre);
    params.set('metric', selection.metric);
  }
  if (kind === '/api/artist-origins/artists') {
    // Artist search always reads music; other Content values share one entry.
    params.set('content', 'music');
    const { q, limit } = originArtistSelection(url.searchParams);
    if (q) params.set('q', q);
    params.set('limit', String(limit));
  }
  if (kind === '/api/home-timeline') {
    const { view, month } = homeTimelineSelection(url.searchParams);
    if (view !== 'full') params.set('view', view);
    if (month) params.set('month', month);
  }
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
  return buildCalculation(kind, params, {
    timezone: filters.timezone,
    stripIgnoredPeriod: true,
  });
}
