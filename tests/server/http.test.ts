import { afterEach, describe, expect, test } from 'bun:test';
import { openDatabase, writeState } from '../../src/server/database';
import { createApp } from '../../src/server/http';
import { createSpotify } from '../../src/server/spotify';
import { importHistory } from '../../src/server/importer';
import { getCoverage } from '../../src/server/analytics';

const dbs: ReturnType<typeof openDatabase>[] = [];
const database = () => {
  const db = openDatabase(':memory:');
  dbs.push(db);
  return db;
};
afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});
const base = 'http://127.0.0.1:3005';
const row = {
  ts: '2026-01-01T12:00:00Z',
  ms_played: 1000,
  master_metadata_track_name: 'Track',
  master_metadata_album_artist_name: 'Artist',
  spotify_track_uri: 'spotify:track:x',
};
const request = (
  path: string,
  method = 'GET',
  data?: unknown,
  headers: Record<string, string> = {},
) =>
  new Request(base + path, {
    method,
    headers: {
      ...(data ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });

describe('local HTTP API', () => {
  test('imports, statistics and backup work with Spotify unavailable', async () => {
    const app = createApp(database(), {
      publicUrl: base,
      spotifyFetch: (async () => {
        throw new Error('No external calls allowed');
      }) as typeof fetch,
    });
    expect((await app.handle(request('/api/session'))).status).toBe(200);
    const imported = await app.handle(
      request('/api/import', 'POST', { name: 'history.json', data: [row] }),
    );
    expect(imported.status).toBe(200);
    expect(
      (await (await app.handle(request('/api/report'))).json()).summary.events,
    ).toBe(1);
    const exported = await app.handle(request('/api/export'));
    expect(exported.headers.get('Content-Disposition')).toContain('attachment');
    expect((await exported.json()).observations).toHaveLength(1);
    expect((await app.handle(request('/api/reset', 'DELETE'))).status).toBe(
      404,
    );
  });
  test('local authentication protects every archive route and rejects bogus Spotify bearer tokens', async () => {
    const app = createApp(database(), {
      publicUrl: base,
      password: 'test-only-password',
    });
    for (const path of [
      '/api/report',
      '/api/history',
      '/api/export',
      '/api/archive',
      '/api/review',
    ])
      expect(
        (
          await app.handle(
            request(path, 'GET', undefined, {
              Authorization: 'Bearer mock-token',
            }),
          )
        ).status,
      ).toBe(401);
    expect(
      (
        await app.handle(
          request('/api/import', 'POST', { name: 'x', data: [row] }),
        )
      ).status,
    ).toBe(401);
    expect(
      (await app.handle(request('/api/session', 'POST', { password: 'wrong' })))
        .status,
    ).toBe(401);
    const login = await app.handle(
      request('/api/session', 'POST', { password: 'test-only-password' }),
    );
    const cookie = login.headers.get('Set-Cookie')!;
    expect(cookie).toContain('HttpOnly');
    const headers = { Cookie: cookie.split(';')[0] };
    expect(
      (await app.handle(request('/api/archive', 'GET', undefined, headers)))
        .status,
    ).toBe(200);
    expect(
      (await app.handle(request('/api/session', 'DELETE', undefined, headers)))
        .status,
    ).toBe(200);
    expect(
      (await app.handle(request('/api/archive', 'GET', undefined, headers)))
        .status,
    ).toBe(401);
  });
  test('rejects cross-site mutations and unexpected hosts', async () => {
    const app = createApp(database(), { publicUrl: base });
    expect(
      (
        await app.handle(
          request(
            '/api/import',
            'POST',
            { name: 'x', data: [row] },
            { Origin: 'https://evil.example' },
          ),
        )
      ).status,
    ).toBe(403);
    expect(
      (await app.handle(new Request('http://rebind.example:3005/api/archive')))
        .status,
    ).toBe(403);
  });
  test('backup never includes session state or Spotify credentials', async () => {
    const db = database();
    writeState(db, 'spotify_tokens', 'private-sentinel');
    const app = createApp(db, { publicUrl: base });
    const backup = await (await app.handle(request('/api/export'))).text();
    expect(backup).not.toContain('private-sentinel');
    expect(backup).not.toContain('spotify_tokens');
  });
  test('invalid imports fail without changing archive and invalid pagination is rejected', async () => {
    const db = database();
    const app = createApp(db, { publicUrl: base });
    expect(
      (
        await app.handle(
          request('/api/import', 'POST', { name: 'x', data: { library: [] } }),
        )
      ).status,
    ).toBe(400);
    expect(getCoverage(db).observations).toBe(0);
    expect((await app.handle(request('/api/history?offset=-1'))).status).toBe(
      400,
    );
  });
});

const response = (
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
function connected(
  db: ReturnType<typeof database>,
  expires = Date.now() + 3600000,
) {
  writeState(
    db,
    'spotify_tokens',
    JSON.stringify({
      access_token: 'test-access',
      refresh_token: 'test-refresh',
      expires_at: expires,
    }),
  );
  writeState(db, 'spotify_enabled', 'true');
}
const recent = (timestamp = '2026-09-01T12:00:00Z') => ({
  played_at: timestamp,
  track: {
    uri: 'spotify:track:x',
    name: 'Track',
    duration_ms: 180000,
    artists: [{ name: 'Artist' }],
  },
});

describe('optional Spotify collection', () => {
  test('quota cooldown survives client restart and does not retry indefinitely', async () => {
    const db = database();
    let calls = 0;
    const fetcher = (async () => {
      calls++;
      return response({ error: { reason: 'QUOTA_EXCEEDED' } }, 429);
    }) as typeof fetch;
    const client = createSpotify(db, { redirectUri: base, fetch: fetcher });
    await expect(
      client.request(
        'https://api.spotify.com/v1/me/player/recently-played',
        {},
      ),
    ).rejects.toThrow('quota exhausted');
    const restarted = createSpotify(db, { redirectUri: base, fetch: fetcher });
    await expect(
      restarted.request(
        'https://api.spotify.com/v1/me/player/recently-played',
        {},
      ),
    ).rejects.toThrow('cooldown');
    expect(calls).toBe(1);
    expect(restarted.status().cooldown_until).toBeGreaterThan(Date.now());
  });
  test('transient server errors retry at most three times', async () => {
    const db = database();
    let calls = 0;
    const client = createSpotify(db, {
      redirectUri: base,
      fetch: (async () => {
        calls++;
        return response({}, 503);
      }) as typeof fetch,
    });
    expect((await client.request('https://api.spotify.com/x', {})).status).toBe(
      503,
    );
    expect(calls).toBe(3);
  });
  test('refresh preserves old refresh token when Spotify omits it', async () => {
    const db = database();
    connected(db, 0);
    let calls = 0;
    const client = createSpotify(db, {
      redirectUri: base,
      clientId: 'test',
      fetch: (async (url) => {
        calls++;
        return String(url).includes('/api/token')
          ? response({ access_token: 'updated', expires_in: 3600 })
          : response({ items: [recent()], next: null });
      }) as typeof fetch,
    });
    expect((await client.sync()).inserted).toBe(1);
    expect(calls).toBe(2);
    expect(
      db
        .query<{ value: string }, []>(
          "SELECT value FROM state WHERE key='spotify_tokens'",
        )
        .get()!.value,
    ).toContain('test-refresh');
    expect(client.status().last_success).not.toBeNull();
    expect((await client.sync()).inserted).toBe(0);
  });
  test('sync walks back from the newest page after a stale-watermark outage', async () => {
    const db = database();
    connected(db);
    writeState(
      db,
      'spotify_latest',
      String(Date.parse('2026-09-23T10:30:00Z')),
    );
    const newest = Array.from({ length: 50 }, (_, index) => ({
      ...recent(
        new Date(
          Date.parse('2026-09-23T12:00:00Z') - index * 60000,
        ).toISOString(),
      ),
      track: {
        ...recent().track,
        uri: `spotify:track:new-${index}`,
      },
    }));
    const missed = recent('2026-09-23T10:00:00Z');
    missed.track.uri = 'spotify:track:missed';
    let calls = 0;
    const client = createSpotify(db, {
      redirectUri: base,
      fetch: (async (url) => {
        calls++;
        if (calls === 1) {
          expect(new URL(String(url)).searchParams.has('after')).toBe(false);
          return response({
            items: newest,
            next: 'https://api.spotify.com/v1/me/player/recently-played?before=older',
          });
        }
        return response({ items: [missed], next: null });
      }) as typeof fetch,
    });

    expect((await client.sync()).inserted).toBe(51);
    expect(calls).toBe(2);
    expect(getCoverage(db).observations).toBe(51);
    expect(client.status().possible_gap).toBeNull();
  });
  test('an already marked gap is backfilled with explicit before cursors', async () => {
    const db = database();
    connected(db);
    importHistory(
      db,
      'older export',
      [recent('2026-09-23T10:00:00Z')],
      'recent',
    );
    await Bun.sleep(3);
    const gapAt = new Date().toISOString();
    writeState(db, 'spotify_possible_gap', gapAt);
    importHistory(
      db,
      'Spotify recent activity',
      [recent('2026-09-23T12:00:00Z')],
      'recent',
    );
    writeState(
      db,
      'spotify_latest',
      String(Date.parse('2026-09-23T12:00:00Z')),
    );
    const calls: URL[] = [];
    const client = createSpotify(db, {
      redirectUri: base,
      fetch: (async (url) => {
        const address = new URL(String(url));
        calls.push(address);
        if (address.searchParams.has('before')) {
          expect(address.searchParams.get('before')).toBe(
            String(Date.parse('2026-09-23T12:00:00Z')),
          );
          return response({
            items: [
              recent('2026-09-23T11:00:00Z'),
              recent('2026-09-23T10:00:00Z'),
            ],
            next: null,
          });
        }
        return response({
          items: [recent('2026-09-23T12:15:00Z')],
          next: null,
        });
      }) as typeof fetch,
    });

    expect((await client.sync()).inserted).toBe(2);
    expect(calls.some((url) => url.searchParams.has('before'))).toBe(true);
    expect(client.status().possible_gap).toBeNull();
    expect(getCoverage(db).observations).toBe(4);
  });
  test('a failed fetch never advances last-success or watermark', async () => {
    const db = database();
    connected(db);
    const client = createSpotify(db, {
      redirectUri: base,
      fetch: (async () => response({}, 403)) as typeof fetch,
    });
    await expect(client.sync()).rejects.toThrow('403');
    expect(client.status().last_success).toBeNull();
    expect(getCoverage(db).observations).toBe(0);
  });
  test('concurrent syncs share a single running job', async () => {
    const db = database();
    connected(db);
    let unblock: (value: Response) => void = () => {};
    const client = createSpotify(db, {
      redirectUri: base,
      fetch: (() =>
        new Promise<Response>((resolve) => {
          unblock = resolve;
        })) as typeof fetch,
    });
    const first = client.sync();
    await Bun.sleep(1);
    expect((await client.sync()).message).toContain('already running');
    unblock(response({ items: [recent()], next: null }));
    await first;
    expect(getCoverage(db).effective).toBe(1);
  });
  test('OAuth uses PKCE, a narrow scope and single-use state', async () => {
    const db = database();
    let calls = 0;
    const client = createSpotify(db, {
      redirectUri: base + '/api/spotify/callback',
      clientId: 'test-client',
      fetch: (async () => {
        calls++;
        return response({
          access_token: 'test',
          refresh_token: 'refresh',
          expires_in: 3600,
        });
      }) as typeof fetch,
    });
    const url = new URL(client.authorize());
    expect(url.searchParams.get('scope')).toBe('user-read-recently-played');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    await expect(client.callback('code', 'incorrect')).rejects.toThrow('state');
    expect(calls).toBe(0);
    const state = url.searchParams.get('state')!;
    await client.callback('code', state);
    expect(client.status().connected).toBe(true);
    await expect(client.callback('code', state)).rejects.toThrow('state');
    expect(calls).toBe(1);
    client.disconnect();
    expect(client.status().connected).toBe(false);
    expect(client.status().enabled).toBe(false);
  });
});
