import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { SectionShell } from './components/SectionShell';
import { useAnalyticsFreshness } from './analytics-freshness';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArchivePoster } from './components/ArchivePoster';
import { Brand } from './components/Brand';
import { SectionRail } from './components/SectionRail';
import { LogOut } from 'lucide-react';
import { api, type SessionEndReason } from './api';
import { habitsQuery } from './components/explore/habits-query';
import { useRankingPeriod } from './components/favorites/ranking-query';
import { formatCalendarDate } from './shared/format';
import type { Filters } from './shared/types';
import type { ArchiveData } from './components/archive/types';
import { ThemeToggle } from './components/ThemeToggle';
import {
  Button,
  EmptyArchiveState,
  ErrorBoundary,
  InlineError,
  Notice,
  PageHeading,
  type FilterRecoveryActions,
} from './components/ui';
import { lazyWithRetry } from './lib/lazy-recovery';
import { PeriodControl } from './components/filters/PeriodControl';
import { orderPeriodChapters } from './components/filters/period-chapters';
import type { CustomDateDraftSeed } from './components/filters/PeriodPicker';
import { selectionLabel } from './components/filters/selection-label';
import { EntityDetailsProvider } from './components/entity-details-context';
import { useReduceMotionAttribute } from './components/motion/motion-preference';
import { FILTERS_KEY, syncStoredPreference } from './preference-storage';
import {
  PreferenceContext,
  useArchivePreferences,
  usePreferences,
} from './preferences';
import { defaultFilters, filterQuery } from './home-bootstrap';
import { useHydrating } from './hydration';
import { useTheme } from './theme';
import './sign-in.css';
import type { SessionStatus } from './shared/auth';
import { parseChapters } from './shared/chapters';
import type { LifeChapter } from './shared/explore';
import { homeTimelineQuery, type HomeTimeline } from './shared/home-timeline';
import type { ListeningStories } from './shared/listening-stories';
import { prefetchRouteChunks, routeLoaders } from './route-prefetch';
import { prefetchRouteQuery } from './route-queries';
import {
  comparePeriodsKey,
  defaultSection,
  destinationHasMixedFilterScopes,
  hasAnyFilter,
  isPlainLeftClick,
  isValidChapterRecordId,
  isValidComparePeriods,
  isValidCoverageYear,
  isValidIsoDate,
  isValidMonthDay,
  isValidYearMonth,
  locationSearch,
  navigation,
  parseInvalidCustomPeriod,
  readLocation,
  parseLocation,
  type ComparePeriods,
  type ContextView,
  type Destination,
  type InvalidCustomPeriod,
  type Location,
  type SpokenKind,
  type StoryMetric,
  viewFilterScope,
  viewQuery,
} from './navigation';

const LazyHome = lazyWithRetry(routeLoaders.home, 'Home', {
  key: 'route-home',
});
const Moments = lazyWithRetry(routeLoaders.moments, 'Moments', {
  key: 'route-moments',
});
const Favorites = lazyWithRetry(routeLoaders.favorites, 'Favorites', {
  key: 'route-favorites',
});
const Explore = lazyWithRetry(routeLoaders.explore, 'Explore', {
  key: 'route-explore',
});
const YourData = lazyWithRetry(routeLoaders.data, 'YourData', {
  key: 'route-data',
});
const SignIn = lazyWithRetry(() => import('./components/SignIn'), 'SignIn', {
  key: 'route-sign-in',
});

const defaults = defaultFilters(
  Intl.DateTimeFormat().resolvedOptions().timeZone,
);
const PERIOD_KEYS = ['range', 'anchor', 'from', 'to'] as const;
type Period = Pick<Filters, (typeof PERIOD_KEYS)[number]>;
type SectionParamKey =
  | 'artist'
  | 'compare'
  | 'contextView'
  | 'day'
  | 'spokenKind'
  | 'storyMetric'
  | 'chapter';
// A hydrating page keeps the server's default filters for its first render
// and reads the link's filters after hydration.
function initialFilters(hydrating: boolean): Filters {
  if (typeof window === 'undefined') return defaults;
  const urlFilters = hydrating ? {} : readLocation().filters;
  let timezone = defaults.timezone;
  try {
    const saved = JSON.parse(localStorage.getItem(FILTERS_KEY) || '{}');
    if (saved.timezone) timezone = saved.timezone;
  } catch {
    /* Local storage may be unavailable. */
  }
  return { ...defaults, ...urlFilters, timezone };
}
function useSession() {
  return useQuery({
    queryKey: ['session'],
    queryFn: () => api<SessionStatus>('/api/session'),
    retry: false,
  });
}
type InitialView = {
  initialHome?: typeof LazyHome | typeof import('./components/home/Home').Home;
  initialTimezone?: string;
  /** The server's view of `?month=`; the browser reads its own URL. */
  initialMonth?: string;
};

export default function App(props: InitialView) {
  const session = useSession();
  const settings = useArchivePreferences(session.data);
  return (
    <PreferenceContext value={settings}>
      <Workspace session={session} {...props} />
    </PreferenceContext>
  );
}
function Workspace({
  session,
  initialHome,
  initialTimezone,
  initialMonth,
}: InitialView & { session: ReturnType<typeof useSession> }) {
  // Only a server-rendered page passes its Home in, to hydrate.
  const Home = initialHome ?? LazyHome;
  const hydrating = useHydrating();
  const appearance = useTheme();
  useReduceMotionAttribute();
  const client = useQueryClient();
  const preferences = usePreferences();
  const [location, setLocation] = useState(() =>
    // The server renders Home with the request's month, as hydration will.
    typeof window === 'undefined'
      ? parseLocation(
          initialMonth
            ? '?' + new URLSearchParams({ month: initialMonth })
            : '',
        )
      : readLocation(),
  );
  const [exploreCompare, setExploreCompare] = useState<ComparePeriods | null>(
    () =>
      location.tab === 'explore' && location.section === 'compare'
        ? location.compare
        : null,
  );
  const [exploreArtist, setExploreArtist] = useState<string>(() =>
    location.tab === 'explore' && location.section === 'journeys'
      ? location.artist
      : '',
  );
  const journeySearchRef = useRef('');
  const journeyContentRef = useRef<'music' | undefined>(undefined);
  const handleJourneySearchChange = useCallback((search: string) => {
    journeySearchRef.current = search;
  }, []);
  const [exploreContextView, setExploreContextView] = useState<ContextView>(
    () =>
      location.tab === 'explore' && location.section === 'context'
        ? location.contextView
        : 'details',
  );
  const [exploreChapter, setExploreChapter] = useState<string>(() =>
    location.tab === 'explore' && location.section === 'chapters'
      ? location.chapter
      : '',
  );
  const [exploreStoryMonth, setExploreStoryMonth] = useState<string>(() =>
    location.tab === 'explore' && location.section === 'stories'
      ? location.month
      : '',
  );
  const exploreStoryMonthRef = useRef(exploreStoryMonth);
  const [exploreStoryMetric, setExploreStoryMetric] = useState<StoryMetric>(
    () =>
      location.tab === 'explore' && location.section === 'stories'
        ? location.storyMetric
        : 'share',
  );
  const [momentsDay, setMomentsDay] = useState<string>(() =>
    location.tab === 'moments' && location.section === 'on-this-day'
      ? location.day
      : '',
  );
  const [favoritesSpokenKind, setFavoritesSpokenKind] = useState<SpokenKind>(
    () =>
      location.tab === 'favorites' && location.section === 'spoken'
        ? location.spokenKind
        : 'podcast',
  );
  const [monthSyncVersion, setMonthSyncVersion] = useState(0);
  const { tab, section, rankingKind, month } = location;
  const [localFilters, setFilters] = useState<Filters>(() =>
    initialFilters(!!initialHome),
  );
  const localFiltersRef = useRef(localFilters);
  const hydratedFromServer = useRef(!!initialHome);
  const [openHeaderPanel, setOpenHeaderPanel] = useState<
    'sections' | 'period' | null
  >(null);
  const [invalidUrlPeriod, setInvalidUrlPeriod] =
    useState<InvalidCustomPeriod | null>(() =>
      typeof window === 'undefined'
        ? null
        : parseInvalidCustomPeriod(window.location.search),
    );
  const [pickerDraftSeed, setPickerDraftSeed] =
    useState<CustomDateDraftSeed | null>(null);
  const handlePeriodOpenChange = useCallback((open: boolean) => {
    setOpenHeaderPanel((current) =>
      open ? 'period' : current === 'period' ? null : current,
    );
  }, []);
  const handleSectionsOpenChange = useCallback((open: boolean) => {
    setOpenHeaderPanel((current) =>
      open ? 'sections' : current === 'sections' ? null : current,
    );
  }, []);
  const syncExploreMemory = useCallback((next: Location) => {
    if (next.tab !== 'explore') {
      setExploreCompare(null);
      setExploreArtist('');
      journeySearchRef.current = '';
      journeyContentRef.current = undefined;
      setExploreContextView('details');
      setExploreChapter('');
      exploreStoryMonthRef.current = '';
      setExploreStoryMonth('');
      setExploreStoryMetric('share');
    } else if (next.section === 'stories') {
      journeyContentRef.current = undefined;
      exploreStoryMonthRef.current = next.month;
      setExploreStoryMonth(next.month);
      setExploreStoryMetric(next.storyMetric);
    } else {
      setExploreStoryMonth(exploreStoryMonthRef.current);
      if (next.section !== 'journeys') {
        journeyContentRef.current = undefined;
      }
      if (next.section === 'compare') {
        setExploreCompare(next.compare);
      } else if (next.section === 'journeys') {
        setExploreArtist(next.artist);
      } else if (next.section === 'context') {
        setExploreContextView(next.contextView);
      } else if (next.section === 'chapters') {
        setExploreChapter(next.chapter);
      }
    }
    if (next.tab !== 'moments') {
      setMomentsDay('');
    } else if (next.section === 'on-this-day') {
      setMomentsDay(next.day);
    }
    if (next.tab !== 'favorites') {
      setFavoritesSpokenKind('podcast');
    } else if (next.section === 'spoken') {
      setFavoritesSpokenKind(next.spokenKind);
    }
  }, []);
  useEffect(() => {
    if (hydratedFromServer.current) {
      const was = localFiltersRef.current;
      const linked = { ...was, ...readLocation().filters };
      if (filterQuery(linked) !== filterQuery(was)) {
        localFiltersRef.current = linked;
        setFilters(linked);
      }
    }
    // Old links land on their canonical URL without a new history entry.
    const canonical = locationSearch(readLocation());
    if (window.location.search && canonical !== window.location.search)
      history.replaceState(null, '', canonical);
    const restore = () => {
      const next = readLocation();
      setLocation(next);
      syncExploreMemory(next);
      setMonthSyncVersion((v) => v + 1);
      setInvalidUrlPeriod(parseInvalidCustomPeriod(window.location.search));
      setFilters((old) => {
        const updated = { ...old, ...next.filters };
        localFiltersRef.current = updated;
        return updated;
      });
      setOpenHeaderPanel(null);
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [syncExploreMemory]);
  const current = navigation.find((item) => item.id === tab) || navigation[0];
  const currentSection = current.sections.find((item) => item.id === section);
  useEffect(() => {
    document.title =
      `Music Stats — ${current.label}` +
      (currentSection ? ` · ${currentSection.label}` : '');
  }, [current, currentSection]);
  // The period held before a span was dragged on Home's timeline.
  const [beforeSpan, setBeforeSpan] = useState<Period | null>(null);
  const [journeyLaunch, setJourneyLaunch] = useState<{
    key: string;
    from: { tab: Destination; section: string; label: string };
    nonce: number;
  } | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState(false);
  const [sessionEndReason, setSessionEndReason] =
    useState<SessionEndReason | null>(null);
  const [retryingSessionError, setRetryingSessionError] =
    useState<Error | null>(null);
  // Browsers also spell America/Argentina/Buenos_Aires as America/Buenos_Aires.
  // Keep the seeded query key for aliases, but respect a genuinely different zone.
  const [browserZone] = useState(() =>
    initialTimezone
      ? new Intl.DateTimeFormat('en', {
          timeZone: initialTimezone,
        }).resolvedOptions().timeZone
      : undefined,
  );
  const bootZone =
    hydrating || localFilters.timezone === browserZone
      ? initialTimezone
      : undefined;
  const defaultZone =
    hydrating || defaults.timezone === browserZone
      ? initialTimezone
      : undefined;
  const resolvedDefaultTimezone = defaultZone ?? defaults.timezone;
  const filters = {
    ...localFilters,
    timezone: preferences?.values.timezone ?? bootZone ?? localFilters.timezone,
  };
  const freshness = useAnalyticsFreshness(
    !!session.data?.authenticated,
    filters.timezone,
    (reason) => {
      if (!reason) return;
      setSessionEndReason((current) =>
        reason.kind === 'expired' &&
        (current?.kind === 'signed-out' || current?.kind === 'passkey-removed')
          ? current
          : reason,
      );
    },
  );
  const query = filterQuery(filters);
  const view = currentSection?.view ?? current.view;
  const customValid =
    !view.filters.period ||
    filters.range !== 'custom' ||
    (!!filters.from && !!filters.to && filters.from <= filters.to);
  const showFilters = hasAnyFilter(view.filters);
  // Habits and Top lists read their own endpoints; the banner shows their resolved period.
  const onHabits = tab === 'explore' && currentSection?.id === 'habits';
  const habits = useQuery({
    ...habitsQuery(viewQuery(query, view.filters)),
    enabled: !!session.data?.authenticated && customValid && onHabits,
  });
  const onTopLists = tab === 'favorites' && currentSection?.id === 'top';
  const topListsPeriod = useRankingPeriod(
    viewQuery(query, view.filters),
    !!session.data?.authenticated && customValid && onTopLists,
  );
  const authenticated = !!session.data?.authenticated;
  const chaptersQuery = useQuery({
    queryKey: ['chapters'],
    queryFn: () => api<{ chapters: LifeChapter[] }>('/api/chapters'),
    enabled: authenticated && view.filters.period,
  });
  const chapters = useMemo(
    () => orderPeriodChapters(parseChapters(chaptersQuery.data)),
    [chaptersQuery.data],
  );
  const archiveEmpty =
    freshness.data?.first_day === null && freshness.data?.last_day === null;
  // Empty Home reads /api/archive to gate the Connect Spotify onboarding link
  // on server config. Coverage banners read from /api/analytics/revision.
  const archiveCoverage = useQuery({
    queryKey: ['archive'],
    queryFn: ({ signal }) => api<ArchiveData>('/api/archive', { signal }),
    enabled: authenticated && tab === 'home' && archiveEmpty,
  });
  const archiveCatalogActive = tab === 'data' && section === 'library';
  const archiveStamp =
    freshness.data &&
    (freshness.data.revision !== undefined ||
      freshness.data.instance !== undefined)
      ? `${freshness.data.instance ?? ''}:${freshness.data.revision ?? ''}`
      : undefined;
  const lastArchiveStamp = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (archiveStamp === undefined) return;
    if (
      lastArchiveStamp.current !== undefined &&
      lastArchiveStamp.current !== archiveStamp
    )
      void client.invalidateQueries({ queryKey: ['archive'] });
    lastArchiveStamp.current = archiveStamp;
  }, [client, archiveStamp]);
  const catalogRevision = freshness.data?.catalog_revision;
  const lastCatalogArchiveRevision = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (catalogRevision === undefined) return;
    if (
      archiveCatalogActive &&
      lastCatalogArchiveRevision.current !== undefined &&
      lastCatalogArchiveRevision.current !== catalogRevision
    )
      void client.invalidateQueries({ queryKey: ['archive'] });
    if (
      archiveCatalogActive ||
      lastCatalogArchiveRevision.current === undefined
    )
      lastCatalogArchiveRevision.current = catalogRevision;
  }, [client, archiveCatalogActive, catalogRevision]);
  const hasInitialHome = !!initialHome;
  useEffect(() => {
    // Download the active route's tab, section, and subview chunks in parallel
    // with /api/session before the session.isPending gate renders.
    prefetchRouteChunks(
      {
        tab: location.tab,
        section: location.section,
        contextView: location.contextView,
        rankingKind: location.rankingKind,
      },
      { skipHome: hasInitialHome },
    );
  }, [
    hasInitialHome,
    location.contextView,
    location.rankingKind,
    location.section,
    location.tab,
  ]);
  const sectionQuery = viewQuery(query, view.filters);
  const skipEmptyPrefetch =
    !!view.emptyArchiveOnboarding &&
    archiveEmpty &&
    !(
      tab === 'data' &&
      section === 'coverage' &&
      ((freshness.data?.rejected ?? 0) > 0 || (freshness.data?.review ?? 0) > 0)
    );
  useEffect(() => {
    if (!authenticated || !customValid || skipEmptyPrefetch) return;
    // Start the page's data alongside its lazy chunks instead of after them.
    if (view.prefetch === 'timeline') {
      const activeMonth =
        location.tab === 'home'
          ? typeof window === 'undefined'
            ? location.month
            : readLocation().month
          : '';
      void client.prefetchQuery({
        queryKey: ['home-timeline', query],
        queryFn: ({ signal }) =>
          api<HomeTimeline>(
            '/api/home-timeline?' +
              homeTimelineQuery(query, {
                view: 'overview',
                month: activeMonth || undefined,
              }),
            { signal },
          ),
      });
      return;
    }
    if (view.prefetch === 'stories') {
      void client.prefetchQuery({
        queryKey: ['listening-stories', query],
        queryFn: ({ signal }) =>
          api<ListeningStories>('/api/listening-stories?' + query, { signal }),
      });
      return;
    }
    // Top lists and Activity update sort/search directly in the URL; read
    // the live URL so filter changes never prefetch with stale parameters.
    const liveLocation = readLocation();
    prefetchRouteQuery(client, {
      location: {
        ...location,
        rankingSort: liveLocation.rankingSort,
        search: liveLocation.search,
      },
      sectionQuery,
      timezone: filters.timezone,
      journeySearch: journeySearchRef.current,
      journeyContent: journeyContentRef.current,
    });
  }, [
    authenticated,
    client,
    customValid,
    filters.timezone,
    location,
    query,
    sectionQuery,
    skipEmptyPrefetch,
    view,
  ]);
  const syncFiltersToUrl = useCallback((next: Filters) => {
    const search = locationSearch({ ...readLocation(), filters: next });
    if (search !== window.location.search)
      history.replaceState(null, '', search);
  }, []);
  const navigate = useCallback(
    (next: Partial<Location> & { tab: Destination }) => {
      const currentLoc = readLocation();
      if (currentLoc.tab === 'explore' && currentLoc.section === 'stories') {
        exploreStoryMonthRef.current = currentLoc.month;
      }
      const targetSection = next.section ?? defaultSection[next.tab];
      const sameView =
        next.tab === currentLoc.tab && targetSection === currentLoc.section;
      const merged: Partial<Location> & { tab: Destination } = sameView
        ? {
            ...next,
            section: targetSection,
            ...(next.rankingKind === undefined &&
            next.tab === 'favorites' &&
            targetSection === 'top' &&
            new URLSearchParams(window.location.search).has('kind')
              ? { rankingKind: currentLoc.rankingKind }
              : {}),
            ...(next.rankingSort === undefined &&
            next.tab === 'favorites' &&
            targetSection === 'top' &&
            currentLoc.rankingSort !== 'events'
              ? { rankingSort: currentLoc.rankingSort }
              : {}),
            ...(next.search === undefined && currentLoc.search
              ? { search: currentLoc.search }
              : {}),
            ...(next.compare === undefined && currentLoc.compare
              ? { compare: currentLoc.compare }
              : {}),
            ...(next.artist === undefined && currentLoc.artist
              ? { artist: currentLoc.artist }
              : {}),
            ...(next.contextView === undefined &&
            currentLoc.contextView !== 'details'
              ? { contextView: currentLoc.contextView }
              : {}),
            ...(next.day === undefined && currentLoc.day
              ? { day: currentLoc.day }
              : {}),
            ...(next.spokenKind === undefined &&
            currentLoc.spokenKind !== 'podcast'
              ? { spokenKind: currentLoc.spokenKind }
              : {}),
            ...(next.coverageYear === undefined &&
            currentLoc.coverageYear !== null
              ? { coverageYear: currentLoc.coverageYear }
              : {}),
            ...(next.coverageDay === undefined && currentLoc.coverageDay
              ? { coverageDay: currentLoc.coverageDay }
              : {}),
            ...(next.month === undefined &&
            next.tab === 'explore' &&
            targetSection === 'stories' &&
            currentLoc.month
              ? { month: currentLoc.month }
              : {}),
            ...(next.storyMetric === undefined &&
            currentLoc.storyMetric !== 'share'
              ? { storyMetric: currentLoc.storyMetric }
              : {}),
            ...(next.chapter === undefined && currentLoc.chapter
              ? { chapter: currentLoc.chapter }
              : {}),
          }
        : next;
      const search = locationSearch({
        ...merged,
        filters: localFiltersRef.current,
      });
      if (search !== window.location.search)
        history.pushState(null, '', search);
      const nextLoc = readLocation();
      setLocation(nextLoc);
      syncExploreMemory(nextLoc);
      setMonthSyncVersion((v) => v + 1);
      setOpenHeaderPanel(null);
      document.scrollingElement?.scrollTo?.({ top: 0, behavior: 'instant' });
    },
    [syncExploreMemory],
  );
  const rememberedSectionTarget = (
    targetTab: Destination,
    targetSection: string,
    storyMonth: string = exploreStoryMonth,
  ): Partial<Omit<Location, 'filters'>> & {
    tab: Destination;
    section: string;
  } => {
    const base = { tab: targetTab, section: targetSection };
    if (targetTab !== tab) return base;
    if (targetTab === 'explore') {
      if (targetSection === 'compare' && exploreCompare) {
        return { ...base, compare: exploreCompare };
      }
      if (targetSection === 'journeys' && exploreArtist) {
        return { ...base, artist: exploreArtist };
      }
      if (targetSection === 'context' && exploreContextView !== 'details') {
        return { ...base, contextView: exploreContextView };
      }
      if (targetSection === 'chapters' && exploreChapter) {
        return { ...base, chapter: exploreChapter };
      }
      if (targetSection === 'stories') {
        return {
          ...base,
          ...(storyMonth ? { month: storyMonth } : {}),
          ...(exploreStoryMetric !== 'share'
            ? { storyMetric: exploreStoryMetric }
            : {}),
        };
      }
      return base;
    }
    if (
      targetTab === 'moments' &&
      targetSection === 'on-this-day' &&
      momentsDay
    ) {
      return { ...base, day: momentsDay };
    }
    if (
      targetTab === 'favorites' &&
      targetSection === 'spoken' &&
      favoritesSpokenKind !== 'podcast'
    ) {
      return { ...base, spokenKind: favoritesSpokenKind };
    }
    return base;
  };
  const openDestination = (id: Destination) => {
    navigate(rememberedSectionTarget(id, defaultSection[id]));
  };
  const setHomeMonth = useCallback((nextMonth: string | null) => {
    const normalized = nextMonth ?? '';
    const search = locationSearch({
      tab: 'home',
      month: normalized,
      filters: localFiltersRef.current,
    });
    if (search !== window.location.search)
      history.replaceState(null, '', search);
  }, []);
  const updateSectionParam = useCallback(
    <K extends SectionParamKey>({
      tab: targetTab,
      section: targetSection,
      key,
      value,
      historyMode,
      onMemorySync,
      isEqual = Object.is,
    }: {
      tab: Destination;
      section: string;
      key: K;
      value: Location[K];
      historyMode: 'push' | 'replace';
      onMemorySync?: (value: Location[K]) => void;
      isEqual?: (current: Location[K], next: Location[K]) => boolean;
    }) => {
      const currentLoc = readLocation();
      if (currentLoc.tab !== targetTab || currentLoc.section !== targetSection)
        return;
      const search = locationSearch({
        ...currentLoc,
        [key]: value,
        filters: localFiltersRef.current,
      });
      if (search !== window.location.search) {
        if (historyMode === 'push') {
          history.pushState(null, '', search);
        } else {
          history.replaceState(null, '', search);
        }
      }
      onMemorySync?.(value);
      setLocation((was) =>
        was.tab === targetTab &&
        was.section === targetSection &&
        isEqual(was[key], value)
          ? was
          : { ...was, [key]: value },
      );
    },
    [],
  );
  const setJourneyArtist = useCallback(
    (artistKey: string) => {
      const normalized = artistKey.trim();
      updateSectionParam({
        tab: 'explore',
        section: 'journeys',
        key: 'artist',
        value: normalized,
        historyMode: 'replace',
        onMemorySync: setExploreArtist,
      });
    },
    [updateSectionParam],
  );
  const setComparePeriods = useCallback(
    (periods: ComparePeriods) => {
      if (!isValidComparePeriods(periods)) return;
      updateSectionParam({
        tab: 'explore',
        section: 'compare',
        key: 'compare',
        value: periods,
        historyMode: 'replace',
        onMemorySync: setExploreCompare,
        isEqual: (was, next) =>
          comparePeriodsKey(was) === comparePeriodsKey(next),
      });
    },
    [updateSectionParam],
  );
  const setContextView = useCallback(
    (nextView: ContextView) => {
      updateSectionParam({
        tab: 'explore',
        section: 'context',
        key: 'contextView',
        value: nextView,
        historyMode: 'push',
        onMemorySync: setExploreContextView,
      });
    },
    [updateSectionParam],
  );
  const setOnThisDay = useCallback(
    (nextDay: string | null) => {
      const normalized = nextDay && isValidMonthDay(nextDay) ? nextDay : '';
      updateSectionParam({
        tab: 'moments',
        section: 'on-this-day',
        key: 'day',
        value: normalized,
        historyMode: 'push',
        onMemorySync: setMomentsDay,
      });
    },
    [updateSectionParam],
  );
  const setSpokenKind = useCallback(
    (nextKind: SpokenKind) => {
      updateSectionParam({
        tab: 'favorites',
        section: 'spoken',
        key: 'spokenKind',
        value: nextKind,
        historyMode: 'push',
        onMemorySync: setFavoritesSpokenKind,
      });
    },
    [updateSectionParam],
  );
  const setCoverageYear = useCallback(
    (
      nextYear: number | null,
      options?: { historyMode?: 'push' | 'replace' },
    ) => {
      const currentLoc = readLocation();
      if (currentLoc.tab !== 'data' || currentLoc.section !== 'coverage')
        return;
      const normalized = isValidCoverageYear(nextYear) ? nextYear : null;
      const search = locationSearch({
        ...currentLoc,
        coverageYear: normalized,
        coverageDay: '',
        filters: localFiltersRef.current,
      });
      if (search !== window.location.search) {
        if (options?.historyMode === 'replace') {
          history.replaceState(null, '', search);
        } else {
          history.pushState(null, '', search);
        }
      }
      setLocation((was) =>
        was.tab === 'data' &&
        was.section === 'coverage' &&
        was.coverageYear === normalized &&
        was.coverageDay === ''
          ? was
          : { ...was, coverageYear: normalized, coverageDay: '' },
      );
    },
    [],
  );
  const setCoverageDay = useCallback((nextDay: string) => {
    const currentLoc = readLocation();
    if (currentLoc.tab !== 'data' || currentLoc.section !== 'coverage') return;
    const normalized = isValidIsoDate(nextDay) ? nextDay : '';
    const nextYear = normalized
      ? Number(normalized.slice(0, 4))
      : currentLoc.coverageYear;
    const search = locationSearch({
      ...currentLoc,
      coverageYear: nextYear,
      coverageDay: normalized,
      filters: localFiltersRef.current,
    });
    if (search !== window.location.search) {
      history.pushState(null, '', search);
    }
    setLocation((was) =>
      was.tab === 'data' &&
      was.section === 'coverage' &&
      was.coverageYear === nextYear &&
      was.coverageDay === normalized
        ? was
        : { ...was, coverageYear: nextYear, coverageDay: normalized },
    );
  }, []);
  const filterByChapter = useCallback(
    (from: string, to: string) => {
      if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) return;
      const nextFilters: Filters = {
        ...localFiltersRef.current,
        range: 'custom',
        from,
        to,
      };
      localFiltersRef.current = nextFilters;
      setFilters(nextFilters);
      setBeforeSpan(null);
      setInvalidUrlPeriod(null);
      navigate({ tab: 'favorites', section: 'top' });
    },
    [navigate],
  );
  const openActivityDay = useCallback(
    (day: string) => {
      if (!isValidIsoDate(day)) return;
      const nextFilters: Filters = {
        ...localFiltersRef.current,
        range: 'custom',
        from: day,
        to: day,
        content: 'all',
        minimum_ms: 0,
      };
      localFiltersRef.current = nextFilters;
      setFilters(nextFilters);
      setBeforeSpan(null);
      setInvalidUrlPeriod(null);
      navigate({ tab: 'data', section: 'activity' });
    },
    [navigate],
  );
  const setStoryMonth = useCallback((nextMonth: string) => {
    const currentLoc = readLocation();
    if (currentLoc.tab !== 'explore' || currentLoc.section !== 'stories')
      return;
    const normalized = isValidYearMonth(nextMonth) ? nextMonth : '';
    const search = locationSearch({
      ...currentLoc,
      month: normalized,
      filters: localFiltersRef.current,
    });
    if (search !== window.location.search) {
      history.replaceState(null, '', search);
    }
    exploreStoryMonthRef.current = normalized;
  }, []);
  const setStoryMetric = useCallback(
    (nextMetric: StoryMetric) => {
      updateSectionParam({
        tab: 'explore',
        section: 'stories',
        key: 'storyMetric',
        value: nextMetric,
        historyMode: 'push',
        onMemorySync: setExploreStoryMetric,
      });
    },
    [updateSectionParam],
  );
  const setLifeChapter = useCallback(
    (chapterId: string | null) => {
      const normalized =
        chapterId && isValidChapterRecordId(chapterId) ? chapterId : '';
      updateSectionParam({
        tab: 'explore',
        section: 'chapters',
        key: 'chapter',
        value: normalized,
        historyMode: 'push',
        onMemorySync: setExploreChapter,
      });
    },
    [updateSectionParam],
  );
  const openLifeChapter = useCallback(
    (chapterId: string) => {
      if (!isValidChapterRecordId(chapterId)) return;
      navigate({ tab: 'explore', section: 'chapters', chapter: chapterId });
    },
    [navigate],
  );
  const readHomeMonth = useCallback(() => readLocation().month, []);
  const currentMonth =
    typeof window === 'undefined' ? month : readLocation().month;
  const journeyOriginRef = useRef<{
    tab: Destination;
    section: string;
    label: string;
  }>({
    tab,
    section,
    label: currentSection ? currentSection.label : current.label,
  });
  useEffect(() => {
    journeyOriginRef.current = {
      tab,
      section,
      label: currentSection ? currentSection.label : current.label,
    };
  }, [tab, section, currentSection, current.label]);
  const openArtistJourney = useCallback(
    (artistKey: string) => {
      const from = journeyOriginRef.current;
      journeySearchRef.current = '';
      journeyContentRef.current = undefined;
      setJourneyLaunch((prev) => ({
        key: artistKey,
        from,
        nonce: (prev?.nonce ?? 0) + 1,
      }));
      navigate({ tab: 'explore', section: 'journeys', artist: artistKey });
    },
    [navigate],
  );
  // Every filter change goes through here, so the URL and the ref that
  // navigation reads never fall behind the filters on screen.
  function applyFilters(next: Filters) {
    localFiltersRef.current = next;
    setFilters(next);
    syncFiltersToUrl(next);
  }
  function applyCustomPeriod(from: string, to: string) {
    applyFilters({
      ...localFiltersRef.current,
      range: 'custom',
      from,
      to,
    });
    setBeforeSpan(null);
    setInvalidUrlPeriod(null);
  }
  function persistTimezone(timezone: string, previousTimezone: string) {
    if (!preferences) {
      syncStoredPreference({ timezone });
      return;
    }
    void preferences.save({ timezone }).then(
      () => {
        if (!preferences.syncsStorage) {
          syncStoredPreference({ timezone });
        }
      },
      () => {
        const confirmedTimezone = client.getQueryData<SessionStatus>([
          'session',
        ])?.preferences?.timezone;
        const restored = confirmedTimezone ?? previousTimezone;
        setFilters((current) => {
          if (current.timezone !== timezone) return current;
          const reverted = { ...current, timezone: restored };
          localFiltersRef.current = reverted;
          return reverted;
        });
      },
    );
  }
  function update<K extends keyof Filters>(key: K, value: Filters[K]) {
    const previousTimezone = localFiltersRef.current.timezone;
    const next = { ...localFiltersRef.current, [key]: value };
    if (key === 'timezone') {
      localFiltersRef.current = next;
      setFilters(next);
    } else applyFilters(next);
    // Any other choice of period forgets the one a dragged span replaced.
    if ((PERIOD_KEYS as readonly string[]).includes(key)) {
      setBeforeSpan(null);
      setInvalidUrlPeriod(null);
    }
    if (key === 'timezone' && typeof value === 'string') {
      persistTimezone(value, previousTimezone);
    }
  }
  const sessionError =
    session.error ?? (session.isFetching ? retryingSessionError : null);
  if (session.isPending && !sessionError)
    return (
      <main className="login">
        <ThemeToggle {...appearance} />
        <p className="login-line">Opening your archive…</p>
      </main>
    );
  if (sessionError)
    return (
      <ArchivePoster appearance={appearance}>
        <h1 className="login-title">Archive unavailable</h1>
        <p className="login-line" role="alert">
          {sessionError.message}
        </p>
        <Button
          disabled={session.isFetching}
          aria-busy={session.isFetching || undefined}
          onClick={() => {
            if (session.isFetching) return;
            setRetryingSessionError(sessionError);
            void session.refetch().finally(() => setRetryingSessionError(null));
          }}
        >
          {session.isFetching ? 'Trying again…' : 'Try again'}
        </Button>
        <p className="login-line">
          {import.meta.env.DEV
            ? 'In development, start both the Vite and Bun servers.'
            : 'Check your connection and try again, or reload the page if the problem continues.'}
        </p>
      </ArchivePoster>
    );
  if (!session.data?.authenticated)
    return (
      <ErrorBoundary
        tier="section"
        name="Sign in"
        subject="sign in"
        hint="Try reloading the page if the problem continues."
      >
        <Suspense
          fallback={
            <main className="login" role="status">
              <p className="login-line">Opening Music Stats…</p>
            </main>
          }
        >
          <SignIn
            session={session.data}
            appearance={appearance}
            sessionEndReason={sessionEndReason}
            onAuthenticated={async () => {
              const result = await session.refetch();
              if (result.data?.authenticated) setSessionEndReason(null);
              return result;
            }}
          />
        </Suspense>
      </ErrorBoundary>
    );
  const revisionCoverage =
    freshness.data &&
    (freshness.data.first !== undefined ||
      freshness.data.last !== undefined ||
      freshness.data.review !== undefined ||
      freshness.data.rejected !== undefined)
      ? {
          first: freshness.data.first ?? null,
          last: freshness.data.last ?? null,
          review: freshness.data.review ?? 0,
          rejected: freshness.data.rejected ?? 0,
        }
      : undefined;
  const c = view.coverageBanner ? revisionCoverage : undefined;
  // Habits and Top lists show their own response's window.
  const selectedWindow = !view.filters.period
    ? undefined
    : onHabits
      ? habits.data?.period
      : onTopLists
        ? topListsPeriod
        : undefined;
  // An empty archive (from the freshness poll) opens import onboarding on
  // views that request it. Keep Coverage calendar mounted when archive
  // coverage reports rejected or ambiguous review records so Inspect review
  // records stays accessible.
  const coverageHasReviewRecords =
    tab === 'data' &&
    section === 'coverage' &&
    ((c?.rejected ?? 0) > 0 || (c?.review ?? 0) > 0);
  const emptySelection =
    !!view.emptyArchiveOnboarding && archiveEmpty && !coverageHasReviewRecords;
  const openImport = () => navigate({ tab: 'data', section: 'import' });
  const openMilestones = () =>
    navigate({ tab: 'moments', section: 'milestones' });
  const openConnections = () =>
    navigate({ tab: 'data', section: 'connections' });
  const onAllHistory = () => update('range', 'all');
  const onAnchorLatest = () => update('anchor', 'latest');
  const onClearMinimumMs = () => update('minimum_ms', 0);
  const onShowAllMusic = () => update('content', 'music');
  const onResetFilters = () => {
    applyFilters(defaultFilters(localFiltersRef.current.timezone));
    setBeforeSpan(null);
    setInvalidUrlPeriod(null);
  };
  const onResetPopoverFilters = () => {
    const currentFilters = localFiltersRef.current;
    const nextDefaults = defaultFilters(resolvedDefaultTimezone);
    const next: Filters = {
      ...currentFilters,
      ...(view.filters.period
        ? {
            range: nextDefaults.range,
            anchor: nextDefaults.anchor,
            from: nextDefaults.from,
            to: nextDefaults.to,
          }
        : {}),
      ...(view.filters.content ? { content: nextDefaults.content } : {}),
      ...(view.filters.count ? { minimum_ms: nextDefaults.minimum_ms } : {}),
      ...(view.filters.timezone ? { timezone: nextDefaults.timezone } : {}),
    };
    const timezoneChanged =
      view.filters.timezone && filters.timezone !== resolvedDefaultTimezone;
    applyFilters(next);
    if (view.filters.period) {
      setBeforeSpan(null);
      setInvalidUrlPeriod(null);
    }
    if (timezoneChanged) {
      persistTimezone(resolvedDefaultTimezone, currentFilters.timezone);
    }
  };
  const filterRecovery: FilterRecoveryActions = {
    onAllHistory,
    onAnchorLatest,
    onClearMinimumMs,
    onShowAllMusic,
    onResetFilters,
    onOpenData: openImport,
  };
  const archiveSpan =
    freshness.data?.first_day || freshness.data?.last_day
      ? freshness.data
      : c?.first && c?.last
        ? { first_day: c.first.slice(0, 10), last_day: c.last.slice(0, 10) }
        : freshness.data;
  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    setSignOutError(false);
    try {
      await api('/api/session', { method: 'DELETE' });
      client.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'session',
      });
      await session.refetch();
    } catch {
      setSignOutError(true);
    } finally {
      setSigningOut(false);
    }
  }
  const topListsView =
    tab === 'favorites' && section === 'top' && !emptySelection;
  const activeScope = destinationHasMixedFilterScopes(current)
    ? viewFilterScope(view)
    : null;
  const hideCoverageBanner = archiveEmpty && emptySelection;
  const coverageBanner = c ? (
    <div className="coverage-banner">
      <span className="status-dot" />
      <div className="coverage-banner-text">
        {c.last ? (
          <>
            Archive records span{' '}
            <strong>
              {c.first ? formatCalendarDate(c.first.slice(0, 10)) : undefined}
            </strong>{' '}
            to <strong>{formatCalendarDate(c.last.slice(0, 10))}</strong> (UTC).{' '}
            {selectedWindow?.from && (
              <>
                Selected window: {formatCalendarDate(selectedWindow.from)}{' '}
                through{' '}
                {selectedWindow.to
                  ? formatCalendarDate(selectedWindow.to)
                  : undefined}
                .{' '}
              </>
            )}
            Coverage may contain gaps.
          </>
        ) : (
          'Your archive is empty. Import history to get started.'
        )}
        {c.review > 0 && (
          <>
            {' '}
            {c.review} ambiguous records are excluded pending reconciliation.
          </>
        )}
      </div>
      <div className="coverage-banner-actions">
        {activeScope && (
          <span className="coverage-banner-scope">{activeScope.label}</span>
        )}
        <Button variant="link" onClick={openImport}>
          {c.last ? 'Manage data' : 'Import history'}
        </Button>
      </div>
    </div>
  ) : activeScope?.railLabel && !view.coverageBanner ? (
    <div className="coverage-banner coverage-banner-scope-only">
      <span className="coverage-banner-scope">{activeScope.label}</span>
    </div>
  ) : null;
  return (
    <EntityDetailsProvider
      query={query}
      timezone={filters.timezone}
      onOpenJourney={openArtistJourney}
      onOpenActivityDay={openActivityDay}
      onOpenLifeChapter={openLifeChapter}
    >
      <div className="app-shell">
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        <header className="app-bar">
          <Brand onNavigate={() => openDestination('home')} />
          <nav className="app-nav" aria-label="Main navigation">
            {navigation.map((n) => (
              <a
                className="ui-tab app-nav-item"
                href={locationSearch({
                  ...rememberedSectionTarget(n.id, defaultSection[n.id]),
                  filters,
                })}
                aria-current={tab === n.id ? 'page' : undefined}
                key={n.id}
                onClick={(event) => {
                  if (!isPlainLeftClick(event)) return;
                  event.preventDefault();
                  openDestination(n.id);
                }}
              >
                <n.icon size={20} aria-hidden="true" />
                <span>{n.label}</span>
              </a>
            ))}
          </nav>
          {showFilters && (
            <PeriodControl
              filters={filters}
              defaultTimezone={resolvedDefaultTimezone}
              update={update}
              onApplyCustom={applyCustomPeriod}
              onReset={onResetPopoverFilters}
              initialDraft={pickerDraftSeed}
              archive={freshness.data}
              chapters={chapters}
              capabilities={view.filters}
              open={openHeaderPanel === 'period'}
              onOpenChange={handlePeriodOpenChange}
            />
          )}
          <div className="app-bar-actions">
            <ThemeToggle {...appearance} />
            {session.data.password_required && (
              <Button
                variant="quiet"
                size="large"
                className="sign-out-button"
                aria-label={signingOut ? 'Signing out…' : 'Sign out'}
                disabled={signingOut}
                onClick={() => {
                  void handleSignOut();
                }}
              >
                <LogOut size={16} aria-hidden="true" />{' '}
                <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
              </Button>
            )}
          </div>
        </header>
        <div className="app-workspace">
          {current.sections.length > 0 && (
            <SectionRail
              key={tab}
              destination={current}
              section={section}
              open={openHeaderPanel === 'sections'}
              onOpenChange={handleSectionsOpenChange}
              hrefForSection={(id) =>
                locationSearch({
                  ...rememberedSectionTarget(tab, id),
                  filters,
                })
              }
              onSelect={(id) =>
                navigate(
                  rememberedSectionTarget(
                    tab,
                    id,
                    exploreStoryMonthRef.current,
                  ),
                )
              }
            />
          )}
          <main
            className="main"
            id="main-content"
            data-section={tab}
            data-subsection={section || undefined}
            tabIndex={-1}
          >
            {preferences?.failedChange && (
              <InlineError
                className="app-preference-error"
                title={`Could not save ${preferences.failedChange.label}`}
                message="Your previous setting was restored because the server could not save the change."
                onRetry={preferences.retry}
                retryDisabled={Boolean(preferences.retrying)}
                onDismiss={preferences.dismiss}
              />
            )}
            <PageHeading
              quiet={tab === 'home' || topListsView}
              icon={currentSection?.icon}
              eyebrow={currentSection && current.label}
              compact={tab === 'data'}
              title={currentSection ? currentSection.label : current.label}
              line={tab === 'home' ? current.description : undefined}
              aside={
                tab === 'home' && (
                  <span className="page-edition" aria-hidden="true">
                    {String(navigation.indexOf(current) + 1).padStart(2, '0')} /{' '}
                    {String(navigation.length).padStart(2, '0')}
                  </span>
                )
              }
            />
            {!hideCoverageBanner && coverageBanner}
            {signOutError && (
              <Notice tone="error" role="alert">
                Could not sign out. Check your connection and try again.
                <Button
                  size="compact"
                  disabled={signingOut}
                  onClick={() => void handleSignOut()}
                >
                  Try again
                </Button>
              </Notice>
            )}
            {view.filters.period &&
              openHeaderPanel !== 'period' &&
              (!customValid || invalidUrlPeriod) &&
              (() => {
                const bad = !customValid
                  ? {
                      from: filters.from,
                      to: filters.to,
                      inverted: Boolean(
                        filters.from && filters.to && filters.from > filters.to,
                      ),
                    }
                  : invalidUrlPeriod!;
                return (
                  <Notice role="alert" className="period-recovery-notice">
                    <span>
                      {bad.inverted
                        ? `Custom dates are out of order (${bad.from} – ${bad.to}).`
                        : 'Choose a valid start and end date.'}
                    </span>
                    <span className="period-recovery-actions">
                      {bad.inverted && (
                        <Button
                          size="compact"
                          onClick={() => applyCustomPeriod(bad.to, bad.from)}
                        >
                          Swap dates
                        </Button>
                      )}
                      <Button
                        size="compact"
                        onClick={() => {
                          setPickerDraftSeed((prev) => ({
                            from: bad.from,
                            to: bad.to,
                            nonce: (prev?.nonce ?? 0) + 1,
                          }));
                          setOpenHeaderPanel('period');
                        }}
                      >
                        Open date picker
                      </Button>
                      <Button
                        variant="quiet"
                        size="compact"
                        onClick={() => {
                          setInvalidUrlPeriod(null);
                          onAllHistory();
                        }}
                      >
                        Reset to All history
                      </Button>
                    </span>
                  </Notice>
                );
              })()}
            {emptySelection ? (
              <EmptyArchiveState
                variant="compact"
                title="Your archive is empty"
                description={
                  tab === 'favorites'
                    ? 'Import your Spotify listening history to unlock your top artists, songs, albums, and shareable cards.'
                    : tab === 'data'
                      ? 'Import your Spotify listening history to see your archive coverage calendar and recorded days.'
                      : 'Import your Spotify listening history to compare eras, explore listening habits, and trace discovery journeys.'
                }
                onImport={openImport}
              />
            ) : (
              <SectionShell
                name={currentSection ? currentSection.label : current.label}
                subject="this section"
                hint={
                  current.sections.length > 0
                    ? 'You can also switch to another section from the sidebar.'
                    : 'You can also switch to another tab from the top navigation.'
                }
                resetKey={`${tab}:${section}:${query}`}
                loadingLabel={`Loading ${current.label.toLowerCase()}…`}
                loadingLayout={view.layout}
              >
                {tab === 'home' && customValid && (
                  <Home
                    query={query}
                    filters={filters}
                    archive={archiveSpan}
                    timezone={filters.timezone}
                    month={currentMonth}
                    readMonth={
                      typeof window === 'undefined' ? undefined : readHomeMonth
                    }
                    monthSyncVersion={monthSyncVersion}
                    onMonthChange={setHomeMonth}
                    archiveEmpty={archiveEmpty}
                    onOpenData={openImport}
                    onOpenConnections={
                      archiveCoverage.data?.spotify?.configured
                        ? openConnections
                        : undefined
                    }
                    onOpenChapters={() =>
                      navigate({ tab: 'explore', section: 'chapters' })
                    }
                    onOpenWeekly={() =>
                      navigate({ tab: 'favorites', section: 'weekly' })
                    }
                    recovery={filterRecovery}
                    onSelectPeriod={(from, to) => {
                      setBeforeSpan(
                        (was) =>
                          was ?? {
                            range: filters.range,
                            anchor: filters.anchor,
                            from: filters.from,
                            to: filters.to,
                          },
                      );
                      setInvalidUrlPeriod(null);
                      // One change, so Home redraws and asks once.
                      applyFilters({
                        ...localFiltersRef.current,
                        range: 'custom',
                        from,
                        to,
                      });
                    }}
                    periodBack={
                      beforeSpan
                        ? {
                            label: selectionLabel(
                              new URLSearchParams(beforeSpan).toString(),
                            ),
                            onBack: () => {
                              applyFilters({
                                ...localFiltersRef.current,
                                ...beforeSpan,
                              });
                              setBeforeSpan(null);
                            },
                          }
                        : undefined
                    }
                    onPlayStory={(storyMonth) =>
                      navigate({
                        tab: 'explore',
                        section: 'stories',
                        month: storyMonth,
                      })
                    }
                  />
                )}
                {tab === 'moments' && customValid && (
                  <Moments
                    section={section}
                    query={query}
                    filters={filters}
                    archive={archiveSpan}
                    timezone={filters.timezone}
                    archiveEmpty={archiveEmpty}
                    day={location.day}
                    onDayChange={setOnThisDay}
                    onOpenActivityDay={openActivityDay}
                    recovery={filterRecovery}
                  />
                )}
                {tab === 'favorites' && customValid && (
                  <Favorites
                    query={query}
                    filters={filters}
                    archive={archiveSpan}
                    timezone={filters.timezone}
                    revision={freshness.data?.revision}
                    section={section}
                    rankingKind={rankingKind}
                    spokenKind={location.spokenKind}
                    recovery={filterRecovery}
                    onSection={(id) =>
                      navigate(rememberedSectionTarget('favorites', id))
                    }
                    onKindChange={(kind) => {
                      const next = { ...readLocation(), rankingKind: kind };
                      const search = locationSearch({
                        ...next,
                        filters: localFiltersRef.current,
                      });
                      if (search !== window.location.search)
                        history.replaceState(null, '', search);
                      setLocation(next);
                    }}
                    onSpokenKindChange={setSpokenKind}
                    onOpenConnections={openConnections}
                  />
                )}
                {tab === 'explore' && customValid && (
                  <Explore
                    archive={archiveSpan}
                    archiveSettled={!freshness.isPending}
                    query={query}
                    filters={filters}
                    timezone={filters.timezone}
                    section={section}
                    month={currentMonth}
                    monthSyncVersion={monthSyncVersion}
                    storyMetric={location.storyMetric}
                    chapter={location.chapter}
                    artist={location.artist}
                    compare={location.compare}
                    contextView={location.contextView}
                    onArtistChange={setJourneyArtist}
                    onJourneySearchChange={handleJourneySearchChange}
                    onCompareChange={setComparePeriods}
                    onContextViewChange={setContextView}
                    onStoryMonthChange={setStoryMonth}
                    onStoryMetricChange={setStoryMetric}
                    onChapterChange={setLifeChapter}
                    onFilterChapter={filterByChapter}
                    onOpenActivityDay={openActivityDay}
                    archiveEmpty={archiveEmpty}
                    journeyLaunch={journeyLaunch}
                    onReturnFromJourney={(from) => {
                      setJourneyLaunch(null);
                      navigate({ tab: from.tab, section: from.section });
                    }}
                    recovery={filterRecovery}
                    onSection={(id, params) => {
                      const {
                        journeyContent,
                        resetJourneySearch,
                        ...navParams
                      } = params ?? {};
                      if (id === 'journeys') {
                        if (resetJourneySearch) journeySearchRef.current = '';
                        journeyContentRef.current = journeyContent;
                      } else {
                        journeyContentRef.current = undefined;
                      }
                      navigate({
                        ...rememberedSectionTarget(
                          'explore',
                          id,
                          exploreStoryMonthRef.current,
                        ),
                        ...navParams,
                      });
                    }}
                  />
                )}
                {tab === 'data' && (
                  <YourData
                    section={section}
                    query={query}
                    filters={filters}
                    timezone={filters.timezone}
                    archive={archiveSpan}
                    archiveSettled={!freshness.isPending}
                    archiveEmpty={archiveEmpty}
                    coverageYear={location.coverageYear}
                    coverageDay={location.coverageDay}
                    onCoverageYearChange={setCoverageYear}
                    onCoverageDayChange={setCoverageDay}
                    onOpenActivityDay={openActivityDay}
                    recovery={filterRecovery}
                    onOpenImport={openImport}
                    onOpenMilestones={openMilestones}
                  />
                )}
              </SectionShell>
            )}
            {freshness.isError && (
              <Notice tone="error">
                Could not verify whether your listening data is up to date.
                <Button size="compact" onClick={() => void freshness.refetch()}>
                  Check for updates
                </Button>
              </Notice>
            )}
            <footer>
              Listening time uses measured source durations. Unknown values stay
              unknown.{' '}
              <span>Music Stats · Your personal listening library</span>
            </footer>
          </main>
        </div>
      </div>
    </EntityDetailsProvider>
  );
}
