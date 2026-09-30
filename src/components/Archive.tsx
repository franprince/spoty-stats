import { ExclusionsPanel } from './archive/ExclusionsPanel';
import { MetadataPanel } from './MetadataPanel';
import { TrackGrouping } from './TrackGrouping';
import { PasskeyPanel } from './PasskeyPanel';
import { useArchive } from './archive/useArchive';
import { ArchiveImportPanel } from './archive/ArchiveImportPanel';
import { ArchiveCoverage } from './archive/ArchiveCoverage';
import { SpotifyConnection } from './archive/SpotifyConnection';
import { CatalogSummary } from './archive/CatalogSummary';
import { ImportHistory } from './archive/ImportHistory';

export function Archive() {
  const {
    data,
    queryError,
    isPending,
    busy,
    error,
    review,
    setReview,
    reviewQuery,
    spotifyAction,
    togglePolling,
  } = useArchive();
  return (
    <div className="archive-layout">
      <nav className="section-index archive-wide" aria-label="Archive sections">
        <a href="#archive-files">Import & backup</a>
        <a href="#archive-library">Library management</a>
        <a href="#archive-connections">Connections</a>
        <a href="#archive-security">Access</a>
      </nav>
      {isPending && <p role="status">Loading archive details…</p>}
      <section className="archive-group archive-wide" id="archive-files">
        <h2>Import & backup</h2>
        <ArchiveImportPanel busy={busy} error={error || queryError?.message} />
        {data?.coverage && (
          <ArchiveCoverage
            coverage={data.coverage}
            review={review}
            setReview={setReview}
            reviewQuery={reviewQuery}
          />
        )}
        <ImportHistory imports={data?.imports} />
      </section>
      <section className="archive-group archive-wide" id="archive-library">
        <h2>Library management</h2>
        <ExclusionsPanel />
        <TrackGrouping />
        <CatalogSummary catalog={data?.catalog} />
      </section>
      <section className="archive-group archive-wide" id="archive-connections">
        <h2>Connections & artwork</h2>
        <SpotifyConnection
          spotify={data?.spotify}
          attempts={data?.spotify_attempts}
          busy={busy}
          spotifyAction={spotifyAction}
          togglePolling={togglePolling}
        />
        <MetadataPanel />
      </section>
      <section className="archive-group archive-wide" id="archive-security">
        <h2>Access & security</h2>
        <PasskeyPanel />
      </section>
    </div>
  );
}
