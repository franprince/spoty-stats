import { createHash, randomBytes } from 'node:crypto';
import type { Database } from 'bun:sqlite';
import { readState, writeState } from '../database';
import { SpotifyError } from './error';
import type { SpotifyOptions, SpotifyRequest } from './types';

interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_at: number;
}
export function createAuthorization(
  db: Database,
  options: SpotifyOptions,
  request: SpotifyRequest,
) {
  let generation = 0;
  let refreshing: Promise<string> | null = null;
  const pending = new Map<string, { verifier: string; expires: number }>();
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
  return {
    accessToken,
    getGeneration: () => generation,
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
  };
}
