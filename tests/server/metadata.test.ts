import { afterEach, expect, test } from 'bun:test';
import { openDatabase, readState, writeState } from '../../src/server/database';
import { createSpotify } from '../../src/server/spotify';
import { createMetadata } from '../../src/server/metadata';
import {
  getCatalog,
  displayCatalog,
  mergeCatalog,
  setImageOverride,
  ingestSpotifyCatalog,
  safeImage,
} from '../../src/server/catalog';
import { importHistory, exportBackup } from '../../src/server/importer';
import { getCoverage } from '../../src/server/analytics';
import { createApp } from '../../src/server/http';

const dbs: ReturnType<typeof openDatabase>[] = [];
const db = () => {
  const d = openDatabase(':memory:');
  dbs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dbs.splice(0)) d.close();
});
const id = '1M9TBUjYiUhtjJWAZtlddn',
  aid = 'a'.repeat(22),
  artistId = 'b'.repeat(22),
  other = 'c'.repeat(22);
const image = 'https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e02abc';
const image2 = 'https://i.scdn.co/image/xyz';
const history = {
  ts: '2026-01-01T12:00:00Z',
  ms_played: 1234,
  master_metadata_track_name: 'Song',
  master_metadata_album_artist_name: 'Artist',
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: 'spotify:track:' + id,
};
const track = {
  id,
  name: 'Song',
  duration_ms: 180000,
  artists: [{ id: artistId, name: 'Artist' }],
  external_ids: { isrc: 'JPABC1234567' },
  album: {
    id: aid,
    name: 'Album',
    images: [{ url: image }],
    release_date: '2025-03',
    release_date_precision: 'month',
    artists: [{ id: artistId, name: 'Artist' }],
  },
};
const json = (
  value: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
function connected(d: ReturnType<typeof db>, fetcher: typeof fetch) {
  writeState(
    d,
    'spotify_tokens',
    JSON.stringify({
      access_token: 'fake',
      refresh_token: 'refresh',
      expires_at: Date.now() + 3600000,
    }),
  );
  return createSpotify(d, {
    clientId: 'test',
    redirectUri: 'http://127.0.0.1:3005/api/spotify/callback',
    fetch: fetcher,
  });
}

test('exact-ID oEmbed fills a partial record, preserves history, rejects unsafe HTML, and caches/coalesces repeated requests', async () => {
  expect(safeImage('https://image-cdn-ak.spotifycdn.com/image/abc')).toBe(
    'https://image-cdn-ak.spotifycdn.com/image/abc',
  );
  expect(
    safeImage('https://image-cdn-ak.spotifycdn.com.evil.test/image/abc'),
  ).toBeNull();
  const d = db();
  importHistory(d, 'history.json', [history]);
  mergeCatalog(
    d,
    'track',
    id,
    { name: 'Song', artist: 'Artist', album: 'Album' },
    'legacy-cache',
  );
  const before = getCoverage(d);
  let calls = 0;
  const metadata = createMetadata(
    d,
    createSpotify(d, { redirectUri: 'http://localhost/callback' }),
    {
      fetch: (async (input, init) => {
        calls++;
        expect(String(input)).toBe(
          'https://open.spotify.com/oembed?url=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F' +
            id,
        );
        expect(init?.redirect).toBe('error');
        return json({
          provider_name: 'Spotify',
          type: 'rich',
          title: 'Other presentation title',
          thumbnail_url: image,
          html: '<script>bad</script>',
          iframe_url: 'https://evil.test',
        });
      }) as typeof fetch,
    },
  );
  const [a, b] = await Promise.all([
    metadata.resolve('track', id, 'spotify-oembed'),
    metadata.resolve('track', id, 'spotify-oembed'),
  ]);
  expect(a).toEqual(b);
  expect(a.job.status).toBe('done');
  expect(a.catalog?.name).toBe('Song');
  expect(a.catalog?.image).toBe(image);
  expect(a.catalog?.album_id).toBeNull();
  expect(a.embed_url).toBe('https://open.spotify.com/embed/track/' + id);
  await metadata.resolve('track', id, 'spotify-oembed');
  expect(calls).toBe(1);
  expect(getCoverage(d)).toEqual(before);
  expect(JSON.stringify(exportBackup(d))).not.toContain('<script>');
});

test('richer fields replace legacy gaps without erasing good values; manual artwork overrides survive refresh and backup', () => {
  const d = db();
  mergeCatalog(
    d,
    'track',
    id,
    { name: 'Song', artist: 'Artist', image: image2 },
    'legacy-cache',
  );
  ingestSpotifyCatalog(d, 'track', track);
  expect(getCatalog(d, 'track', id)?.album_id).toBe(aid);
  expect(getCatalog(d, 'album', aid)?.release_date_precision).toBe('month');
  expect(getCatalog(d, 'track', id)?.artists?.[0].id).toBe(artistId);
  mergeCatalog(
    d,
    'track',
    id,
    { name: 'Wrong', image: null },
    'spotify-oembed',
  );
  expect(getCatalog(d, 'track', id)?.name).toBe('Song');
  expect(getCatalog(d, 'track', id)?.image).toBe(image);
  mergeCatalog(d, 'track', id, { release_date: null }, 'spotify-api');
  expect(getCatalog(d, 'track', id)?.release_date).toBe('2025-03');
  expect(getCatalog(d, 'track', id)?.fields?.release_date.status).toBe('stale');
  setImageOverride(d, 'track', id, image2);
  ingestSpotifyCatalog(d, 'track', track);
  expect(displayCatalog(getCatalog(d, 'track', id)!).image).toBe(image2);
  const backup = exportBackup(d);
  expect(backup.version).toBe(6);
  const restored = db();
  importHistory(restored, 'backup.json', backup);
  expect(getCatalog(restored, 'track', id)).toEqual(getCatalog(d, 'track', id));
  setImageOverride(restored, 'track', id, null, true);
  expect(displayCatalog(getCatalog(restored, 'track', id)!).image).toBe(image);
  expect(() =>
    setImageOverride(d, 'track', id, 'https://evil.test/image'),
  ).toThrow();
  const v2 = { ...backup, version: 2 };
  expect(() => importHistory(db(), 'old.json', v2)).not.toThrow();
});

test('recent history passively captures album metadata and leaves measured duration unknown', () => {
  const d = db();
  importHistory(
    d,
    'recent.json',
    [{ played_at: '2026-01-01T12:00:00Z', track }],
    'recent',
  );
  expect(getCatalog(d, 'track', id)?.source).toBe('recent-api');
  expect(getCatalog(d, 'album', aid)?.image).toBe(image);
  expect(d.query('SELECT ms_played FROM observations').get()).toEqual({
    ms_played: null,
  });
});

test('catalog fetch reuses saved artists, and ID mismatches require review without replacing history identity', async () => {
  const d = db();
  importHistory(d, 'history.json', [history]);
  mergeCatalog(
    d,
    'artist',
    artistId,
    { name: 'Artist', image: image2 },
    'legacy-cache',
  );
  let calls = 0;
  const spotify = connected(d, (async () => {
    calls++;
    return json(calls === 1 ? track : { ...track, id: other });
  }) as typeof fetch);
  const metadata = createMetadata(d, spotify);
  expect((await metadata.resolve('track', id, 'spotify-api')).job.status).toBe(
    'done',
  );
  expect(d.query('SELECT COUNT(*) AS n FROM metadata_jobs').get()).toEqual({
    n: 1,
  });
  const before = getCatalog(d, 'track', id);
  const result = await metadata.resolve('track', id, 'spotify-api', true);
  expect(result.job.status).toBe('review');
  expect(result.job.error).toContain(other);
  expect(getCatalog(d, 'track', id)).toEqual(before);
  expect(getCatalog(d, 'track', other)).toBeNull();
  expect(getCoverage(d).effective).toBe(1);
});

test('background selection advances beyond completed tracks and respects pause and persistent daily budgets', async () => {
  const d = db();
  importHistory(d, 'history.json', [
    history,
    {
      ...history,
      ts: '2026-01-02T12:00:00Z',
      spotify_track_uri: 'spotify:track:' + other,
    },
  ]);
  let calls = 0;
  const spotify = connected(d, (async (input) => {
    calls++;
    const target = String(input).split('/').at(-1);
    return json({ ...track, id: target, artists: [] });
  }) as typeof fetch);
  const metadata = createMetadata(d, spotify);
  metadata.configure(false, 1);
  await metadata.tick();
  expect(calls).toBe(0);
  expect(metadata.startBacklog(1).selected).toBe(1);
  await metadata.tick();
  expect(calls).toBe(1);
  expect(metadata.startBacklog(1).selected).toBe(1);
  await metadata.tick();
  expect(calls).toBe(1);
  expect(metadata.status().budget.used).toBe(1);
  const restarted = createMetadata(d, spotify);
  await restarted.tick();
  expect(calls).toBe(1);
  expect(
    d
      .query("SELECT COUNT(*) AS n FROM metadata_jobs WHERE status='queued'")
      .get(),
  ).toEqual({ n: 1 });
  metadata.configure(false);
  expect(metadata.status().enabled).toBe(false);
});

test('quota exhaustion pauses globally across restarts, and 403 blocks catalog capability until explicit resume', async () => {
  const d = db();
  let calls = 0;
  const spotify = connected(d, (async () => {
    calls++;
    return json({ error: { reason: 'QUOTA_EXCEEDED' } }, 429, {
      'Retry-After': '120',
    });
  }) as typeof fetch);
  const metadata = createMetadata(d, spotify);
  expect((await metadata.resolve('track', id, 'spotify-api')).job.status).toBe(
    'blocked',
  );
  expect(spotify.status().quota_paused).toBe(true);
  await createMetadata(d, spotify).resolve('track', other, 'spotify-api');
  expect(calls).toBe(1);
  expect(() => metadata.configure(true)).toThrow('cooldown');
  const d2 = db();
  let forbidden = 0;
  const s2 = connected(d2, (async () => {
    forbidden++;
    return json({}, 403);
  }) as typeof fetch);
  const m2 = createMetadata(d2, s2);
  await m2.resolve('track', id, 'spotify-api');
  await m2.resolve('track', other, 'spotify-api');
  expect(forbidden).toBe(1);
  m2.configure(true);
  await m2.resolve('track', other, 'spotify-api');
  expect(forbidden).toBe(2);
});

test('404 is negatively cached and expired leases recover without duplicate calls', async () => {
  const d = db();
  let calls = 0,
    clock = Date.now();
  const spotify = connected(d, (async () => {
    calls++;
    return json({}, 404);
  }) as typeof fetch);
  const metadata = createMetadata(d, spotify, { now: () => clock });
  expect((await metadata.resolve('track', id, 'spotify-api')).job.status).toBe(
    'unavailable',
  );
  await metadata.resolve('track', id, 'spotify-api');
  expect(calls).toBe(1);
  clock += 31 * 86400000;
  // Keep the fake account token valid for this simulated time advance.
  expect((await metadata.resolve('track', id, 'spotify-api')).job.status).toBe(
    'unavailable',
  );
  expect(calls).toBe(2);
  d.query(
    "UPDATE metadata_jobs SET status='running',lease_until=0,next_attempt=0 WHERE entity_id=?",
  ).run(id);
  writeState(d, 'metadata_enabled', 'true');
  await metadata.tick();
  expect(calls).toBe(3);
});

test('shared transport serializes catalog requests and coalesces token refreshes', async () => {
  const d = db();
  let tokens = 0,
    inFlight = 0,
    maxFlight = 0;
  const spotify = connected(d, (async (input) => {
    inFlight++;
    maxFlight = Math.max(maxFlight, inFlight);
    await Bun.sleep(5);
    inFlight--;
    if (String(input).includes('/api/token')) {
      tokens++;
      return json({ access_token: 'new', expires_in: 3600 });
    }
    return json(track);
  }) as typeof fetch);
  writeState(
    d,
    'spotify_tokens',
    JSON.stringify({
      access_token: 'old',
      refresh_token: 'refresh',
      expires_at: 0,
    }),
  );
  await Promise.all([
    spotify.catalogGet('track', id, () => {}),
    spotify.catalogGet('track', id, () => {}),
  ]);
  expect(tokens).toBe(1);
  expect(maxFlight).toBe(1);
});

test('metadata budgets count retry attempts and 5xx stops after a bounded number', async () => {
  const d = db();
  let calls = 0;
  const spotify = connected(d, (async () => {
    calls++;
    return json({}, 503);
  }) as typeof fetch);
  const metadata = createMetadata(d, spotify);
  expect((await metadata.resolve('track', id, 'spotify-api')).job.status).toBe(
    'failed',
  );
  expect(calls).toBe(3);
  expect(metadata.status().budget.used).toBe(3);
  await metadata.resolve('track', id, 'spotify-api');
  expect(calls).toBe(3);
});

test('HTTP metadata writes require a local session and same-origin access; unsafe IDs never reach a provider', async () => {
  const d = db();
  let calls = 0;
  const app = createApp(d, {
    publicUrl: 'http://127.0.0.1:3005',
    password: 'secret',
    metadataFetch: (async () => {
      calls++;
      return json({});
    }) as typeof fetch,
  });
  const req = (path: string, headers: Record<string, string> = {}) =>
    new Request('http://127.0.0.1:3005' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ kind: 'track', id, provider: 'spotify-oembed' }),
    });
  expect((await app.handle(req('/api/metadata/resolve'))).status).toBe(401);
  expect(
    (
      await app.handle(
        req('/api/metadata/resolve', { Origin: 'https://evil.test' }),
      )
    ).status,
  ).toBe(403);
  const open = createApp(d, {
    publicUrl: 'http://127.0.0.1:3005',
    metadataFetch: (async () => {
      calls++;
      return json({});
    }) as typeof fetch,
  });
  const bad = new Request('http://127.0.0.1:3005/api/metadata/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: 'track',
      id: '../../secret',
      provider: 'spotify-oembed',
    }),
  });
  expect((await open.handle(bad)).status).toBe(400);
  expect(calls).toBe(0);
  expect(readState(d, 'revision')).toBe('0');
});
