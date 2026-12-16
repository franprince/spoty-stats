import { lazy, Suspense } from 'react';
import type { DashboardReport } from '../shared/types';
import type { RecordedSpan } from './filters/period-years';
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
const sections = navigation.find((n) => n.id === 'data')!.sections;

export function YourData({
  section,
  query,
  timezone,
  report,
  archive,
  archiveSettled = false,
  archiveEmpty,
  onOpenImport,
  onSection,
}: {
  section: string;
  query: string;
  timezone: string;
  report?: DashboardReport;
  archive?: RecordedSpan;
  archiveSettled?: boolean;
  archiveEmpty?: boolean;
  onOpenImport?: () => void;
  onSection: (id: string) => void;
}) {
  const coverageReady = archive !== undefined || !!report || archiveSettled;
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
          (coverageReady ? (
            <CoverageCalendar
              active
              report={report}
              archive={archive}
              timezone={timezone}
            />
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
