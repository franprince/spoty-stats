import type { Database } from 'bun:sqlite';
import { pathPolicy } from '../../shared/analytics-cache';
import type { TrackGroupReview, TrackGroupSet } from '../../shared/types';
import { createLibrary } from '../routes/library';
import { createAnalytics, getCoverage, parseFilters } from '../analytics';
import { createCatalog } from '../catalog';
import { createExplore } from '../explore';
import {
  createListeningStories,
  createListeningStoriesEras,
  createListeningStoriesGenreArtists,
  createListeningStoriesOrigins,
  genreArtistsSelection,
} from '../listening-stories';
import {
  createOriginArtistSearch,
  originArtistSelection,
} from '../listening-stories-origins';
import { createFavoriteStories, favoriteSelection } from '../favorite-stories';
import { createMetadataRankings } from '../metadata-rankings';
import { homeTimelineSelection } from '../../shared/home-timeline';
import { createHomeTimeline } from '../home-timeline';
import { createHomePanels, homePanelPaths } from '../home-panels';
import { routeHomePanels } from '../routes/home-panels';
import { createSpoken } from '../spoken';
import { routeSpoken } from '../routes/spoken';
import { routeReports } from '../routes/reports';
import { routeExploreReports } from '../routes/explore';
import { json } from '../routes/response';
import { soundtrackBounds, soundtrackChoices } from '../soundtrack';
import {
  parseTrackGroupsRequest,
  readStamp,
  type Calculation,
  type Stamp,
} from './request';

export interface CalculatedResult {
  bytes: Uint8Array;
  stamp: Stamp;
  status: number;
  clock: boolean;
}
export type Executor = (
  request: Calculation,
  now: number,
  signal: AbortSignal,
) => Promise<CalculatedResult>;

function trackGroupSearchText(group: TrackGroupSet): string {
  return `${group.name} ${group.artist} ${group.album ?? ''} ${group.members.map((m) => m.uri ?? '').join(' ')}`
    .normalize('NFC')
    .toLowerCase();
}

/** All lazy catalog/context reads and synchronous JSON serialization share this snapshot. */
export function createCalculator(db: Database) {
  let clock = Date.now();
  function services(catalog: ReturnType<typeof createCatalog>) {
    const analytics = createAnalytics(db, () => clock);
    return {
      analytics,
      catalog,
      ...createLibrary(db, catalog, {
        statisticalEvents: analytics.statisticalEvents,
      }),
      explore: createExplore(db, analytics),
      stories: createListeningStories(
        db,
        analytics,
        () => clock,
        false,
        catalog,
      ),
      storiesEras: createListeningStoriesEras(db, analytics, catalog),
      storiesOrigins: createListeningStoriesOrigins(db, analytics),
      originArtists: createOriginArtistSearch(db, analytics),
      storiesGenreArtists: createListeningStoriesGenreArtists(
        db,
        analytics,
        catalog,
      ),
      favoriteStories: createFavoriteStories(db, analytics, catalog),
      metadataRankings: createMetadataRankings(
        db,
        analytics,
        () => clock,
        catalog,
      ),
      home: createHomeTimeline(db, analytics, false, catalog),
      panels: createHomePanels(db, analytics, () => clock, catalog),
      spoken: createSpoken(analytics),
    };
  }
  let catalog = createCatalog(db);
  let current = services(catalog);
  let currentRevision = -1;
  let currentRevisionLineage: string | undefined;
  let currentCatalogRevision = -1;
  let currentCatalogLineage: string | undefined;
  let trackGroupSearchIndex: {
    review: TrackGroupReview;
    suggestions?: string[];
    groups?: string[];
  } | null = null;
  function getTrackGroupSearchTexts(
    review: TrackGroupReview,
    mode: 'suggestions' | 'groups',
  ): string[] {
    if (trackGroupSearchIndex?.review !== review) {
      trackGroupSearchIndex = { review };
    }
    let texts = trackGroupSearchIndex[mode];
    if (!texts) {
      const list = mode === 'groups' ? review.groups : review.suggestions;
      texts = list.map(trackGroupSearchText);
      trackGroupSearchIndex[mode] = texts;
    }
    return texts;
  }
  const calculate = db.transaction((request: Calculation) => {
    const stamp = readStamp(db);
    const catalogLineageReset =
      stamp.catalog_revision === currentCatalogRevision &&
      stamp.catalog_lineage !== currentCatalogLineage;
    if (catalogLineageReset) {
      catalog = createCatalog(db);
    }
    if (
      catalogLineageReset ||
      stamp.revision !== currentRevision ||
      stamp.revision_lineage !== currentRevisionLineage
    ) {
      current = services(catalog);
      trackGroupSearchIndex = null;
      currentRevision = stamp.revision;
      currentRevisionLineage = stamp.revision_lineage;
    }
    currentCatalogRevision = stamp.catalog_revision;
    currentCatalogLineage = stamp.catalog_lineage;
    const url = new URL(
      request.kind + '?' + request.query,
      'http://analytics.local',
    );
    const filters = parseFilters(url.searchParams);
    const policy = pathPolicy(request.kind);
    const clock =
      request.clock &&
      (homePanelPaths.includes(request.kind) ||
        policy.clock === 'today' ||
        policy.clock === 'anniversaries' ||
        current.analytics.dependsOnClock(filters));
    const req = new Request(url);
    const response =
      routeReports(req, url, current) ??
      routeExploreReports(
        req,
        url,
        current.explore,
        current.catalog,
        current.artists,
      ) ??
      routeHomePanels(req, url, current.panels) ??
      routeSpoken(req, url, current.spoken);
    if (response) return { response, stamp, clock };
    let body: unknown;
    switch (request.kind) {
      case '/api/listening-stories':
        body = current.stories(filters);
        break;
      case '/api/listening-stories/eras':
        body = current.storiesEras(filters);
        break;
      case '/api/listening-stories/origins':
        body = current.storiesOrigins(filters);
        break;
      case '/api/artist-origins/artists':
        body = current.originArtists(
          filters,
          originArtistSelection(url.searchParams),
        );
        break;
      case '/api/listening-stories/genre-artists': {
        const { genre, metric } = genreArtistsSelection(url.searchParams);
        body = current.storiesGenreArtists(filters, genre, metric);
        break;
      }
      case '/api/listening-stories/favorites': {
        const { kind, metric } = favoriteSelection(url.searchParams);
        body = current.favoriteStories(filters, kind, metric);
        break;
      }
      case '/api/home-timeline':
        body = current.home(filters, homeTimelineSelection(url.searchParams));
        break;
      case '/api/soundtrack':
        body = soundtrackBounds(db, url.searchParams.get('timezone') || 'UTC', {
          statisticalEvents: current.analytics.statisticalEvents,
        });
        break;
      case '/api/soundtrack/choices':
        body = soundtrackChoices(db, {
          statisticalEvents: current.analytics.statisticalEvents,
          catalog: current.catalog,
        });
        break;
      case '/api/track-groups': {
        const review = current.trackGroups.review();
        if (url.searchParams.get('all') === '1') {
          body = {
            revision: review.revision,
            suggestions: review.suggestions,
          };
          break;
        }
        const parsed = parseTrackGroupsRequest(url.searchParams);
        const relevant = (group: TrackGroupSet) =>
          !parsed.uri ||
          group.members.some((member) => member.uri === parsed.uri);
        const uriSuggestions = parsed.uri
          ? review.suggestions.filter(relevant)
          : review.suggestions;
        const uriGroups = parsed.uri
          ? review.groups.filter(relevant)
          : review.groups;
        if (!parsed.paginated) {
          body = {
            ...review,
            suggestions: uriSuggestions.map(current.decorateGroup),
            groups: uriGroups.map(current.decorateGroup),
            suggestions_total: uriSuggestions.length,
            groups_total: uriGroups.length,
          };
          break;
        }
        let filtered: TrackGroupSet[];
        if (parsed.search) {
          const sourceList =
            parsed.mode === 'groups' ? review.groups : review.suggestions;
          const searchTexts = getTrackGroupSearchTexts(review, parsed.mode);
          filtered = [];
          for (let i = 0; i < sourceList.length; i++) {
            const group = sourceList[i];
            if (
              (!parsed.uri || relevant(group)) &&
              searchTexts[i].includes(parsed.search)
            ) {
              filtered.push(group);
            }
          }
        } else {
          filtered = parsed.mode === 'groups' ? uriGroups : uriSuggestions;
        }
        const effectivePage = Math.min(
          parsed.page,
          Math.max(0, Math.ceil(filtered.length / parsed.limit) - 1),
        );
        const start = effectivePage * parsed.limit;
        const pageItems = filtered
          .slice(start, start + parsed.limit)
          .map(current.decorateGroup);
        body = {
          revision: review.revision,
          suggestions: parsed.mode === 'suggestions' ? pageItems : [],
          groups: parsed.mode === 'groups' ? pageItems : [],
          suggestions_total: uriSuggestions.length,
          groups_total: uriGroups.length,
          filtered_total: filtered.length,
          page: effectivePage,
          limit: parsed.limit,
        };
        break;
      }
      case '/api/artists':
        body =
          url.searchParams.get('all') === '1'
            ? current.artists.snapshot()
            : current.artists.list(url.searchParams.get('search') || '');
        break;
      case '/api/archive/coverage':
        body = current.analytics.cachedCoverage() ?? getCoverage(db);
        break;
      default:
        throw new Error('Unknown analytical calculation.');
    }
    return { response: json(body), stamp, clock };
  });
  return async (
    request: Calculation,
    now: number,
  ): Promise<CalculatedResult> => {
    clock = now;
    try {
      const { response, stamp, clock } = calculate(request);
      return {
        bytes: new Uint8Array(await response.arrayBuffer()),
        stamp,
        status: response.status,
        clock,
      };
    } catch (error) {
      // No partially loaded lookup/snapshot survives a failed transaction.
      catalog = createCatalog(db);
      current = services(catalog);
      trackGroupSearchIndex = null;
      currentRevision = -1;
      currentRevisionLineage = undefined;
      currentCatalogRevision = -1;
      currentCatalogLineage = undefined;
      throw error;
    }
  };
}
