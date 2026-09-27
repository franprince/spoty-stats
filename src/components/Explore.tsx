import { useState } from 'react';
import type { Report } from '../shared/types';
import { CompareEras } from './explore/CompareEras';
import { LifeChapters } from './explore/LifeChapters';
import { RediscoveryQueue } from './explore/RediscoveryQueue';
import { CoverageCalendar } from './explore/CoverageCalendar';
import { DiscoveryJourneys } from './explore/DiscoveryJourneys';
import { ListeningContext } from './explore/ListeningContext';
import './explore.css';

type Section =
  'compare' | 'chapters' | 'rediscovery' | 'coverage' | 'journeys' | 'context';

const sections: { id: Section; label: string }[] = [
  { id: 'compare', label: 'Compare eras' },
  { id: 'chapters', label: 'Life chapters' },
  { id: 'rediscovery', label: 'Rediscovery queue' },
  { id: 'coverage', label: 'Coverage calendar' },
  { id: 'journeys', label: 'Discovery journeys' },
  { id: 'context', label: 'Listening context' },
];

export function Explore({ report, query }: { report: Report; query: string }) {
  const [section, setSection] = useState<Section>('compare');
  return (
    <div className="explore-layout">
      <div className="explore-tabs" role="group" aria-label="Explore sections">
        {sections.map((item) => (
          <button
            key={item.id}
            aria-pressed={section === item.id}
            className={section === item.id ? 'selected' : ''}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <CompareEras
        active={section === 'compare'}
        report={report}
        query={query}
      />
      <LifeChapters active={section === 'chapters'} query={query} />
      <RediscoveryQueue active={section === 'rediscovery'} query={query} />
      <CoverageCalendar active={section === 'coverage'} report={report} />
      <DiscoveryJourneys active={section === 'journeys'} query={query} />
      <ListeningContext active={section === 'context'} query={query} />
    </div>
  );
}
