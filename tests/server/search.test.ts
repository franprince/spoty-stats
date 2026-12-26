import { afterEach, expect, test } from 'bun:test';
import { importHistory } from '../../src/server/importer';
import { createArtists } from '../../src/server/artists';
import { mergeCatalog } from '../../src/server/catalog';
import { createApp } from '../../src/server/http';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createCalculator } from '../../src/server/analytics-cache/calculator';
import { calculationFor } from '../../src/server/analytics-cache/request';
import { rankingSearchLimit } from '../../src/shared/rankings';
import {
  globalSearchLimit,
  globalSearchMaxLimit,
  type GlobalSearchResponse,
} from '../../src/shared/search';
import {
  closeDatabases,
  memory,
  onBeforeDatabaseClose,
  uri,
} from './fixtures/database';

afterEach(closeDatabases);
const base = 'http://127.0.0.1:3005';

test('GET /api/search returns grouped artists, tracks, and albums up to 6 per category with artwork', async () => {
  const db = memory();
  const plays = [
    ...Array.from({ length: 8 }, (_, index) => ({
      ts: new Date(Date.UTC(2025, 0, 10) + index * 600000).toISOString(),
      ms_played: 180000,
      master_metadata_track_name: `Khruangbin Song ${index + 1}`,
      master_metadata_album_artist_name: `Khruangbin ${index + 1}`,
      master_metadata_album_album_name: `Khruangbin Album ${index + 1}`,
      spotify_track_uri: uri(index + 1),
      skipped: false,
    })),
    // Extra listens for item 1 so it ranks first.
    {
      ts: new Date(Date.UTC(2025, 0, 11)).toISOString(),
      ms_played: 180000,
      master_metadata_track_name: 'Khruangbin Song 1',
      master_metadata_album_artist_name: 'Khruangbin 1',
      master_metadata_album_album_name: 'Khruangbin Album 1',
      spotify_track_uri: uri(1),
      skipped: false,
    },
    {
      ts: new Date(Date.UTC(2025, 0, 12)).toISOString(),
      ms_played: 180000,
      master_metadata_track_name: 'Unrelated Track',
      master_metadata_album_artist_name: 'Radiohead',
      master_metadata_album_album_name: 'OK Computer',
      spotify_track_uri: uri(99),
      skipped: false,
    },
  ];
  importHistory(db, 'history.json', plays);
  mergeCatalog(
    db,
    'artist',
    'a'.repeat(22),
    {
      name: 'Khruangbin 1',
      artist: 'Khruangbin 1',
      image: 'https://i.scdn.co/image/artist1',
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    uri(1).slice(14),
    {
      name: 'Khruangbin Song 1',
      artist: 'Khruangbin 1',
      album: 'Khruangbin Album 1',
      image: 'https://i.scdn.co/image/track1',
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'album',
    'c'.repeat(22),
    {
      name: 'Khruangbin Album 1',
      artist: 'Khruangbin 1',
      album: 'Khruangbin Album 1',
      image: 'https://i.scdn.co/image/album1',
    },
    'spotify-api',
  );

  const app = createApp(db, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());
  const res = await app.handle(
    new Request(`${base}/api/search?q=Khruangbin&timezone=UTC`),
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as GlobalSearchResponse;
  expect(body.query).toBe('khruangbin');
  expect(body.scope).toBe('all');
  expect(body.artists).toHaveLength(6);
  expect(body.tracks).toHaveLength(6);
  expect(body.albums).toHaveLength(6);
  expect(body.totals).toEqual({ artists: 8, tracks: 8, albums: 8 });
  expect(body.artists[0]).toMatchObject({
    name: 'Khruangbin 1',
    count: 2,
    catalog: {
      image: 'https://i.scdn.co/image/artist1',
    },
  });
  expect(body.tracks[0]).toMatchObject({
    name: 'Khruangbin Song 1',
    count: 2,
    catalog: {
      image: 'https://i.scdn.co/image/track1',
    },
  });
  expect(body.albums[0]).toMatchObject({
    name: 'Khruangbin Album 1',
    count: 2,
    album_artwork: {
      image: 'https://i.scdn.co/image/track1',
    },
  });
});

test('GET /api/search respects scope=all vs scope=period and matches merged artist group members', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    // Older listen (outside last 28 days relative to 2025-12-20).
    {
      ts: '2024-03-01T12:00:00.000Z',
      ms_played: 240000,
      master_metadata_track_name: 'Hunter',
      master_metadata_album_artist_name: 'Björk',
      master_metadata_album_album_name: 'Homogenic',
      spotify_track_uri: uri(10),
      skipped: false,
    },
    {
      ts: '2024-03-02T12:00:00.000Z',
      ms_played: 210000,
      master_metadata_track_name: 'Army of Me',
      master_metadata_album_artist_name: 'Bjork Alias',
      master_metadata_album_album_name: 'Post',
      spotify_track_uri: uri(11),
      skipped: false,
    },
    // Recent listen (inside last 28 days).
    {
      ts: '2025-12-20T12:00:00.000Z',
      ms_played: 200000,
      master_metadata_track_name: 'Como Me Quieres',
      master_metadata_album_artist_name: 'Khruangbin',
      master_metadata_album_album_name: 'Con Todo El Mundo',
      spotify_track_uri: uri(12),
      skipped: false,
    },
  ]);

  const artists = createArtists(db);
  artists.group({
    key: 'björk',
    revision: artists.configuration('björk').revision,
    name: 'Björk',
    members: ['björk', 'bjork alias'],
  });

  const app = createApp(db, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());

  // Scope=all finds Homogenic even when range=28d is passed in the query string.
  const allRes = await app.handle(
    new Request(
      `${base}/api/search?q=Homogenic&scope=all&range=28d&timezone=UTC`,
    ),
  );
  expect(allRes.status).toBe(200);
  const allBody = (await allRes.json()) as GlobalSearchResponse;
  expect(allBody.scope).toBe('all');
  expect(allBody.albums.map((a) => a.name)).toEqual(['Homogenic']);

  // Scope=period restricts matches to the active 28d filter, excluding Homogenic.
  const periodRes = await app.handle(
    new Request(
      `${base}/api/search?q=Homogenic&scope=period&range=28d&timezone=UTC`,
    ),
  );
  expect(periodRes.status).toBe(200);
  const periodBody = (await periodRes.json()) as GlobalSearchResponse;
  expect(periodBody.scope).toBe('period');
  expect(periodBody.albums).toEqual([]);

  // Merged artist group member name matches the canonical grouped artist.
  const aliasRes = await app.handle(
    new Request(`${base}/api/search?q=Alias&scope=all&timezone=UTC`),
  );
  expect(aliasRes.status).toBe(200);
  const aliasBody = (await aliasRes.json()) as GlobalSearchResponse;
  expect(aliasBody.artists.map((a) => a.name)).toEqual(['Björk']);
  expect(aliasBody.artists[0].count).toBe(2);
});

test('GET /api/search handles empty queries and validates parameters', async () => {
  const db = memory();
  const app = createApp(db, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());

  const emptyRes = await app.handle(
    new Request(`${base}/api/search?q=&timezone=UTC`),
  );
  expect(emptyRes.status).toBe(200);
  expect(await emptyRes.json()).toEqual({
    query: '',
    scope: 'all',
    artists: [],
    tracks: [],
    albums: [],
    totals: { artists: 0, tracks: 0, albums: 0 },
  });

  const badScope = await app.handle(
    new Request(`${base}/api/search?q=test&scope=invalid&timezone=UTC`),
  );
  expect(badScope.status).toBe(400);

  const badLimit = await app.handle(
    new Request(`${base}/api/search?q=test&limit=99&timezone=UTC`),
  );
  expect(badLimit.status).toBe(400);
});

test('GET /api/search enforces default, custom, maximum, and invalid limits and query length bounds', async () => {
  const db = memory();
  const totalEntities = globalSearchMaxLimit + 3;
  importHistory(
    db,
    'history.json',
    Array.from({ length: totalEntities }, (_, index) => ({
      ts: new Date(Date.UTC(2025, 0, 1) + index * 600000).toISOString(),
      ms_played: 180000,
      master_metadata_track_name: `Limit Song ${index + 1}`,
      master_metadata_album_artist_name: `Limit Artist ${index + 1}`,
      master_metadata_album_album_name: `Limit Album ${index + 1}`,
      spotify_track_uri: uri(index + 1),
      skipped: false,
    })),
  );

  const app = createApp(db, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());

  // Default limit returns globalSearchLimit (6) while totals reflect all matches.
  const defaultRes = await app.handle(
    new Request(`${base}/api/search?q=Limit&timezone=UTC`),
  );
  expect(defaultRes.status).toBe(200);
  const defaultBody = (await defaultRes.json()) as GlobalSearchResponse;
  expect(defaultBody.artists).toHaveLength(globalSearchLimit);
  expect(defaultBody.tracks).toHaveLength(globalSearchLimit);
  expect(defaultBody.albums).toHaveLength(globalSearchLimit);
  expect(defaultBody.totals).toEqual({
    artists: totalEntities,
    tracks: totalEntities,
    albums: totalEntities,
  });

  // Custom lower limit (1) and maximum allowed limit (20).
  for (const limit of [1, 3, globalSearchMaxLimit]) {
    const res = await app.handle(
      new Request(`${base}/api/search?q=Limit&limit=${limit}&timezone=UTC`),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as GlobalSearchResponse;
    expect(body.artists).toHaveLength(limit);
    expect(body.tracks).toHaveLength(limit);
    expect(body.albums).toHaveLength(limit);
    expect(body.totals).toEqual({
      artists: totalEntities,
      tracks: totalEntities,
      albums: totalEntities,
    });
  }

  // Invalid limits are rejected with HTTP 400.
  for (const invalid of [
    '0',
    '-1',
    String(globalSearchMaxLimit + 1),
    '2.5',
    'abc',
    '%20',
  ]) {
    const res = await app.handle(
      new Request(`${base}/api/search?q=Limit&limit=${invalid}&timezone=UTC`),
    );
    expect(res.status).toBe(400);
  }

  // Query length boundary: exact rankingSearchLimit is accepted, +1 is rejected.
  const atMax = await app.handle(
    new Request(
      `${base}/api/search?q=${'a'.repeat(rankingSearchLimit)}&timezone=UTC`,
    ),
  );
  expect(atMax.status).toBe(200);

  const overMax = await app.handle(
    new Request(
      `${base}/api/search?q=${'a'.repeat(rankingSearchLimit + 1)}&timezone=UTC`,
    ),
  );
  expect(overMax.status).toBe(400);
});

test('GET /api/search enforces period filters (custom range, minimum_ms, content) only when scope=period', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    // Short listen (< 30s) inside custom window.
    {
      ts: '2025-06-10T12:00:00.000Z',
      ms_played: 10000,
      master_metadata_track_name: 'Pulse Short',
      master_metadata_album_artist_name: 'Pulse Artist',
      master_metadata_album_album_name: 'Pulse Short Album',
      spotify_track_uri: uri(201),
      skipped: false,
    },
    // Full listen (>= 30s) inside custom window.
    {
      ts: '2025-06-12T12:00:00.000Z',
      ms_played: 180000,
      master_metadata_track_name: 'Pulse Full',
      master_metadata_album_artist_name: 'Pulse Artist',
      master_metadata_album_album_name: 'Pulse Full Album',
      spotify_track_uri: uri(202),
      skipped: false,
    },
    // Full listen outside custom window.
    {
      ts: '2025-01-05T12:00:00.000Z',
      ms_played: 180000,
      master_metadata_track_name: 'Pulse Early',
      master_metadata_album_artist_name: 'Pulse Early Artist',
      master_metadata_album_album_name: 'Pulse Early Album',
      spotify_track_uri: uri(203),
      skipped: false,
    },
  ]);

  const app = createApp(db, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());

  // scope=all ignores custom date range and minimum_ms=30000.
  const allRes = await app.handle(
    new Request(
      `${base}/api/search?q=Pulse&scope=all&range=custom&from=2025-06-01&to=2025-06-30&minimum_ms=30000&timezone=UTC`,
    ),
  );
  expect(allRes.status).toBe(200);
  const allBody = (await allRes.json()) as GlobalSearchResponse;
  expect(allBody.tracks.map((t) => t.name).sort()).toEqual([
    'Pulse Early',
    'Pulse Full',
    'Pulse Short',
  ]);

  // scope=period enforces custom date window and minimum_ms=30000.
  const periodRes = await app.handle(
    new Request(
      `${base}/api/search?q=Pulse&scope=period&range=custom&from=2025-06-01&to=2025-06-30&minimum_ms=30000&timezone=UTC`,
    ),
  );
  expect(periodRes.status).toBe(200);
  const periodBody = (await periodRes.json()) as GlobalSearchResponse;
  expect(periodBody.tracks.map((t) => t.name)).toEqual(['Pulse Full']);
  expect(periodBody.albums.map((a) => a.name)).toEqual(['Pulse Full Album']);
  expect(periodBody.artists.map((a) => a.name)).toEqual(['Pulse Artist']);
  expect(periodBody.artists[0].count).toBe(1);

  // scope=period with minimum_ms=0 includes the short listen inside the window, still excludes earlier play.
  const periodWithShortRes = await app.handle(
    new Request(
      `${base}/api/search?q=Pulse&scope=period&range=custom&from=2025-06-01&to=2025-06-30&minimum_ms=0&timezone=UTC`,
    ),
  );
  expect(periodWithShortRes.status).toBe(200);
  const periodWithShort =
    (await periodWithShortRes.json()) as GlobalSearchResponse;
  expect(periodWithShort.tracks.map((t) => t.name).sort()).toEqual([
    'Pulse Full',
    'Pulse Short',
  ]);
  expect(periodWithShort.artists[0].count).toBe(2);

  // Invalid filter combinations fail with HTTP 400.
  const badDates = await app.handle(
    new Request(
      `${base}/api/search?q=Pulse&scope=period&range=custom&from=2025-07-01&to=2025-06-01&timezone=UTC`,
    ),
  );
  expect(badDates.status).toBe(400);
});

test('GET /api/search supports query parameter aliases, Unicode normalization, and artist group aliases in period scope', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    {
      ts: '2025-11-01T12:00:00.000Z',
      ms_played: 210000,
      master_metadata_track_name: 'Jóga',
      master_metadata_album_artist_name: 'Björk',
      master_metadata_album_album_name: 'Homogenic',
      spotify_track_uri: uri(301),
      skipped: false,
    },
    {
      ts: '2025-11-02T12:00:00.000Z',
      ms_played: 200000,
      master_metadata_track_name: 'Hyperballad',
      master_metadata_album_artist_name: 'Bjork Side Project',
      master_metadata_album_album_name: 'Post',
      spotify_track_uri: uri(302),
      skipped: false,
    },
  ]);

  const artists = createArtists(db);
  artists.group({
    key: 'björk',
    revision: artists.configuration('björk').revision,
    name: 'Björk',
    members: ['björk', 'bjork side project'],
  });

  const app = createApp(db, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());

  // ?search= parameter alias behaves identically to ?q=
  const viaQ = await app.handle(
    new Request(
      `${base}/api/search?q=Side+Project&scope=period&range=28d&timezone=UTC`,
    ),
  );
  const viaSearch = await app.handle(
    new Request(
      `${base}/api/search?search=Side+Project&scope=period&range=28d&timezone=UTC`,
    ),
  );
  expect(viaQ.status).toBe(200);
  expect(viaSearch.status).toBe(200);
  const viaQText = await viaQ.text();
  expect(await viaSearch.text()).toBe(viaQText);
  const parsed = JSON.parse(viaQText) as GlobalSearchResponse;
  expect(parsed.artists.map((a) => a.name)).toEqual(['Björk']);
  expect(parsed.artists[0].count).toBe(2);

  // ?q= takes precedence when both q and search are provided.
  const precedence = await app.handle(
    new Request(`${base}/api/search?q=Homogenic&search=Post&timezone=UTC`),
  );
  expect(precedence.status).toBe(200);
  const precedenceBody = (await precedence.json()) as GlobalSearchResponse;
  expect(precedenceBody.query).toBe('homogenic');
  expect(precedenceBody.albums.map((a) => a.name)).toEqual(['Homogenic']);

  // NFD decomposed query normalizes to NFC and matches NFC data.
  const nfdQuery = encodeURIComponent('Bjo\u0308rk');
  const nfdRes = await app.handle(
    new Request(`${base}/api/search?q=${nfdQuery}&timezone=UTC`),
  );
  expect(nfdRes.status).toBe(200);
  const nfdBody = (await nfdRes.json()) as GlobalSearchResponse;
  expect(nfdBody.query).toBe('björk');
  expect(nfdBody.artists.map((a) => a.name)).toEqual(['Björk']);
});

test('GET /api/search produces identical responses with and without cache across scopes, aliases, and invalidations', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    {
      ts: '2024-05-01T12:00:00.000Z',
      ms_played: 15000,
      master_metadata_track_name: 'Echo Old Short',
      master_metadata_album_artist_name: 'Echo Artist',
      master_metadata_album_album_name: 'Echo Old Album',
      spotify_track_uri: uri(401),
      skipped: false,
    },
    {
      ts: '2025-12-15T12:00:00.000Z',
      ms_played: 200000,
      master_metadata_track_name: 'Echo Recent',
      master_metadata_album_artist_name: 'Echo Alias',
      master_metadata_album_album_name: 'Echo Recent Album',
      spotify_track_uri: uri(402),
      skipped: false,
    },
  ]);

  const artists = createArtists(db);
  artists.group({
    key: 'echo artist',
    revision: artists.configuration('echo artist').revision,
    name: 'Echo Artist',
    members: ['echo artist', 'echo alias'],
  });

  const cache = createAnalyticsService(db);
  const calculate = createCalculator(db);
  const app = createApp(db, { publicUrl: base, analyticsService: cache });
  onBeforeDatabaseClose(() => {
    app.close();
    cache.close();
  });

  const decoder = new TextDecoder();
  const paths = [
    '/api/search?q=Echo&timezone=UTC',
    '/api/search?q=Echo&scope=all&limit=1&timezone=UTC',
    '/api/search?q=Echo&scope=period&range=28d&timezone=UTC',
    '/api/search?q=Echo&scope=period&range=custom&from=2025-12-01&to=2025-12-31&minimum_ms=30000&timezone=UTC',
    '/api/search?q=Alias&scope=all&timezone=UTC',
  ];

  for (const path of paths) {
    const uncached = await calculate(
      calculationFor(new URL(path, base))!,
      Date.now(),
    );
    const cold = await app.handle(new Request(base + path));
    const warm = await app.handle(new Request(base + path));
    const expectedText = decoder.decode(uncached.bytes);

    expect(cold.status).toBe(uncached.status);
    expect(warm.status).toBe(uncached.status);
    expect(await cold.text()).toBe(expectedText);
    expect(await warm.text()).toBe(expectedText);
    expect(cold.headers.get('X-Analytics-Cache')).toBe('miss');
    expect(warm.headers.get('X-Analytics-Cache')).toBe('hit');
  }

  // Canonicalization: scope=all with ignored period/minimum_ms and ?search= alias hits the exact cached entry.
  const computationsBefore = cache.stats.computations;
  const canonicalHit = await app.handle(
    new Request(
      `${base}/api/search?search=ECHO&scope=all&range=28d&anchor=today&minimum_ms=30000&timezone=UTC`,
    ),
  );
  const uncachedCanonical = await calculate(
    calculationFor(new URL('/api/search?q=Echo&timezone=UTC', base))!,
    Date.now(),
  );
  expect(canonicalHit.status).toBe(200);
  expect(canonicalHit.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(cache.stats.computations).toBe(computationsBefore);
  expect(await canonicalHit.text()).toBe(
    decoder.decode(uncachedCanonical.bytes),
  );

  // Catalog revision bump invalidates cached search and stays identical to uncached output.
  mergeCatalog(
    db,
    'track',
    uri(402).slice(14),
    {
      name: 'Echo Recent',
      artist: 'Echo Alias',
      album: 'Echo Recent Album',
      image: 'https://i.scdn.co/image/track402',
    },
    'spotify-api',
  );
  const invalidatedUrl =
    '/api/search?q=Echo&scope=period&range=28d&timezone=UTC';
  const uncachedAfterCatalog = await calculate(
    calculationFor(new URL(invalidatedUrl, base))!,
    Date.now(),
  );
  const cachedAfterCatalog = await app.handle(
    new Request(base + invalidatedUrl),
  );
  expect(cachedAfterCatalog.status).toBe(200);
  expect(cachedAfterCatalog.headers.get('X-Analytics-Cache')).toBe('miss');
  const cachedAfterText = await cachedAfterCatalog.text();
  expect(cachedAfterText).toBe(decoder.decode(uncachedAfterCatalog.bytes));
  const afterBody = JSON.parse(cachedAfterText) as GlobalSearchResponse;
  expect(afterBody.tracks[0].catalog?.image).toBe(
    'https://i.scdn.co/image/track402',
  );
});

test('GET /api/search preserves content filter in scope=all and handles whitespace-only queries in scope=period', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    {
      ts: '2024-02-10T12:00:00.000Z',
      ms_played: 180000,
      master_metadata_track_name: 'Signal Song',
      master_metadata_album_artist_name: 'Signal Band',
      master_metadata_album_album_name: 'Signal Album',
      spotify_track_uri: uri(501),
      skipped: false,
    },
    {
      ts: '2024-02-11T12:00:00.000Z',
      ms_played: 300000,
      episode_name: 'Signal Episode',
      episode_show_name: 'Signal Show',
      spotify_episode_uri: 'spotify:episode:' + '5'.repeat(22),
      skipped: false,
    },
  ]);

  const cache = createAnalyticsService(db);
  const app = createApp(db, { publicUrl: base, analyticsService: cache });
  onBeforeDatabaseClose(() => {
    app.close();
    cache.close();
  });

  // Whitespace-only query in scope=period returns empty grouped results with scope preserved.
  const blankRes = await app.handle(
    new Request(`${base}/api/search?q=%20%20%20&scope=period&timezone=UTC`),
  );
  expect(blankRes.status).toBe(200);
  expect(await blankRes.json()).toEqual({
    query: '',
    scope: 'period',
    artists: [],
    tracks: [],
    albums: [],
    totals: { artists: 0, tracks: 0, albums: 0 },
  });

  // scope=all preserves content=music vs content=podcast and keeps their cache entries distinct.
  const musicRes = await app.handle(
    new Request(
      `${base}/api/search?q=Signal&scope=all&content=music&range=28d&timezone=UTC`,
    ),
  );
  expect(musicRes.status).toBe(200);
  expect(musicRes.headers.get('X-Analytics-Cache')).toBe('miss');
  const musicBody = (await musicRes.json()) as GlobalSearchResponse;
  expect(musicBody.tracks.map((t) => t.name)).toEqual(['Signal Song']);

  const podcastRes = await app.handle(
    new Request(
      `${base}/api/search?q=Signal&scope=all&content=podcast&range=28d&timezone=UTC`,
    ),
  );
  expect(podcastRes.status).toBe(200);
  expect(podcastRes.headers.get('X-Analytics-Cache')).toBe('miss');
  const podcastBody = (await podcastRes.json()) as GlobalSearchResponse;
  expect(podcastBody.tracks.map((t) => t.name)).toEqual(['Signal Episode']);

  // Repeating content=music with omitted scope hits the cached music entry.
  const musicHit = await app.handle(
    new Request(`${base}/api/search?q=Signal&content=music&timezone=UTC`),
  );
  expect(musicHit.status).toBe(200);
  expect(musicHit.headers.get('X-Analytics-Cache')).toBe('hit');
});

test('GET /api/search canonicalizes empty defaults and invalidates cache on artist group and history updates', async () => {
  const db = memory();
  importHistory(db, 'history-1.json', [
    {
      ts: '2025-05-01T12:00:00.000Z',
      ms_played: 180000,
      master_metadata_track_name: 'Orbit One',
      master_metadata_album_artist_name: 'Orbit Primary',
      master_metadata_album_album_name: 'Orbit LP',
      spotify_track_uri: uri(601),
      skipped: false,
    },
    {
      ts: '2025-05-02T12:00:00.000Z',
      ms_played: 180000,
      master_metadata_track_name: 'Orbit Two',
      master_metadata_album_artist_name: 'Orbit Side',
      master_metadata_album_album_name: 'Orbit EP',
      spotify_track_uri: uri(602),
      skipped: false,
    },
  ]);

  const cache = createAnalyticsService(db);
  const calculate = createCalculator(db);
  const app = createApp(db, { publicUrl: base, analyticsService: cache });
  onBeforeDatabaseClose(() => {
    app.close();
    cache.close();
  });

  const decoder = new TextDecoder();
  const basePath = '/api/search?q=Orbit&timezone=UTC';
  const cold = await app.handle(new Request(base + basePath));
  expect(cold.status).toBe(200);
  expect(cold.headers.get('X-Analytics-Cache')).toBe('miss');

  // Empty scope= and limit= canonicalize to defaults (scope=all, limit=globalSearchLimit) and hit cache.
  const computationsBefore = cache.stats.computations;
  const emptyDefaultsHit = await app.handle(
    new Request(`${base}/api/search?q=Orbit&scope=&limit=&timezone=UTC`),
  );
  expect(emptyDefaultsHit.status).toBe(200);
  expect(emptyDefaultsHit.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(cache.stats.computations).toBe(computationsBefore);

  // Grouping artists invalidates cached search entries and matches uncached output.
  const artists = createArtists(db);
  artists.group({
    key: 'orbit primary',
    revision: artists.configuration('orbit primary').revision,
    name: 'Orbit Primary',
    members: ['orbit primary', 'orbit side'],
  });
  const afterGroup = await app.handle(new Request(base + basePath));
  const uncachedAfterGroup = await calculate(
    calculationFor(new URL(basePath, base))!,
    Date.now(),
  );
  expect(afterGroup.status).toBe(200);
  expect(afterGroup.headers.get('X-Analytics-Cache')).toBe('miss');
  const afterGroupText = await afterGroup.text();
  expect(afterGroupText).toBe(decoder.decode(uncachedAfterGroup.bytes));
  const afterGroupBody = JSON.parse(afterGroupText) as GlobalSearchResponse;
  expect(afterGroupBody.artists.map((a) => a.name)).toEqual(['Orbit Primary']);
  expect(afterGroupBody.artists[0].count).toBe(2);

  // Importing new listening history invalidates cached search entries and includes the new play.
  importHistory(db, 'history-2.json', [
    {
      ts: '2025-05-03T12:00:00.000Z',
      ms_played: 200000,
      master_metadata_track_name: 'Orbit Three',
      master_metadata_album_artist_name: 'Orbit Primary',
      master_metadata_album_album_name: 'Orbit LP',
      spotify_track_uri: uri(603),
      skipped: false,
    },
  ]);
  const afterImport = await app.handle(new Request(base + basePath));
  const uncachedAfterImport = await calculate(
    calculationFor(new URL(basePath, base))!,
    Date.now(),
  );
  expect(afterImport.status).toBe(200);
  expect(afterImport.headers.get('X-Analytics-Cache')).toBe('miss');
  const afterImportText = await afterImport.text();
  expect(afterImportText).toBe(decoder.decode(uncachedAfterImport.bytes));
  const afterImportBody = JSON.parse(afterImportText) as GlobalSearchResponse;
  expect(afterImportBody.totals.tracks).toBe(3);
  expect(afterImportBody.artists[0].count).toBe(3);
});

test('GET /api/search requires local authentication when enabled and rejects non-GET methods', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    {
      ts: '2025-05-01T12:00:00.000Z',
      ms_played: 180000,
      master_metadata_track_name: 'Private Song',
      master_metadata_album_artist_name: 'Private Artist',
      master_metadata_album_album_name: 'Private Album',
      spotify_track_uri: uri(701),
      skipped: false,
    },
  ]);

  const syntheticPassphrase = ['fixture', 'local', 'gate'].join('-');
  const rejectedHeader = ['Bearer', 'invalid-fixture'].join(' ');
  const app = createApp(db, { publicUrl: base, password: syntheticPassphrase });
  onBeforeDatabaseClose(() => app.close());

  const unauth = await app.handle(
    new Request(`${base}/api/search?q=Private&timezone=UTC`),
  );
  expect(unauth.status).toBe(401);

  const rejectedBearer = await app.handle(
    new Request(`${base}/api/search?q=Private&timezone=UTC`, {
      headers: { Authorization: rejectedHeader },
    }),
  );
  expect(rejectedBearer.status).toBe(401);

  const invalidSession = await app.handle(
    new Request(`${base}/api/search?q=Private&timezone=UTC`, {
      headers: { Cookie: 'spoty_session=invalid-fixture' },
    }),
  );
  expect(invalidSession.status).toBe(401);

  const wrongLogin = await app.handle(
    new Request(`${base}/api/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: base,
      },
      body: JSON.stringify({ password: ['wrong', 'fixture'].join('-') }),
    }),
  );
  expect(wrongLogin.status).toBe(401);

  const login = await app.handle(
    new Request(`${base}/api/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: base,
      },
      body: JSON.stringify({ password: syntheticPassphrase }),
    }),
  );
  expect(login.status).toBe(200);
  const sessionHeader = login.headers.get('Set-Cookie')!.split(';')[0];

  const authed = await app.handle(
    new Request(`${base}/api/search?q=Private&timezone=UTC`, {
      headers: { Cookie: sessionHeader },
    }),
  );
  expect(authed.status).toBe(200);
  const authedBody = (await authed.json()) as GlobalSearchResponse;
  expect(authedBody.tracks.map((t) => t.name)).toEqual(['Private Song']);

  for (const method of ['POST', 'PUT', 'DELETE']) {
    const res = await app.handle(
      new Request(`${base}/api/search?q=Private&timezone=UTC`, {
        method,
        headers: { Cookie: sessionHeader, Origin: base },
      }),
    );
    expect(res.status).toBe(404);
  }
});

test('GET /api/search handles no-match queries, scope=period content filters, invalid filters, and cache clock metadata', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    {
      ts: '2025-08-10T12:00:00.000Z',
      ms_played: 180000,
      master_metadata_track_name: 'Prism Song',
      master_metadata_album_artist_name: 'Prism Band',
      master_metadata_album_album_name: 'Prism Album',
      spotify_track_uri: uri(801),
      skipped: false,
    },
    {
      ts: '2025-08-11T12:00:00.000Z',
      ms_played: 300000,
      episode_name: 'Prism Episode',
      episode_show_name: 'Prism Show',
      spotify_episode_uri: 'spotify:episode:' + '8'.repeat(22),
      skipped: false,
    },
    {
      ts: '2025-01-05T12:00:00.000Z',
      ms_played: 180000,
      master_metadata_track_name: 'Prism Winter Song',
      master_metadata_album_artist_name: 'Prism Winter Band',
      master_metadata_album_album_name: 'Prism Winter Album',
      spotify_track_uri: uri(802),
      skipped: false,
    },
  ]);

  const cache = createAnalyticsService(db);
  const app = createApp(db, { publicUrl: base, analyticsService: cache });
  onBeforeDatabaseClose(() => {
    app.close();
    cache.close();
  });

  // Non-matching query returns empty grouped arrays and caches cleanly.
  const noMatchPath = '/api/search?q=NonexistentEntity&timezone=UTC';
  const noMatchCold = await app.handle(new Request(base + noMatchPath));
  expect(noMatchCold.status).toBe(200);
  expect(noMatchCold.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(await noMatchCold.json()).toEqual({
    query: 'nonexistententity',
    scope: 'all',
    artists: [],
    tracks: [],
    albums: [],
    totals: { artists: 0, tracks: 0, albums: 0 },
  });
  const noMatchWarm = await app.handle(new Request(base + noMatchPath));
  expect(noMatchWarm.status).toBe(200);
  expect(noMatchWarm.headers.get('X-Analytics-Cache')).toBe('hit');

  // scope=period combines date window with content filter (music vs podcast vs all).
  const periodMusic = await app.handle(
    new Request(
      `${base}/api/search?q=Prism&scope=period&range=custom&from=2025-08-01&to=2025-08-31&content=music&timezone=UTC`,
    ),
  );
  expect(periodMusic.status).toBe(200);
  const periodMusicBody = (await periodMusic.json()) as GlobalSearchResponse;
  expect(periodMusicBody.tracks.map((t) => t.name)).toEqual(['Prism Song']);

  const periodPodcast = await app.handle(
    new Request(
      `${base}/api/search?q=Prism&scope=period&range=custom&from=2025-08-01&to=2025-08-31&content=podcast&timezone=UTC`,
    ),
  );
  expect(periodPodcast.status).toBe(200);
  const periodPodcastBody =
    (await periodPodcast.json()) as GlobalSearchResponse;
  expect(periodPodcastBody.tracks.map((t) => t.name)).toEqual([
    'Prism Episode',
  ]);

  const periodAll = await app.handle(
    new Request(
      `${base}/api/search?q=Prism&scope=period&range=custom&from=2025-08-01&to=2025-08-31&content=all&timezone=UTC`,
    ),
  );
  expect(periodAll.status).toBe(200);
  const periodAllBody = (await periodAll.json()) as GlobalSearchResponse;
  expect(periodAllBody.tracks.map((t) => t.name).sort()).toEqual([
    'Prism Episode',
    'Prism Song',
  ]);

  // Invalid filter values are rejected with HTTP 400.
  const badContent = await app.handle(
    new Request(`${base}/api/search?q=Prism&content=video&timezone=UTC`),
  );
  expect(badContent.status).toBe(400);

  const badTimezone = await app.handle(
    new Request(`${base}/api/search?q=Prism&timezone=Mars/Olympus`),
  );
  expect(badTimezone.status).toBe(400);

  // Cache clock metadata: scope=all strips rolling range (clock=false), while scope=period rolling range depends on day (clock=true).
  const allRolling = calculationFor(
    new URL(
      '/api/search?q=Prism&scope=all&range=28d&anchor=today&timezone=UTC',
      base,
    ),
  );
  expect(allRolling).not.toBeNull();
  expect(allRolling!.clock).toBe(false);
  expect(allRolling!.catalog).toBe(true);

  const periodRolling = calculationFor(
    new URL(
      '/api/search?q=Prism&scope=period&range=28d&anchor=today&timezone=UTC',
      base,
    ),
  );
  expect(periodRolling).not.toBeNull();
  expect(periodRolling!.clock).toBe(true);

  const periodCustom = calculationFor(
    new URL(
      '/api/search?q=Prism&scope=period&range=custom&from=2025-08-01&to=2025-08-31&timezone=UTC',
      base,
    ),
  );
  expect(periodCustom).not.toBeNull();
  expect(periodCustom!.clock).toBe(false);
});

const play = (ts: string, ms: number, title: string, id: number) => ({
  ts,
  ms_played: ms,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: `Artist ${title}`,
  master_metadata_album_album_name: `Album ${title}`,
  spotify_track_uri: uri(id),
  skipped: false,
});

test('GET /api/search shares cache across ignored period params in scope=all while isolating scope=period and rejecting malformed period filters', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    play('2025-02-10T12:00:00Z', 20000, 'Pulse Early', 901),
    play('2025-09-10T12:00:00Z', 180000, 'Pulse Late', 902),
  ]);

  const cache = createAnalyticsService(db);
  const app = createApp(db, { publicUrl: base, analyticsService: cache });
  onBeforeDatabaseClose(() => {
    app.close();
    cache.close();
  });

  const allCold = await app.handle(
    new Request(`${base}/api/search?q=Pulse&scope=all&timezone=UTC`),
  );
  expect(allCold.status).toBe(200);
  expect(allCold.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(((await allCold.json()) as GlobalSearchResponse).totals.tracks).toBe(
    2,
  );

  // Varying range, anchor, custom dates, and minimum_ms in scope=all hits the same cache entry.
  const computationsBefore = cache.stats.computations;
  const allWithPeriodParams = await app.handle(
    new Request(
      `${base}/api/search?q=Pulse&scope=all&range=custom&from=2025-09-01&to=2025-09-30&minimum_ms=30000&timezone=UTC`,
    ),
  );
  expect(allWithPeriodParams.status).toBe(200);
  expect(allWithPeriodParams.headers.get('X-Analytics-Cache')).toBe('hit');
  expect(cache.stats.computations).toBe(computationsBefore);

  // scope=period with the same query and window does not collide with scope=all and filters results.
  const periodRes = await app.handle(
    new Request(
      `${base}/api/search?q=Pulse&scope=period&range=custom&from=2025-09-01&to=2025-09-30&minimum_ms=30000&timezone=UTC`,
    ),
  );
  expect(periodRes.status).toBe(200);
  expect(periodRes.headers.get('X-Analytics-Cache')).toBe('miss');
  const periodBody = (await periodRes.json()) as GlobalSearchResponse;
  expect(periodBody.scope).toBe('period');
  expect(periodBody.tracks.map((t) => t.name)).toEqual(['Pulse Late']);

  // Malformed period filters are still rejected with 400 even when scope=all.
  const badFrom = await app.handle(
    new Request(
      `${base}/api/search?q=Pulse&scope=all&range=custom&from=not-a-date&to=2025-09-30&timezone=UTC`,
    ),
  );
  expect(badFrom.status).toBe(400);

  const badMinMs = await app.handle(
    new Request(
      `${base}/api/search?q=Pulse&scope=all&minimum_ms=-5&timezone=UTC`,
    ),
  );
  expect(badMinMs.status).toBe(400);
});

test('GET /api/search preserves byEvents tie-break order and unsearched rank positions', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    play('2025-01-01T10:00:00Z', 100000, 'Top', 950),
    play('2025-01-01T11:00:00Z', 100000, 'Top', 950),
    play('2025-01-02T10:00:00Z', 300000, 'Tie Long', 952),
    play('2025-01-02T11:00:00Z', 150000, 'Tie Alpha', 951),
    play('2025-01-02T12:00:00Z', 150000, 'Tie Beta', 953),
  ]);
  const app = createApp(db, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());
  const res = await app.handle(
    new Request(`${base}/api/search?q=Tie&timezone=UTC`),
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as GlobalSearchResponse;
  expect(body.tracks.map((t) => t.name)).toEqual([
    'Tie Long',
    'Tie Alpha',
    'Tie Beta',
  ]);
  expect(body.tracks.map((t) => (t as { rank?: number }).rank)).toEqual([
    2, 3, 4,
  ]);
});
