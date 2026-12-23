import { Suspense, useState } from 'react';
import type { DashboardReport, Filters } from '../../shared/types';
import type { RecordedSpan } from '../filters/period-years';
import { navigation, viewQuery, type RankingKind } from '../../navigation';
import { SectionShell } from '../SectionShell';
import { SectionTabs } from '../SectionTabs';
import { AnalyticsSkeleton } from '../QueryFeedback';
import { ErrorBoundary, type FilterRecoveryActions } from '../ui';
import { EntityDetailsProvider } from '../entity-details-context';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import { Rankings } from '../Rankings';
import './favorites.css';

const OnRepeat = lazyWithRetry(
  () => import('../OnRepeat').then((m) => ({ default: m.OnRepeat })),
  { key: 'favorites-on-repeat' },
);
const SoundtrackStudio = lazyWithRetry(
  () =>
    import('../SoundtrackStudio').then((m) => ({
      default: m.SoundtrackStudio,
    })),
  { key: 'favorites-soundtrack' },
);
const WeeklyFavoritesSection = lazyWithRetry(
  () =>
    import('./WeeklyFavoritesSection').then((m) => ({
      default: m.WeeklyFavoritesSection,
    })),
  { key: 'favorites-weekly' },
);
const SpokenContent = lazyWithRetry(
  () => import('./SpokenContent').then((m) => ({ default: m.SpokenContent })),
  { key: 'favorites-spoken' },
);
const sections = navigation.find((n) => n.id === 'favorites')!.sections;
// A list sends only the filters its header shows.
const queryOf = (query: string, id: string) =>
  viewQuery(query, sections.find((item) => item.id === id)!.view.filters);

export function Favorites({
  report,
  query,
  filters,
  archive,
  timezone,
  revision,
  section,
  rankingKind,
  recovery,
  onSection,
  onKindChange,
}: {
  report?: DashboardReport;
  query: string;
  filters?: Filters;
  archive?: RecordedSpan;
  timezone?: string;
  revision?: number;
  section: string;
  rankingKind: RankingKind;
  recovery?: FilterRecoveryActions;
  onSection: (id: string) => void;
  onKindChange: (kind: RankingKind) => void;
}) {
  const [arrived, setArrived] = useState<string | null>(null);
  const currentLabel =
    sections.find((item) => item.id === section)?.label ?? 'Favorites';
  // Keep SoundtrackStudio mounted once visited so unsaved settings survive tab switches.
  const [videoVisited, setVideoVisited] = useState(section === 'video');
  if (section === 'video' && !videoVisited) setVideoVisited(true);
  const activeTimezone = timezone ?? report?.filters.timezone ?? 'UTC';
  const activeRevision = revision ?? report?.coverage.revision;
  return (
    <EntityDetailsProvider query={query} timezone={activeTimezone}>
      {/* `explore-layout` reuses the Explore tab styles scoped to that wrapper. */}
      <div className="ui-panel-stack">
        <SectionTabs
          label="Favorites sections"
          sections={sections}
          current={section}
          onSelect={onSection}
        />
        <ErrorBoundary
          tier="section"
          name={currentLabel}
          subject="this section"
          resetKey={`${section}:${rankingKind}:${query}`}
        >
          {/* Top lists render immediately; only the lazy sections wait. */}
          {section === 'top' && report && (
            <Rankings
              report={report}
              query={queryOf(query, 'top')}
              filters={filters}
              archive={archive}
              recovery={recovery}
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
            {section === 'on-repeat' && report && <OnRepeat report={report} />}
            {section === 'weekly' && (
              <WeeklyFavoritesSection
                query={queryOf(query, 'weekly')}
                timezone={activeTimezone}
                filters={filters}
                archive={archive}
                recovery={recovery}
                focusHeading={arrived === 'weekly'}
              />
            )}
            {section === 'spoken' && (
              <SpokenContent
                query={queryOf(query, 'spoken')}
                filters={filters}
                archive={archive}
                recovery={recovery}
              />
            )}
          </Suspense>
        </ErrorBoundary>
        {/* Its own boundary, so a fault elsewhere keeps the studio's unsaved settings. */}
        {videoVisited && (
          <div hidden={section !== 'video'}>
            <SectionShell
              name="Soundtrack video"
              subject="this section"
              active={section === 'video'}
              loadingLabel="Loading favorites…"
            >
              <SoundtrackStudio
                timezone={activeTimezone}
                revision={activeRevision}
                active={section === 'video'}
              />
            </SectionShell>
          </div>
        )}
      </div>
    </EntityDetailsProvider>
  );
}
