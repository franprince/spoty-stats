import { lazy, Suspense, useState } from 'react';
import { AnalyticsSkeleton } from './QueryFeedback';
import {
  ArrowUpRight,
  CalendarDays,
  Compass,
  Layers3,
  Route,
  RotateCcw,
  StickyNote,
} from 'lucide-react';
import type { DashboardReport } from '../shared/types';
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
const CoverageCalendar = lazy(() =>
  import('./explore/CoverageCalendar').then((module) => ({
    default: module.CoverageCalendar,
  })),
);
const DiscoveryJourneys = lazy(() =>
  import('./explore/DiscoveryJourneys').then((module) => ({
    default: module.DiscoveryJourneys,
  })),
);
const ListeningContext = lazy(() =>
  import('./explore/ListeningContext').then((module) => ({
    default: module.ListeningContext,
  })),
);
import './explore.css';

type Section =
  'compare' | 'chapters' | 'rediscovery' | 'coverage' | 'journeys' | 'context';

const sections = [
  {
    id: 'compare',
    label: 'Compare eras',
    hint: 'See what changed',
    icon: Layers3,
  },
  {
    id: 'chapters',
    label: 'Life chapters',
    hint: 'Name your moments',
    icon: StickyNote,
  },
  {
    id: 'rediscovery',
    label: 'Rediscovery queue',
    hint: 'Return to old favorites',
    icon: RotateCcw,
  },
  {
    id: 'coverage',
    label: 'Coverage calendar',
    hint: 'Follow the recorded days',
    icon: CalendarDays,
  },
  {
    id: 'journeys',
    label: 'Discovery journeys',
    hint: 'Follow an artist',
    icon: Route,
  },
  {
    id: 'context',
    label: 'Listening context',
    hint: 'Read the details',
    icon: Compass,
  },
] satisfies {
  id: Section;
  label: string;
  hint: string;
  icon: typeof Layers3;
}[];

export function Explore({
  report,
  query,
  initialSection = 'compare',
}: {
  report: DashboardReport;
  query: string;
  initialSection?: Section;
}) {
  const [section, setSection] = useState<Section>(initialSection);
  const [visited, setVisited] = useState<Set<Section>>(
    () => new Set([initialSection]),
  );
  function select(next: Section) {
    setVisited((current) => new Set([...current, next]));
    setSection(next);
  }
  const [journeyKey, setJourneyKey] = useState('');
  const [journeyRequest, setJourneyRequest] = useState(0);
  const [journeyContent, setJourneyContent] = useState<'music' | undefined>();
  const journeyQuery = new URLSearchParams(query);
  if (journeyContent) journeyQuery.set('content', journeyContent);
  function openJourney(key: string, content?: 'music') {
    setJourneyContent(content);
    setJourneyKey(key);
    setJourneyRequest((value) => value + 1);
    select('journeys');
  }

  return (
    <div className="explore-layout">
      <div className="explore-intro">
        <Compass size={22} aria-hidden="true" />
        <p>
          Choose a question to explore. Every tool uses your recorded history.
        </p>
      </div>

      <nav className="explore-tabs" aria-label="Explore sections">
        {sections.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            aria-current={section === item.id ? 'page' : undefined}
            className={section === item.id ? 'selected' : ''}
            onClick={() => {
              select(item.id);
              if (item.id === 'journeys') setJourneyContent(undefined);
            }}
          >
            <span className="explore-tab-icon">
              <item.icon size={19} aria-hidden="true" />
            </span>
            <span className="explore-tab-copy">
              <strong>{item.label}</strong>
              <small>{item.hint}</small>
            </span>
            <ArrowUpRight
              size={15}
              className="explore-tab-arrow"
              aria-hidden="true"
            />
          </button>
        ))}
      </nav>

      <Suspense
        fallback={<AnalyticsSkeleton label="Loading exploration tool…" />}
      >
        {visited.has('compare') && (
          <CompareEras
            active={section === 'compare'}
            report={report}
            query={query}
            onArtistJourney={openJourney}
          />
        )}
        {visited.has('chapters') && (
          <LifeChapters active={section === 'chapters'} query={query} />
        )}
        {visited.has('rediscovery') && (
          <RediscoveryQueue
            active={section === 'rediscovery'}
            query={query}
            onArtistJourney={(key) => openJourney(key, 'music')}
          />
        )}
        {visited.has('coverage') && (
          <CoverageCalendar active={section === 'coverage'} report={report} />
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
          <ListeningContext active={section === 'context'} query={query} />
        )}
      </Suspense>
    </div>
  );
}
