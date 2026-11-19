import type { Database } from 'bun:sqlite';
import type { TrackGroupSet } from '../../shared/types';
import { createAnalytics, parseFilters } from '../analytics';
import { createArtists } from '../artists';
import { createCatalog } from '../catalog';
import { createTrackGroups } from '../track-groups';
import { createExplore } from '../explore';
import { createListeningStories } from '../listening-stories';
import { createFavoriteStories, favoriteSelection } from '../favorite-stories';
import { createMetadataRankings } from '../metadata-rankings';
import { createHomeTimeline } from '../home-timeline';
import { createHomePanels, homePanelPaths } from '../home-panels';
import { routeHomePanels } from '../routes/home-panels';
import { createSpoken } from '../spoken';
import { routeSpoken } from '../routes/spoken';
import { routeReports } from '../routes/reports';
import { routeExploreReports } from '../routes/explore';
import { json } from '../routes/response';
import { readStamp, type Calculation, type Stamp } from './request';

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

/** All lazy catalog/context reads and synchronous JSON serialization share this snapshot. */
export function createCalculator(db: Database) {
  let clock = Date.now();
  function services() {
    const analytics = createAnalytics(db, () => clock);
    const catalog = createCatalog(db);
    const artists = createArtists(db);
    const trackGroups = createTrackGroups(db);
    const decorateGroup = (group: TrackGroupSet): TrackGroupSet => ({
      ...group,
      members: group.members.map((member) => ({
        ...member,
        catalog: catalog.find('track', member.name, member.artist, member.uri),
      })),
    });
    return {
      analytics,
      catalog,
      artists,
      trackGroups,
      decorateGroup,
      explore: createExplore(db, analytics),
      stories: createListeningStories(db, analytics, () => clock, false),
      favoriteStories: createFavoriteStories(db, analytics),
      metadataRankings: createMetadataRankings(db, analytics, () => clock),
      home: createHomeTimeline(db, analytics, false),
      panels: createHomePanels(db, analytics, () => clock),
      spoken: createSpoken(analytics),
    };
  }
  let current = services();
  let currentRevision = -1;
  const calculate = db.transaction((request: Calculation) => {
    const stamp = readStamp(db);
    if (stamp.revision !== currentRevision) {
      current = services();
      currentRevision = stamp.revision;
    }
    const url = new URL(
      request.kind + '?' + request.query,
      'http://analytics.local',
    );
    const filters = parseFilters(url.searchParams);
    const clock =
      request.clock &&
      (homePanelPaths.includes(request.kind) ||
        current.analytics.dependsOnClock(filters));
    const response = routeReports(new Request(url), url, current);
    if (response) return { response, stamp, clock };
    const exploreResponse = routeExploreReports(
      new Request(url),
      url,
      current.explore,
      current.catalog,
      current.artists,
    );
    if (exploreResponse) return { response: exploreResponse, stamp, clock };
    const panelResponse = routeHomePanels(
      new Request(url),
      url,
      current.panels,
    );
    if (panelResponse) return { response: panelResponse, stamp, clock };
    const spokenResponse = routeSpoken(new Request(url), url, current.spoken);
    if (spokenResponse) return { response: spokenResponse, stamp, clock };
    let body: unknown;
    switch (request.kind) {
      case '/api/listening-stories':
        body = current.stories(filters);
        break;
      case '/api/listening-stories/favorites': {
        const { kind, metric } = favoriteSelection(url.searchParams);
        body = current.favoriteStories(filters, kind, metric);
        break;
      }
      case '/api/home-timeline':
        body = current.home(filters);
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
      current = services();
      throw error;
    }
  };
}
