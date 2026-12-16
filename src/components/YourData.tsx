import { Suspense } from 'react';
import type { DashboardReport } from '../shared/types';
import { navigation } from '../navigation';
import { SectionTabs } from './SectionTabs';
import { AnalyticsSkeleton } from './QueryFeedback';
import { ErrorBoundary } from './ui';
import { lazyWithRetry } from '../lib/lazy-recovery';

const Activity = lazyWithRetry(
  () => import('./Activity').then((m) => ({ default: m.Activity })),
  { key: 'data-activity' },
);
const Archive = lazyWithRetry(
  () => import('./Archive').then((m) => ({ default: m.Archive })),
  { key: 'data-archive' },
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
  timezone,
  report,
  archiveEmpty,
  onOpenImport,
  onSection,
}: {
  section: string;
  query: string;
  timezone: string;
  report?: DashboardReport;
  archiveEmpty?: boolean;
  onOpenImport?: () => void;
  onSection: (id: string) => void;
}) {
  const currentLabel =
    sections.find((item) => item.id === section)?.label ?? 'Your data';
  return (
    // `explore-layout` scopes the shared tab styles, as Favorites does.
    <div className="explore-layout">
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
              timezone={timezone}
              archiveEmpty={archiveEmpty}
              onOpenImport={onOpenImport}
            />
          )}
          {section === 'coverage' &&
            (report ? (
              <div className="archive-group">
                <CoverageCalendar active report={report} />
                <ArchiveCoverage coverage={report.coverage} />
              </div>
            ) : (
              <AnalyticsSkeleton label="Loading coverage…" />
            ))}
          {(section === 'import' ||
            section === 'library' ||
            section === 'connections' ||
            section === 'access') && (
            <Archive section={section} query={query} />
          )}
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}
