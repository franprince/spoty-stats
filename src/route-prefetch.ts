import { prefetchChunk } from './lib/lazy-recovery';
import type { Location } from './navigation';
import { isMetadataRankingKind } from './shared/rankings';

/**
 * Deduplicates concurrent calls to the same dynamic `import()` while a load is
 * in flight (e.g. boot prefetch + `lazyWithRetry` mount), then clears the slot
 * on settlement so retries after a failure always fetch fresh.
 */
function dedupeLoader<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null;
  return () => {
    if (!pending) {
      pending = load().finally(() => {
        pending = null;
      });
    }
    return pending;
  };
}

/**
 * Single registry of dynamic `import()` loaders shared between `lazyWithRetry`
 * declarations and boot-time route prefetching so Vite deduplicates chunks and
 * never creates duplicate dynamic import edges.
 *
 * Heavy or modal-only chunks (`SoundtrackPlayer`, `CountdownModal`, `Origins`,
 * `ExportControls`, `Unlock`) are intentionally excluded.
 */
export const routeLoaders = {
  home: dedupeLoader(() => import('./components/home/Home')),
  moments: dedupeLoader(() => import('./components/moments/Moments')),
  favorites: dedupeLoader(() => import('./components/favorites/Favorites')),
  explore: dedupeLoader(() => import('./components/Explore')),
  data: dedupeLoader(() => import('./components/YourData')),

  favoritesOnRepeat: dedupeLoader(
    () => import('./components/favorites/OnRepeatSection'),
  ),
  favoritesSoundtrack: dedupeLoader(
    () => import('./components/SoundtrackStudio'),
  ),
  favoritesWeekly: dedupeLoader(
    () => import('./components/favorites/WeeklyFavoritesSection'),
  ),
  favoritesSpoken: dedupeLoader(
    () => import('./components/favorites/SpokenContent'),
  ),
  rankingsMetadata: dedupeLoader(
    () => import('./components/favorites/MetadataRankings'),
  ),

  exploreCompare: dedupeLoader(
    () => import('./components/explore/CompareEras'),
  ),
  exploreChapters: dedupeLoader(
    () => import('./components/explore/LifeChapters'),
  ),
  exploreRediscovery: dedupeLoader(
    () => import('./components/explore/RediscoveryQueue'),
  ),
  exploreJourneys: dedupeLoader(
    () => import('./components/explore/DiscoveryJourneys'),
  ),
  exploreHabits: dedupeLoader(() => import('./components/explore/Habits')),
  exploreStories: dedupeLoader(() => import('./components/ListeningStories')),
  exploreContext: dedupeLoader(
    () => import('./components/explore/ListeningContext'),
  ),
  exploreSessions: dedupeLoader(() => import('./components/explore/Sessions')),
  contextPlayStarts: dedupeLoader(
    () => import('./components/explore/context/PlayStarts'),
  ),
  contextPlacesDevices: dedupeLoader(
    () => import('./components/explore/context/PlacesDevices'),
  ),

  dataActivity: dedupeLoader(() => import('./components/Activity')),
  dataCoverage: dedupeLoader(
    () => import('./components/explore/CoverageCalendar'),
  ),
  dataArchiveCoverage: dedupeLoader(
    () => import('./components/archive/ArchiveCoverage'),
  ),
  dataImport: dedupeLoader(() => import('./components/archive/ImportSection')),
  dataLibrary: dedupeLoader(
    () => import('./components/archive/LibrarySection'),
  ),
  dataConnections: dedupeLoader(
    () => import('./components/archive/ConnectionsSection'),
  ),
  dataAccess: dedupeLoader(() => import('./components/archive/AccessSection')),
};

export type RouteLoader = () => Promise<unknown>;
type RouteLoaderKey = keyof typeof routeLoaders;

export type RoutePrefetchTarget = Pick<
  Location,
  'tab' | 'section' | 'contextView' | 'rankingKind'
>;

const favoritesSectionKeys: Partial<Record<string, RouteLoaderKey>> = {
  'on-repeat': 'favoritesOnRepeat',
  video: 'favoritesSoundtrack',
  weekly: 'favoritesWeekly',
  spoken: 'favoritesSpoken',
};

const exploreSectionKeys: Partial<Record<string, RouteLoaderKey>> = {
  compare: 'exploreCompare',
  chapters: 'exploreChapters',
  rediscovery: 'exploreRediscovery',
  journeys: 'exploreJourneys',
  habits: 'exploreHabits',
  stories: 'exploreStories',
  sessions: 'exploreSessions',
  context: 'exploreContext',
};

const dataSectionKeys: Partial<Record<string, readonly RouteLoaderKey[]>> = {
  activity: ['dataActivity'],
  coverage: ['dataCoverage', 'dataArchiveCoverage'],
  import: ['dataImport'],
  library: ['dataLibrary'],
  connections: ['dataConnections'],
  access: ['dataAccess'],
};

/**
 * Returns the exact tab, section, and subview dynamic `import()` loaders
 * required to render `location`.
 */
export function routeLoadersFor(
  location: RoutePrefetchTarget,
  options?: { skipHome?: boolean },
): RouteLoader[] {
  const { tab, section, contextView, rankingKind } = location;

  if (tab === 'home') {
    return options?.skipHome ? [] : [routeLoaders.home];
  }
  if (tab === 'moments') {
    return [routeLoaders.moments];
  }
  if (tab === 'favorites') {
    const loaders: RouteLoader[] = [routeLoaders.favorites];
    const key =
      section === 'top' && isMetadataRankingKind(rankingKind)
        ? 'rankingsMetadata'
        : favoritesSectionKeys[section];
    if (key) loaders.push(routeLoaders[key]);
    return loaders;
  }
  if (tab === 'explore') {
    const loaders: RouteLoader[] = [routeLoaders.explore];
    const key = exploreSectionKeys[section];
    if (key) loaders.push(routeLoaders[key]);
    if (section === 'context') {
      if (contextView === 'starts')
        loaders.push(routeLoaders.contextPlayStarts);
      else if (contextView === 'places')
        loaders.push(routeLoaders.contextPlacesDevices);
    }
    return loaders;
  }
  if (tab === 'data') {
    const loaders: RouteLoader[] = [routeLoaders.data];
    for (const key of dataSectionKeys[section] ?? []) {
      loaders.push(routeLoaders[key]);
    }
    return loaders;
  }
  return [];
}

/**
 * Starts downloading all route chunks for `location` silently so transient
 * preload failures never cause unhandled rejections or reload loops.
 */
export function prefetchRouteChunks(
  location: RoutePrefetchTarget,
  options?: { skipHome?: boolean },
): void {
  for (const loader of routeLoadersFor(location, options)) {
    prefetchChunk(loader);
  }
}
