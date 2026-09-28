import { useState } from 'react';
import {
  ArrowUpRight,
  CalendarDays,
  Compass,
  Layers3,
  Route,
  RotateCcw,
  Sparkles,
  StickyNote,
} from 'lucide-react';
import { number } from '../api';
import type { DashboardReport } from '../shared/types';
import { Artwork } from './Artwork';
import { CompareEras } from './explore/CompareEras';
import { LifeChapters } from './explore/LifeChapters';
import { RediscoveryQueue } from './explore/RediscoveryQueue';
import { CoverageCalendar } from './explore/CoverageCalendar';
import { DiscoveryJourneys } from './explore/DiscoveryJourneys';
import { ListeningContext } from './explore/ListeningContext';
import { ListeningStories } from './ListeningStories';
import './explore.css';

type Section =
  | 'compare'
  | 'chapters'
  | 'rediscovery'
  | 'coverage'
  | 'journeys'
  | 'context'
  | 'stories';

const sections = [
  {
    id: 'stories',
    label: 'Listening stories',
    hint: 'Watch your listening evolve',
    icon: Sparkles,
  },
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
  const [journeyKey, setJourneyKey] = useState('');
  const [journeyRequest, setJourneyRequest] = useState(0);
  const [journeyContent, setJourneyContent] = useState<'music' | undefined>();
  const journeyQuery = new URLSearchParams(query);
  if (journeyContent) journeyQuery.set('content', journeyContent);
  const covers = (report.tracks ?? []).slice(0, 3);
  function openJourney(key: string, content?: 'music') {
    setJourneyContent(content);
    setJourneyKey(key);
    setJourneyRequest((value) => value + 1);
    setSection('journeys');
  }

  return (
    <div className="explore-layout">
      <section className="explore-hero" aria-label="Explore your archive">
        <div className="explore-hero-copy">
          <span className="eyebrow">
            <Sparkles size={13} aria-hidden="true" /> YOUR LISTENING ATLAS
          </span>
          <h2>
            Every favorite has <em>a story.</em>
          </h2>
          <p>
            Travel between eras, rediscover the songs you left behind, and see
            how artists became part of your life.
          </p>
          <div
            className="explore-hero-stats"
            aria-label="Selected view statistics"
          >
            <span>
              <strong>{number(report.summary.events ?? 0)}</strong> recorded
              events
            </span>
            <span>
              <strong>{number(report.summary.unique_artists ?? 0)}</strong>{' '}
              artists
            </span>
            <span>
              <strong>{number(report.summary.active_days ?? 0)}</strong> active
              days
            </span>
          </div>
        </div>
        <div
          className="explore-hero-art"
          aria-label="Saved artwork from your selected view"
        >
          {Array.from({ length: 3 }, (_, index) => {
            const item = covers[index];
            return (
              <div
                className={`explore-cover explore-cover-${index + 1}`}
                key={item?.key ?? index}
              >
                <Artwork
                  item={item?.catalog}
                  name={item?.name ?? 'your archive'}
                />
                <span>{item?.name ?? 'Your sound'}</span>
              </div>
            );
          })}
          <div className="explore-orbit" aria-hidden="true" />
        </div>
      </section>

      <nav className="explore-tabs" aria-label="Explore sections">
        {sections.map((item, index) => (
          <button
            key={item.id}
            type="button"
            aria-label={item.label}
            aria-current={section === item.id ? 'page' : undefined}
            className={section === item.id ? 'selected' : ''}
            onClick={() => {
              setSection(item.id);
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
            <span className="explore-tab-number">
              {item.id === 'stories' ? '▶' : `0${index}`}
            </span>
            <ArrowUpRight
              size={15}
              className="explore-tab-arrow"
              aria-hidden="true"
            />
          </button>
        ))}
      </nav>

      <CompareEras
        active={section === 'compare'}
        report={report}
        query={query}
        onArtistJourney={openJourney}
      />
      <ListeningStories active={section === 'stories'} query={query} />
      <LifeChapters active={section === 'chapters'} query={query} />
      <RediscoveryQueue
        active={section === 'rediscovery'}
        query={query}
        onArtistJourney={(key) => openJourney(key, 'music')}
      />
      <CoverageCalendar active={section === 'coverage'} report={report} />
      <DiscoveryJourneys
        active={section === 'journeys'}
        query={journeyQuery.toString()}
        key={journeyRequest}
        selectedKey={journeyKey}
        onSelectKey={setJourneyKey}
      />
      <ListeningContext active={section === 'context'} query={query} />
    </div>
  );
}
