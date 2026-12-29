import { MetadataPanel } from '../MetadataPanel';
import { ArchiveSectionShell } from './ArchiveSectionShell';
import { SpotifyConnection } from './SpotifyConnection';

export function ConnectionsSection() {
  return (
    <div className="archive-layout">
      <section className="archive-group archive-wide" id="archive-connections">
        <h2 className="sr-only">Connections & artwork</h2>
        <ArchiveSectionShell>
          {({
            data,
            busy,
            error,
            retrySpotifyAction,
            spotifyAction,
            togglePolling,
          }) => (
            <SpotifyConnection
              spotify={data.spotify}
              attempts={data.spotify_attempts}
              busy={busy}
              error={error}
              onRetry={retrySpotifyAction}
              spotifyAction={spotifyAction}
              togglePolling={togglePolling}
            />
          )}
        </ArchiveSectionShell>
        <MetadataPanel />
      </section>
    </div>
  );
}
