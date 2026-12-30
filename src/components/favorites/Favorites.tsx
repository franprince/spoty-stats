import { Suspense, useState } from 'react';
import type { DashboardReport } from '../../shared/types';
import {
  navigation,
  viewQuery,
  type RankingKind,
  type SpokenKind,
} from '../../navigation';
import { SectionShell } from '../SectionShell';
import { AnalyticsSkeleton } from '../QueryFeedback';
import { ErrorBoundary, type FilteredViewProps } from '../ui';
import { EntityDetailsProvider } from '../entity-details-context';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import { Rankings } from '../Rankings';
import './favorites.css';

const OnRepeatSection = lazyWithRetry(
  () => import('./OnRepeatSection'),
  'OnRepeatSection',
  { key: 'favorites-on-repeat' },
);
const SoundtrackStudio = lazyWithRetry(
  () => import('../SoundtrackStudio'),
  'SoundtrackStudio',
  { key: 'favorites-soundtrack' },
);
const WeeklyFavoritesSection = lazyWithRetry(
  () => import('./WeeklyFavoritesSection'),
  'WeeklyFavoritesSection',
  { key: 'favorites-weekly' },
);
const SpokenContent = lazyWithRetry(
  () => import('./SpokenContent'),
  'SpokenContent',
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
  spokenKind,
  recovery,
  onSection,
  onKindChange,
  onSpokenKindChange,
  onOpenConnections,
}: FilteredViewProps & {
  report?: DashboardReport;
  timezone?: string;
  revision?: number;
  section: string;
  rankingKind: RankingKind;
  spokenKind?: SpokenKind;
  onSection: (id: string) => void;
  onKindChange: (kind: RankingKind) => void;
  onSpokenKindChange?: (kind: SpokenKind) => void;
  onOpenConnections?: () => void;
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
      <div className="ui-panel-stack">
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
              onOpenConnections={onOpenConnections}
            />
          )}
          <Suspense fallback={<AnalyticsSkeleton label="Loading favorites…" />}>
            {section === 'on-repeat' && (
              <OnRepeatSection
                query={queryOf(query, 'on-repeat')}
                filters={filters}
                archive={archive}
                recovery={recovery}
              />
            )}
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
                kind={spokenKind}
                onKindChange={onSpokenKindChange}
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
                filters={filters}
                archive={archive}
              />
            </SectionShell>
          </div>
        )}
      </div>
    </EntityDetailsProvider>
  );
}
