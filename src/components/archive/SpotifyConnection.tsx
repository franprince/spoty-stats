import type { ArchiveData } from './types';
import type { SpotifyPendingAction } from './useArchive';
import { number } from '../../api';
import { InlineError } from '../ui';

export function SpotifyConnection({
  spotify,
  attempts,
  busy,
  pendingAction,
  error,
  onRetry,
  spotifyAction,
  togglePolling,
}: {
  spotify?: ArchiveData['spotify'];
  attempts?: ArchiveData['spotify_attempts'];
  busy: string;
  pendingAction?: SpotifyPendingAction | null;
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
    <section className="panel connection-panel">
      <div className="section-heading">
        <div>
          <h2>Spotify connection</h2>
          <p>
            Optional recent activity · your imported archive works without it
          </p>
        </div>
        <span className="badge">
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
        <p className="error" role="alert">
          Automatic Spotify update failed
          {spotify.last_attempt
            ? ` at ${new Date(spotify.last_attempt).toLocaleString()}`
            : ''}
          : {spotify.last_error || 'Unknown sync error.'}
        </p>
      )}
      {spotify?.update_status === 'stale' && (
        <p className="error" role="alert">
          No Spotify update activity in over {spotify.interval_minutes * 2}{' '}
          minutes. The background update job may have stopped.
        </p>
      )}
      {spotify?.update_status === 'paused' && (
        <p className="muted" role="status">
          Automatic Spotify updates are paused.
        </p>
      )}
      {spotify?.update_status === 'waiting' && (
        <p className="muted" role="status">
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
        <p className="notice">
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
      {busy && <p role="status">{busy}</p>}
      <div className="actions">
        {spotify?.connected ? (
          <>
            <button
              disabled={!!busy || spotify.syncing}
              onClick={() => void spotifyAction('sync')}
            >
              {pendingAction === 'sync'
                ? 'Syncing recent activity…'
                : 'Sync recent activity'}
            </button>
            <button
              disabled={!!busy}
              onClick={() => void spotifyAction('disconnect')}
            >
              {pendingAction === 'disconnect'
                ? 'Disconnecting Spotify…'
                : 'Disconnect Spotify'}
            </button>
            <button
              disabled={!!busy}
              onClick={() => void togglePolling(spotify.enabled)}
            >
              {pendingAction === 'polling'
                ? spotify.enabled
                  ? 'Pausing history polling…'
                  : 'Enabling history polling…'
                : spotify.enabled
                  ? 'Pause history polling'
                  : 'Enable history polling'}
            </button>
          </>
        ) : (
          <button
            disabled={!!busy || !spotify?.configured}
            onClick={() => void spotifyAction('connect')}
          >
            {pendingAction === 'connect'
              ? 'Connecting Spotify…'
              : 'Connect Spotify'}
          </button>
        )}
      </div>
      {!spotify?.configured && (
        <p className="muted">
          Spotify connection has not been configured by this server’s owner.
        </p>
      )}
      {!!attempts?.length && (
        <div className="table-scroll">
          <h3>Recent polling attempts</h3>
          <table>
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
                  <td>{new Date(attempt.started_at).toLocaleString()}</td>
                  <td>
                    {attempt.outcome === 'empty'
                      ? 'No new activity'
                      : attempt.outcome}
                  </td>
                  <td>
                    {attempt.outcome === 'failed'
                      ? attempt.error
                      : `${number(attempt.received)} returned · ${number(attempt.inserted)} new`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
