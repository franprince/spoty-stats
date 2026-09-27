import type { Database } from 'bun:sqlite';
import { readState, writeState } from '../database';
import { SpotifyError } from './error';
import { importHistory } from '../importer';
import type { SpotifyOptions, SpotifyRequest } from './types';

export function createSync(
  db: Database,
  options: SpotifyOptions,
  request: SpotifyRequest,
  accessToken: (force?: boolean) => Promise<string>,
  getGeneration: () => number,
) {
  let running = false;
  let staleWarningActive = false;
  const createdAt = Date.now();
  const intervalMs = Math.max(5 * 60000, options.intervalMs || 15 * 60000);
  function status() {
    const connected = !!readState(db, 'spotify_tokens');
    const enabled = readState(db, 'spotify_enabled') === 'true';
    const last_success = readState(db, 'spotify_last_success');
    const last_attempt = readState(db, 'spotify_last_attempt');
    const last_error = readState(db, 'spotify_last_error');
    const lastSuccessAt = last_success ? Date.parse(last_success) : 0;
    const lastAttemptAt = last_attempt ? Date.parse(last_attempt) : 0;
    const lastActivityAt = Math.max(lastSuccessAt, lastAttemptAt) || createdAt;
    let update_status:
      | 'disconnected'
      | 'paused'
      | 'running'
      | 'failed'
      | 'stale'
      | 'waiting'
      | 'healthy' = 'healthy';
    if (!connected) update_status = 'disconnected';
    else if (!enabled) update_status = 'paused';
    else if (running) update_status = 'running';
    else if (last_error) update_status = 'failed';
    else if (Date.now() - lastActivityAt > intervalMs * 2)
      update_status = 'stale';
    else if (!last_attempt && !last_success) update_status = 'waiting';
    return {
      configured: !!options.clientId,
      connected,
      enabled,
      syncing: running,
      update_status,
      interval_minutes: intervalMs / 60000,
      last_success,
      last_attempt,
      last_error,
      possible_gap: readState(db, 'spotify_possible_gap'),
      cooldown_until: Number(readState(db, 'spotify_cooldown') || 0),
      quota_paused: readState(db, 'spotify_quota_paused') === 'true',
    };
  }
  async function sync() {
    if (options.paused?.())
      throw new SpotifyError(
        'History import is running. Try sync again after it finishes.',
        409,
      );
    if (running) return { message: 'Sync already running.', inserted: 0 };
    if (!status().enabled)
      throw new SpotifyError('Spotify sync is disabled.', 400);
    running = true;
    const startedGeneration = getGeneration();
    writeState(db, 'spotify_last_attempt', new Date().toISOString());
    const attempt = db
      .query(
        "INSERT INTO spotify_sync_attempts(started_at,outcome) VALUES (?,'running')",
      )
      .run(new Date().toISOString());
    const attemptId = Number(attempt.lastInsertRowid);
    db.query(
      'DELETE FROM spotify_sync_attempts WHERE id NOT IN (SELECT id FROM spotify_sync_attempts ORDER BY id DESC LIMIT 100)',
    ).run();
    let received = 0;
    try {
      let token = await accessToken();
      const previous = Number(readState(db, 'spotify_latest') || 0);
      const params = new URLSearchParams({ limit: '50' });
      if (previous)
        params.set('after', String(Math.max(0, previous - 10 * 60000)));
      let next: string | null =
        'https://api.spotify.com/v1/me/player/recently-played?' + params;
      const visited = new Set<string>();
      const records: unknown[] = [];
      let refreshed = false;
      for (let page = 0; next && page < 5; page++) {
        const address = new URL(next);
        if (
          address.origin !== 'https://api.spotify.com' ||
          address.pathname !== '/v1/me/player/recently-played' ||
          visited.has(next)
        )
          throw new SpotifyError(
            'Spotify returned an invalid or repeated pagination cursor.',
            502,
          );
        visited.add(next);
        let res = await request(next, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 && !refreshed) {
          token = await accessToken(true);
          refreshed = true;
          res = await request(next, {
            headers: { Authorization: `Bearer ${token}` },
          });
        }
        if (!res.ok)
          throw new SpotifyError(
            `Spotify recent history failed (${res.status}).`,
            res.status,
          );
        const data = (await res.json()) as {
          items?: unknown[];
          next?: string | null;
        };
        if (!Array.isArray(data.items))
          throw new SpotifyError(
            'Spotify returned an invalid history response.',
            502,
          );
        records.push(...data.items);
        received = records.length;
        next = data.items.length ? data.next || null : null;
      }
      if (next)
        throw new SpotifyError(
          'History exceeded the bounded pagination window. Import an export to reconcile the gap.',
          502,
        );
      if (getGeneration() !== startedGeneration)
        throw new SpotifyError('Spotify was disconnected during sync.', 409);
      const timestamps = records
        .map((r) => Date.parse((r as { played_at: string }).played_at))
        .filter(Number.isFinite);
      if (
        previous &&
        timestamps.length &&
        Math.min(...timestamps) > previous &&
        records.length >= 50
      )
        writeState(db, 'spotify_possible_gap', new Date().toISOString());
      const result = records.length
        ? importHistory(db, 'Spotify recent activity', records, 'recent')
        : null;
      if (timestamps.length)
        writeState(
          db,
          'spotify_latest',
          String(Math.max(previous, ...timestamps)),
        );
      const completedAt = new Date().toISOString();
      writeState(db, 'spotify_last_success', completedAt);
      db.query(
        'UPDATE spotify_sync_attempts SET completed_at=?, outcome=?, received=?, inserted=? WHERE id=?',
      ).run(
        completedAt,
        records.length ? 'success' : 'empty',
        records.length,
        result?.inserted || 0,
        attemptId,
      );
      staleWarningActive = false;
      writeState(
        db,
        'spotify_last_error',
        result?.rejected
          ? `${result.rejected} malformed observations retained for review.`
          : '',
      );
      return {
        message:
          'Recent activity synchronized. These observations remain provisional.',
        inserted: result?.inserted || 0,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Sync failed.';
      writeState(db, 'spotify_last_error', message);
      db.query(
        "UPDATE spotify_sync_attempts SET completed_at=?, outcome='failed', received=?, error=? WHERE id=?",
      ).run(
        new Date().toISOString(),
        received,
        message.slice(0, 1000),
        attemptId,
      );
      throw error;
    } finally {
      running = false;
    }
  }
  return {
    isBusy: () => running,
    setPolling(enabled: boolean) {
      writeState(db, 'spotify_enabled', String(enabled));
    },
    resumeQuota() {
      if (Number(readState(db, 'spotify_cooldown')) > Date.now())
        throw new SpotifyError(
          'Wait until the Spotify cooldown ends before resuming.',
          429,
        );
      writeState(db, 'spotify_quota_paused', 'false');
    },
    status,
    sync,
    start() {
      const tick = () => {
        if (options.paused?.()) return;
        const s = status();
        if (s.update_status === 'stale' && !staleWarningActive) {
          console.error(
            `[spotify-sync] No scheduled update attempt in over ${(intervalMs * 2) / 60000} minutes; the background job may be stopped.`,
          );
          staleWarningActive = true;
        } else if (s.update_status !== 'stale') {
          staleWarningActive = false;
        }
        if (
          s.enabled &&
          s.connected &&
          !s.syncing &&
          s.cooldown_until <= Date.now() &&
          !s.quota_paused &&
          (!s.last_attempt ||
            Date.now() - Date.parse(s.last_attempt) >= intervalMs)
        )
          void sync().catch((error) => {
            const detail =
              error instanceof SpotifyError
                ? `${error.message} (HTTP ${error.status})`
                : 'Unexpected Spotify update failure.';
            console.error(`[spotify-sync] Scheduled update failed: ${detail}`);
          });
      };
      const timer = setInterval(tick, 30000);
      tick();
      return () => clearInterval(timer);
    },
  };
}
