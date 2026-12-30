import { Suspense, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import type { Coverage } from '../../shared/types';
import { ImportControls } from '../ImportControls';
import { ErrorBoundary } from '../ui';
import { lazyWithRetry } from '../../lib/lazy-recovery';
import { readSummary, writeSummary, type StoredSummary } from './import-tape';
import type { SummaryUpdate } from './ImportSummary';

// The certified summary, its plaque and medal load only when one shows.
const ImportSummary = lazyWithRetry(() => import('./ImportSummary'), {
  key: 'archive-import-summary',
});

export function ArchiveImportPanel({
  query = '',
  coverage,
  onOpenMilestones,
}: {
  /** The app's filters, for the summary's milestones. */
  query?: string;
  /** The archive's coverage, compared before and after an import. */
  coverage?: Coverage;
  /** Opens Moments -> Milestones via in-app navigation. */
  onOpenMilestones?: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The latest finished import, kept until Done puts it away.
  const [summary, setSummary] = useState<StoredSummary | null>(readSummary);
  const change = (update: SummaryUpdate) =>
    setSummary((current) => {
      if (!current) return current;
      const next = update(current);
      if (next !== current) writeSummary(next);
      return next;
    });
  return (
    <section className="ui-panel import-panel">
      <span className="ui-kicker is-row">YOUR DATA, KEPT INTACT</span>
      <h2 ref={heading} tabIndex={-1}>
        Add your listening history
      </h2>
      <p>
        Select the streaming-history JSON files from your Spotify export, or a
        Music Stats archive backup. Extended and standard exports are supported.
        Reimporting files is safe.
      </p>
      <ImportControls
        coverage={coverage}
        onFinished={(batch) => {
          writeSummary(batch);
          setSummary(batch);
        }}
      >
        <p className="ui-muted">
          Choose files named Streaming_History_Audio… or StreamingHistory_music…
          / podcast…. Account, payment and playlist files are unnecessary.
          Imports stay on this server.
        </p>
        <div className="ui-actions">
          <a className="ui-button" href="/api/export" download>
            <Download size={18} /> Download archive backup
          </a>
        </div>
      </ImportControls>
      {summary && !summary.dismissed && (
        <ErrorBoundary tier="widget" silent resetKey={summary.key}>
          <Suspense fallback={null}>
            <ImportSummary
              key={summary.key}
              summary={summary}
              query={query}
              onChange={change}
              onDone={() => {
                change((s) => ({ ...s, dismissed: true }));
                heading.current?.focus();
              }}
              onOpenMilestones={onOpenMilestones}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </section>
  );
}
