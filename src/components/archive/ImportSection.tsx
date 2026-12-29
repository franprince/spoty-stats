import { Suspense, useState } from 'react';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import { ErrorBoundary } from '../ui';
import { ArchiveImportPanel } from './ArchiveImportPanel';
import { ArchiveSectionShell } from './ArchiveSectionShell';
import { ImportHistory } from './ImportHistory';
import { ScheduledBackups } from './ScheduledBackups';

const ExportControls = lazyWithRetry(
  () => import('../ExportControls'),
  'ExportControls',
  { key: 'data-import-export' },
);

export function ImportSection({
  query = '',
  onOpenMilestones,
}: {
  query?: string;
  onOpenMilestones?: () => void;
}) {
  const [exportOpen, setExportOpen] = useState(false);
  return (
    <div className="archive-layout">
      <section className="archive-group" id="archive-files">
        <h2 className="sr-only">Import & backup</h2>
        <ArchiveSectionShell>
          {({ data }) => (
            <>
              <ArchiveImportPanel
                query={query}
                coverage={data.coverage}
                onOpenMilestones={onOpenMilestones}
              />
              <section
                className="ui-panel"
                aria-labelledby="selective-export-title"
              >
                <details
                  className="archive-disclosure"
                  onToggle={(event) => {
                    if (event.currentTarget.open) setExportOpen(true);
                  }}
                >
                  <summary id="selective-export-title">
                    Export a selection
                  </summary>
                  {exportOpen && (
                    <ErrorBoundary
                      tier="section"
                      name="Export a selection"
                      subject="export controls"
                      resetKey="export-controls"
                    >
                      <Suspense
                        fallback={<p role="status">Loading export controls…</p>}
                      >
                        <ExportControls coverage={data.coverage} />
                      </Suspense>
                    </ErrorBoundary>
                  )}
                </details>
              </section>
            </>
          )}
        </ArchiveSectionShell>
        <ScheduledBackups />
        <ImportHistory />
      </section>
    </div>
  );
}
