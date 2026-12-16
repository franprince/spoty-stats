import {
  Component,
  lazy,
  Suspense,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Download } from 'lucide-react';
import type { Coverage } from '../../shared/types';
import { ImportControls } from '../ImportControls';
import { ExportControls } from '../ExportControls';
import { InlineError } from '../ui';
import { readSummary, writeSummary, type StoredSummary } from './import-tape';
import type { SummaryUpdate } from './ImportSummary';

// The certified summary, its plaque and medal load only when one shows.
const ImportSummary = lazy(() => import('./ImportSummary'));

/** A summary that cannot load (a stale chunk after a deploy) is skipped,
 * never the import panel. */
class Skippable extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function ArchiveImportPanel({
  busy,
  error,
  onRetry,
  query = '',
  coverage,
}: {
  busy: string;
  error?: string;
  onRetry?: () => unknown;
  /** The app's filters, for the summary's milestones. */
  query?: string;
  /** The archive's coverage, compared before and after an import. */
  coverage?: Coverage;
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
    <section className="panel import-panel archive-wide">
      <span className="eyebrow">YOUR DATA, KEPT INTACT</span>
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
        <p className="muted">
          Choose files named Streaming_History_Audio… or StreamingHistory_music…
          / podcast…. Account, payment and playlist files are unnecessary.
          Imports stay on this server.
        </p>
        <div className="actions">
          <a className="button" href="/api/export" download>
            <Download size={18} /> Download archive backup
          </a>
        </div>
      </ImportControls>
      {summary && !summary.dismissed && (
        <Skippable>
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
            />
          </Suspense>
        </Skippable>
      )}
      {busy && <p role="status">{busy}</p>}
      {error && <InlineError message={error} onRetry={onRetry} />}
      <ExportControls />
    </section>
  );
}
