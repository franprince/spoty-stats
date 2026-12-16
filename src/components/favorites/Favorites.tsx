import { lazy, Suspense, useState } from 'react';
import type { DashboardReport } from '../../shared/types';
import { navigation, type RankingKind } from '../../navigation';
import { SectionTabs } from '../SectionTabs';
import { AnalyticsSkeleton } from '../QueryFeedback';
import { Rankings } from '../Rankings';
import './favorites.css';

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
  report,
  query,
  section,
  rankingKind,
  onSection,
  onKindChange,
}: {
  report: DashboardReport;
  query: string;
  section: string;
  rankingKind: RankingKind;
  onSection: (id: string) => void;
  onKindChange: (kind: RankingKind) => void;
}) {
  const [arrived, setArrived] = useState<string | null>(null);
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
      {section === 'top' && (
        <Rankings
          key={rankingKind}
          report={report}
          query={query}
          initialKind={rankingKind}
          onKindChange={onKindChange}
          onOpenWeekly={() => {
            // Arriving from Top lists' spotlight link, focus lands on the heading.
            setArrived('weekly');
            onSection('weekly');
          }}
        />
      )}
      <Suspense fallback={<AnalyticsSkeleton label="Loading favorites…" />}>
        {section === 'on-repeat' && <OnRepeat report={report} />}
        {section === 'video' && (
          <SoundtrackStudio
            timezone={report.filters.timezone}
            revision={report.coverage.revision}
          />
        )}
        {section === 'weekly' && (
          <WeeklyFavorites
            weeks={report.weekly}
            timezone={report.filters.timezone}
            focusHeading={arrived === 'weekly'}
          />
        )}
        {section === 'spoken' && <SpokenContent query={query} />}
      </Suspense>
    </div>
  );
}
