import { lazy, Suspense } from 'react';
import type { DashboardReport } from '../shared/types';
import { navigation } from '../navigation';
import { SectionTabs } from './SectionTabs';
import { AnalyticsSkeleton } from './QueryFeedback';

const Activity = lazy(() =>
  import('./Activity').then((m) => ({ default: m.Activity })),
);
const Archive = lazy(() =>
  import('./Archive').then((m) => ({ default: m.Archive })),
);
const CoverageCalendar = lazy(() =>
  import('./explore/CoverageCalendar').then((m) => ({
    default: m.CoverageCalendar,
  })),
);
const ArchiveCoverage = lazy(() =>
  import('./archive/ArchiveCoverage').then((m) => ({
    default: m.ArchiveCoverage,
  })),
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
  return (
    // `explore-layout` scopes the shared tab styles, as Favorites does.
    <div className="explore-layout">
      <SectionTabs
        label="Your data sections"
        sections={sections}
        current={section}
        onSelect={onSection}
      />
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
          section === 'access') && <Archive section={section} query={query} />}
      </Suspense>
    </div>
  );
}
