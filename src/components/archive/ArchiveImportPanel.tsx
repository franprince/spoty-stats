import { Download } from 'lucide-react';
import type { Coverage } from '../../shared/types';
import { ImportControls } from '../ImportControls';
import { ExportControls } from '../ExportControls';

export function ArchiveImportPanel({
  busy,
  error,
}: {
  busy: string;
  error?: string;
  /** The app's filters, for the summary's milestones. */
  query?: string;
  /** The archive's coverage, compared before and after an import. */
  coverage?: Coverage;
}) {
  return (
    <section className="panel import-panel archive-wide">
      <span className="eyebrow">YOUR DATA, KEPT INTACT</span>
      <h2>Add your listening history</h2>
      <p>
        Select the streaming-history JSON files from your Spotify export, or a
        Music Stats archive backup. Extended and standard exports are supported.
        Reimporting files is safe.
      </p>
      <ImportControls>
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
      {busy && <p role="status">{busy}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <ExportControls />
    </section>
  );
}
