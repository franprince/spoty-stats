import type { ArchiveData } from './types';
import { number } from '../../api';
import { Button, InlineConfirm, InlineError } from '../ui';

export function SpotifyConnection({
  spotify,
  attempts,
  busy,
  error,
  onRetry,
  spotifyAction,
  togglePolling,
}: {
  spotify?: ArchiveData['spotify'];
  attempts?: ArchiveData['spotify_attempts'];
  busy: string;
  error?: string;
  onRetry?: () => void;
  spotifyAction: (action: 'connect' | 'sync' | 'disconnect') => Promise<void>;
  togglePolling: (enabled: boolean) => Promise<void>;
}) {
  // Preserve the archive's existing cooldown check on each render.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const coolingDown = !!spotify?.cooldown_until && spotify.cooldown_until > now;
  return (
    <section className="ui-panel">
      <div className="ui-panel-heading is-section">
        <div>
          <h2>Spotify connection</h2>
          <p>
            Optional recent activity · your imported archive works without it
          </p>
        </div>
        <span className="ui-badge">
          {spotify?.connected ? 'Connected' : 'Not connected'}
        </span>
      </div>
      <p>
        Collection runs on the server every {spotify?.interval_minutes || 15}{' '}
        minutes when connected. It cannot recover lifetime history or measure
        exact listening duration. Spotify access and quota restrictions may
        interrupt collection.
      </p>
      {spotify?.last_success && (
        <p>
          Last successful sync:{' '}
          {new Date(spotify.last_success).toLocaleString()}
        </p>
      )}
      {spotify?.update_status === 'failed' && (
        <p className="ui-notice is-error" role="alert">
          Automatic Spotify update failed
          {spotify.last_attempt
            ? ` at ${new Date(spotify.last_attempt).toLocaleString()}`
            : ''}
          : {spotify.last_error || 'Unknown sync error.'}
        </p>
      )}
      {spotify?.update_status === 'stale' && (
        <p className="ui-notice is-error" role="alert">
          No Spotify update activity in over {spotify.interval_minutes * 2}{' '}
          minutes. The background update job may have stopped.
        </p>
      )}
      {spotify?.update_status === 'paused' && (
        <p className="ui-muted" role="status">
          Automatic Spotify updates are paused.
        </p>
      )}
      {spotify?.update_status === 'waiting' && (
        <p className="ui-muted" role="status">
          Waiting for the first automatic Spotify update.
        </p>
      )}
      {spotify?.update_status === 'running' && (
        <p role="status">Automatic Spotify update is running…</p>
      )}
      {coolingDown && spotify && (
        <p>Paused until {new Date(spotify.cooldown_until).toLocaleString()}.</p>
      )}
      {spotify?.possible_gap && (
        <p className="ui-notice">
          A possible collection gap was observed. Reconcile it with a newer
          export.
        </p>
      )}
      {error && (
        <InlineError
          title="Spotify request failed"
          message={error}
          onRetry={onRetry}
          retryDisabled={!!busy}
        />
      )}
      <div className="ui-actions">
        {spotify?.connected ? (
          <>
            <Button
              variant="primary"
              disabled={!!busy || spotify.syncing}
              onClick={() => void spotifyAction('sync')}
            >
              Sync recent activity
            </Button>
            <Button
              variant="secondary"
              disabled={!!busy}
              onClick={() => void togglePolling(spotify.enabled)}
            >
              {spotify.enabled
                ? 'Pause history polling'
                : 'Enable history polling'}
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            disabled={!!busy || !spotify?.configured}
            onClick={() => void spotifyAction('connect')}
          >
            Connect Spotify
          </Button>
        )}
      </div>
      {busy && <p role="status">{busy}</p>}
      {spotify?.connected && (
        <div className="archive-connection-danger">
          <InlineConfirm
            triggerLabel="Disconnect Spotify"
            prompt="Disconnect Spotify?"
            description="Automatic recent-activity polling will stop. Your imported archive history stays intact."
            confirmLabel="Disconnect Spotify"
            pendingLabel="Disconnecting…"
            disabled={!!busy}
            onConfirm={() => spotifyAction('disconnect')}
          />
        </div>
      )}
      {!spotify?.configured && (
        <p className="ui-muted">
          Spotify connection has not been configured by this server’s owner.
        </p>
      )}
      {!!attempts?.length && (
        <>
          <h3>Recent polling attempts</h3>
          <div className="ui-table-scroll is-stacked">
            <table className="ui-table-stacked ui-table-stacked-list is-stacked">
              <thead>
                <tr>
                  <th>Started</th>
                  <th>Outcome</th>
                  <th>Activity</th>
                </tr>
              </thead>
              <tbody>
                {attempts.map((attempt) => (
                  <tr key={attempt.id}>
                    <td data-label="Started">
                      {new Date(attempt.started_at).toLocaleString()}
                    </td>
                    <td data-label="Outcome">
                      {attempt.outcome === 'empty'
                        ? 'No new activity'
                        : attempt.outcome}
                    </td>
                    <td data-label="Activity">
                      {attempt.outcome === 'failed'
                        ? attempt.error
                        : `${number(attempt.received)} returned · ${number(attempt.inserted)} new`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
