import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  bumpRevision,
  openDatabase,
  writeState,
} from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { createArtists } from '../../src/server/artists';
import { createCatalog, mergeCatalog } from '../../src/server/catalog';
import { addExclusion } from '../../src/server/exclusions';
import {
  buildSoundtrackPreviewSnapshot,
  createSoundtrackPreviewContext,
  SoundtrackValidationError,
} from '../../src/server/soundtrack';
import { createVideos } from '../../src/server/videos';
import type { SoundtrackOptions } from '../../src/shared/soundtrack';

const cleanups: (() => void | Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const spotifyId = (n: number) => String(n).padStart(22, '0');
const trackUri = (n: number) => `spotify:track:${spotifyId(n)}`;

const baseOptions: SoundtrackOptions = {
  period: 'full',
  from: '',
  to: '',
  timezone: 'UTC',
  mode: 'cumulative',
  metric: 'events',
  top: 5,
  seconds: 15,
  theme: 'mixtape',
  title: 'Cached preview',
  language: 'en',
  exclude_genres: [],
  exclude_artists: [],
};

const makeEvent = (
  day: string,
  artist: string,
  title = 'Song',
  trackNum = 1,
  ms: number | null = 3600000,
) => ({
  ts: day.includes('T') ? day : `${day}T12:00:00Z`,
  ms_played: ms,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: trackUri(trackNum),
});

function createSeededFixture(file = false) {
  const dir = file
    ? mkdtempSync(join(tmpdir(), 'soundtrack-preview-cache-'))
    : null;
  const path = dir ? join(dir, 'archive.db') : ':memory:';
  const db = openDatabase(path);
  cleanups.push(() => {
    db.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });
  importHistory(db, 'seed.json', [
    makeEvent('2023-01-10', 'Alpha', 'Track 1', 1, 3600000),
    makeEvent('2023-04-15', 'Beta', 'Track 2', 2, 1800000),
    makeEvent('2023-09-20', 'Beta', 'Track 2', 2, 3600000),
    makeEvent('2024-02-11', 'Gamma', 'Shared Song', 3, 2400000),
  ]);
  importHistory(db, 'recent.json', [
    {
      played_at: '2024-05-03T12:00:00Z',
      track: {
        name: 'Track 4',
        uri: trackUri(4),
        artists: [{ name: 'アルファ' }],
        duration_ms: 3600000,
      },
    },
  ]);
  mergeCatalog(
    db,
    'artist',
    spotifyId(101),
    { name: 'Beta', genres: ['Rock', 'Indie'] },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    spotifyId(102),
    { name: 'Jazz Profile', genres: ['Jazz'] },
    'spotify-api',
  );
  return { db, path, dir };
}

function instrumentQueries(db: ReturnType<typeof openDatabase>) {
  const counts = {
    observationsScans: 0,
    effectiveEventsScans: 0,
    catalogExports: 0,
    exclusionsReads: 0,
    artistGroupReads: 0,
  };
  const origQuery = db.query.bind(db);
  (db as unknown as { query: typeof db.query }).query = ((
    sql: string,
    ...args: unknown[]
  ) => {
    if (sql.includes('FROM observations')) counts.observationsScans++;
    if (sql.includes('FROM effective_events')) counts.effectiveEventsScans++;
    if (sql.includes('FROM catalog') && !sql.includes('catalog_associations'))
      counts.catalogExports++;
    if (sql.includes('FROM listening_exclusions')) counts.exclusionsReads++;
    if (sql.includes('FROM artist_groups')) counts.artistGroupReads++;
    return (origQuery as (...a: unknown[]) => ReturnType<typeof db.query>)(
      sql,
      ...args,
    );
  }) as typeof db.query;
  return counts;
}

test('repeated previews on the same revision scan events once and load catalog at most once lazily', () => {
  const { db } = createSeededFixture(false);
  const counts = instrumentQueries(db);
  const context = createSoundtrackPreviewContext(db);

  // 1. Multiple non-genre preview tweaks scan observations once and never load catalog.
  const noGenreInputs: Partial<SoundtrackOptions>[] = [
    { mode: 'cumulative', metric: 'events', top: 5 },
    { mode: 'rolling', metric: 'hours', top: 7 },
    { mode: 'year', metric: 'events', top: 10, exclude_artists: ['alpha'] },
    {
      period: 'custom',
      from: '2023-04-01',
      to: '2024-03-01',
      timezone: 'America/Argentina/Buenos_Aires',
    },
  ];
  const cachedResults = noGenreInputs.map((patch) =>
    context.build({ ...baseOptions, ...patch }),
  );
  expect(counts.observationsScans).toBe(1);
  expect(counts.effectiveEventsScans).toBe(0);
  expect(counts.catalogExports).toBe(0);

  // Verify parity with uncached buildSoundtrackPreviewSnapshot (which also uses
  // the observations fast path via statisticalEvents).
  for (let i = 0; i < noGenreInputs.length; i++) {
    const uncached = buildSoundtrackPreviewSnapshot(db, {
      ...baseOptions,
      ...noGenreInputs[i],
    });
    expect(cachedResults[i]).toEqual(uncached);
    expect(JSON.stringify(cachedResults[i])).toBe(JSON.stringify(uncached));
  }

  // Verify context.build alone triggers 0 additional scans and 0 catalog loads.
  const scansBeforeWarm = counts.observationsScans;
  const effBeforeWarm = counts.effectiveEventsScans;
  const catalogBeforeWarm = counts.catalogExports;
  for (const patch of noGenreInputs) {
    context.build({ ...baseOptions, ...patch });
  }
  expect(counts.observationsScans).toBe(scansBeforeWarm);
  expect(counts.effectiveEventsScans).toBe(effBeforeWarm);
  expect(counts.catalogExports).toBe(catalogBeforeWarm);

  // 2. First genre-excluded preview loads catalog once; subsequent genre tweaks reuse it with zero reloads.
  const genreInputs: Partial<SoundtrackOptions>[] = [
    { exclude_genres: ['rock'], mode: 'cumulative' },
    { exclude_genres: ['indie'], mode: 'rolling', metric: 'hours' },
    { exclude_genres: ['rock', 'jazz'], mode: 'year', top: 7 },
  ];
  for (const patch of genreInputs) {
    context.build({ ...baseOptions, ...patch });
  }
  expect(counts.observationsScans).toBe(scansBeforeWarm);
  expect(counts.effectiveEventsScans).toBe(effBeforeWarm);
  expect(counts.catalogExports).toBe(1);
});

test('catalog and catalog_associations mutations reload catalog without rescanning music events', () => {
  const { db } = createSeededFixture(false);
  // Add a music event without a Spotify URI so catalog_associations can resolve it.
  importHistory(db, 'local.json', [
    {
      ts: '2024-03-01T12:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Edition Track',
      master_metadata_album_artist_name: 'Delta',
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: null,
    },
  ]);
  mergeCatalog(
    db,
    'artist',
    spotifyId(201),
    { name: 'Edition Artist A', genres: ['Ambient'] },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    spotifyId(202),
    { name: 'Edition Artist B', genres: ['Metal'] },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    spotifyId(301),
    {
      name: 'Edition Track',
      artist: 'Delta',
      artists: [{ id: spotifyId(201), name: 'Edition Artist A' }],
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    spotifyId(302),
    {
      name: 'Edition Track',
      artist: 'Delta',
      artists: [{ id: spotifyId(202), name: 'Edition Artist B' }],
    },
    'spotify-api',
  );

  const counts = instrumentQueries(db);
  const context = createSoundtrackPreviewContext(db);

  // Warm both music events and catalog.
  const inputAmbient = { ...baseOptions, exclude_genres: ['ambient'] };
  const inputMetal = { ...baseOptions, exclude_genres: ['metal'] };
  const warmAmbient = context.build(inputAmbient);
  expect(counts.observationsScans).toBe(1);
  expect(warmAmbient).toEqual(buildSoundtrackPreviewSnapshot(db, inputAmbient));
  const obsAfterWarm = counts.observationsScans;

  // 1. Mutate catalog via mergeCatalog -> reloads catalog, does NOT rescan observations.
  mergeCatalog(
    db,
    'artist',
    spotifyId(203),
    { name: 'Alpha', genres: ['Ambient'] },
    'spotify-api',
  );
  const afterMerge = context.build(inputAmbient);
  expect(counts.observationsScans).toBe(obsAfterWarm);
  expect(afterMerge).toEqual(buildSoundtrackPreviewSnapshot(db, inputAmbient));
  const obsAfterMerge = counts.observationsScans;

  // 2. Mutate catalog_associations via catalog.select -> reloads catalog, does NOT rescan observations.
  const catalog = createCatalog(db);
  catalog.select('Edition Track', 'Delta', spotifyId(302));
  const afterSelect = context.build(inputMetal);
  expect(counts.observationsScans).toBe(obsAfterMerge);
  expect(afterSelect).toEqual(buildSoundtrackPreviewSnapshot(db, inputMetal));
  expect(
    afterSelect.data.steps
      .flatMap((step) => step.artists)
      .some((artist) => artist.key === 'delta'),
  ).toBe(false);
});

test('cached preview worker matches uncached buildSoundtrackPreviewSnapshot before and after every mutation type', async () => {
  const { db, path } = createSeededFixture(true);
  const videos = await createVideos(db, path);
  cleanups.push(() => videos.close());

  async function assertParity(
    patches: Partial<SoundtrackOptions>[] = [
      {},
      { mode: 'rolling', metric: 'hours', timezone: 'Asia/Tokyo' },
      { exclude_genres: ['rock'] },
      { exclude_genres: ['jazz'] },
    ],
  ) {
    for (const patch of patches) {
      const input = { ...baseOptions, ...patch };
      const expected = buildSoundtrackPreviewSnapshot(db, input);
      const actual = await videos.preview(input);
      expect(actual.data).toEqual(expected.data);
      expect(JSON.stringify(actual.data)).toBe(JSON.stringify(expected.data));
    }
  }

  // Initial warm state
  await assertParity();

  // 1. Mutate observations (new import)
  importHistory(db, 'extra.json', [
    makeEvent('2025-01-15', 'Epsilon', 'Track 9', 9, 1200000),
  ]);
  await assertParity();

  // 2. Mutate reconciliation (hide one observation and bump revision)
  const targetId = (
    db
      .query("SELECT id FROM observations WHERE artist = 'Epsilon' LIMIT 1")
      .get() as { id: string }
  ).id;
  db.transaction(() => {
    db.query(
      "INSERT INTO reconciliation (observation_id, status, preferred_id, reason) VALUES (?, 'covered', NULL, 'test')",
    ).run(targetId);
    bumpRevision(db);
  })();
  await assertParity();

  // 3. Mutate listening_exclusions
  addExclusion(db, { kind: 'artist', key: 'alpha' });
  await assertParity();

  // 4. Mutate artist_groups
  const artists = createArtists(db);
  artists.group({
    key: 'beta',
    revision: artists.configuration('beta').revision,
    name: 'Beta + アルファ',
    members: ['beta', 'アルファ'],
  });
  await assertParity();

  // 5. Mutate artist_profiles (bind Gamma to Jazz Profile)
  artists.profile({
    key: 'gamma',
    revision: artists.configuration('gamma').revision,
    id: spotifyId(102),
  });
  await assertParity();

  // 6. Mutate catalog
  mergeCatalog(
    db,
    'artist',
    spotifyId(101),
    { name: 'Beta', genres: ['Electronic'] },
    'spotify-api',
  );
  await assertParity([
    { exclude_genres: ['rock'] },
    { exclude_genres: ['electronic'] },
    {},
  ]);

  // 7. Simulated archive restore: same revision/catalog_revision counters, rotated lineage tokens
  writeState(db, 'revision_lineage', 'restored-revision-lineage-token');
  writeState(db, 'catalog_lineage', 'restored-catalog-lineage-token');
  await assertParity();
});

test('lineage rotation invalidates both event cache and catalog cache even when counters stay identical', () => {
  const { db } = createSeededFixture(false);
  const counts = instrumentQueries(db);
  const context = createSoundtrackPreviewContext(db);

  const genreInput = { ...baseOptions, exclude_genres: ['rock'] };
  context.build(genreInput);
  expect(counts.observationsScans).toBe(1);
  expect(counts.catalogExports).toBe(1);

  // Rotate catalog_lineage only -> catalog reloads, events do NOT rescan.
  writeState(db, 'catalog_lineage', 'new-catalog-lineage');
  context.build(genreInput);
  expect(counts.observationsScans).toBe(1);
  expect(counts.catalogExports).toBe(2);

  // Rotate revision_lineage only -> events rescan, catalog does NOT reload.
  writeState(db, 'revision_lineage', 'new-revision-lineage');
  context.build(genreInput);
  expect(counts.observationsScans).toBe(2);
  expect(counts.catalogExports).toBe(2);
});

test('SoundtrackValidationError preserves cached state while unexpected DB errors clear it', () => {
  const { db } = createSeededFixture(false);
  const counts = instrumentQueries(db);
  const context = createSoundtrackPreviewContext(db);

  // Warm cache
  const initial = context.build(baseOptions);
  expect(counts.observationsScans).toBe(1);

  // Validation error (HTTP 400) must preserve cached state.
  expect(() =>
    context.build({ ...baseOptions, timezone: 'Not/AZone' }),
  ).toThrow(SoundtrackValidationError);
  expect(() =>
    context.build({
      ...baseOptions,
      period: 'custom',
      from: '2023-02-01',
      to: '2023-02-28',
    }),
  ).toThrow(SoundtrackValidationError);

  // Follow-up valid preview still reuses warm cache (no rescan).
  expect(context.build(baseOptions)).toEqual(initial);
  expect(counts.observationsScans).toBe(1);

  // Simulate an unexpected database error on the next call.
  const wrappedQuery = db.query.bind(db);
  let failOnce = true;
  (db as unknown as { query: typeof db.query }).query = ((
    sql: string,
    ...args: unknown[]
  ) => {
    if (failOnce) {
      failOnce = false;
      throw new Error('SQLITE_BUSY: database is locked');
    }
    return (wrappedQuery as (...a: unknown[]) => ReturnType<typeof db.query>)(
      sql,
      ...args,
    );
  }) as typeof db.query;

  expect(() => context.build(baseOptions)).toThrow('SQLITE_BUSY');

  // After an unexpected error, cached state was cleared so the next call rescans cleanly.
  expect(context.build(baseOptions)).toEqual(initial);
  expect(counts.observationsScans).toBe(2);
});
