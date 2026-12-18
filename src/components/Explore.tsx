import { Suspense, useState } from 'react';
import { AnalyticsSkeleton } from './QueryFeedback';
import type { Filters } from '../shared/types';
import type { RecordedSpan } from './filters/period-years';
import { navigation, viewQuery, type Destination } from '../navigation';
import { SectionTabs } from './SectionTabs';
import { ErrorBoundary } from './ui';
import { lazyWithRetry } from '../lib/lazy-recovery';
import type { ComparePeriods } from './explore/discography/Liner';
import { EntityDetailsProvider } from './entity-details-context';
const CompareEras = lazyWithRetry(
  () =>
    import('./explore/CompareEras').then((module) => ({
      default: module.CompareEras,
    })),
  { key: 'explore-compare' },
);
const LifeChapters = lazyWithRetry(
  () =>
    import('./explore/LifeChapters').then((module) => ({
      default: module.LifeChapters,
    })),
  { key: 'explore-chapters' },
);
const RediscoveryQueue = lazyWithRetry(
  () =>
    import('./explore/RediscoveryQueue').then((module) => ({
      default: module.RediscoveryQueue,
    })),
  { key: 'explore-rediscovery' },
);
const DiscoveryJourneys = lazyWithRetry(
  () =>
    import('./explore/DiscoveryJourneys').then((module) => ({
      default: module.DiscoveryJourneys,
    })),
  { key: 'explore-journeys' },
);
const Habits = lazyWithRetry(
  () =>
    import('./explore/Habits').then((module) => ({
      default: module.Habits,
    })),
  { key: 'explore-habits' },
);
const ListeningStories = lazyWithRetry(
  () =>
    import('./ListeningStories').then((module) => ({
      default: module.ListeningStories,
    })),
  { key: 'explore-stories' },
);
const ListeningContext = lazyWithRetry(
  () =>
    import('./explore/ListeningContext').then((module) => ({
      default: module.ListeningContext,
    })),
  { key: 'explore-context' },
);
const Sessions = lazyWithRetry(
  () =>
    import('./explore/Sessions').then((module) => ({
      default: module.Sessions,
    })),
  { key: 'explore-sessions' },
);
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
  archiveEmpty,
  journeyLaunch,
  onReturnFromJourney,
  onOpenImport,
  onAllHistory,
  onAnchorLatest,
  onClearMinimumMs,
  onShowAllMusic,
  onResetFilters,
  onSection,
}: {
  archive?: RecordedSpan;
  archiveSettled?: boolean;
  query: string;
  filters?: Filters;
  timezone?: string;
  section: string;
  month: string;
  archiveEmpty?: boolean;
  journeyLaunch?: {
    key: string;
    from: { tab: Destination; section: string; label: string };
    nonce: number;
  } | null;
  onReturnFromJourney?: (from: { tab: Destination; section: string }) => void;
  onOpenImport?: () => void;
  onAllHistory?: () => void;
  onAnchorLatest?: () => void;
  onClearMinimumMs?: () => void;
  onShowAllMusic?: () => void;
  onResetFilters?: () => void;
  onSection: (id: string) => void;
}) {
  // Tools stay mounted once visited so their drafts survive tab switches.
  const [visited, setVisited] = useState<Set<string>>(() => new Set([section]));
  // Adjusting state during render avoids an empty frame before the tool mounts.
  if (!visited.has(section)) setVisited(new Set([...visited, section]));
  // A new month from Home re-seeds Stories; switching tabs keeps playback.
  const [storyMonth, setStoryMonth] = useState(month);
  if (month && month !== storyMonth) setStoryMonth(month);
  const [journeyKey, setJourneyKey] = useState('');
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
    setJourneyKey(journeyLaunch.key);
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
  // A record's "Open in Compare eras" seeds both periods.
  const [compareSeed, setCompareSeed] = useState<{
    periods: ComparePeriods;
    count: number;
  } | null>(null);
  function openCompare(periods: ComparePeriods) {
    setCompareSeed((seed) => ({ periods, count: (seed?.count ?? 0) + 1 }));
    onSection('compare');
  }
  function openJourney(
    key: string,
    content?: 'music',
    from?: { section: string; label: string },
  ) {
    setJourneyContent(content);
    setJourneyKey(key);
    setJourneyRequest((value) => value + 1);
    setJourneyReturn(from ?? null);
    onSection('journeys');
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
    >
      <div className="ui-panel-stack">
        <SectionTabs
          label="Explore sections"
          sections={sections}
          current={section}
          onSelect={(id) => {
            if (id === 'journeys') {
              setJourneyContent(undefined);
              setJourneyReturn(null);
            }
            onSection(id);
          }}
        />

        {visited.has('habits') && (
          <ErrorBoundary
            tier="section"
            name="Habits"
            subject="this tool"
            active={section === 'habits'}
            resetKey={queryOf('habits')}
          >
            <Suspense fallback={<AnalyticsSkeleton label="Loading habits…" />}>
              <Habits
                active={section === 'habits'}
                query={queryOf('habits')}
                filters={filters}
                archive={archive}
                onOpenImport={onOpenImport}
                onAllHistory={onAllHistory}
                onAnchorLatest={onAnchorLatest}
                onClearMinimumMs={onClearMinimumMs}
                onShowAllMusic={onShowAllMusic}
                onResetFilters={onResetFilters}
              />
            </Suspense>
          </ErrorBoundary>
        )}
        {section === 'compare' &&
          archive === undefined &&
          !compareSeed &&
          !archiveSettled && (
            <AnalyticsSkeleton label="Loading compare eras…" />
          )}
        {visited.has('compare') &&
          (archive !== undefined || !!compareSeed || archiveSettled) && (
            <ErrorBoundary
              tier="section"
              name="Compare eras"
              subject="this tool"
              active={section === 'compare'}
              resetKey={`${queryOf('compare')}:${compareSeed?.count ?? 0}`}
            >
              <Suspense
                fallback={<AnalyticsSkeleton label="Loading compare eras…" />}
              >
                <CompareEras
                  key={compareSeed?.count ?? 0}
                  seed={compareSeed?.periods}
                  active={section === 'compare'}
                  archive={archive}
                  query={queryOf('compare')}
                  onArtistJourney={(key) =>
                    openJourney(key, undefined, {
                      section: 'compare',
                      label: 'Compare eras',
                    })
                  }
                />
              </Suspense>
            </ErrorBoundary>
          )}
        {visited.has('chapters') && (
          <ErrorBoundary
            tier="section"
            name="Life chapters"
            subject="this tool"
            active={section === 'chapters'}
            resetKey={queryOf('chapters')}
          >
            <Suspense
              fallback={<AnalyticsSkeleton label="Loading life chapters…" />}
            >
              <LifeChapters
                active={section === 'chapters'}
                query={queryOf('chapters')}
                onCompare={openCompare}
              />
            </Suspense>
          </ErrorBoundary>
        )}
        {visited.has('rediscovery') && (
          <ErrorBoundary
            tier="section"
            name="Rediscovery"
            subject="this tool"
            active={section === 'rediscovery'}
            resetKey={queryOf('rediscovery')}
          >
            <Suspense
              fallback={<AnalyticsSkeleton label="Loading rediscovery…" />}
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
            </Suspense>
          </ErrorBoundary>
        )}
        {visited.has('journeys') && (
          <ErrorBoundary
            tier="section"
            name="Discovery journeys"
            subject="this tool"
            active={section === 'journeys'}
            resetKey={`${journeyQuery.toString()}:${journeyRequest}`}
          >
            <Suspense
              fallback={
                <AnalyticsSkeleton label="Loading discovery journeys…" />
              }
            >
              <DiscoveryJourneys
                active={section === 'journeys'}
                query={journeyQuery.toString()}
                key={journeyRequest}
                selectedKey={journeyKey}
                onSelectKey={setJourneyKey}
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
                          onSection(target.section);
                        }
                      }
                    : undefined
                }
              />
            </Suspense>
          </ErrorBoundary>
        )}
        {visited.has('context') && (
          <ErrorBoundary
            tier="section"
            name="Listening context"
            subject="this tool"
            active={section === 'context'}
            resetKey={queryOf('context')}
          >
            <Suspense
              fallback={
                <AnalyticsSkeleton label="Loading listening context…" />
              }
            >
              <ListeningContext
                active={section === 'context'}
                query={queryOf('context')}
                filters={filters}
                archive={archive}
                onOpenImport={onOpenImport}
                onAllHistory={onAllHistory}
                onAnchorLatest={onAnchorLatest}
                onClearMinimumMs={onClearMinimumMs}
                onShowAllMusic={onShowAllMusic}
                onResetFilters={onResetFilters}
              />
            </Suspense>
          </ErrorBoundary>
        )}
        {visited.has('sessions') && (
          <ErrorBoundary
            tier="section"
            name="Sessions"
            subject="this tool"
            active={section === 'sessions'}
            resetKey={queryOf('sessions')}
          >
            <Suspense
              fallback={<AnalyticsSkeleton label="Loading sessions…" />}
            >
              <Sessions
                active={section === 'sessions'}
                query={queryOf('sessions')}
                filters={filters}
                archive={archive}
                onOpenImport={onOpenImport}
                onAllHistory={onAllHistory}
                onAnchorLatest={onAnchorLatest}
                onClearMinimumMs={onClearMinimumMs}
                onShowAllMusic={onShowAllMusic}
                onResetFilters={onResetFilters}
              />
            </Suspense>
          </ErrorBoundary>
        )}
        {visited.has('stories') && (
          <ErrorBoundary
            tier="section"
            name="Stories"
            subject="this tool"
            active={section === 'stories'}
            resetKey={`${queryOf('stories')}:${storyMonth}`}
          >
            <Suspense fallback={<AnalyticsSkeleton label="Loading stories…" />}>
              <ListeningStories
                key={storyMonth}
                active={section === 'stories'}
                query={queryOf('stories')}
                filters={filters}
                archive={archive}
                initialMonth={storyMonth}
                archiveEmpty={archiveEmpty}
                onOpenImport={onOpenImport}
                onAllHistory={onAllHistory}
                onAnchorLatest={onAnchorLatest}
                onClearMinimumMs={onClearMinimumMs}
                onShowAllMusic={onShowAllMusic}
                onResetFilters={onResetFilters}
              />
            </Suspense>
          </ErrorBoundary>
        )}
      </div>
    </EntityDetailsProvider>
  );
}
