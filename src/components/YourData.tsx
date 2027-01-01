import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import type { ArchiveData } from './archive/types';
import { navigation } from '../navigation';
import { SectionShell } from './SectionShell';
import { AnalyticsSkeleton } from './QueryFeedback';
import { InlineError, type FilteredViewProps } from './ui';
import { lazyWithRetry } from '../lib/lazy-recovery';
import { routeLoaders } from '../route-prefetch';
import {
  AccessSection,
  ConnectionsSection,
  ImportSection,
  LibrarySection,
} from './archive/sections';

const Activity = lazyWithRetry(routeLoaders.dataActivity, 'Activity', {
  key: 'data-activity',
});
const CoverageCalendar = lazyWithRetry(
  routeLoaders.dataCoverage,
  'CoverageCalendar',
  { key: 'data-coverage' },
);
const ArchiveCoverage = lazyWithRetry(
  routeLoaders.dataArchiveCoverage,
  'ArchiveCoverage',
  { key: 'data-archive-coverage' },
);
const sections = navigation.find((n) => n.id === 'data')!.sections;

export function YourData({
  section,
  query,
  filters,
  timezone,
  archive,
  archiveSettled = false,
  archiveEmpty,
  coverageYear,
  coverageDay,
  onCoverageYearChange,
  onCoverageDayChange,
  onOpenActivityDay,
  recovery,
  onOpenImport,
  onOpenMilestones,
}: FilteredViewProps & {
  section: string;
  timezone: string;
  archiveSettled?: boolean;
  archiveEmpty?: boolean;
  coverageYear?: number | null;
  coverageDay?: string;
  onCoverageYearChange?: (
    year: number | null,
    options?: { historyMode?: 'push' | 'replace' },
  ) => void;
  onCoverageDayChange?: (day: string) => void;
  onOpenActivityDay?: (day: string) => void;
  onOpenImport?: () => void;
  onOpenMilestones?: () => void;
}) {
  const currentLabel =
    sections.find((item) => item.id === section)?.label ?? 'Your data';
  const coverageReady = archive !== undefined || archiveSettled;
  const archiveQuery = useQuery({
    queryKey: ['archive'],
    queryFn: () => api<ArchiveData>('/api/archive'),
    enabled: section === 'coverage',
  });
  const archiveCoverage = archiveQuery.data?.coverage;
  return (
    <div className="ui-panel-stack">
      <SectionShell
        name={currentLabel}
        subject="this section"
        resetKey={`${section}:${query}`}
        loadingLabel="Loading your data…"
      >
        {section === 'activity' && (
          <Activity
            key={query}
            query={query}
            filters={filters}
            archive={archive}
            timezone={timezone}
            archiveEmpty={archiveEmpty}
            recovery={recovery}
            onOpenImport={onOpenImport}
          />
        )}
        {section === 'coverage' &&
          (coverageReady ? (
            <div className="archive-group">
              <CoverageCalendar
                active
                archive={archive}
                timezone={timezone}
                sources={archiveCoverage?.sources}
                year={coverageYear}
                selectedDay={coverageDay}
                onYearChange={onCoverageYearChange}
                onSelectDayChange={onCoverageDayChange}
                onOpenActivityDay={onOpenActivityDay}
              />
              {archiveCoverage ? (
                <ArchiveCoverage coverage={archiveCoverage} />
              ) : archiveQuery.isPending ? (
                <p role="status">Loading archive coverage…</p>
              ) : archiveQuery.error ? (
                <InlineError
                  title="Couldn't load archive coverage."
                  message={archiveQuery.error.message}
                  onRetry={() => void archiveQuery.refetch()}
                  retryDisabled={archiveQuery.isFetching}
                />
              ) : null}
            </div>
          ) : (
            <AnalyticsSkeleton label="Loading coverage…" />
          ))}
        {section === 'import' && (
          <ImportSection query={query} onOpenMilestones={onOpenMilestones} />
        )}
        {section === 'library' && <LibrarySection />}
        {section === 'connections' && <ConnectionsSection />}
        {section === 'access' && <AccessSection />}
      </SectionShell>
    </div>
  );
}
