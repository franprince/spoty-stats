import type { Database } from 'bun:sqlite';
import { readState, writeState } from '../database';
import { SpotifyError } from './error';

/** Serialize provider requests and persist cooldowns across client restarts. */
export function createTransport(db: Database, fetcher: typeof fetch) {
  let transport: Promise<unknown> = Promise.resolve();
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
  return request;
}
