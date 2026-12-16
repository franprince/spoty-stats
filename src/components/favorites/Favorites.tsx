import { type ReactNode, lazy, Suspense, useState } from 'react';
import type { DashboardReport } from '../../shared/types';
import { navigation, type RankingKind } from '../../navigation';
import { SectionTabs } from '../SectionTabs';
import { AnalyticsSkeleton } from '../QueryFeedback';
import { TopLists } from './TopLists';
import './favorites.css';

const Rankings = lazy(() =>
  import('../Rankings').then((m) => ({ default: m.Rankings })),
);
const OnRepeat = lazy(() =>
  import('../OnRepeat').then((m) => ({ default: m.OnRepeat })),
);
const SoundtrackStudio = lazy(() =>
  import('../SoundtrackStudio').then((m) => ({ default: m.SoundtrackStudio })),
);
const WeeklyFavorites = lazy(() =>
  import('../WeeklyFavorites').then((m) => ({ default: m.WeeklyFavorites })),
);
const SpokenContent = lazy(() =>
  import('./SpokenContent').then((m) => ({ default: m.SpokenContent })),
);
const sections = navigation.find((n) => n.id === 'favorites')!.sections;

export function Favorites({
  coverage,
  report,
  query,
  timezone,
  revision,
  section,
  rankingKind,
  onSection,
  onKindChange,
}: {
  coverage?: ReactNode;
  report?: DashboardReport;
  query: string;
  timezone?: string;
  revision?: number;
  section: string;
  rankingKind: RankingKind;
  onSection: (id: string) => void;
  onKindChange: (kind: RankingKind) => void;
}) {
  const [arrived, setArrived] = useState<string | null>(null);
  // Keep SoundtrackStudio mounted once visited so unsaved settings survive tab switches.
  const [videoVisited, setVideoVisited] = useState(section === 'video');
  if (section === 'video' && !videoVisited) setVideoVisited(true);
  const activeTimezone = timezone ?? report?.filters.timezone ?? 'UTC';
  const activeRevision = revision ?? report?.coverage.revision ?? 0;
  return (
    // `explore-layout` reuses the Explore tab styles scoped to that wrapper.
    <div className="explore-layout favorites-layout">
      <SectionTabs
        label="Favorites sections"
        sections={sections}
        current={section}
        onSelect={onSection}
      />
      {/* Top lists render immediately; only the lazy sections wait. */}
      {section === 'top' && report && (
        <TopLists
          coverage={coverage}
          report={report}
          onSection={(id) => {
            // Arriving from Top lists' teaser, focus lands on the heading.
            setArrived(id);
            onSection(id);
          }}
        />
      )}
      <Suspense fallback={<AnalyticsSkeleton label="Loading favorites…" />}>
        {section === 'top' && report && (
          <Rankings
            key={rankingKind}
            report={report}
            query={query}
            initialKind={rankingKind}
            onKindChange={onKindChange}
          />
        )}
        {section === 'on-repeat' && report && <OnRepeat report={report} />}
        {videoVisited && (
          <div hidden={section !== 'video'}>
            <SoundtrackStudio
              timezone={activeTimezone}
              revision={activeRevision}
              active={section === 'video'}
            />
          </div>
        )}
        {section === 'weekly' && report && (
          <WeeklyFavorites
            weeks={report.weekly}
            timezone={activeTimezone}
            focusHeading={arrived === 'weekly'}
          />
        )}
        {section === 'spoken' && <SpokenContent query={query} />}
      </Suspense>
    </div>
  );
}
