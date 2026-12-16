import { lazy, Suspense, useState } from 'react';
import { AnalyticsSkeleton } from './QueryFeedback';
import type { DashboardReport, Report } from '../shared/types';
import type { RecordedSpan } from './filters/period-years';
import { navigation, viewQuery } from '../navigation';
import { SectionTabs } from './SectionTabs';
import type { ComparePeriods } from './explore/discography/Liner';
const CompareEras = lazy(() =>
  import('./explore/CompareEras').then((module) => ({
    default: module.CompareEras,
  })),
);
const LifeChapters = lazy(() =>
  import('./explore/LifeChapters').then((module) => ({
    default: module.LifeChapters,
  })),
);
const RediscoveryQueue = lazy(() =>
  import('./explore/RediscoveryQueue').then((module) => ({
    default: module.RediscoveryQueue,
  })),
);
const DiscoveryJourneys = lazy(() =>
  import('./explore/DiscoveryJourneys').then((module) => ({
    default: module.DiscoveryJourneys,
  })),
);
const Habits = lazy(() =>
  import('./explore/Habits').then((module) => ({
    default: module.Habits,
  })),
);
const ListeningStories = lazy(() =>
  import('./ListeningStories').then((module) => ({
    default: module.ListeningStories,
  })),
);
const ListeningContext = lazy(() =>
  import('./explore/ListeningContext').then((module) => ({
    default: module.ListeningContext,
  })),
);
const Sessions = lazy(() =>
  import('./explore/Sessions').then((module) => ({
    default: module.Sessions,
  })),
);
import './explore.css';

const sections = navigation.find((n) => n.id === 'explore')!.sections;

export function Explore({
  report,
  archive,
  archiveSettled = false,
  query,
  section,
  month,
  archiveEmpty,
  onOpenImport,
  onSection,
}: {
  // Absent on independent tools that do not request the dashboard report.
  report?: DashboardReport | Report;
  archive?: RecordedSpan;
  archiveSettled?: boolean;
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

      <Suspense
        fallback={<AnalyticsSkeleton label="Loading exploration tool…" />}
      >
        {section === 'habits' &&
          (report && 'insights' in report ? (
            <Habits report={report} query={queryOf('habits')} />
          ) : (
            <AnalyticsSkeleton label="Loading habits…" />
          ))}
        {section === 'compare' &&
          archive === undefined &&
          !report &&
          !compareSeed &&
          !archiveSettled && (
            <AnalyticsSkeleton label="Loading compare eras…" />
          )}
        {visited.has('compare') &&
          (archive !== undefined ||
            !!report ||
            !!compareSeed ||
            archiveSettled) && (
            <CompareEras
              key={compareSeed?.count ?? 0}
              seed={compareSeed?.periods}
              active={section === 'compare'}
              report={report}
              archive={archive}
              query={queryOf('compare')}
              onArtistJourney={openJourney}
            />
          )}
        {visited.has('chapters') && (
          <LifeChapters
            active={section === 'chapters'}
            query={queryOf('chapters')}
            onCompare={openCompare}
          />
        )}
        {visited.has('rediscovery') && (
          <RediscoveryQueue
            active={section === 'rediscovery'}
            query={queryOf('rediscovery')}
            onArtistJourney={(key) => openJourney(key, 'music')}
          />
        )}
        {visited.has('journeys') && (
          <DiscoveryJourneys
            active={section === 'journeys'}
            query={journeyQuery.toString()}
            key={journeyRequest}
            selectedKey={journeyKey}
            onSelectKey={setJourneyKey}
          />
        )}
        {visited.has('context') && (
          <ListeningContext
            active={section === 'context'}
            query={queryOf('context')}
          />
        )}
        {visited.has('sessions') && (
          <Sessions
            active={section === 'sessions'}
            query={queryOf('sessions')}
          />
        )}
        {visited.has('stories') && (
          <ListeningStories
            key={storyMonth}
            active={section === 'stories'}
            query={queryOf('stories')}
            initialMonth={storyMonth}
            archiveEmpty={archiveEmpty}
            onOpenImport={onOpenImport}
          />
        )}
      </Suspense>
    </div>
  );
}
