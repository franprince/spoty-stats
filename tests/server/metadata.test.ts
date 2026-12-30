import { afterEach, expect, test } from 'bun:test';
import { readState, writeState } from '../../src/server/database';
import { createSpotify } from '../../src/server/spotify';
import { createMetadata } from '../../src/server/metadata';
import {
  createCatalog,
  getCatalog,
  displayCatalog,
  mergeCatalog,
  restoreCatalog,
  setImageOverride,
  ingestSpotifyCatalog,
  safeImage,
} from '../../src/server/catalog';
import { routeMetadata } from '../../src/server/routes/metadata';
import { importHistory, exportBackup } from '../../src/server/importer';
import { getCoverage } from '../../src/server/analytics';
import { createApp } from '../../src/server/http';
import { closeDatabases, memory as db } from './fixtures/database';

afterEach(closeDatabases);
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
  expect('embed_url' in a).toBe(false);
  expect('oembed_budget' in metadata.status()).toBe(false);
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
  expect(backup.version).toBe(9);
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

test('coverage splits archive and catalog caches, matches original SQL across archive/catalog mutations, and uses sargable URI bounds', () => {
  const d = db();
  const rawQuery = d.query.bind(d);
  const originalCoverage = () =>
    rawQuery(
      `WITH h AS (SELECT substr(uri,15) id,COUNT(*) n FROM effective_events WHERE content_type='music' AND uri LIKE 'spotify:track:%' GROUP BY uri)
        SELECT COUNT(*) AS tracks,SUM(h.n) AS events,SUM(json_extract(c.data_json,'$.image') IS NOT NULL) AS tracks_with_artwork,
        SUM(CASE WHEN json_extract(c.data_json,'$.image') IS NOT NULL THEN h.n ELSE 0 END) AS events_with_artwork
        FROM h LEFT JOIN catalog c ON c.kind='track' AND c.id=h.id`,
    ).get() as {
      tracks: number;
      events: number | null;
      tracks_with_artwork: number | null;
      events_with_artwork: number | null;
    };

  const queryLog: string[] = [];
  d.query = ((sql: string) => {
    queryLog.push(sql);
    return rawQuery(sql);
  }) as typeof d.query;

  const effectiveEventQueries = () =>
    queryLog.filter((sql) => sql.includes('effective_events')).length;

  const metadata = createMetadata(
    d,
    createSpotify(d, { redirectUri: 'http://localhost/callback' }),
  );

  // 1. Empty archive semantics
  const emptyCoverage = metadata.status().coverage;
  expect(emptyCoverage).toEqual({
    tracks: 0,
    events: null,
    tracks_with_artwork: null,
    events_with_artwork: null,
  });
  expect(emptyCoverage).toEqual(originalCoverage());
  expect(effectiveEventQueries()).toBe(1);

  // Mutating returned coverage object must not corrupt cached state
  emptyCoverage.tracks = 999;
  expect(metadata.status().coverage).toEqual({
    tracks: 0,
    events: null,
    tracks_with_artwork: null,
    events_with_artwork: null,
  });
  expect(effectiveEventQueries()).toBe(1);

  // 2. Archive import with multiple tracks, duplicate plays, podcast & non-track URIs, and reconciled observation
  importHistory(d, 'history.json', [
    history,
    { ...history, ts: '2026-01-01T13:00:00Z' },
    {
      ...history,
      ts: '2026-01-02T12:00:00Z',
      spotify_track_uri: 'spotify:track:' + other,
    },
    {
      ...history,
      ts: '2026-01-03T12:00:00Z',
      spotify_track_uri: 'spotify:local:Artist:Album:Song:123',
    },
    {
      ts: '2026-01-04T12:00:00Z',
      ms_played: 5000,
      episode_name: 'Ep 1',
      episode_show_name: 'Show',
      spotify_episode_uri: 'spotify:episode:' + aid,
    },
  ]);
  // Reconcile an overlapping recent play against the extended observation so it is excluded from effective_events
  importHistory(
    d,
    'recent-overlap.json',
    [{ played_at: '2026-01-01T12:00:00Z', track }],
    'recent',
  );
  // Remove passive catalog entry created by recent import so we start from zero artwork
  rawQuery("DELETE FROM catalog WHERE kind='track' AND id=?").run(id);
  rawQuery(
    "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='catalog_revision'",
  ).run();
  expect(
    (
      rawQuery('SELECT COUNT(*) AS n FROM reconciliation').get() as {
        n: number;
      }
    ).n,
  ).toBeGreaterThan(0);

  // Zero artwork initially (revision bumped by importHistory -> refreshes archive counts)
  const zeroArt = metadata.status().coverage;
  expect(zeroArt).toEqual({
    tracks: 2,
    events: 3,
    tracks_with_artwork: 0,
    events_with_artwork: 0,
  });
  expect(zeroArt).toEqual(originalCoverage());
  expect(effectiveEventQueries()).toBe(2);

  // 3. Catalog enrichment (mergeCatalog) updates catalog_revision WITHOUT re-querying effective_events
  // Also add an unrelated track and an artist in catalog to verify filtering
  mergeCatalog(
    d,
    'track',
    id,
    { name: 'Song', artist: 'Artist', image },
    'spotify-api',
  );
  mergeCatalog(
    d,
    'track',
    'd'.repeat(22),
    { name: 'Unheard', artist: 'Other', image },
    'spotify-api',
  );
  mergeCatalog(d, 'artist', artistId, { name: 'Artist', image }, 'spotify-api');

  const partialArt = metadata.status().coverage;
  expect(partialArt).toEqual({
    tracks: 2,
    events: 3,
    tracks_with_artwork: 1,
    events_with_artwork: 2,
  });
  expect(partialArt).toEqual(originalCoverage());
  expect(effectiveEventQueries()).toBe(2);

  // 4. Manual artwork override updates catalog_revision WITHOUT re-querying effective_events
  setImageOverride(d, 'track', id, image2);
  const afterOverride = metadata.status().coverage;
  expect(afterOverride).toEqual(originalCoverage());
  expect(effectiveEventQueries()).toBe(2);

  // 5. Catalog restore updates catalog_revision WITHOUT re-querying effective_events
  restoreCatalog(d, [
    {
      kind: 'track',
      id: other,
      name: 'Other Song',
      artist: 'Artist',
      album: 'Album',
      album_id: null,
      image,
      genres: [],
      release_date: null,
      source: 'spotify-api',
      recovered_at: '2026-01-01T00:00:00Z',
    },
  ]);
  const afterRestore = metadata.status().coverage;
  expect(afterRestore).toEqual({
    tracks: 2,
    events: 3,
    tracks_with_artwork: 2,
    events_with_artwork: 3,
  });
  expect(afterRestore).toEqual(originalCoverage());
  expect(effectiveEventQueries()).toBe(2);

  // 6. Importing more history bumps revision and refreshes archive track counts
  importHistory(d, 'history-2.json', [
    { ...history, ts: '2026-01-05T12:00:00Z' },
  ]);
  const afterSecondImport = metadata.status().coverage;
  expect(afterSecondImport).toEqual({
    tracks: 2,
    events: 4,
    tracks_with_artwork: 2,
    events_with_artwork: 4,
  });
  expect(afterSecondImport).toEqual(originalCoverage());
  expect(effectiveEventQueries()).toBe(3);

  // 7. Confirm EXPLAIN QUERY PLAN uses a covering index scan with sargable bounds on observations_content_uri_id
  const plan = rawQuery(
    `EXPLAIN QUERY PLAN
     SELECT substr(uri,15) AS id,COUNT(*) AS n FROM effective_events
     WHERE content_type='music' AND uri>='spotify:track:' AND uri<'spotify:track;'
     GROUP BY uri`,
  ).all() as Array<{ detail: string }>;
  expect(
    plan.some((row) =>
      row.detail.includes(
        'USING COVERING INDEX observations_content_uri_id (content_type=? AND uri>? AND uri<?)',
      ),
    ),
  ).toBe(true);

  // 8. Confirm restoreTrackGroups DISTINCT uri query remains a covering index scan
  const distinctUriPlan = rawQuery(
    `EXPLAIN QUERY PLAN
     SELECT DISTINCT uri FROM observations WHERE content_type='music' AND uri IS NOT NULL`,
  ).all() as Array<{ detail: string }>;
  expect(
    distinctUriPlan.some((row) =>
      row.detail.includes('USING COVERING INDEX observations_content_uri_id'),
    ),
  ).toBe(true);
});

test('status().recent resolves display_name from catalog, falls back to observations for uncached tracks, and returns null when uncached', () => {
  const d = db();
  const trackWithCatalog = '1'.repeat(22);
  const albumWithArtist = '2'.repeat(22);
  const albumNoArtist = '3'.repeat(22);
  const artistCached = '4'.repeat(22);
  const trackFromObs = '5'.repeat(22);
  const trackFromObsNoArtist = '6'.repeat(22);
  const trackUncached = '7'.repeat(22);
  const albumUncached = '8'.repeat(22);

  mergeCatalog(
    d,
    'track',
    trackWithCatalog,
    { name: 'Exit Music (For a Film)', artist: 'Radiohead' },
    'spotify-api',
  );
  mergeCatalog(
    d,
    'album',
    albumWithArtist,
    { name: 'In Rainbows', artist: 'Radiohead' },
    'spotify-api',
  );
  mergeCatalog(
    d,
    'album',
    albumNoArtist,
    { name: 'Solo Album', artist: '' },
    'spotify-api',
  );
  mergeCatalog(
    d,
    'artist',
    artistCached,
    { name: 'Radiohead', artist: 'Ignored' },
    'spotify-api',
  );

  importHistory(d, 'history.json', [
    {
      ...history,
      ts: '2026-01-01T12:00:00Z',
      master_metadata_track_name: 'Paranoid Android',
      master_metadata_album_artist_name: 'Radiohead',
      spotify_track_uri: 'spotify:track:' + trackFromObs,
    },
    {
      ...history,
      ts: '2026-01-01T12:05:00Z',
      master_metadata_track_name: 'Untitled Track',
      master_metadata_album_artist_name: 'Placeholder',
      spotify_track_uri: 'spotify:track:' + trackFromObsNoArtist,
    },
  ]);
  d.query('UPDATE observations SET artist=? WHERE uri=?').run(
    '',
    'spotify:track:' + trackFromObsNoArtist,
  );

  const insertJob = d.query(
    `INSERT INTO metadata_jobs(job_key, kind, entity_id, provider, status, priority, attempts, next_attempt, lease_until, error, updated_at)
     VALUES (?, ?, ?, 'spotify-api', 'done', 10, 1, 0, 0, NULL, ?)`,
  );
  const jobs: Array<[string, string, string]> = [
    ['track', trackWithCatalog, '2026-01-02T00:08:00Z'],
    ['album', albumWithArtist, '2026-01-02T00:07:00Z'],
    ['album', albumNoArtist, '2026-01-02T00:06:00Z'],
    ['artist', artistCached, '2026-01-02T00:05:00Z'],
    ['track', trackFromObs, '2026-01-02T00:04:00Z'],
    ['track', trackFromObsNoArtist, '2026-01-02T00:03:00Z'],
    ['track', trackUncached, '2026-01-02T00:02:00Z'],
    ['album', albumUncached, '2026-01-02T00:01:00Z'],
  ];
  for (const [kind, entityId, updatedAt] of jobs) {
    insertJob.run(`spotify-api:${kind}:${entityId}`, kind, entityId, updatedAt);
  }

  const metadata = createMetadata(
    d,
    createSpotify(d, { redirectUri: 'http://localhost/callback' }),
  );
  const recent = metadata.status().recent;
  expect(recent.map((j) => [j.kind, j.entity_id, j.display_name])).toEqual([
    ['track', trackWithCatalog, 'Exit Music (For a Film) by Radiohead'],
    ['album', albumWithArtist, 'In Rainbows by Radiohead'],
    ['album', albumNoArtist, 'Solo Album'],
    ['artist', artistCached, 'Radiohead'],
    ['track', trackFromObs, 'Paranoid Android by Radiohead'],
    ['track', trackFromObsNoArtist, 'Untitled Track'],
    ['track', trackUncached, null],
    ['album', albumUncached, null],
  ]);

  const obsPlan = d
    .query<{ detail: string }, [string]>(
      'EXPLAIN QUERY PLAN SELECT title, artist FROM observations WHERE uri=? AND uri IS NOT NULL LIMIT 1',
    )
    .all('spotify:track:' + trackFromObs);
  expect(obsPlan.some((row) => row.detail.includes('observations_uri'))).toBe(
    true,
  );
});

test('status().recent treats invalid catalog rows as unavailable and falls back to observations or null', () => {
  const d = db();
  const invalidTrackWithObs = '9'.repeat(22);
  const invalidTrackNoObs = 'e'.repeat(22);
  const invalidAlbumMalformed = 'f'.repeat(22);

  importHistory(d, 'history.json', [
    {
      ...history,
      ts: '2026-01-01T12:00:00Z',
      master_metadata_track_name: 'Karma Police',
      master_metadata_album_artist_name: 'Radiohead',
      spotify_track_uri: 'spotify:track:' + invalidTrackWithObs,
    },
  ]);

  // Insert catalog rows that fail catalog validation (missing required fields) or JSON parsing.
  const insertCatalog = d.query(
    'INSERT INTO catalog (kind, id, data_json, has_image) VALUES (?, ?, ?, ?)',
  );
  insertCatalog.run(
    'track',
    invalidTrackWithObs,
    JSON.stringify({ id: invalidTrackWithObs, name: 'Partial Row', image }),
    1,
  );
  insertCatalog.run(
    'track',
    invalidTrackNoObs,
    JSON.stringify({ id: invalidTrackNoObs, name: 'Partial Row No History' }),
    0,
  );
  insertCatalog.run('album', invalidAlbumMalformed, '{not-valid-json', 0);

  const insertJob = d.query(
    `INSERT INTO metadata_jobs(job_key, kind, entity_id, provider, status, priority, attempts, next_attempt, lease_until, error, updated_at)
     VALUES (?, ?, ?, 'spotify-api', 'queued', 10, 0, 0, 0, NULL, ?)`,
  );
  insertJob.run(
    `spotify-api:track:${invalidTrackWithObs}`,
    'track',
    invalidTrackWithObs,
    '2026-01-02T00:03:00Z',
  );
  insertJob.run(
    `spotify-api:track:${invalidTrackNoObs}`,
    'track',
    invalidTrackNoObs,
    '2026-01-02T00:02:00Z',
  );
  insertJob.run(
    `spotify-api:album:${invalidAlbumMalformed}`,
    'album',
    invalidAlbumMalformed,
    '2026-01-02T00:01:00Z',
  );

  const metadata = createMetadata(
    d,
    createSpotify(d, { redirectUri: 'http://localhost/callback' }),
  );
  const recent = metadata.status().recent;
  expect(recent.map((j) => [j.kind, j.entity_id, j.display_name])).toEqual([
    ['track', invalidTrackWithObs, 'Karma Police by Radiohead'],
    ['track', invalidTrackNoObs, null],
    ['album', invalidAlbumMalformed, null],
  ]);
});

test('POST and DELETE /api/metadata/artwork reuse the active catalog without full reloads and refresh incrementally', async () => {
  const d = db();
  const creditedTrackArtistId = '1'.repeat(22);
  const creditedAlbumArtistId = '2'.repeat(22);
  const unknownArtistId = '3'.repeat(22);

  // Seed enough catalog rows so single-row updates stay well below the 25% bulk-delta threshold.
  for (let i = 0; i < 12; i++) {
    const tid = ('trk' + String(i).padStart(19, '0')).slice(0, 22);
    mergeCatalog(
      d,
      'track',
      tid,
      {
        name: `Track ${i}`,
        artist: i === 0 ? 'Credited Track Artist' : `Filler Artist ${i}`,
        artists:
          i === 0
            ? [{ id: creditedTrackArtistId, name: 'Credited Track Artist' }]
            : [],
      },
      'spotify-api',
    );
  }
  mergeCatalog(
    d,
    'album',
    aid,
    {
      name: 'Credited Album',
      artist: 'Credited Album Artist',
      artists: [{ id: creditedAlbumArtistId, name: 'Credited Album Artist' }],
    },
    'spotify-api',
  );

  // Confirm neither credited artist has a stored artist profile row yet.
  expect(getCatalog(d, 'artist', creditedTrackArtistId)).toBeNull();
  expect(getCatalog(d, 'artist', creditedAlbumArtistId)).toBeNull();

  const metadata = createMetadata(
    d,
    createSpotify(d, { redirectUri: 'http://localhost/callback' }),
  );
  const catalog = createCatalog(d);
  // Warm the active catalog once before measuring live requests.
  expect(catalog.artistById(creditedTrackArtistId)?.name).toBe(
    'Credited Track Artist',
  );
  expect(catalog.artistById(creditedAlbumArtistId)?.name).toBe(
    'Credited Album Artist',
  );

  let fullCatalogScans = 0;
  let deltaCatalogScans = 0;
  const origQuery = d.query.bind(d);
  (d as unknown as { query: typeof d.query }).query = ((
    sql: string,
    ...rest: unknown[]
  ) => {
    if (sql.includes('SELECT data_json FROM catalog WHERE updated_rev >')) {
      deltaCatalogScans++;
    } else if (sql.includes('SELECT data_json FROM catalog ORDER BY kind,id')) {
      fullCatalogScans++;
    }
    return origQuery(sql, ...(rest as []));
  }) as typeof d.query;

  const artworkUrl = new URL('http://127.0.0.1:3005/api/metadata/artwork');
  const sendArtwork = (method: 'POST' | 'DELETE', body: unknown) =>
    routeMetadata(
      new Request(artworkUrl, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
      artworkUrl,
      d,
      metadata,
      catalog,
    );

  // 1. Setting artwork for an unstored credited artist reuses the active catalog (0 full scans).
  const setRes = await sendArtwork('POST', {
    kind: 'artist',
    id: creditedTrackArtistId,
    image: image2,
  });
  expect(setRes?.status).toBe(200);
  expect(await setRes?.json()).toEqual({ updated: true });
  expect(fullCatalogScans).toBe(0);
  expect(getCatalog(d, 'artist', creditedTrackArtistId)).toMatchObject({
    kind: 'artist',
    id: creditedTrackArtistId,
    name: 'Credited Track Artist',
    source: 'owner-selection',
    overrides: { image: image2 },
  });

  // Subsequent active-catalog read reflects the new artwork incrementally (0 full scans, 1 delta scan).
  expect(catalog.artistById(creditedTrackArtistId)).toMatchObject({
    id: creditedTrackArtistId,
    name: 'Credited Track Artist',
    image: image2,
    overrides: { image: image2 },
  });
  expect(fullCatalogScans).toBe(0);
  expect(deltaCatalogScans).toBe(1);

  // 2. Removing artwork clears the override without a full reload and refreshes incrementally.
  const delRes = await sendArtwork('DELETE', {
    kind: 'artist',
    id: creditedTrackArtistId,
  });
  expect(delRes?.status).toBe(200);
  expect(await delRes?.json()).toEqual({ updated: true });
  expect(fullCatalogScans).toBe(0);
  expect(catalog.artistById(creditedTrackArtistId)).toMatchObject({
    id: creditedTrackArtistId,
    name: 'Credited Track Artist',
    image: null,
  });
  expect(catalog.artistById(creditedTrackArtistId)?.overrides).toBeUndefined();
  expect(fullCatalogScans).toBe(0);
  expect(deltaCatalogScans).toBe(2);

  // 3. Setting artwork for an unstored album-credited artist also reuses the active catalog.
  const albumArtistRes = await sendArtwork('POST', {
    kind: 'artist',
    id: creditedAlbumArtistId,
    image,
  });
  expect(albumArtistRes?.status).toBe(200);
  expect(fullCatalogScans).toBe(0);
  expect(catalog.artistById(creditedAlbumArtistId)).toMatchObject({
    id: creditedAlbumArtistId,
    name: 'Credited Album Artist',
    image,
    overrides: { image },
  });
  expect(fullCatalogScans).toBe(0);
  expect(deltaCatalogScans).toBe(3);

  // 4. Unknown artist IDs fail without triggering a full catalog reload.
  await expect(
    sendArtwork('POST', {
      kind: 'artist',
      id: unknownArtistId,
      image: image2,
    }),
  ).rejects.toThrow('Choose a metadata profile or load metadata');
  expect(fullCatalogScans).toBe(0);
});

test('live HTTP /api/metadata/artwork requests through createApp reuse the server catalog for unstored credited artists', async () => {
  const d = db();
  const warmupArtistId = '4'.repeat(22);
  const targetArtistId = '5'.repeat(22);

  for (let i = 0; i < 12; i++) {
    const tid = ('htt' + String(i).padStart(19, '0')).slice(0, 22);
    mergeCatalog(
      d,
      'track',
      tid,
      {
        name: `HTTP Track ${i}`,
        artist:
          i === 0
            ? 'Warmup Artist'
            : i === 1
              ? 'Target Credited Artist'
              : `Other Artist ${i}`,
        artists:
          i === 0
            ? [{ id: warmupArtistId, name: 'Warmup Artist' }]
            : i === 1
              ? [{ id: targetArtistId, name: 'Target Credited Artist' }]
              : [],
      },
      'spotify-api',
    );
  }

  let fullCatalogScans = 0;
  const origQuery = d.query.bind(d);
  (d as unknown as { query: typeof d.query }).query = ((
    sql: string,
    ...rest: unknown[]
  ) => {
    if (sql.includes('SELECT data_json FROM catalog ORDER BY kind,id')) {
      fullCatalogScans++;
    }
    return origQuery(sql, ...(rest as []));
  }) as typeof d.query;

  const app = createApp(d, { publicUrl: 'http://127.0.0.1:3005' });
  try {
    const postArtwork = (body: unknown) =>
      app.handle(
        new Request('http://127.0.0.1:3005/api/metadata/artwork', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    const deleteArtwork = (body: unknown) =>
      app.handle(
        new Request('http://127.0.0.1:3005/api/metadata/artwork', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );

    // First live unstored artist override warms the server's active catalog once.
    const first = await postArtwork({
      kind: 'artist',
      id: warmupArtistId,
      image,
    });
    expect(first.status).toBe(200);
    expect(fullCatalogScans).toBe(1);

    // Second live unstored artist override reuses the warmed catalog with zero full reloads.
    const second = await postArtwork({
      kind: 'artist',
      id: targetArtistId,
      image: image2,
    });
    expect(second.status).toBe(200);
    expect(fullCatalogScans).toBe(1);
    expect(getCatalog(d, 'artist', targetArtistId)).toMatchObject({
      name: 'Target Credited Artist',
      overrides: { image: image2 },
    });

    // Clearing the override through DELETE /api/metadata/artwork also triggers zero full reloads.
    const cleared = await deleteArtwork({
      kind: 'artist',
      id: targetArtistId,
    });
    expect(cleared.status).toBe(200);
    expect(fullCatalogScans).toBe(1);
    expect(getCatalog(d, 'artist', targetArtistId)?.overrides).toBeUndefined();
  } finally {
    await app.close();
  }
});

test('setImageOverride accepts null to hide artwork and rejects empty or whitespace strings across track, artist, and album', () => {
  const d = db();
  const entities = [
    { kind: 'track' as const, entityId: id, name: 'Song' },
    { kind: 'artist' as const, entityId: artistId, name: 'Artist' },
    { kind: 'album' as const, entityId: aid, name: 'Album' },
  ];
  for (const { kind, entityId, name } of entities) {
    mergeCatalog(d, kind, entityId, { name, image }, 'spotify-api');
    expect(() => setImageOverride(d, kind, entityId, '')).toThrow(
      'Enter a supported HTTPS Spotify image URL, or send null to hide artwork.',
    );
    expect(() => setImageOverride(d, kind, entityId, '   \t\n  ')).toThrow(
      'Enter a supported HTTPS Spotify image URL, or send null to hide artwork.',
    );
    expect(getCatalog(d, kind, entityId)?.overrides).toBeUndefined();

    setImageOverride(d, kind, entityId, null);
    expect(getCatalog(d, kind, entityId)?.overrides).toEqual({ image: null });
    expect(displayCatalog(getCatalog(d, kind, entityId)!).image).toBeNull();

    setImageOverride(d, kind, entityId, null, true);
    expect(getCatalog(d, kind, entityId)?.overrides).toBeUndefined();
    expect(displayCatalog(getCatalog(d, kind, entityId)!).image).toBe(image);
  }
});
