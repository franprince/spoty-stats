import { createHash, randomBytes } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import { readState, writeState } from './database';
import { importHistory } from './importer';
import { validId } from './catalog';
import type { CatalogKind } from '../shared/types';

type Fetch = typeof fetch;
interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_at: number;
}
export class SpotifyError extends Error {
  status: number;
  reason?: string;
  constructor(message: string, status: number, reason?: string) {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

/** All Spotify calls share bounded retries and a cooldown persisted across restarts. */
export function createSpotify(
  db: Database,
  options: {
    clientId?: string;
    redirectUri: string;
    fetch?: Fetch;
    intervalMs?: number;
    paused?: () => boolean;
  },
) {
  const fetcher = options.fetch || fetch;
  let running = false;
  let generation = 0;
  let staleWarningActive = false;
  const createdAt = Date.now();
  let transport: Promise<unknown> = Promise.resolve();
  let refreshing: Promise<string> | null = null;
  const pending = new Map<string, { verifier: string; expires: number }>();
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
  function request(
    url: string,
    init: RequestInit,
    beforeAttempt?: () => void,
  ): Promise<Response> {
    const task = transport.then(() => perform(url, init, beforeAttempt));
    transport = task.catch(() => {});
    return task;
  }
  async function perform(
    url: string,
    init: RequestInit,
    beforeAttempt?: () => void,
  ): Promise<Response> {
    if (readState(db, 'spotify_quota_paused') === 'true')
      throw new SpotifyError(
        'Spotify quota exhausted. Resume explicitly after the cooldown.',
        429,
        'QUOTA_EXCEEDED',
      );
    const reset = Number(readState(db, 'spotify_cooldown') || 0);
    if (reset > Date.now())
      throw new SpotifyError(
        'Spotify cooldown is active; the archive remains available.',
        429,
      );
    for (let attempt = 0; attempt < 3; attempt++) {
      beforeAttempt?.();
      try {
        const res = await fetcher(url, {
          ...init,
          signal: AbortSignal.timeout(10000),
          redirect: 'error',
        });
        if (res.status === 429) {
          const body = (await res
            .clone()
            .json()
            .catch(() => ({}))) as { error?: { reason?: string } };
          const quota = body.error?.reason === 'QUOTA_EXCEEDED';
          const header = Number(res.headers.get('Retry-After'));
          const delay =
            header > 0 && Number.isFinite(header) ? header : quota ? 3600 : 60;
          writeState(db, 'spotify_cooldown', String(Date.now() + delay * 1000));
          if (quota) writeState(db, 'spotify_quota_paused', 'true');
          throw new SpotifyError(
            quota
              ? 'Spotify quota exhausted. Sync is paused; an export can fill gaps.'
              : 'Spotify rate limited this app. Sync will resume after its cooldown.',
            429,
            quota ? 'QUOTA_EXCEEDED' : 'RATE_LIMITED',
          );
        }
        if (res.status >= 500 && attempt < 2) {
          await Bun.sleep(250 * 2 ** attempt);
          continue;
        }
        return res;
      } catch (error) {
        if (error instanceof SpotifyError) throw error;
        if (attempt === 2)
          throw new SpotifyError(
            'Spotify is unreachable. The archive remains available.',
            503,
          );
        await Bun.sleep(250 * 2 ** attempt);
      }
    }
    throw new SpotifyError('Spotify request failed.', 503);
  }
  async function exchange(
    params: URLSearchParams,
    oldRefresh?: string,
    expectedGeneration = generation,
  ) {
    const res = await request('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
    });
    if (!res.ok)
      throw new SpotifyError(
        'Spotify authorization expired or was rejected. Reconnect to resume sync.',
        res.status,
      );
    const result = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (
      !result.access_token ||
      !(result.refresh_token || oldRefresh) ||
      !result.expires_in
    )
      throw new SpotifyError(
        'Spotify returned an incomplete token response.',
        502,
      );
    if (generation !== expectedGeneration)
      throw new SpotifyError(
        'Spotify was disconnected during this request.',
        409,
      );
    const tokens: Tokens = {
      access_token: result.access_token,
      refresh_token: result.refresh_token || oldRefresh!,
      expires_at: Date.now() + result.expires_in * 1000,
    };
    writeState(db, 'spotify_tokens', JSON.stringify(tokens));
    return tokens;
  }
  async function loadToken(force = false) {
    const saved = readState(db, 'spotify_tokens');
    if (!saved) throw new SpotifyError('Connect Spotify first.', 400);
    let tokens = JSON.parse(saved) as Tokens;
    if (force || tokens.expires_at <= Date.now() + 60000) {
      tokens = await exchange(
        new URLSearchParams({
          client_id: options.clientId || '',
          grant_type: 'refresh_token',
          refresh_token: tokens.refresh_token,
        }),
        tokens.refresh_token,
      );
    }
    return tokens.access_token;
  }
  function accessToken(force = false): Promise<string> {
    if (refreshing) return refreshing;
    const task = loadToken(force);
    refreshing = task;
    void task
      .finally(() => {
        if (refreshing === task) refreshing = null;
      })
      .catch(() => {});
    return task;
  }
  async function catalogGet(
    kind: CatalogKind,
    id: string,
    beforeAttempt: () => void,
  ) {
    if (!validId(id)) throw new Error('Invalid Spotify ID.');
    const startedGeneration = generation;
    let token = await accessToken();
    const url = `https://api.spotify.com/v1/${kind}s/${id}`;
    let res = await request(
      url,
      { headers: { Authorization: `Bearer ${token}` } },
      beforeAttempt,
    );
    if (res.status === 401) {
      token = await accessToken(true);
      res = await request(
        url,
        { headers: { Authorization: `Bearer ${token}` } },
        beforeAttempt,
      );
    }
    if (startedGeneration !== generation)
      throw new SpotifyError(
        'Spotify disconnected during metadata request.',
        409,
      );
    if (!res.ok)
      throw new SpotifyError(
        `Spotify catalog request failed (${res.status}).`,
        res.status,
      );
    return res.json() as Promise<unknown>;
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
    const startedGeneration = generation;
    writeState(db, 'spotify_last_attempt', new Date().toISOString());
    const attempt = db.query(
      "INSERT INTO spotify_sync_attempts(started_at,outcome) VALUES (?,'running')",
    ).run(new Date().toISOString());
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
      if (generation !== startedGeneration)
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
      ).run(new Date().toISOString(), received, message.slice(0, 1000), attemptId);
      throw error;
    } finally {
      running = false;
    }
  }
  return {
    isBusy: () => running,
    catalogGet,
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
    request,
    authorize() {
      if (!options.clientId)
        throw new Error(
          'Set SPOTIFY_CLIENT_ID (or VITE_SPOTIFY_CLIENT_ID) and PUBLIC_URL on the server first.',
        );
      for (const [key, value] of pending)
        if (value.expires < Date.now()) pending.delete(key);
      const state = randomBytes(32).toString('hex');
      const verifier = randomBytes(64).toString('base64url');
      pending.set(state, { verifier, expires: Date.now() + 10 * 60000 });
      return (
        'https://accounts.spotify.com/authorize?' +
        new URLSearchParams({
          client_id: options.clientId,
          response_type: 'code',
          redirect_uri: options.redirectUri,
          scope: 'user-read-recently-played',
          state,
          code_challenge_method: 'S256',
          code_challenge: createHash('sha256')
            .update(verifier)
            .digest('base64url'),
        })
      );
    },
    async callback(code: string, state: string) {
      const entry = pending.get(state);
      pending.delete(state);
      if (!entry || entry.expires < Date.now())
        throw new Error(
          'Spotify login expired or state was invalid. Try connecting again.',
        );
      await exchange(
        new URLSearchParams({
          client_id: options.clientId || '',
          grant_type: 'authorization_code',
          code,
          redirect_uri: options.redirectUri,
          code_verifier: entry.verifier,
        }),
      );
      writeState(db, 'spotify_enabled', 'true');
      writeState(db, 'spotify_last_error', '');
    },
    disconnect() {
      generation++;
      pending.clear();
      db.query(
        "DELETE FROM state WHERE key IN ('spotify_tokens','spotify_enabled')",
      ).run();
    },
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
