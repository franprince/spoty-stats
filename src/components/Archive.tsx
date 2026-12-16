import { ExclusionsPanel } from './archive/ExclusionsPanel';
import { MetadataPanel } from './MetadataPanel';
import { TrackGrouping } from './TrackGrouping';
import { PasskeyPanel } from './PasskeyPanel';
import { ExportControls } from './ExportControls';
import { useArchive } from './archive/useArchive';
import { ArchiveImportPanel } from './archive/ArchiveImportPanel';
import { SpotifyConnection } from './archive/SpotifyConnection';
import { CatalogSummary } from './archive/CatalogSummary';
import { ImportHistory } from './archive/ImportHistory';
import { PublicPagePanel } from './archive/PublicPagePanel';
import { ScheduledBackups } from './archive/ScheduledBackups';
import { InlineError } from './ui';
import './archive/archive.css';

export function Archive({
  section,
  query = '',
}: {
  section: 'import' | 'library' | 'connections' | 'access';
  /** The app's filters, for the import summary's milestones. */
  query?: string;
}) {
  const {
    data,
    queryError,
    isPending,
    isFetching,
    refetch,
    busy,
    pendingAction,
    error,
    retrySpotifyAction,
    spotifyAction,
    togglePolling,
  } = useArchive();
  return (
    <div className="archive-layout">
      {isPending && <p role="status">Loading archive details…</p>}
      {queryError && (
        <InlineError
          className="archive-wide"
          title={
            data
              ? "Couldn't refresh archive details."
              : "Couldn't load archive details."
          }
          message={queryError.message}
          onRetry={() => void refetch()}
          retryDisabled={isFetching}
        />
      )}
      {section === 'import' && (
        <section className="archive-group archive-wide" id="archive-files">
          <h2 className="sr-only">Import & backup</h2>
          <ArchiveImportPanel busy="" query={query} coverage={data?.coverage} />
          <section
            className="panel archive-wide"
            aria-labelledby="selective-export-title"
          >
            <details className="archive-disclosure">
              <summary id="selective-export-title">Export a selection</summary>
              <ExportControls embedded />
            </details>
          </section>
          <ScheduledBackups />
          <ImportHistory />
        </section>
      )}
      {section === 'library' && (
        <section className="archive-group archive-wide" id="archive-library">
          <h2 className="sr-only">Library management</h2>
          <ExclusionsPanel />
          <TrackGrouping />
          <CatalogSummary catalog={data?.catalog} />
        </section>
      )}
      {section === 'connections' && (
        <section
          className="archive-group archive-wide"
          id="archive-connections"
        >
          <h2 className="sr-only">Connections & artwork</h2>
          <SpotifyConnection
            spotify={data?.spotify}
            attempts={data?.spotify_attempts}
            busy={busy}
            pendingAction={pendingAction}
            error={error}
            onRetry={retrySpotifyAction}
            spotifyAction={spotifyAction}
            togglePolling={togglePolling}
          />
          <MetadataPanel />
        </section>
      )}
      {section === 'access' && (
        <section className="archive-group archive-wide" id="archive-security">
          <h2 className="sr-only">Access & security</h2>
          <PasskeyPanel />
          <PublicPagePanel />
        </section>
      )}
    </div>
  );
}
