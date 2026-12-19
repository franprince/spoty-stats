import { Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import type { DashboardReport, Filters } from '../shared/types';
import type { ArchiveData } from './archive/types';
import type { RecordedSpan } from './filters/period-years';
import { navigation } from '../navigation';
import { SectionTabs } from './SectionTabs';
import { AnalyticsSkeleton } from './QueryFeedback';
import { ErrorBoundary, InlineError, type FilterRecoveryActions } from './ui';
import { lazyWithRetry } from '../lib/lazy-recovery';
import {
  AccessSection,
  ConnectionsSection,
  ImportSection,
  LibrarySection,
} from './archive/sections';

const Activity = lazyWithRetry(
  () => import('./Activity').then((m) => ({ default: m.Activity })),
  { key: 'data-activity' },
);
const CoverageCalendar = lazyWithRetry(
  () =>
    import('./explore/CoverageCalendar').then((m) => ({
      default: m.CoverageCalendar,
    })),
  { key: 'data-coverage' },
);
const ArchiveCoverage = lazyWithRetry(
  () =>
    import('./archive/ArchiveCoverage').then((m) => ({
      default: m.ArchiveCoverage,
    })),
  { key: 'data-archive-coverage' },
);
const sections = navigation.find((n) => n.id === 'data')!.sections;

export function YourData({
  section,
  query,
  filters,
  timezone,
  report,
  archive,
  archiveSettled = false,
  archiveEmpty,
  recovery,
  onOpenImport,
  onSection,
}: {
  section: string;
  query: string;
  filters?: Filters;
  timezone: string;
  report?: DashboardReport;
  archive?: RecordedSpan;
  archiveSettled?: boolean;
  archiveEmpty?: boolean;
  recovery?: FilterRecoveryActions;
  onOpenImport?: () => void;
  onSection: (id: string) => void;
}) {
  const currentLabel =
    sections.find((item) => item.id === section)?.label ?? 'Your data';
  const coverageReady = archive !== undefined || !!report || archiveSettled;
  const archiveQuery = useQuery({
    queryKey: ['archive'],
    queryFn: () => api<ArchiveData>('/api/archive'),
    enabled: section === 'coverage' && !report,
  });
  const archiveCoverage = report?.coverage ?? archiveQuery.data?.coverage;
  return (
    // `explore-layout` scopes the shared tab styles, as Favorites does.
    <div className="ui-panel-stack">
      <SectionTabs
        label="Your data sections"
        sections={sections}
        current={section}
        onSelect={onSection}
      />
      <ErrorBoundary
        tier="section"
        name={currentLabel}
        subject="this section"
        resetKey={`${section}:${query}`}
      >
        <Suspense fallback={<AnalyticsSkeleton label="Loading your data…" />}>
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
                  report={report}
                  archive={archive}
                  timezone={timezone}
                  sources={archiveCoverage?.sources}
                />
                {archiveCoverage ? (
                  <ArchiveCoverage coverage={archiveCoverage} />
                ) : !report && archiveQuery.isPending ? (
                  <p role="status">Loading archive coverage…</p>
                ) : !report && archiveQuery.error ? (
                  <InlineError
                    className="archive-wide"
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
          {section === 'import' && <ImportSection query={query} />}
          {section === 'library' && <LibrarySection />}
          {section === 'connections' && <ConnectionsSection />}
          {section === 'access' && <AccessSection />}
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}
