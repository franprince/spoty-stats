import type { Database } from 'bun:sqlite';
import type { TrackGroupSet } from '../../shared/types';
import { createAnalytics, parseFilters } from '../analytics';
import { createArtists } from '../artists';
import { createCatalog } from '../catalog';
import { createTrackGroups } from '../track-groups';
import { createExplore } from '../explore';
import { createListeningStories } from '../listening-stories';
import { routeReports } from '../routes/reports';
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
    const clock = request.clock && current.analytics.dependsOnClock(filters);
    const response = routeReports(new Request(url), url, current);
    if (response) return { response, stamp, clock };
    const get = (name: string) => url.searchParams.get(name) || '';
    const explore = current.explore;
    let body: unknown;
    switch (request.kind) {
      case '/api/listening-stories':
        body = current.stories(filters);
        break;
      case '/api/explore/compare':
        body = explore.compare(
          filters,
          get('earlier_from'),
          get('earlier_to'),
          get('later_from'),
          get('later_to'),
        );
        break;
      case '/api/explore/rediscovery':
        body = explore.rediscovery(filters);
        break;
      case '/api/explore/coverage':
        body = explore.coverage(filters.timezone, Number(get('year')));
        break;
      case '/api/explore/journeys':
        body = explore.journeys(
          filters,
          get('key') || undefined,
          get('search'),
        );
        break;
      case '/api/explore/context':
        body = explore.context(filters);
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
