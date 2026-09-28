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
      <PasskeyPanel />
      {isPending && <p role="status">Loading archive details…</p>}
      <ArchiveImportPanel busy={busy} error={error || queryError?.message} />
      {data?.coverage && (
        <ArchiveCoverage
          coverage={data.coverage}
          review={review}
          setReview={setReview}
          reviewQuery={reviewQuery}
        />
      )}
      <SpotifyConnection
        spotify={data?.spotify}
        attempts={data?.spotify_attempts}
        busy={busy}
        spotifyAction={spotifyAction}
        togglePolling={togglePolling}
      />
      <ExclusionsPanel />
      <MetadataPanel />
      <TrackGrouping />
      <CatalogSummary catalog={data?.catalog} />
      <ImportHistory imports={data?.imports} />
    </div>
  );
}
