import { Suspense, useState } from 'react';
import { AnalyticsSkeleton } from './QueryFeedback';
import type { DashboardReport, Report } from '../shared/types';
import { navigation } from '../navigation';
import { SectionTabs } from './SectionTabs';
import { ErrorBoundary } from './ui';
import { lazyWithRetry } from '../lib/lazy-recovery';
import type { ComparePeriods } from './explore/discography/Liner';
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
  report,
  query,
  section,
  month,
  archiveEmpty,
  onOpenImport,
  onSection,
}: {
  // Absent only while Stories opens without the dashboard report.
  report?: DashboardReport | Report;
  query: string;
  section: string;
  month: string;
  archiveEmpty?: boolean;
  onOpenImport?: () => void;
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
  if (section !== 'journeys' && journeyContent) setJourneyContent(undefined);
  const journeyQuery = new URLSearchParams(query);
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
  function openJourney(key: string, content?: 'music') {
    setJourneyContent(content);
    setJourneyKey(key);
    setJourneyRequest((value) => value + 1);
    onSection('journeys');
  }

  return (
    <div className="explore-layout">
      <SectionTabs
        label="Explore sections"
        sections={sections}
        current={section}
        onSelect={(id) => {
          if (id === 'journeys') setJourneyContent(undefined);
          onSection(id);
        }}
      />

      {section === 'habits' && (
        <ErrorBoundary
          tier="section"
          name="Habits"
          subject="this tool"
          active={section === 'habits'}
          resetKey={query}
        >
          <Suspense fallback={<AnalyticsSkeleton label="Loading habits…" />}>
            {report && 'insights' in report ? (
              <Habits report={report} query={query} />
            ) : (
              <AnalyticsSkeleton label="Loading habits…" />
            )}
          </Suspense>
        </ErrorBoundary>
      )}
      {section === 'compare' && !report && (
        <AnalyticsSkeleton label="Loading compare eras…" />
      )}
      {visited.has('compare') && report && (
        <ErrorBoundary
          tier="section"
          name="Compare eras"
          subject="this tool"
          active={section === 'compare'}
          resetKey={`${query}:${compareSeed?.count ?? 0}`}
        >
          <Suspense
            fallback={<AnalyticsSkeleton label="Loading compare eras…" />}
          >
            <CompareEras
              key={compareSeed?.count ?? 0}
              seed={compareSeed?.periods}
              active={section === 'compare'}
              report={report}
              query={query}
              onArtistJourney={openJourney}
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
          resetKey={query}
        >
          <Suspense
            fallback={<AnalyticsSkeleton label="Loading life chapters…" />}
          >
            <LifeChapters
              active={section === 'chapters'}
              query={query}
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
          resetKey={query}
        >
          <Suspense
            fallback={<AnalyticsSkeleton label="Loading rediscovery…" />}
          >
            <RediscoveryQueue
              active={section === 'rediscovery'}
              query={query}
              onArtistJourney={(key) => openJourney(key, 'music')}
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
            fallback={<AnalyticsSkeleton label="Loading discovery journeys…" />}
          >
            <DiscoveryJourneys
              active={section === 'journeys'}
              query={journeyQuery.toString()}
              key={journeyRequest}
              selectedKey={journeyKey}
              onSelectKey={setJourneyKey}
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
          resetKey={query}
        >
          <Suspense
            fallback={<AnalyticsSkeleton label="Loading listening context…" />}
          >
            <ListeningContext active={section === 'context'} query={query} />
          </Suspense>
        </ErrorBoundary>
      )}
      {visited.has('sessions') && (
        <ErrorBoundary
          tier="section"
          name="Sessions"
          subject="this tool"
          active={section === 'sessions'}
          resetKey={query}
        >
          <Suspense fallback={<AnalyticsSkeleton label="Loading sessions…" />}>
            <Sessions active={section === 'sessions'} query={query} />
          </Suspense>
        </ErrorBoundary>
      )}
      {visited.has('stories') && (
        <ErrorBoundary
          tier="section"
          name="Stories"
          subject="this tool"
          active={section === 'stories'}
          resetKey={`${query}:${storyMonth}`}
        >
          <Suspense fallback={<AnalyticsSkeleton label="Loading stories…" />}>
            <ListeningStories
              key={storyMonth}
              active={section === 'stories'}
              query={query}
              initialMonth={storyMonth}
              archiveEmpty={archiveEmpty}
              onOpenImport={onOpenImport}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}
