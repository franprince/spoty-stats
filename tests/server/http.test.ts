import { afterEach, describe, expect, test } from 'bun:test';
import { openDatabase, writeState } from '../../src/server/database';
import { createApp } from '../../src/server/http';
import { createFetch } from '../../src/server/fetch';
import { createSessions } from '../../src/server/auth/sessions';
import { createSpotify } from '../../src/server/spotify';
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
  test('syncs validated display settings only for the owner without changing analytics', async () => {
    const db = database();
    const app = createApp(db, { publicUrl: base, password: 'owner' });
    const patch = (data: unknown, headers: Record<string, string> = {}) =>
      app.handle(request('/api/preferences', 'PATCH', data, headers));
    const login = await app.handle(
      request('/api/session', 'POST', { password: 'owner' }),
    );
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const session = async (headers: Record<string, string> = {}) =>
      (
        await app.handle(request('/api/session', 'GET', undefined, headers))
      ).json();
    expect((await patch({ theme: 'dark' })).status).toBe(401);
    expect(
      (
        await patch(
          { theme: 'dark' },
          { cookie, Origin: 'https://other.example' },
        )
      ).status,
    ).toBe(403);
    const finish = { style: 'Gallery', mat: 'Lilac', size: 28, pad: 8 };
    const frame = { ...finish, source: 'Initials' };
    const revision = () =>
      db.query("SELECT value FROM state WHERE key='revision'").get();
    const before = revision();
    for (const data of [
      { theme: 'light' },
      { timezone: 'America/Argentina/Buenos_Aires' },
      { reducedMotion: true },
      { artistKey: 'x', frame, defaultFrame: finish },
    ])
      expect((await patch(data, { cookie })).status).toBe(200);
    for (const data of [
      { theme: 'blue' },
      { timezone: 'nowhere' },
      { artistKey: 'x', frame: { ...frame, photo: 'private' } },
      { artistKey: 'x', frame: { ...frame, size: 101 } },
      { artistKey: 'x', frame: { ...frame, source: 'Photo' } },
    ])
      expect((await patch(data, { cookie })).status).toBe(400);
    expect((await session()).preferences).toBeUndefined();
    expect((await session({ cookie })).preferences).toEqual({
      theme: 'light',
      timezone: 'America/Argentina/Buenos_Aires',
      reducedMotion: true,
      defaultFrame: finish,
      frames: { 'artist:x': frame },
    });
    await patch({ artistKey: 'x', frame: null }, { cookie });
    expect(
      (await session({ cookie })).preferences.frames['artist:x'],
    ).toBeNull();
    expect(revision()).toEqual(before);
    expect(
      await (
        await app.handle(request('/api/export', 'GET', undefined, { cookie }))
      ).text(),
    ).not.toContain('presentation_v1');
    app.close();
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
      '/api/imports',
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
    for (const query of ['offset=-1', 'limit=0', 'limit=101', 'offset=x'])
      expect((await app.handle(request('/api/imports?' + query))).status).toBe(
        400,
      );
  });

  test('import history is served newest first, one page at a time', async () => {
    const db = database();
    const add = db.query("INSERT INTO imports VALUES (?, ?, 'file', ?, 1, 0)");
    for (let i = 1; i <= 25; i++)
      add.run(
        `import-${i}`,
        `file-${i}.json`,
        `2026-01-${String(i).padStart(2, '0')}T00:00:00Z`,
      );
    const app = createApp(db, { publicUrl: base });
    const page = async (query: string) =>
      (await (await app.handle(request('/api/imports' + query))).json()) as {
        total: number;
        imports: { name: string }[];
      };
    const first = await page('');
    expect(first.total).toBe(25);
    expect(first.imports).toHaveLength(20);
    expect(first.imports[0].name).toBe('file-25.json');
    const last = await page('?offset=20&limit=20');
    expect(last.imports.map((i) => i.name)).toEqual([
      'file-5.json',
      'file-4.json',
      'file-3.json',
      'file-2.json',
      'file-1.json',
    ]);
    const archive = (await (
      await app.handle(request('/api/archive'))
    ).json()) as Record<string, unknown>;
    expect(archive).not.toHaveProperty('imports');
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
  test('routine sync uses the incremental after cursor and paginates returned records', async () => {
    const db = database();
    connected(db);
    const previous = Date.parse('2026-09-23T10:30:00Z');
    writeState(db, 'spotify_latest', String(previous));
    const calls: URL[] = [];
    const client = createSpotify(db, {
      redirectUri: base,
      fetch: (async (url) => {
        const address = new URL(String(url));
        calls.push(address);
        return calls.length === 1
          ? response({
              items: [recent('2026-09-23T12:00:00Z')],
              next: 'https://api.spotify.com/v1/me/player/recently-played?after=next-page',
            })
          : response({ items: [recent('2026-09-23T12:01:00Z')], next: null });
      }) as typeof fetch,
    });

    expect((await client.sync()).inserted).toBe(2);
    expect(calls).toHaveLength(2);
    expect(calls[0].searchParams.get('after')).toBe(
      String(previous - 10 * 60000),
    );
    expect(calls[0].searchParams.get('limit')).toBe('50');
    expect(
      db
        .query<{ outcome: string; received: number; inserted: number }, []>(
          'SELECT outcome,received,inserted FROM spotify_sync_attempts',
        )
        .get(),
    ).toEqual({ outcome: 'success', received: 2, inserted: 2 });
  });
  test('successful empty poll is visible without creating an import', async () => {
    const db = database();
    connected(db);
    const client = createSpotify(db, {
      redirectUri: base,
      fetch: (async () => response({ items: [], next: null })) as typeof fetch,
    });
    await client.sync();
    expect(db.query('SELECT * FROM imports').all()).toHaveLength(0);
    expect(
      db
        .query<{ outcome: string; received: number; completed_at: string }, []>(
          'SELECT outcome,received,completed_at FROM spotify_sync_attempts',
        )
        .get(),
    ).toMatchObject({ outcome: 'empty', received: 0 });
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
    expect(
      db
        .query<{ outcome: string; error: string }, []>(
          'SELECT outcome,error FROM spotify_sync_attempts',
        )
        .get(),
    ).toMatchObject({
      outcome: 'failed',
      error: expect.stringContaining('403'),
    });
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

describe('auth rate limiting and client partitioning', () => {
  test('partitions password login rate limits per client IP via createFetch requestIP', async () => {
    const app = createApp(database(), {
      publicUrl: base,
      password: 'owner-password',
    });
    const fetch = createFetch({
      app,
      staticFiles: { handle: async () => new Response('static') },
      clientKey: (req, server) => server?.requestIP(req)?.address,
    });
    const send = (ip: string, password: string) =>
      fetch(request('/api/session', 'POST', { password }), {
        requestIP: () => ({ address: ip }),
      });

    for (let i = 0; i < 10; i++)
      expect((await send('203.0.113.10', 'wrong')).status).toBe(401);
    expect((await send('203.0.113.10', 'owner-password')).status).toBe(429);
    // A different client IP is unaffected and can still sign in.
    expect((await send('198.51.100.5', 'owner-password')).status).toBe(200);
    app.close();
  });

  test('ignores X-Forwarded-For unless trustedProxies is configured and uses right-most untrusted hop', async () => {
    // Default: no trusted proxies -> X-Forwarded-For cannot bypass rate limits.
    const directApp = createApp(database(), {
      publicUrl: base,
      password: 'owner-password',
    });
    for (let i = 0; i < 10; i++) {
      expect(
        (
          await directApp.handle(
            request(
              '/api/session',
              'POST',
              { password: 'wrong' },
              { 'X-Forwarded-For': `203.0.113.${i + 1}` },
            ),
            '198.51.100.9',
          )
        ).status,
      ).toBe(401);
    }
    expect(
      (
        await directApp.handle(
          request(
            '/api/session',
            'POST',
            { password: 'owner-password' },
            { 'X-Forwarded-For': '203.0.113.99' },
          ),
          '198.51.100.9',
        )
      ).status,
    ).toBe(429);
    directApp.close();

    // With trustedProxies enabled: use right-most untrusted hop only when peer is trusted.
    const proxiedApp = createApp(database(), {
      publicUrl: base,
      password: 'owner-password',
      trustedProxies: ['127.0.0.1', '10.0.0.0/8'],
    });
    // Attacker behind trusted proxy spoofs left-most hop on every request; right-most untrusted hop stays 203.0.113.10.
    for (let i = 0; i < 10; i++) {
      expect(
        (
          await proxiedApp.handle(
            request(
              '/api/session',
              'POST',
              { password: 'wrong' },
              {
                'X-Forwarded-For': `192.0.2.${i + 1}, 203.0.113.10, 10.0.0.2`,
              },
            ),
            '::ffff:127.0.0.1',
          )
        ).status,
      ).toBe(401);
    }
    expect(
      (
        await proxiedApp.handle(
          request(
            '/api/session',
            'POST',
            { password: 'owner-password' },
            { 'X-Forwarded-For': '192.0.2.250, 203.0.113.10, 10.0.0.3' },
          ),
          '127.0.0.1',
        )
      ).status,
    ).toBe(429);
    // Legitimate owner behind trusted proxy still succeeds.
    expect(
      (
        await proxiedApp.handle(
          request(
            '/api/session',
            'POST',
            { password: 'owner-password' },
            { 'X-Forwarded-For': '198.51.100.5' },
          ),
          '127.0.0.1',
        )
      ).status,
    ).toBe(200);
    // Direct untrusted peer cannot spoof X-Forwarded-For even when trustedProxies is configured.
    for (let i = 0; i < 10; i++) {
      expect(
        (
          await proxiedApp.handle(
            request(
              '/api/session',
              'POST',
              { password: 'wrong' },
              { 'X-Forwarded-For': `203.0.113.${50 + i}` },
            ),
            '198.51.100.20',
          )
        ).status,
      ).toBe(401);
    }
    expect(
      (
        await proxiedApp.handle(
          request(
            '/api/session',
            'POST',
            { password: 'owner-password' },
            { 'X-Forwarded-For': '203.0.113.200' },
          ),
          '198.51.100.20',
        )
      ).status,
    ).toBe(429);
    proxiedApp.close();
  });

  test('bounds tracked rate-limit keys with oldest-entry eviction without evicting fixed caps', () => {
    const sessions = createSessions(
      { publicUrl: base, password: 'owner-password' },
      false,
      3,
    );
    sessions.rateLimit('password', 1, 'client:a');
    expect(() => sessions.rateLimit('password', 1, 'client:a')).toThrow(
      'Too many login attempts',
    );
    // Exhaust a non-evictable global cap (limit 1) and a fixed owner bucket (limit 1).
    sessions.checkPassword('owner-password', {
      scope: 'client:g1',
      globalScope: 'unauthenticated',
      globalLimit: 1,
    });
    sessions.checkPassword('owner-password', {
      scope: 'owner',
      limit: 1,
      bounded: false,
    });
    sessions.rateLimit('password', 1, 'client:b');
    sessions.rateLimit('password', 1, 'client:c');
    // Inserting a 4th dynamic key evicts the oldest dynamic entry (client:a).
    sessions.rateLimit('password', 1, 'client:d');
    expect(() => sessions.rateLimit('password', 1, 'client:a')).not.toThrow();
    // Fixed global and owner caps remain enforced despite dynamic bucket eviction.
    expect(() =>
      sessions.checkPassword('owner-password', {
        scope: 'client:g2',
        globalScope: 'unauthenticated',
        globalLimit: 1,
      }),
    ).toThrow('Too many login attempts');
    expect(() =>
      sessions.checkPassword('owner-password', {
        scope: 'owner',
        limit: 1,
        bounded: false,
      }),
    ).toThrow('Too many login attempts');
  });

  test('buckets IPv6 clients by /64 prefix so host rotation cannot bypass per-client limits', async () => {
    const app = createApp(database(), {
      publicUrl: base,
      password: 'owner-password',
      trustedProxies: ['172.16.0.0/12'],
    });
    // Attacker rotates host IDs and hex formatting within one IPv6 /64 behind a Docker proxy.
    for (let i = 0; i < 10; i++) {
      const addr =
        i % 2 === 0
          ? `2001:0db8:abcd:0012::${(i + 1).toString(16)}`
          : `2001:db8:abcd:12:0:0:0:${(i + 1).toString(16)}`;
      expect(
        (
          await app.handle(
            request(
              '/api/session',
              'POST',
              { password: 'wrong' },
              { 'X-Forwarded-For': addr },
            ),
            '172.18.0.2',
          )
        ).status,
      ).toBe(401);
    }
    // 11th attempt from another host in the same /64 is rate-limited.
    expect(
      (
        await app.handle(
          request(
            '/api/session',
            'POST',
            { password: 'owner-password' },
            { 'X-Forwarded-For': '2001:db8:abcd:12::ffff' },
          ),
          '172.18.0.2',
        )
      ).status,
    ).toBe(429);
    // Owner in a different IPv6 /64 is unaffected.
    expect(
      (
        await app.handle(
          request(
            '/api/session',
            'POST',
            { password: 'owner-password' },
            { 'X-Forwarded-For': '2001:db8:abcd:13::1' },
          ),
          '172.18.0.2',
        )
      ).status,
    ).toBe(200);
    app.close();
  });

  test('enforces global unauthenticated password cap across many IPs without letting one noisy client exhaust it', async () => {
    const app = createApp(database(), {
      publicUrl: base,
      password: 'owner-password',
    });
    // One noisy client hammers 70 times: only 10 count toward the global cap before per-client 429s stop it.
    for (let i = 0; i < 10; i++) {
      expect(
        (
          await app.handle(
            request('/api/session', 'POST', { password: 'wrong' }),
            '203.0.113.1',
          )
        ).status,
      ).toBe(401);
    }
    for (let i = 0; i < 60; i++) {
      expect(
        (
          await app.handle(
            request('/api/session', 'POST', { password: 'wrong' }),
            '203.0.113.1',
          )
        ).status,
      ).toBe(429);
    }
    // Owner on another IP can still sign in (only 10/60 global guesses used).
    expect(
      (
        await app.handle(
          request('/api/session', 'POST', { password: 'owner-password' }),
          '198.51.100.5',
        )
      ).status,
    ).toBe(200);

    // Distributed brute-force across 49 more distinct IPs reaches the 60/min global cap (10 + 1 + 49 = 60).
    for (let i = 0; i < 49; i++) {
      expect(
        (
          await app.handle(
            request('/api/session', 'POST', { password: 'wrong' }),
            `192.0.2.${i + 1}`,
          )
        ).status,
      ).toBe(401);
    }
    // The 61st attempt from a brand-new IP is blocked by the global cap.
    expect(
      (
        await app.handle(
          request('/api/session', 'POST', { password: 'owner-password' }),
          '198.51.100.99',
        )
      ).status,
    ).toBe(429);
    app.close();
  });

  test('compose.yaml passes TRUSTED_PROXIES through to the runtime container', async () => {
    const compose = await Bun.file('compose.yaml').text();
    expect(compose).toContain('TRUSTED_PROXIES: ${TRUSTED_PROXIES:-}');
  });
});
