import { MetadataPanel } from '../MetadataPanel';
import { ArchiveSectionShell } from './ArchiveSectionShell';
import { SpotifyConnection } from './SpotifyConnection';

export function ConnectionsSection() {
  return (
    <ArchiveSectionShell>
      {({
        data,
        busy,
        error,
        retrySpotifyAction,
        spotifyAction,
        togglePolling,
      }) => (
        <section
          className="archive-group archive-wide"
          id="archive-connections"
        >
          <h2 className="sr-only">Connections & artwork</h2>
          <SpotifyConnection
            spotify={data?.spotify}
            attempts={data?.spotify_attempts}
            busy={busy}
            error={error}
            onRetry={retrySpotifyAction}
            spotifyAction={spotifyAction}
            togglePolling={togglePolling}
          />
          <MetadataPanel />
        </section>
      )}
    </ArchiveSectionShell>
  );
}
