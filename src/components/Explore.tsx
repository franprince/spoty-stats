import { useEffect, useState } from 'react';
import { AnalyticsSkeleton } from './QueryFeedback';
import {
  comparePeriodsKey,
  isValidChapterRecordId,
  isValidComparePeriods,
  locationSearch,
  navigation,
  readUrlCompare,
  readUrlParam,
  viewQuery,
  writeUrlCompare,
  writeUrlParam,
  type ComparePeriods,
  type ContextView,
  type Destination,
  type StoryMetric,
} from '../navigation';
import { SectionShell } from './SectionShell';
import type { FilteredViewProps } from './ui';
import { lazyWithRetry } from '../lib/lazy-recovery';
import { routeLoaders } from '../route-prefetch';
import { EntityDetailsProvider } from './entity-details-context';
const CompareEras = lazyWithRetry(routeLoaders.exploreCompare, 'CompareEras', {
  key: 'explore-compare',
});
const LifeChapters = lazyWithRetry(
  routeLoaders.exploreChapters,
  'LifeChapters',
  { key: 'explore-chapters' },
);
const RediscoveryQueue = lazyWithRetry(
  routeLoaders.exploreRediscovery,
  'RediscoveryQueue',
  { key: 'explore-rediscovery' },
);
const DiscoveryJourneys = lazyWithRetry(
  routeLoaders.exploreJourneys,
  'DiscoveryJourneys',
  { key: 'explore-journeys' },
);
const Habits = lazyWithRetry(routeLoaders.exploreHabits, 'Habits', {
  key: 'explore-habits',
});
const ListeningStories = lazyWithRetry(
  routeLoaders.exploreStories,
  'ListeningStories',
  { key: 'explore-stories' },
);
const ListeningContext = lazyWithRetry(
  routeLoaders.exploreContext,
  'ListeningContext',
  { key: 'explore-context' },
);
const Sessions = lazyWithRetry(routeLoaders.exploreSessions, 'Sessions', {
  key: 'explore-sessions',
});
import './explore.css';

const sections = navigation.find((n) => n.id === 'explore')!.sections;

export function Explore({
  archive,
  archiveSettled = false,
  query,
  filters,
  timezone,
  section,
  month,
  monthSyncVersion,
  storyMetric,
  chapter,
  artist,
  compare,
  contextView,
  onArtistChange,
  onJourneySearchChange,
  onCompareChange,
  onContextViewChange,
  onStoryMonthChange,
  onStoryMetricChange,
  onChapterChange,
  onFilterChapter,
  onOpenActivityDay,
  archiveEmpty,
  journeyLaunch,
  onReturnFromJourney,
  recovery,
  onSection,
}: FilteredViewProps & {
  archiveSettled?: boolean;
  timezone?: string;
  section: string;
  month: string;
  monthSyncVersion?: number;
  storyMetric?: StoryMetric;
  chapter?: string;
  artist?: string;
  compare?: ComparePeriods | null;
  contextView?: ContextView;
  onArtistChange?: (artist: string) => void;
  onJourneySearchChange?: (search: string) => void;
  onCompareChange?: (periods: ComparePeriods) => void;
  onContextViewChange?: (view: ContextView) => void;
  onStoryMonthChange?: (month: string) => void;
  onStoryMetricChange?: (metric: StoryMetric) => void;
  onChapterChange?: (chapterId: string | null) => void;
  onFilterChapter?: (from: string, to: string) => void;
  onOpenActivityDay?: (day: string) => void;
  archiveEmpty?: boolean;
  journeyLaunch?: {
    key: string;
    from: { tab: Destination; section: string; label: string };
    nonce: number;
  } | null;
  onReturnFromJourney?: (from: { tab: Destination; section: string }) => void;
  onSection: (
    id: string,
    params?: {
      artist?: string;
      compare?: ComparePeriods | null;
      chapter?: string;
      journeyContent?: 'music';
      resetJourneySearch?: boolean;
    },
  ) => void;
}) {
  // Tools stay mounted once visited so their drafts survive tab switches.
  const [visited, setVisited] = useState<Set<string>>(() => new Set([section]));
  // Adjusting state during render avoids an empty frame before the tool mounts.
  if (!visited.has(section)) setVisited(new Set([...visited, section]));
  const [prevSection, setPrevSection] = useState(section);
  const [journeyKey, setJourneyKey] = useState(() =>
    artist !== undefined ? artist : readUrlParam('artist', { trim: true }),
  );
  const [lastUrlArtist, setLastUrlArtist] = useState(artist ?? '');
  const [lastCompare, setLastCompare] = useState<ComparePeriods | null>(() => {
    const initial = compare !== undefined ? compare : readUrlCompare();
    return isValidComparePeriods(initial) ? initial : null;
  });
  const urlCompareKey = comparePeriodsKey(compare);
  const [lastUrlCompareKey, setLastUrlCompareKey] = useState(urlCompareKey);
  if (
    section !== prevSection ||
    (artist !== undefined && artist !== lastUrlArtist) ||
    (compare !== undefined && urlCompareKey !== lastUrlCompareKey)
  ) {
    if (section !== prevSection) setPrevSection(section);
    if (artist !== undefined && artist !== lastUrlArtist)
      setLastUrlArtist(artist);
    if (compare !== undefined && urlCompareKey !== lastUrlCompareKey)
      setLastUrlCompareKey(urlCompareKey);
    if (artist !== undefined && section === 'journeys') {
      setJourneyKey(artist);
    }
    if (compare !== undefined && section === 'compare') {
      setLastCompare(isValidComparePeriods(compare) ? compare : null);
    }
  }
  const [journeyRequest, setJourneyRequest] = useState(0);
  const [journeyContent, setJourneyContent] = useState<'music' | undefined>();
  const [journeyReturn, setJourneyReturn] = useState<{
    tab?: Destination;
    section: string;
    label: string;
  } | null>(null);
  const [handledLaunchNonce, setHandledLaunchNonce] = useState(0);
  if (journeyLaunch && journeyLaunch.nonce !== handledLaunchNonce) {
    setHandledLaunchNonce(journeyLaunch.nonce);
    setJourneyContent(undefined);
    setJourneyKey(artist !== undefined ? artist : journeyLaunch.key);
    setJourneyRequest((value) => value + 1);
    setJourneyReturn(
      journeyLaunch.from.tab === 'explore' &&
        journeyLaunch.from.section === 'journeys'
        ? null
        : journeyLaunch.from,
    );
  }
  if (section !== 'journeys' && journeyContent) setJourneyContent(undefined);
  // Each tool sends only the filters its header shows, so a hidden one (say,
  // an unfinished custom period) never narrows or breaks it.
  const queryOf = (id: string) =>
    viewQuery(query, sections.find((item) => item.id === id)!.view.filters);
  const journeyQuery = new URLSearchParams(queryOf('journeys'));
  if (journeyContent) journeyQuery.set('content', journeyContent);
  // A record's "Open in Compare eras" seeds both periods (used when standalone).
  const [compareSeed, setCompareSeed] = useState<ComparePeriods | null>(() =>
    compare !== undefined ? compare : readUrlCompare(),
  );
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      (artist !== undefined && compare !== undefined)
    )
      return;
    const syncFromUrl = () => {
      if (artist === undefined)
        setJourneyKey(readUrlParam('artist', { trim: true }));
      if (compare === undefined) {
        const fromUrl = readUrlCompare();
        setCompareSeed(fromUrl);
        if (section === 'compare') setLastCompare(fromUrl);
      }
    };
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, [artist, compare, section]);
  const activeCompare = compare !== undefined ? compare : compareSeed;
  const handleSelectJourneyKey = (key: string) => {
    const normalized = key.trim();
    setJourneyKey(normalized);
    if (onArtistChange) {
      onArtistChange(normalized);
      return;
    }
    writeUrlParam('artist', normalized, 'replace');
  };
  const handleCompareChange = (periods: ComparePeriods) => {
    if (!isValidComparePeriods(periods)) return;
    setLastCompare(periods);
    if (onCompareChange) {
      onCompareChange(periods);
      return;
    }
    setCompareSeed(periods);
    writeUrlCompare(periods, 'replace');
  };
  function openCompare(periods: ComparePeriods) {
    if (isValidComparePeriods(periods)) setLastCompare(periods);
    setCompareSeed(periods);
    onSection('compare', { compare: periods });
    if (compare === undefined) writeUrlCompare(periods, 'push');
  }
  function openJourney(
    key: string,
    content?: 'music',
    from?: { section: string; label: string },
  ) {
    const normalized = key.trim();
    setJourneyContent(content);
    setJourneyKey(normalized);
    setJourneyRequest((value) => value + 1);
    setJourneyReturn(from ?? null);
    onSection('journeys', {
      artist: normalized,
      journeyContent: content,
      resetJourneySearch: true,
    });
    if (artist === undefined) writeUrlParam('artist', normalized, 'push');
  }

  function selectSection(id: string) {
    if (id === 'compare' && lastCompare) {
      onSection('compare', { compare: lastCompare });
      return;
    }
    if (id === 'journeys' && journeyKey) {
      onSection('journeys', { artist: journeyKey });
      return;
    }
    onSection(id);
  }

  const activeTimezone = timezone ?? 'UTC';
  const currentSectionLabel =
    sections.find((item) => item.id === section)?.label ?? 'Explore';

  return (
    <EntityDetailsProvider
      query={query}
      timezone={activeTimezone}
      onOpenJourney={(key) =>
        openJourney(
          key,
          undefined,
          section !== 'journeys'
            ? { section, label: currentSectionLabel }
            : undefined,
        )
      }
      onOpenActivityDay={onOpenActivityDay}
      onOpenLifeChapter={(chapterId) => {
        if (!isValidChapterRecordId(chapterId)) return;
        onSection('chapters', { chapter: chapterId });
      }}
    >
      <div className="ui-panel-stack">
        {visited.has('habits') && (
          <SectionShell
            name="Habits"
            subject="this tool"
            active={section === 'habits'}
            resetKey={queryOf('habits')}
            loadingLabel="Loading habits…"
          >
            <Habits
              active={section === 'habits'}
              query={queryOf('habits')}
              filters={filters}
              archive={archive}
              recovery={recovery}
              onOpenSection={selectSection}
              hrefForSection={(id) =>
                locationSearch({
                  tab: 'explore',
                  section: id,
                  filters,
                })
              }
            />
          </SectionShell>
        )}
        {section === 'compare' &&
          archive === undefined &&
          !activeCompare &&
          !archiveSettled && (
            <AnalyticsSkeleton label="Loading compare eras…" />
          )}
        {visited.has('compare') &&
          (archive !== undefined || !!activeCompare || archiveSettled) && (
            <SectionShell
              name="Compare eras"
              subject="this tool"
              active={section === 'compare'}
              resetKey={`${queryOf('compare')}:${comparePeriodsKey(activeCompare)}`}
              loadingLabel="Loading compare eras…"
            >
              <CompareEras
                seed={activeCompare ?? undefined}
                onPeriodsChange={handleCompareChange}
                active={section === 'compare'}
                archive={archive}
                query={queryOf('compare')}
                onFilterChapter={onFilterChapter}
                onArtistJourney={(key) =>
                  openJourney(key, undefined, {
                    section: 'compare',
                    label: 'Compare eras',
                  })
                }
              />
            </SectionShell>
          )}
        {visited.has('chapters') && (
          <SectionShell
            name="Life chapters"
            subject="this tool"
            active={section === 'chapters'}
            resetKey={queryOf('chapters')}
            loadingLabel="Loading life chapters…"
          >
            <LifeChapters
              active={section === 'chapters'}
              query={queryOf('chapters')}
              filters={filters}
              archive={archive}
              recovery={recovery}
              chapter={chapter}
              onChapterChange={onChapterChange}
              onCompare={openCompare}
              onFilterChapter={onFilterChapter}
            />
          </SectionShell>
        )}
        {visited.has('rediscovery') && (
          <SectionShell
            name="Rediscovery"
            subject="this tool"
            active={section === 'rediscovery'}
            resetKey={queryOf('rediscovery')}
            loadingLabel="Loading rediscovery…"
          >
            <RediscoveryQueue
              active={section === 'rediscovery'}
              query={queryOf('rediscovery')}
              onArtistJourney={(key) =>
                openJourney(key, 'music', {
                  section: 'rediscovery',
                  label: 'Rediscovery',
                })
              }
            />
          </SectionShell>
        )}
        {visited.has('journeys') && (
          <SectionShell
            name="Discovery journeys"
            subject="this tool"
            active={section === 'journeys'}
            resetKey={`${journeyQuery.toString()}:${journeyRequest}`}
            loadingLabel="Loading discovery journeys…"
          >
            <DiscoveryJourneys
              active={section === 'journeys'}
              query={journeyQuery.toString()}
              filters={
                journeyContent && filters
                  ? { ...filters, content: journeyContent }
                  : filters
              }
              archive={archive}
              recovery={recovery}
              key={journeyRequest}
              selectedKey={journeyKey}
              onSelectKey={handleSelectJourneyKey}
              onSearchChange={onJourneySearchChange}
              returnLabel={journeyReturn?.label}
              onReturn={
                journeyReturn
                  ? () => {
                      const target = journeyReturn;
                      setJourneyReturn(null);
                      if (target.tab && target.tab !== 'explore') {
                        onReturnFromJourney?.({
                          tab: target.tab,
                          section: target.section,
                        });
                      } else {
                        selectSection(target.section);
                      }
                    }
                  : undefined
              }
            />
          </SectionShell>
        )}
        {visited.has('context') && (
          <SectionShell
            name="Listening context"
            subject="this tool"
            active={section === 'context'}
            resetKey={queryOf('context')}
            loadingLabel="Loading listening context…"
          >
            <ListeningContext
              active={section === 'context'}
              query={queryOf('context')}
              filters={filters}
              archive={archive}
              recovery={recovery}
              view={contextView}
              onViewChange={onContextViewChange}
            />
          </SectionShell>
        )}
        {visited.has('sessions') && (
          <SectionShell
            name="Sessions"
            subject="this tool"
            active={section === 'sessions'}
            resetKey={queryOf('sessions')}
            loadingLabel="Loading sessions…"
          >
            <Sessions
              active={section === 'sessions'}
              query={queryOf('sessions')}
              filters={filters}
              archive={archive}
              recovery={recovery}
              onOpenActivityDay={onOpenActivityDay}
            />
          </SectionShell>
        )}
        {visited.has('stories') && (
          <SectionShell
            name="Stories"
            subject="this tool"
            active={section === 'stories'}
            resetKey={queryOf('stories')}
            loadingLabel="Loading stories…"
          >
            <ListeningStories
              active={section === 'stories'}
              query={queryOf('stories')}
              filters={filters}
              archive={archive}
              initialMonth={month}
              monthSyncVersion={monthSyncVersion}
              metric={storyMetric}
              onMonthChange={onStoryMonthChange}
              onMetricChange={onStoryMetricChange}
              archiveEmpty={archiveEmpty}
              recovery={recovery}
            />
          </SectionShell>
        )}
      </div>
    </EntityDetailsProvider>
  );
}
