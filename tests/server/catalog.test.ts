import { afterEach, expect, spyOn, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createCatalog,
  importLegacyCatalog,
  restoreAssociations,
  restoreCatalog,
  safeImage,
  exportCatalog,
  mergeCatalog,
  setImageOverride,
  slimCatalog,
} from '../../src/server/catalog';
import {
  candidateName,
  normalize,
  validate,
} from '../../src/server/catalog/validation';
import * as catalogStorage from '../../src/server/catalog/storage';
import { importHistory, exportBackup } from '../../src/server/importer';
import {
  createAnalytics,
  parseFilters,
  getCoverage,
} from '../../src/server/analytics';
import { createApp } from '../../src/server/http';
import type { CatalogItem } from '../../src/shared/types';
import {
  closeDatabases,
  event as baseEvent,
  memory,
} from './fixtures/database';
import { instrumentQueries } from './fixtures/instrumentation';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';

afterEach(closeDatabases);
afterEach(removeTempDirs);
const id = 'a'.repeat(22);
const albumId = 'b'.repeat(22);
const artistId = 'c'.repeat(22);
const image = 'https://i.scdn.co/image/abc123';
const cached = (
  kind: CatalogItem['kind'] = 'track',
  overrides: Partial<CatalogItem> = {},
): CatalogItem => ({
  kind,
  id: kind === 'track' ? id : kind === 'album' ? albumId : artistId,
  name: kind === 'track' ? 'Song' : kind === 'album' ? 'Album' : 'Artist',
  artist: 'Artist',
  album: 'Album',
  album_id: albumId,
  image,
  genres: [],
  release_date: null,
  source: 'legacy-cache',
  recovered_at: '2026-09-08T12:00:00Z',
  ...overrides,
});
const event = (
  day = '2026-01-01',
  name = 'Song',
  artist = 'Artist',
  ms = 60000,
) =>
  baseEvent(day, name, artist, {
    ms_played: ms,
    skipped: undefined,
    master_metadata_album_album_name: 'Album',
    spotify_track_uri: `spotify:track:${name === 'Song' ? id : name}`,
  });

test('saved artist references enable artwork lookup without an artist record and refresh after resolution', () => {
  const db = memory();
  restoreCatalog(db, [
    cached('track', { artists: [{ id: artistId, name: 'Incubus' }] }),
  ]);
  const resolver = createCatalog(db);
  const before = exportBackup(db);
  expect(resolver.find('artist', ' INCUBUS ', '')).toMatchObject({
    kind: 'artist',
    id: artistId,
    name: 'Incubus',
    image: null,
    album: null,
    album_id: null,
    genres: [],
  });
  expect({ ...exportBackup(db), exported_at: before.exported_at }).toEqual(
    before,
  );
  mergeCatalog(
    db,
    'artist',
    artistId,
    { name: 'Incubus', image },
    'spotify-oembed',
  );
  expect(resolver.find('artist', 'Incubus', '')?.image).toBe(image);
});

test('artist references preserve ambiguity, support album credits, and never infer IDs from plain names', () => {
  const db = memory();
  restoreCatalog(db, [cached()]);
  const resolver = createCatalog(db);
  expect(resolver.find('artist', 'Artist', '')).toBeNull();
  restoreCatalog(db, [
    cached('album', { artists: [{ id: artistId, name: 'Artist' }] }),
  ]);
  expect(resolver.find('artist', 'Artist', '')?.id).toBe(artistId);
  restoreCatalog(db, [
    cached('track', {
      id: 'z'.repeat(22),
      artists: [{ id: 'x'.repeat(22), name: 'Artist' }],
    }),
  ]);
  expect(resolver.find('artist', 'Artist', '')).toBeNull();
  mergeCatalog(
    db,
    'artist',
    artistId,
    { name: 'Artist', image },
    'spotify-oembed',
  );
  expect(resolver.find('artist', 'Artist', '')).toBeNull();
});

test('legacy catalog recovery is read-only and idempotent, and does not change history or cached statistics', () => {
  const dir = createTempDir('spoty-catalog-');
  const path = join(dir, 'legacy.db');
  const legacy = new Database(path);
  legacy.run(
    'CREATE TABLE tracks (id,name,artist_names,album_name,album_id,album_image,release_date); CREATE TABLE artists (id,name,image,genres); CREATE TABLE user_settings (secret); INSERT INTO user_settings VALUES ("must-not-copy");',
  );
  legacy
    .query('INSERT INTO tracks VALUES (?,?,?,?,?,?,?)')
    .run(id, 'Song', 'Artist', 'Album', albumId, image, null);
  legacy
    .query('INSERT INTO artists VALUES (?,?,?,?)')
    .run(artistId, 'Artist', image, '["rock"]');
  legacy.close();
  const bytes = readFileSync(path);
  const db = memory();
  importHistory(db, 'history.json', [event()]);
  const analytics = createAnalytics(db);
  const filters = parseFilters(new URLSearchParams());
  const before = JSON.stringify(analytics.dashboard(filters));
  const resolver = createCatalog(db);
  expect(resolver.find('artist', 'Artist', 'Artist')).toBeNull();
  expect(importLegacyCatalog(db, path).inserted).toBe(3);
  expect(importLegacyCatalog(db, path).inserted).toBe(0);
  expect(readFileSync(path).equals(bytes)).toBe(true);
  expect(JSON.stringify(analytics.dashboard(filters))).toBe(before);
  expect(resolver.find('artist', 'Artist', 'Artist')?.genres).toEqual(['rock']);
  expect(resolver.find('album', 'Album', 'Artist')?.image).toBe(image);
  expect(JSON.stringify(exportBackup(db))).not.toContain('must-not-copy');
});

test('metadata uses exact IDs or unique names, refusing ambiguous editions and unsafe images', () => {
  const db = memory();
  restoreCatalog(db, [cached(), cached('artist'), cached('album')]);
  const resolver = createCatalog(db);
  expect(
    resolver.find(
      'track',
      'Changed title',
      'Different credit',
      `spotify:track:${id}`,
    )?.id,
  ).toBe(id);
  expect(
    resolver.find('track', 'Song', 'Artist', `spotify:track:${'z'.repeat(22)}`),
  ).toBeNull();
  expect(resolver.find('track', ' song ', 'ARTIST')?.id).toBe(id);
  expect(
    resolver.find('track', 'Song', 'Artist', 'local:podcast:artist:song'),
  ).toBeNull();
  expect(
    resolver.find('track', 'Song', 'Artist', 'local:music:artist:song')?.id,
  ).toBe(id);
  restoreCatalog(db, [
    cached('track', { id: 'd'.repeat(22), album_id: 'e'.repeat(22) }),
    cached('album', { id: 'e'.repeat(22) }),
    cached('artist', { id: 'f'.repeat(22) }),
  ]);
  expect(resolver.find('track', 'Song', 'Artist')).toBeNull();
  expect(resolver.find('album', 'Album', 'Artist')).toBeNull();
  expect(resolver.find('artist', 'Artist', 'Artist')).toBeNull();
  for (const url of [
    'javascript:alert(1)',
    'https://i.scdn.co.evil.test/image/abc',
    'http://i.scdn.co/image/abc',
    'https://user:secret@i.scdn.co/image/abc',
    'https://127.0.0.1/image/abc',
    'https://i.scdn.co:123/image/abc',
  ])
    expect(safeImage(url)).toBeNull();
  expect(safeImage(image)).toBe(image);
});

test('catalog survives portable backups, old backups remain compatible, and invalid catalog rolls back everything', () => {
  const source = memory();
  importHistory(source, 'history.json', [event()]);
  restoreCatalog(source, [cached(), cached('artist'), cached('album')]);
  const backup = exportBackup(source);
  const target = memory();
  expect(importHistory(target, 'backup.json', backup).catalog_inserted).toBe(3);
  expect(exportCatalog(target)).toEqual(exportCatalog(source));
  expect(importHistory(target, 'again.json', backup).already_imported).toBe(
    true,
  );
  const old = memory();
  const oldBackup = { ...backup, catalog: undefined };
  importHistory(old, 'old.json', oldBackup);
  expect(getCoverage(old).effective).toBe(1);
  const added = importHistory(old, 'new.json', backup);
  expect(added.inserted).toBe(0);
  expect(added.catalog_inserted).toBe(3);
  expect(added.already_imported).toBe(false);
  const broken = memory();
  expect(() =>
    importHistory(broken, 'broken.json', {
      ...backup,
      catalog: [{ ...cached(), id: 'bad' }],
    }),
  ).toThrow('Invalid catalog');
  expect(getCoverage(broken).observations).toBe(0);
  expect(exportCatalog(broken)).toEqual([]);
});

test('entity details use full filtered history even when tracks are outside the global top 100', () => {
  const db = memory();
  const unrelated = Array.from({ length: 110 }, (_, i) =>
    event('2026-01-01', `Other${i}`, 'Other artist', 100000),
  );
  importHistory(db, 'history.json', [
    ...unrelated,
    event(),
    event('2026-02-01', 'Song', 'Artist', 90000),
  ]);
  const analytics = createAnalytics(db);
  const filters = parseFilters(
    new URLSearchParams('range=custom&from=2026-01-01&to=2026-01-31'),
  );
  expect(
    analytics.dashboard(filters).tracks.some((t) => t.name === 'Song'),
  ).toBe(false);
  const detail = analytics.details(filters, 'artist', 'artist');
  expect(detail?.events).toBe(1);
  expect(detail?.measured_ms).toBe(60000);
  expect(detail?.tracks[0].name).toBe('Song');
  expect(detail?.albums[0].name).toBe('Album');
  expect(analytics.details(filters, 'album', 'artist:album')?.events).toBe(1);
  expect(analytics.details(filters, 'artist', 'missing')).toBeNull();
});

test('HTTP metadata and details are protected, and catalog changes appear without invalidating listening statistics', async () => {
  const db = memory();
  importHistory(db, 'history.json', [event()]);
  const base = 'http://127.0.0.1:3005';
  const app = createApp(db, { publicUrl: base });
  const request = (path: string) => app.handle(new Request(base + path));
  const first = await (await request('/api/report')).json();
  expect(first.tracks[0].catalog).toBeNull();
  restoreCatalog(db, [cached(), cached('artist'), cached('album')]);
  const second = await (await request('/api/report')).json();
  expect(second.summary).toEqual(first.summary);
  expect(second.coverage).toEqual(first.coverage);
  expect(second.tracks[0].catalog.image).toBe(image);
  const detail = await (
    await request('/api/entity?kind=artist&key=artist')
  ).json();
  expect(detail.catalog.id).toBe(artistId);
  expect(detail.tracks[0].catalog.id).toBe(id);
  expect((await request('/api/entity?kind=invalid&key=artist')).status).toBe(
    400,
  );
  expect((await request('/api/entity?kind=artist&key=missing')).status).toBe(
    404,
  );
  const protectedApp = createApp(db, {
    publicUrl: base,
    password: 'local-password',
  });
  expect(
    (
      await protectedApp.handle(
        new Request(base + '/api/entity?kind=artist&key=artist'),
      )
    ).status,
  ).toBe(401);
});

test('manual display editions are reversible, preserve URI identities and history, and survive backups', () => {
  const db = memory();
  importHistory(db, 'standard.json', [
    {
      endTime: '2026-01-01 12:00',
      trackName: 'Song',
      artistName: 'Artist',
      msPlayed: 1234,
    },
  ]);
  importHistory(db, 'extended.json', [event('2026-02-01')]);
  const second = 'z'.repeat(22);
  restoreCatalog(db, [
    cached(),
    cached('track', { id: second, album: 'Single' }),
    cached('track', { id: 'x'.repeat(22), name: 'Other' }),
  ]);
  const catalog = createCatalog(db);
  const before = exportBackup(db);
  const coverage = getCoverage(db);
  expect(catalog.find('track', 'Song', 'Artist')).toBeNull();
  expect(
    catalog
      .candidates(' SONG ', 'artist')
      .map((c) => c.id)
      .sort(),
  ).toEqual([id, second].sort());
  expect(() => catalog.select('Song', 'Artist', 'x'.repeat(22))).toThrow();
  catalog.select('Song', 'Artist', second);
  expect(catalog.find('track', 'Song', 'Artist')?.id).toBe(second);
  expect(
    catalog.find('track', 'Song', 'Artist', 'spotify:track:' + id)?.id,
  ).toBe(id);
  expect(
    catalog.decorate('track', [
      {
        key: 'local:music:artist:song',
        name: 'Song',
        artist: 'Artist',
        uri: null,
        count: 1,
        measured_ms: 1234,
        measured_events: 1,
        first_observed: '2026-01-01',
      },
    ])[0].catalog?.id,
  ).toBe(second);
  const backup = exportBackup(db);
  expect(backup.version).toBe(9);
  const restored = memory();
  importHistory(restored, 'backup.json', backup);
  expect(createCatalog(restored).association('Song', 'Artist')?.track_id).toBe(
    second,
  );
  expect(exportBackup(restored).associations).toEqual(backup.associations);
  expect(
    importHistory(restored, 'backup-again.json', backup).already_imported,
  ).toBe(true);
  catalog.select('Song', 'Artist', id);
  expect(catalog.find('track', 'Song', 'Artist')?.id).toBe(id);
  catalog.select('Song', 'Artist', undefined, true);
  expect(catalog.find('track', 'Song', 'Artist')).toBeNull();
  expect(catalog.association('Song', 'Artist')).toBeNull();
  expect(exportBackup(db).observations).toEqual(before.observations);
  expect(getCoverage(db)).toEqual(coverage);
  const invalid = memory();
  expect(() =>
    importHistory(invalid, 'bad.json', {
      ...backup,
      associations: [
        {
          name: 'Song',
          artist: 'Artist',
          track_id: 'q'.repeat(22),
          selected_at: new Date().toISOString(),
        },
      ],
    }),
  ).toThrow();
  expect(getCoverage(invalid).observations).toBe(0);
  expect(exportCatalog(invalid)).toEqual([]);
  const old = memory();
  const { associations: _associations, ...v3 } = backup;
  void _associations;
  importHistory(old, 'v3.json', { ...v3, version: 3 });
  expect(createCatalog(old).association('Song', 'Artist')).toBeNull();
});

test('edition candidate responses and association writes use existing HTTP protection', async () => {
  const db = memory();
  importHistory(db, 'standard.json', [
    {
      endTime: '2026-01-01 12:00',
      trackName: 'Song',
      artistName: 'Artist',
      msPlayed: 1234,
    },
  ]);
  restoreCatalog(db, [
    cached(),
    cached('track', { id: 'z'.repeat(22), album: 'Single' }),
  ]);
  const base = 'http://127.0.0.1:3001';
  const app = createApp(db, { publicUrl: base });
  const detail = await (
    await app.handle(
      new Request(
        base + '/api/entity?kind=track&key=local%3Amusic%3Aartist%3Asong',
      ),
    )
  ).json();
  expect(detail.candidates).toHaveLength(2);
  expect(detail.association).toBeNull();
  const request = (origin: string) =>
    new Request(base + '/api/metadata/association', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Song', artist: 'Artist', id }),
    });
  expect((await app.handle(request('https://evil.test'))).status).toBe(403);
  expect((await app.handle(request(base))).status).toBe(200);
  const locked = createApp(db, { publicUrl: base, password: 'secret' });
  expect((await locked.handle(request(base))).status).toBe(401);
});

test('Unicode compatibility variants are candidates only; source identities and automatic matching stay unchanged', () => {
  const db = memory();
  restoreCatalog(db, [
    cached('track', {
      name: 'サファイア!',
      artist: '植田真梨恵',
      album: '心/S/サ',
    }),
  ]);
  const catalog = createCatalog(db);
  expect(
    catalog.candidates('サファイア！', '植田真梨恵').map((c) => c.id),
  ).toEqual([id]);
  expect(catalog.find('track', 'サファイア！', '植田真梨恵')).toBeNull();
  expect(catalog.candidates('サファイア！ (Live)', '植田真梨恵')).toEqual([]);
  expect(catalog.candidates('サファイア！', 'Other artist')).toEqual([]);
  catalog.select('サファイア！', '植田真梨恵', id);
  expect(catalog.find('track', 'サファイア！', '植田真梨恵')?.id).toBe(id);
  expect(catalog.association('サファイア!', '植田真梨恵')).toBeNull();
  catalog.select('サファイア！', '植田真梨恵', undefined, true);
  expect(catalog.find('track', 'サファイア！', '植田真梨恵')).toBeNull();
});

test('album covers remain available across editions without selecting a catalog identity or changing history', async () => {
  const db = memory();
  importHistory(db, 'history.json', [event(), event('2026-01-02')]);
  const otherAlbum = 'e'.repeat(22);
  const otherImage = 'https://i.scdn.co/image/other';
  restoreCatalog(db, [
    cached(),
    cached('track', { id: 'd'.repeat(22), name: 'Second song' }),
    cached('album'),
    cached('track', {
      id: 'f'.repeat(22),
      album_id: otherAlbum,
      image: otherImage,
    }),
    cached('album', { id: otherAlbum, image: otherImage }),
  ]);
  const resolver = createCatalog(db);
  const before = exportBackup(db);
  const coverage = getCoverage(db);
  expect(resolver.find('album', 'Album', 'Artist')).toBeNull();
  const base = 'http://127.0.0.1:3005';
  const app = createApp(db, { publicUrl: base });
  const request = async (path: string) =>
    (await app.handle(new Request(base + path))).json();
  const report = await request('/api/report');
  const detail = await request('/api/entity?kind=album&key=artist:album');
  const artist = await request('/api/entity?kind=artist&key=artist');
  for (const album of [report.albums[0], detail, artist.albums[0]]) {
    expect(album.catalog).toBeNull();
    expect(album.album_artwork).toEqual({ image, source_track_id: id });
  }
  expect(detail.events).toBe(2);
  expect(detail.measured_ms).toBe(120000);
  expect(getCoverage(db)).toEqual(coverage);
  expect({ ...exportBackup(db), exported_at: before.exported_at }).toEqual(
    before,
  );
});

test('album artwork fallback respects exact names, overrides and catalog revisions', () => {
  const db = memory();
  restoreCatalog(db, [cached('track', { album_id: null })]);
  const resolver = createCatalog(db);
  expect(resolver.albumArtwork(' ALBUM ', ' ARTIST ')).toEqual({
    image,
    source_track_id: id,
  });
  expect(resolver.albumArtwork('Album', 'Other artist')).toBeNull();
  expect(resolver.albumArtwork('Album (Live)', 'Artist')).toBeNull();
  expect(resolver.find('album', 'Album', 'Artist')).toBeNull();
  setImageOverride(db, 'track', id, null);
  expect(resolver.albumArtwork('Album', 'Artist')).toBeNull();
  setImageOverride(db, 'track', id, 'https://i.scdn.co/image/custom');
  expect(resolver.albumArtwork('Album', 'Artist')).toBeNull();
  setImageOverride(db, 'track', id, undefined, true);
  expect(resolver.albumArtwork('Album', 'Artist')?.image).toBe(image);
  mergeCatalog(db, 'track', id, { album_id: albumId }, 'spotify-api');
  restoreCatalog(db, [cached('album', { image: null })]);
  expect(resolver.albumArtwork('Album', 'Artist')?.image).toBe(image);
  setImageOverride(db, 'album', albumId, null);
  expect(resolver.albumArtwork('Album', 'Artist')).toBeNull();
  setImageOverride(db, 'album', albumId, 'https://i.scdn.co/image/manual');
  expect(resolver.find('album', 'Album', 'Artist')?.image).toBe(
    'https://i.scdn.co/image/manual',
  );
  expect(resolver.albumArtwork('Album', 'Artist')).toBeNull();
});

test('catalog associations are cached per catalog_revision and refreshed after select and restoreAssociations', () => {
  const db = memory();
  const second = 'z'.repeat(22);
  const third = 'y'.repeat(22);
  restoreCatalog(db, [
    cached(),
    cached('track', { id: second, album: 'Single' }),
    cached('track', { id: third, name: 'Second Song', album: 'Other Album' }),
  ]);
  const catalog = createCatalog(db);
  catalog.select('Song', 'Artist', second);

  const queries = instrumentQueries(db, {
    predicates: {
      associationSelects: (sql) =>
        sql.includes('catalog_associations') &&
        sql.trimStart().toUpperCase().startsWith('SELECT'),
    },
  });

  try {
    // First lookup loads the snapshot (1 SELECT); repeated lookups hit memory (0 additional SELECTs).
    expect(catalog.find('track', 'Song', 'Artist')?.id).toBe(second);
    expect(queries.counts.associationSelects).toBe(1);
    for (let i = 0; i < 20; i++) {
      expect(catalog.find('track', 'Song', 'Artist')?.id).toBe(second);
      expect(catalog.find('track', 'Unmatched', 'Artist')).toBeNull();
    }
    const returned = catalog.association(' SONG ', ' artist ');
    expect(returned?.track_id).toBe(second);
    expect(queries.counts.associationSelects).toBe(1);

    // Mutating the returned association object must not corrupt the cached entry.
    returned!.track_id = 'x'.repeat(22);
    expect(catalog.association('Song', 'Artist')?.track_id).toBe(second);
    expect(catalog.find('track', 'Song', 'Artist')?.id).toBe(second);
    expect(queries.counts.associationSelects).toBe(1);

    // catalog.select() increments catalog_revision and refreshes cached results immediately.
    catalog.select('Song', 'Artist', id);
    expect(catalog.find('track', 'Song', 'Artist')?.id).toBe(id);
    expect(queries.counts.associationSelects).toBe(2);
    expect(catalog.association('Song', 'Artist')?.track_id).toBe(id);
    expect(queries.counts.associationSelects).toBe(2);

    // Removing via catalog.select(..., true) also refreshes immediately.
    catalog.select('Song', 'Artist', undefined, true);
    expect(catalog.find('track', 'Song', 'Artist')).toBeNull();
    expect(catalog.association('Song', 'Artist')).toBeNull();
    expect(queries.counts.associationSelects).toBe(3);

    // restoreAssociations() increments catalog_revision and refreshes cached results immediately.
    expect(
      restoreAssociations(db, [
        {
          name: 'Second Song',
          artist: 'Artist',
          track_id: third,
          selected_at: '2026-09-08T12:00:00Z',
        },
      ]),
    ).toBe(1);
    expect(catalog.find('track', 'Second Song', 'Artist')?.id).toBe(third);
    expect(catalog.association('Second Song', 'Artist')).toEqual({
      track_id: third,
      selected_at: '2026-09-08T12:00:00Z',
    });
    expect(queries.counts.associationSelects).toBe(4);
  } finally {
    queries.restore();
  }
});

test('albumArtwork and decorate read catalog_revision once per batch and stay fresh across mutations', () => {
  const db = memory();
  const track1 = '1'.repeat(22);
  const track2 = '2'.repeat(22);
  const track3 = '3'.repeat(22);
  const alb1 = '4'.repeat(22);
  const alb2 = '5'.repeat(22);
  const img1 = 'https://i.scdn.co/image/cover1';
  const img2 = 'https://i.scdn.co/image/cover2';
  const img3 = 'https://i.scdn.co/image/cover3';

  restoreCatalog(db, [
    cached('track', {
      id: track1,
      name: 'Track 1',
      artist: 'Artist 1',
      album: 'Album 1',
      album_id: alb1,
      image: img1,
    }),
    cached('album', {
      id: alb1,
      name: 'Album 1',
      artist: 'Artist 1',
      image: null,
    }),
    cached('track', {
      id: track2,
      name: 'Track 2',
      artist: 'Artist 2',
      album: 'Album 2',
      album_id: alb2,
      image: img2,
    }),
    cached('album', {
      id: alb2,
      name: 'Album 2',
      artist: 'Artist 2',
      image: null,
    }),
    cached('track', {
      id: track3,
      name: 'Track 2',
      artist: 'Artist 2',
      album: 'Album 2 Deluxe',
      album_id: null,
      image: img3,
    }),
  ]);

  const catalog = createCatalog(db);
  const queries = instrumentQueries(db, { catalogRevision: true });

  try {
    // albumArtwork() runs exactly 1 revision check on cold miss and 1 on warm hit.
    expect(catalog.albumArtwork('Album 1', 'Artist 1')).toEqual({
      image: img1,
      source_track_id: track1,
    });
    expect(queries.counts.catalogRevision).toBe(1);
    queries.reset();
    expect(catalog.albumArtwork('Album 1', 'Artist 1')).toEqual({
      image: img1,
      source_track_id: track1,
    });
    expect(queries.counts.catalogRevision).toBe(1);

    // decorate() returns early with 0 queries for empty input.
    queries.reset();
    expect(catalog.decorate('album', [])).toEqual([]);
    expect(queries.counts.catalogRevision).toBe(0);

    // decorate() runs 1 revision query for a multi-album batch (including cold misses).
    const albumRankings = [
      {
        key: 'artist 1:album 1',
        name: 'Album 1',
        artist: 'Artist 1',
        events: 5,
        measured_ms: 1000,
      },
      {
        key: 'artist 2:album 2',
        name: 'Album 2',
        artist: 'Artist 2',
        events: 3,
        measured_ms: 800,
      },
    ];
    queries.reset();
    const decoratedAlbums = catalog.decorate('album', albumRankings);
    expect(queries.counts.catalogRevision).toBe(1);
    expect(decoratedAlbums.map((a) => a.album_artwork)).toEqual([
      { image: img1, source_track_id: track1 },
      { image: img2, source_track_id: track2 },
    ]);

    // Snapshot albumArtwork() cache isolation across revisions: capture a snapshot before
    // a mutation, mutate, then verify a new snapshot sees the updated cover even if the old
    // snapshot computes albumArtwork() on a cold key.
    const staleSnap = catalog.snapshot();
    setImageOverride(db, 'album', alb1, null);
    expect(staleSnap.albumArtwork('Album 2', 'Artist 2')?.image).toBe(img2);
    expect(catalog.snapshot().albumArtwork('Album 1', 'Artist 1')).toBeNull();
    expect(
      catalog.decorate('album', albumRankings)[0].album_artwork,
    ).toBeNull();

    // mergeCatalog() and catalog.select() appear immediately on the next decorate()/snapshot().
    mergeCatalog(
      db,
      'album',
      alb2,
      { name: 'Album 2', artist: 'Artist 2', image: img3 },
      'spotify-api',
    );
    expect(catalog.snapshot().find('album', 'Album 2', 'Artist 2')?.image).toBe(
      img3,
    );
    expect(catalog.decorate('album', albumRankings)[1].catalog?.image).toBe(
      img3,
    );

    const localTrackRankings = [
      {
        key: 'local:music:artist 2:track 2',
        name: 'Track 2',
        artist: 'Artist 2',
        events: 2,
        measured_ms: 500,
      },
    ];
    expect(catalog.decorate('track', localTrackRankings)[0].catalog).toBeNull();
    catalog.select('Track 2', 'Artist 2', track3);
    expect(catalog.decorate('track', localTrackRankings)[0].catalog?.id).toBe(
      track3,
    );
  } finally {
    queries.restore();
  }
});

test('/api/report and /api/history run one catalog_revision query per request and match output', async () => {
  const db = memory();
  const historyRows = Array.from({ length: 12 }, (_, i) => {
    const n = i + 1;
    const trackId = String(n).padStart(22, '0');
    return {
      ts: `2026-01-${String(n).padStart(2, '0')}T12:00:00Z`,
      ms_played: 180_000,
      master_metadata_track_name: `Song ${n}`,
      master_metadata_album_artist_name: `Artist ${n}`,
      master_metadata_album_album_name: `Album ${n}`,
      spotify_track_uri: `spotify:track:${trackId}`,
    };
  });
  importHistory(db, 'batch.json', historyRows);
  for (let n = 1; n <= 12; n++) {
    const trackId = String(n).padStart(22, '0');
    const albId = String(100 + n).padStart(22, '0');
    const artId = String(200 + n).padStart(22, '0');
    mergeCatalog(
      db,
      'artist',
      artId,
      { name: `Artist ${n}`, image: `https://i.scdn.co/image/art${n}` },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'album',
      albId,
      { name: `Album ${n}`, artist: `Artist ${n}`, image: null },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      trackId,
      {
        name: `Song ${n}`,
        artist: `Artist ${n}`,
        album: `Album ${n}`,
        album_id: albId,
        image: `https://i.scdn.co/image/trk${n}`,
      },
      'spotify-api',
    );
  }

  const base = 'http://127.0.0.1:3005';
  const app = createApp(db, { publicUrl: base });
  const queries = instrumentQueries(db, { catalogRevision: true });

  try {
    queries.reset();
    const reportRes = await app.handle(new Request(`${base}/api/report`));
    expect(reportRes.status).toBe(200);
    const report = await reportRes.json();
    expect(queries.counts.catalogRevision).toBe(1);
    expect(report.tracks).toHaveLength(12);
    expect(report.artists).toHaveLength(12);
    expect(report.albums).toHaveLength(12);
    expect(report.tracks[0].catalog?.image).toMatch(
      /^https:\/\/i\.scdn\.co\/image\/trk\d+$/,
    );
    expect(report.artists[0].catalog?.image).toMatch(
      /^https:\/\/i\.scdn\.co\/image\/art\d+$/,
    );
    expect(report.albums[0].album_artwork?.image).toMatch(
      /^https:\/\/i\.scdn\.co\/image\/trk\d+$/,
    );

    queries.reset();
    const historyRes = await app.handle(
      new Request(`${base}/api/history?limit=12`),
    );
    expect(historyRes.status).toBe(200);
    const history = await historyRes.json();
    expect(queries.counts.catalogRevision).toBe(1);
    expect(history.items).toHaveLength(12);
    expect(
      history.items.every((item: { catalog: unknown }) => item.catalog),
    ).toBe(true);
  } finally {
    queries.restore();
  }
});

test('catalog.decorate reuses a provided snapshot with zero extra catalog_revision queries', () => {
  const db = memory();
  const trackId = '1'.repeat(22);
  const albumId = '2'.repeat(22);
  const artistId = '3'.repeat(22);
  const trackImg = 'https://i.scdn.co/image/snaptrack1';
  const artistImg = 'https://i.scdn.co/image/snapartist1';
  const updatedAlbumImg = 'https://i.scdn.co/image/snapalbumupdated';

  mergeCatalog(
    db,
    'artist',
    artistId,
    { name: 'Artist 1', image: artistImg },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'album',
    albumId,
    { name: 'Album 1', artist: 'Artist 1', image: null },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    trackId,
    {
      name: 'Track 1',
      artist: 'Artist 1',
      album: 'Album 1',
      album_id: albumId,
      image: trackImg,
    },
    'spotify-api',
  );
  importHistory(db, 'snap.json', [
    {
      ts: '2026-01-01T12:00:00Z',
      ms_played: 180_000,
      master_metadata_track_name: 'Track 1',
      master_metadata_album_artist_name: 'Artist 1',
      master_metadata_album_album_name: 'Album 1',
      spotify_track_uri: `spotify:track:${trackId}`,
    },
  ]);

  const catalog = createCatalog(db);
  const queries = instrumentQueries(db, { catalogRevision: true });

  const trackRankings = [
    {
      key: `spotify:track:${trackId}`,
      name: 'Track 1',
      artist: 'Artist 1',
      uri: `spotify:track:${trackId}`,
      count: 4,
      measured_ms: 720_000,
      measured_events: 4,
      first_observed: '2026-01-01T12:00:00Z',
    },
  ];
  const albumRankings = [
    {
      key: 'artist 1:album 1',
      name: 'Album 1',
      artist: 'Artist 1',
      uri: null,
      count: 4,
      measured_ms: 720_000,
      measured_events: 4,
      first_observed: '2026-01-01T12:00:00Z',
    },
  ];
  const artistRankings = [
    {
      key: 'artist 1',
      name: 'Artist 1',
      artist: 'Artist 1',
      uri: `spotify:track:${trackId}`,
      count: 4,
      measured_ms: 720_000,
      measured_events: 4,
      first_observed: '2026-01-01T12:00:00Z',
    },
  ];

  try {
    const snap = catalog.snapshot();
    expect(queries.counts.catalogRevision).toBe(1);
    queries.reset();

    expect(catalog.decorate('album', [], snap)).toEqual([]);
    const tracks = catalog.decorate('track', trackRankings, snap);
    const albums = catalog.decorate('album', albumRankings, snap);
    const artists = catalog.decorate('artist', artistRankings, snap);

    expect(queries.counts.catalogRevision).toBe(0);

    expect(tracks[0].catalog?.id).toBe(trackId);
    expect('album_artwork' in tracks[0]).toBe(false);

    expect(albums[0].catalog?.id).toBe(albumId);
    expect(albums[0].album_artwork).toEqual({
      image: trackImg,
      source_track_id: trackId,
    });

    expect(artists[0].catalog?.id).toBe(artistId);
    expect(artists[0].catalog?.image).toBe(artistImg);
    expect('album_artwork' in artists[0]).toBe(false);

    // Passing the captured snapshot stays pinned to its state even after a catalog write.
    mergeCatalog(
      db,
      'album',
      albumId,
      { name: 'Album 1', artist: 'Artist 1', image: updatedAlbumImg },
      'spotify-api',
    );
    queries.reset();
    expect(
      catalog.decorate('album', albumRankings, snap)[0].catalog?.image,
    ).toBeNull();
    expect(queries.counts.catalogRevision).toBe(0);
    expect(catalog.decorate('album', albumRankings)[0].catalog?.image).toBe(
      updatedAlbumImg,
    );
    expect(queries.counts.catalogRevision).toBe(1);
  } finally {
    queries.restore();
  }
});

test('slimCatalog strips heavy metadata fields and optionally preserves duration_ms', () => {
  expect(slimCatalog(null)).toBeNull();
  const full: CatalogItem = {
    kind: 'track',
    id,
    name: 'Song',
    artist: 'Artist',
    album: 'Album',
    album_id: albumId,
    image,
    genres: ['indie'],
    release_date: '2024-05-01',
    release_date_precision: 'day',
    duration_ms: 215000,
    isrc: 'USRC17607839',
    artists: [{ id: artistId, name: 'Artist' }],
    source: 'spotify-api',
    recovered_at: '2026-09-08T12:00:00Z',
    fetched_at: '2026-09-09T12:00:00Z',
    overrides: { image },
    fields: {
      name: {
        source: 'spotify-api',
        fetched_at: '2026-09-09T12:00:00Z',
        status: 'supplied',
      },
    },
  };
  const slim = slimCatalog(full);
  expect(slim).toEqual({
    kind: 'track',
    id,
    name: 'Song',
    image,
    overrides: { image },
    fetched_at: '2026-09-09T12:00:00Z',
    recovered_at: '2026-09-08T12:00:00Z',
  });
  expect(slimCatalog(full, { includeDuration: true })).toEqual({
    kind: 'track',
    id,
    name: 'Song',
    image,
    overrides: { image },
    fetched_at: '2026-09-09T12:00:00Z',
    recovered_at: '2026-09-08T12:00:00Z',
    duration_ms: 215000,
  });
});

test('list and report endpoints serialize slim catalog items while /api/entity top-level keeps full metadata', async () => {
  const db = memory();
  const track1 = '1'.repeat(22);
  const track2 = '2'.repeat(22);
  const track3 = '3'.repeat(22);
  const track4 = '4'.repeat(22);
  const track1Alt = '5'.repeat(22);
  const album1 = '6'.repeat(22);
  const artist1 = '7'.repeat(22);
  const img1 = 'https://i.scdn.co/image/slimtrack1';
  const imgAlbum = 'https://i.scdn.co/image/slimalbum1';
  const imgArtist = 'https://i.scdn.co/image/slimartist1';

  const makePlay = (ts: string, title: string, uriId: string, ms = 180000) => ({
    ts,
    ms_played: ms,
    master_metadata_track_name: title,
    master_metadata_album_artist_name: 'Artist One',
    master_metadata_album_album_name: 'Album One',
    spotify_track_uri: `spotify:track:${uriId}`,
  });

  importHistory(db, 'slim.json', [
    // Earlier plays for rediscovery (>=3 plays, absent > 90 days) & compare & journeys
    makePlay('2025-01-10T10:00:00Z', 'Song One', track1),
    makePlay('2025-01-11T10:00:00Z', 'Song One', track1),
    makePlay('2025-01-12T10:00:00Z', 'Song One', track1),
    makePlay('2025-01-10T10:04:00Z', 'Song One', track1Alt),
    makePlay('2025-01-10T10:08:00Z', 'Song Two', track2),
    makePlay('2025-01-10T10:12:00Z', 'Song Three', track3),
    makePlay('2025-01-10T10:16:00Z', 'Song Four', track4),
    // Later plays for compare & journeys (keep track1 away long enough for rediscovery by using track2-4 later)
    makePlay('2025-06-15T12:00:00Z', 'Song Two', track2),
    makePlay('2025-06-15T12:04:00Z', 'Song Three', track3),
    makePlay('2025-06-15T12:08:00Z', 'Song Four', track4),
    makePlay('2026-01-10T12:00:00Z', 'Song Two', track2),
    makePlay('2026-01-10T12:04:00Z', 'Song Three', track3),
    makePlay('2026-01-10T12:08:00Z', 'Song Four', track4),
  ]);

  const at = '2026-02-01T12:00:00Z';
  for (const [tid, title] of [
    [track1, 'Song One'],
    [track1Alt, 'Song One'],
    [track2, 'Song Two'],
    [track3, 'Song Three'],
    [track4, 'Song Four'],
  ] as const) {
    mergeCatalog(
      db,
      'track',
      tid,
      {
        name: title,
        artist: 'Artist One',
        album: 'Album One',
        album_id: album1,
        image: img1,
        genres: ['alt-rock'],
        release_date: '2024-01-15',
        release_date_precision: 'day',
        duration_ms: 205000,
        isrc: 'USRC10000001',
        artists: [{ id: artist1, name: 'Artist One' }],
      },
      'spotify-api',
      at,
    );
  }
  setImageOverride(db, 'track', track1, img1);
  mergeCatalog(
    db,
    'album',
    album1,
    {
      name: 'Album One',
      artist: 'Artist One',
      image: imgAlbum,
      genres: ['alt-rock'],
      release_date: '2024-01-15',
      release_date_precision: 'day',
      artists: [{ id: artist1, name: 'Artist One' }],
    },
    'spotify-api',
    at,
  );
  mergeCatalog(
    db,
    'artist',
    artist1,
    {
      name: 'Artist One',
      artist: 'Artist One',
      image: imgArtist,
      genres: ['alt-rock', 'shoegaze'],
    },
    'spotify-api',
    at,
  );

  const app = createApp(db, { publicUrl: 'http://localhost' });
  const getJson = async (path: string) => {
    const res = await app.handle(new Request(`http://localhost${path}`));
    expect(res.status).toBe(200);
    return res.json();
  };

  const forbiddenKeys = [
    'fields',
    'genres',
    'artists',
    'release_date',
    'release_date_precision',
    'isrc',
    'source',
  ] as const;

  const assertSlim = (
    cat: Record<string, unknown> | null | undefined,
    { expectDuration = false }: { expectDuration?: boolean } = {},
  ) => {
    expect(cat).toBeTruthy();
    for (const key of forbiddenKeys) {
      expect(key in cat!).toBe(false);
    }
    expect(cat!.kind).toBeTruthy();
    expect(cat!.id).toBeTruthy();
    expect(cat!.name).toBeTruthy();
    expect('image' in cat!).toBe(true);
    expect(cat!.fetched_at).toBe(at);
    expect(cat!.recovered_at).toBeTruthy();
    if (expectDuration) {
      expect(cat!.duration_ms).toBe(205000);
    } else {
      expect('duration_ms' in cat!).toBe(false);
    }
  };

  // 1. /api/report
  const report = await getJson('/api/report?range=all&timezone=UTC');
  assertSlim(report.tracks[0].catalog);
  assertSlim(report.artists[0].catalog);
  assertSlim(report.albums[0].catalog);
  const overriddenTrack = report.tracks.find(
    (t: { key: string }) => t.key === `spotify:track:${track1}`,
  );
  expect(overriddenTrack.catalog.overrides).toEqual({ image: img1 });

  // 2. /api/rankings
  for (const kind of ['tracks', 'artists', 'albums']) {
    const rankings = await getJson(
      `/api/rankings?range=all&timezone=UTC&kind=${kind}`,
    );
    assertSlim(rankings.items[0].catalog);
  }

  // 3. /api/history
  const history = await getJson('/api/history?range=all&timezone=UTC&limit=10');
  assertSlim(history.items[0].catalog, { expectDuration: true });

  // 4. /api/chapter-summary
  const chapterSummary = await getJson(
    '/api/chapter-summary?range=all&timezone=UTC',
  );
  assertSlim(chapterSummary.artists[0].catalog);

  // 5. /api/explore/compare
  const compare = await getJson(
    '/api/explore/compare?range=all&timezone=UTC&earlier_from=2025-01-01&earlier_to=2025-06-30&later_from=2025-07-01&later_to=2026-12-31',
  );
  assertSlim(compare.leaders[0].catalog);

  // 6. /api/explore/rediscovery
  const rediscovery = await getJson(
    '/api/explore/rediscovery?range=all&timezone=UTC',
  );
  assertSlim(rediscovery.items[0].catalog);

  // 7. /api/explore/journeys
  const journeys = await getJson(
    '/api/explore/journeys?range=all&timezone=UTC',
  );
  assertSlim(journeys.choices[0].catalog);
  assertSlim(journeys.journey.catalog);

  // 8. /api/explore/sessions
  const sessions = await getJson(
    '/api/explore/sessions?range=all&timezone=UTC',
  );
  assertSlim(sessions.album_runs.top[0].catalog);

  // 9. /api/track-groups (suggestions before join)
  const trackGroups = await getJson('/api/track-groups?all=1');
  expect(trackGroups.suggestions.length).toBeGreaterThan(0);
  assertSlim(trackGroups.suggestions[0].members[0].catalog);

  // Join the duplicate track group so /api/entity has grouping.members
  const joinRes = await app.handle(
    new Request('http://localhost/api/track-groups', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
      },
      body: JSON.stringify({
        revision: trackGroups.revision,
        groups: [
          {
            key: trackGroups.suggestions[0].key,
            members: trackGroups.suggestions[0].members.map(
              (m: { key: string }) => m.key,
            ),
          },
        ],
      }),
    }),
  );
  expect(joinRes.status).toBe(200);

  // 10. /api/entity (artist: top-level full, sub-lists slim)
  const artistEntity = await getJson(
    '/api/entity?range=all&timezone=UTC&kind=artist&key=artist%20one',
  );
  expect(artistEntity.catalog.genres).toEqual(['alt-rock', 'shoegaze']);
  expect(artistEntity.catalog.source).toBe('spotify-api');
  expect(artistEntity.catalog.fields).toBeTruthy();
  assertSlim(artistEntity.tracks[0].catalog);
  assertSlim(artistEntity.albums[0].catalog);

  // 11. /api/entity (track: top-level full, grouping.members slim)
  const trackEntity = await getJson(
    `/api/entity?range=all&timezone=UTC&kind=track&key=${encodeURIComponent(`spotify:track:${track1}`)}`,
  );
  expect(trackEntity.catalog.genres).toEqual(['alt-rock']);
  expect(trackEntity.catalog.release_date).toBe('2024-01-15');
  expect(trackEntity.catalog.release_date_precision).toBe('day');
  expect(trackEntity.catalog.isrc).toBe('USRC10000001');
  expect(trackEntity.catalog.source).toBe('spotify-api');
  expect(trackEntity.catalog.artists).toEqual([
    { id: artist1, name: 'Artist One' },
  ]);
  expect(trackEntity.catalog.fields).toBeTruthy();
  expect(trackEntity.grouping.members.length).toBe(2);
  assertSlim(trackEntity.grouping.members[0].catalog);
});

test('candidates sorts by album then ID, isolates returned arrays, and avoids composite key collisions', () => {
  const db = memory();
  const idNullB = 'b'.repeat(22);
  const idNullA = 'a'.repeat(22);
  const idAlphaB = 'd'.repeat(22);
  const idAlphaA = 'c'.repeat(22);
  const idZeta = 'e'.repeat(22);
  const idDelim1 = 'f'.repeat(22);
  const idDelim2 = 'g'.repeat(22);

  restoreCatalog(db, [
    cached('track', { id: idZeta, album: 'Zeta' }),
    cached('track', { id: idAlphaB, album: 'Alpha' }),
    cached('track', { id: idNullB, album: null }),
    cached('track', { id: idAlphaA, album: 'Alpha' }),
    cached('track', { id: idNullA, album: null }),
    cached('track', {
      id: idDelim1,
      name: 'Part:One',
      artist: 'Two',
      album: 'Album 1',
    }),
    cached('track', {
      id: idDelim2,
      name: 'Part',
      artist: 'One:Two',
      album: 'Album 2',
    }),
  ]);

  const catalog = createCatalog(db);
  const ordered = catalog.candidates('Song', 'Artist');
  expect(ordered.map((c) => c.id)).toEqual([
    idNullA,
    idNullB,
    idAlphaA,
    idAlphaB,
    idZeta,
  ]);

  // Mutating the returned array must not corrupt internal index state.
  ordered.pop();
  expect(catalog.candidates('Song', 'Artist').map((c) => c.id)).toEqual([
    idNullA,
    idNullB,
    idAlphaA,
    idAlphaB,
    idZeta,
  ]);

  // Composite key must not collide across delimiter boundaries.
  expect(catalog.candidates('Part:One', 'Two').map((c) => c.id)).toEqual([
    idDelim1,
  ]);
  expect(catalog.candidates('Part', 'One:Two').map((c) => c.id)).toEqual([
    idDelim2,
  ]);
  expect(catalog.candidates('Missing', 'Artist')).toEqual([]);
});

test('candidates updates cleanly across delta renames of track name, artist, and album', () => {
  const db = memory();
  const trackA = 'a'.repeat(22);
  const trackB = 'b'.repeat(22);

  // Seed enough records so single-item updates stay on the incremental delta path.
  const seed: CatalogItem[] = [
    cached('track', {
      id: trackA,
      name: 'Original Title',
      artist: 'Original Artist',
      album: 'Zeta Album',
    }),
    cached('track', {
      id: trackB,
      name: 'Original Title',
      artist: 'Original Artist',
      album: 'Beta Album',
    }),
  ];
  for (let i = 0; i < 8; i++) {
    seed.push(
      cached('track', {
        id: String(i + 1).padStart(22, '0'),
        name: `Filler ${i}`,
        artist: `Filler Artist ${i}`,
        album: `Filler Album ${i}`,
      }),
    );
  }
  restoreCatalog(db, seed);

  const catalog = createCatalog(db);
  expect(
    catalog.candidates('Original Title', 'Original Artist').map((c) => c.id),
  ).toEqual([trackB, trackA]);

  // 1. Update album label: trackA moves ahead of trackB in sort order.
  mergeCatalog(db, 'track', trackA, { album: 'Alpha Album' }, 'spotify-api');
  expect(
    catalog.candidates('Original Title', 'Original Artist').map((c) => c.id),
  ).toEqual([trackA, trackB]);

  // 2. Rename track title: old key no longer includes trackA; new key does.
  mergeCatalog(db, 'track', trackA, { name: 'Renamed Title' }, 'spotify-api');
  expect(
    catalog.candidates('Original Title', 'Original Artist').map((c) => c.id),
  ).toEqual([trackB]);
  expect(
    catalog.candidates('Renamed Title', 'Original Artist').map((c) => c.id),
  ).toEqual([trackA]);

  // 3. Rename artist: old (name, artist) bucket is removed; new bucket matches.
  mergeCatalog(
    db,
    'track',
    trackA,
    { artist: 'Renamed Artist' },
    'spotify-api',
  );
  expect(catalog.candidates('Renamed Title', 'Original Artist')).toEqual([]);
  expect(
    catalog.candidates('Renamed Title', 'Renamed Artist').map((c) => c.id),
  ).toEqual([trackA]);
});

test('deferred batch artist resolution preserves unstored album/track credits, stored album-first artists, and ambiguity', () => {
  const db = memory();
  const unstoredId = 'u'.repeat(22);
  const storedId = 's'.repeat(22);
  const ambigA = 'm'.repeat(22);
  const ambigB = 'n'.repeat(22);
  const ownerId = 'o'.repeat(22);
  const storedImage = 'https://i.scdn.co/image/storedartist';

  restoreCatalog(db, [
    // Albums sort before artists in exportCatalog (ORDER BY kind,id), exercising deferred resolution.
    cached('album', {
      id: '1'.repeat(22),
      name: 'Unstored Debut',
      artist: 'Unstored Album Name',
      artists: [{ id: unstoredId, name: 'Unstored Album Name' }],
    }),
    cached('track', {
      id: '2'.repeat(22),
      name: 'Unstored Single',
      artist: 'Unstored Track Name',
      album: 'Unstored Debut',
      album_id: '1'.repeat(22),
      artists: [{ id: unstoredId, name: 'Unstored Track Name' }],
    }),
    cached('album', {
      id: '3'.repeat(22),
      name: 'Stored Album One',
      artist: 'Stored Artist',
      artists: [{ id: storedId, name: 'Stored Alias Name' }],
    }),
    cached('album', {
      id: '4'.repeat(22),
      name: 'Stored Album Two',
      artist: 'Stored Artist',
      artists: [{ id: storedId, name: 'Stored Artist' }],
    }),
    cached('artist', {
      id: storedId,
      name: 'Stored Artist',
      artist: 'Stored Artist',
      album: null,
      album_id: null,
      image: storedImage,
      genres: ['indie'],
    }),
    cached('album', {
      id: '5'.repeat(22),
      name: 'Ambiguous Album',
      artist: 'Shared Name',
      artists: [{ id: ambigA, name: 'Shared Name' }],
    }),
    cached('track', {
      id: '6'.repeat(22),
      name: 'Ambiguous Track',
      artist: 'Shared Name',
      album: null,
      album_id: null,
      artists: [{ id: ambigB, name: 'Shared Name' }],
    }),
    cached('artist', {
      id: ownerId,
      name: 'Owner Selection Only',
      artist: 'Owner Selection Only',
      album: null,
      album_id: null,
      image: storedImage,
      source: 'owner-selection',
    }),
  ]);

  const catalog = createCatalog(db);

  // Unstored artist picks deterministic smallest ownerKey (album:... < track:...)
  // while keeping both credit aliases pointing to the synthetic record.
  const synthetic = catalog.artistById(unstoredId);
  expect(synthetic).toMatchObject({
    kind: 'artist',
    id: unstoredId,
    name: 'Unstored Album Name',
    image: null,
    genres: [],
  });
  expect(catalog.find('artist', 'Unstored Album Name', '')).toEqual(synthetic);
  expect(catalog.find('artist', 'Unstored Track Name', '')).toEqual(synthetic);

  // Stored artist credited on albums loaded before artist rows resolves to the stored item.
  const stored = catalog.artistById(storedId);
  expect(stored).toMatchObject({
    kind: 'artist',
    id: storedId,
    name: 'Stored Artist',
    image: storedImage,
    genres: ['indie'],
  });
  expect(catalog.find('artist', 'Stored Artist', '')).toEqual(stored);
  expect(catalog.find('artist', 'Stored Alias Name', '')).toEqual(stored);

  // Ambiguous alias stays unresolved while both targets remain accessible by ID and candidate search.
  expect(catalog.find('artist', 'Shared Name', '')).toBeNull();
  expect(catalog.artistById(ambigA)?.id).toBe(ambigA);
  expect(catalog.artistById(ambigB)?.id).toBe(ambigB);
  expect(
    catalog.artistCandidates(['Shared Name']).map((artist) => artist.id),
  ).toEqual([ambigA, ambigB]);

  // owner-selection artist remains reachable by ID but does not claim an alias.
  expect(catalog.artistById(ownerId)?.id).toBe(ownerId);
  expect(catalog.find('artist', 'Owner Selection Only', '')).toBeNull();
});

test('safeImage handles canonical Spotify CDN fast path and URL fallback normalization', () => {
  for (const canonical of [
    'https://i.scdn.co/image/ab67616d0000b273abc123',
    'https://image-cdn-fa.spotifycdn.com/image/ab67706c0000da84XYZ9',
    'https://image-cdn-ak.spotifycdn.com/image/0123456789abcdef',
  ]) {
    expect(safeImage(canonical)).toBe(canonical);
  }

  // Non-canonical but valid Spotify CDN URLs fall back to new URL() and normalize.
  expect(safeImage('https://I.SCDN.CO/image/AbC123')).toBe(
    'https://i.scdn.co/image/AbC123',
  );
  expect(safeImage('https://IMAGE-CDN-FA.SPOTIFYCDN.COM/image/xyz9')).toBe(
    'https://image-cdn-fa.spotifycdn.com/image/xyz9',
  );
  expect(safeImage('https://i.scdn.co/image/abc123?size=large&v=2#cover')).toBe(
    'https://i.scdn.co/image/abc123',
  );
  expect(safeImage('https://i.scdn.co:443/image/abc123')).toBe(
    'https://i.scdn.co/image/abc123',
  );
  expect(safeImage('  https://i.scdn.co/image/abc123  ')).toBe(
    'https://i.scdn.co/image/abc123',
  );

  // Unsafe hosts, schemes, ports, credentials, and invalid paths are rejected.
  for (const invalid of [
    null,
    undefined,
    123,
    '',
    'https://evil.spotifycdn.com/image/abc123',
    'https://i.scdn.co:8443/image/abc123',
    'http://i.scdn.co/image/abc123',
    'https://user@i.scdn.co/image/abc123',
    'https://i.scdn.co/image/abc123/extra',
    'https://i.scdn.co/image/abc_123',
    'https://i.scdn.co/image/',
  ]) {
    expect(safeImage(invalid)).toBeNull();
  }
});

test('validate timestamp fast path matches Date.parse across leap days, invalid calendar dates, and offsets', () => {
  const validTimestamps = [
    '2024-02-29T12:00:00Z',
    '2000-02-29T00:00:00.123Z',
    '2026-09-08T12:00:00.123456Z',
    '2026-09-08T12:00:00+02:00',
    '2026-09-08T12:00:00-05:30',
    '2026-04-30T23:59:59Z',
    'Sep 8, 2026 12:00:00 UTC',
  ];
  for (const ts of validTimestamps) {
    const validated = validate(
      cached('track', {
        recovered_at: ts,
        fetched_at: ts,
        fields: {
          name: { source: 'spotify-api', status: 'supplied', fetched_at: ts },
        },
      }),
    );
    expect(validated.recovered_at).toBe(ts);
    expect(validated.fetched_at).toBe(ts);
    expect(validated.fields?.name?.fetched_at).toBe(ts);
  }

  // Invalid calendar dates fall through to Date.parse() so behavior stays engine-identical.
  for (const edge of [
    '2026-02-29T12:00:00Z',
    '1900-02-29T12:00:00Z',
    '2026-04-31T12:00:00Z',
    '2026-13-01T00:00:00Z',
    '2026-01-32T00:00:00Z',
    '2026-01-01T25:00:00Z',
    'not-a-timestamp',
    '',
  ]) {
    const expectedValid = Number.isFinite(Date.parse(edge));
    if (expectedValid) {
      const validated = validate(
        cached('track', {
          recovered_at: edge,
          fetched_at: edge,
          fields: {
            name: {
              source: 'spotify-api',
              status: 'supplied',
              fetched_at: edge,
            },
          },
        }),
      );
      expect(validated.recovered_at).toBe(edge);
      expect(validated.fetched_at).toBe(edge);
      expect(validated.fields?.name?.fetched_at).toBe(edge);
    } else {
      expect(() => validate(cached('track', { recovered_at: edge }))).toThrow(
        'Invalid catalog record.',
      );
      const validated = validate(
        cached('track', {
          fetched_at: edge,
          fields: {
            name: {
              source: 'spotify-api',
              status: 'supplied',
              fetched_at: edge,
            },
          },
        }),
      );
      expect(validated.fetched_at).toBeUndefined();
      expect(validated.fields?.name?.fetched_at).toBeNull();
    }
  }
});

test('normalize and candidateName preserve exact NFC/NFKC semantics across ASCII and Unicode inputs', () => {
  const samples = [
    '',
    '  Simple ASCII Title 123!  ',
    '\tMixed CASE\n',
    'Cafe\u0301',
    'Caf\u00e9',
    '\uff21\uff32\uff34\uff29\uff33\uff34',
    '\ufb01nal\u00a0track',
    'Bj\u00f6rk',
  ];
  for (const sample of samples) {
    expect(normalize(sample)).toBe(
      sample.normalize('NFC').trim().toLowerCase(),
    );
    expect(candidateName(sample)).toBe(
      sample.normalize('NFKC').trim().toLowerCase(),
    );
  }
  expect(normalize('Cafe\u0301')).toBe(normalize('Caf\u00e9'));
  expect(candidateName('\uff21\uff32\uff34\uff29\uff33\uff34')).toBe('artist');
  expect(normalize('\uff21\uff32\uff34\uff29\uff33\uff34')).not.toBe('artist');
});

test('stored artists keep album/track credit aliases and clear stale contributors on delta arrival', () => {
  const db = memory();
  const storedId = 'r'.repeat(22);
  const delayedId = 'd'.repeat(22);
  const albumOneId = '7'.repeat(22);
  const trackOneId = '8'.repeat(22);
  const delayedAlbumId = '9'.repeat(22);
  const storedImage = 'https://i.scdn.co/image/storedcover1';
  const delayedImage = 'https://i.scdn.co/image/delayedcover2';

  restoreCatalog(db, [
    cached('album', {
      id: albumOneId,
      name: 'Credited Album',
      artist: 'Stored Main',
      artists: [{ id: storedId, name: 'Stored Album Alias' }],
    }),
    cached('track', {
      id: trackOneId,
      name: 'Credited Track',
      artist: 'Stored Main',
      album: 'Credited Album',
      album_id: albumOneId,
      artists: [{ id: storedId, name: 'Stored Track Alias' }],
    }),
    cached('artist', {
      id: storedId,
      name: 'Stored Main',
      artist: 'Stored Main',
      album: null,
      album_id: null,
      image: storedImage,
      genres: ['ambient'],
    }),
    cached('album', {
      id: delayedAlbumId,
      name: 'Delayed Album',
      artist: 'Delayed Credit Name',
      artists: [{ id: delayedId, name: 'Delayed Credit Name' }],
    }),
  ]);

  const catalog = createCatalog(db);

  // Stored artist keeps aliases from both album and track credits while resolving to the stored row.
  const stored = catalog.artistById(storedId);
  expect(stored).toMatchObject({
    id: storedId,
    name: 'Stored Main',
    image: storedImage,
    genres: ['ambient'],
  });
  expect(catalog.find('artist', 'Stored Main', '')).toEqual(stored);
  expect(catalog.find('artist', 'Stored Album Alias', '')).toEqual(stored);
  expect(catalog.find('artist', 'Stored Track Alias', '')).toEqual(stored);
  expect(
    catalog
      .artistCandidates(['Stored Album Alias', 'Stored Track Alias'])
      .map((a) => a.id),
  ).toEqual([storedId]);

  // Initially unstored artist resolves synthetically from its album credit.
  expect(catalog.artistById(delayedId)).toMatchObject({
    id: delayedId,
    name: 'Delayed Credit Name',
    image: null,
  });

  // Real artist arrives via delta sync, upgrading both canonical and credit aliases.
  mergeCatalog(
    db,
    'artist',
    delayedId,
    { name: 'Delayed Canonical', image: delayedImage, genres: ['jazz'] },
    'spotify-api',
  );
  const resolved = catalog.artistById(delayedId);
  expect(resolved).toMatchObject({
    id: delayedId,
    name: 'Delayed Canonical',
    image: delayedImage,
    genres: ['jazz'],
  });
  expect(catalog.find('artist', 'Delayed Canonical', '')).toEqual(resolved);
  expect(catalog.find('artist', 'Delayed Credit Name', '')).toEqual(resolved);

  // Replacing the album credit later cleans up the old alias without affecting the stored artist.
  mergeCatalog(
    db,
    'album',
    delayedAlbumId,
    { artists: [{ id: storedId, name: 'Stored Main' }] },
    'spotify-api',
  );
  expect(catalog.artistById(delayedId)).toEqual(resolved);
  expect(catalog.find('artist', 'Delayed Canonical', '')).toEqual(resolved);
  expect(catalog.find('artist', 'Delayed Credit Name', '')).toBeNull();
});

test('rejected artwork URLs do not block album cover recovery or count as artwork, while explicit hiding is respected', () => {
  const rejectedUrl = 'https://evil.example/cover.png';
  const validCover = 'https://i.scdn.co/image/validcover123';
  const rejectedAlbumId = '1'.repeat(22);
  const validTrackId = '2'.repeat(22);
  const rejectedTrackId = '3'.repeat(22);
  const hiddenAlbumId = '4'.repeat(22);
  const hiddenAlbumTrackId = '5'.repeat(22);

  // validate() drops rejected overrides.image instead of turning it into explicit hiding,
  // while preserving explicit null hiding and valid Spotify CDN overrides.
  const rejectedOverrideItem = validate(
    cached('album', {
      id: rejectedAlbumId,
      image: rejectedUrl,
      overrides: { image: rejectedUrl },
    }),
  );
  expect(rejectedOverrideItem.image).toBeNull();
  expect(rejectedOverrideItem.overrides).toBeUndefined();

  const explicitHiddenItem = validate(
    cached('album', {
      id: hiddenAlbumId,
      image: validCover,
      overrides: { image: null },
    }),
  );
  expect(explicitHiddenItem.overrides).toEqual({ image: null });

  const validOverrideItem = validate(
    cached('album', {
      id: rejectedAlbumId,
      image: null,
      overrides: { image: 'https://I.SCDN.CO/image/ManualCover1?size=lg' },
    }),
  );
  expect(validOverrideItem.overrides).toEqual({
    image: 'https://i.scdn.co/image/ManualCover1',
  });

  // Track with only a rejected image/override must not activate trackArtworkIndex.
  const rejectedOnlyDb = memory();
  restoreCatalog(rejectedOnlyDb, [
    cached('track', {
      id: rejectedTrackId,
      name: 'Rejected Song',
      artist: 'Rejected Artist',
      album: 'Rejected Album',
      album_id: null,
      image: rejectedUrl,
      overrides: { image: rejectedUrl },
    }),
  ]);
  const rejectedOnlyCatalog = createCatalog(rejectedOnlyDb);
  expect(rejectedOnlyCatalog.trackArtworkIndex().hasTrackArtwork).toBe(false);
  expect(
    rejectedOnlyCatalog
      .trackArtworkIndex()
      .trackWithArtwork(
        'Rejected Song',
        'Rejected Artist',
        `spotify:track:${rejectedTrackId}`,
      ),
  ).toBeNull();

  // An album with a rejected image/override still recovers its cover from a saved track
  // (even if that track also carried a rejected override), while explicit hiding blocks recovery.
  const db = memory();
  restoreCatalog(db, [
    cached('album', {
      id: rejectedAlbumId,
      name: 'Recovered Album',
      artist: 'Artist One',
      image: rejectedUrl,
      overrides: { image: rejectedUrl },
    }),
    cached('track', {
      id: validTrackId,
      name: 'Track One',
      artist: 'Artist One',
      album: 'Recovered Album',
      album_id: rejectedAlbumId,
      image: validCover,
      overrides: { image: rejectedUrl },
    }),
    cached('album', {
      id: hiddenAlbumId,
      name: 'Hidden Album',
      artist: 'Artist Two',
      image: null,
      overrides: { image: null },
    }),
    cached('track', {
      id: hiddenAlbumTrackId,
      name: 'Track Two',
      artist: 'Artist Two',
      album: 'Hidden Album',
      album_id: hiddenAlbumId,
      image: validCover,
    }),
  ]);

  const catalog = createCatalog(db);
  expect(catalog.albumArtwork('Recovered Album', 'Artist One')).toEqual({
    image: validCover,
    source_track_id: validTrackId,
  });
  expect(catalog.albumArtwork('Hidden Album', 'Artist Two')).toBeNull();

  // Explicit hiding applied via setImageOverride blocks album cover recovery and
  // indexes the explicitly hidden track override.
  setImageOverride(db, 'album', rejectedAlbumId, null);
  expect(catalog.albumArtwork('Recovered Album', 'Artist One')).toBeNull();

  setImageOverride(db, 'track', validTrackId, null);
  const hiddenTrack = catalog
    .trackArtworkIndex()
    .trackWithArtwork(
      'Track One',
      'Artist One',
      `spotify:track:${validTrackId}`,
    );
  expect(hiddenTrack?.id).toBe(validTrackId);
  expect(hiddenTrack?.overrides).toEqual({ image: null });
});

test('lookup rejects unsanitized invalid artwork URLs and recovers album covers unless explicitly hidden', () => {
  const rejectedUrl = 'https://evil.example/cover.png';
  const validCover = 'https://i.scdn.co/image/validcover456';
  const rejectedOnlyTrackId = '6'.repeat(22);
  const rejectedAlbumId = '7'.repeat(22);
  const validTrackId = '8'.repeat(22);
  const hiddenAlbumId = '9'.repeat(22);
  const hiddenAlbumTrackId = 'a'.repeat(22);
  const hiddenTrackId = 'b'.repeat(22);

  // Bypass validate() by stubbing exportCatalog so lookup receives unsanitized rejected URLs directly.
  const rejectedOnlyDb = memory();
  const rejectedOnlySpy = spyOn(
    catalogStorage,
    'exportCatalog',
  ).mockReturnValue([
    cached('track', {
      id: rejectedOnlyTrackId,
      name: 'Unsanitized Rejected Track',
      artist: 'Unsanitized Artist',
      album: 'Unsanitized Rejected Album',
      album_id: null,
      image: rejectedUrl,
    }),
  ]);
  try {
    const rejectedOnlyCatalog = createCatalog(rejectedOnlyDb);
    expect(rejectedOnlyCatalog.trackArtworkIndex().hasTrackArtwork).toBe(false);
    expect(
      rejectedOnlyCatalog
        .trackArtworkIndex()
        .trackWithArtwork(
          'Unsanitized Rejected Track',
          'Unsanitized Artist',
          `spotify:track:${rejectedOnlyTrackId}`,
        ),
    ).toBeNull();
    expect(
      rejectedOnlyCatalog.albumArtwork(
        'Unsanitized Rejected Album',
        'Unsanitized Artist',
      ),
    ).toBeNull();
  } finally {
    rejectedOnlySpy.mockRestore();
  }

  // Album carrying an unsanitized rejected URL must still recover its cover from a saved track,
  // unless the album is explicitly hidden via overrides: { image: null }.
  const db = memory();
  const recoverySpy = spyOn(catalogStorage, 'exportCatalog').mockReturnValue([
    cached('album', {
      id: rejectedAlbumId,
      name: 'Unsanitized Recovered Album',
      artist: 'Artist One',
      image: rejectedUrl,
    }),
    cached('track', {
      id: validTrackId,
      name: 'Track One',
      artist: 'Artist One',
      album: 'Unsanitized Recovered Album',
      album_id: rejectedAlbumId,
      image: validCover,
    }),
    cached('album', {
      id: hiddenAlbumId,
      name: 'Unsanitized Hidden Album',
      artist: 'Artist Two',
      image: rejectedUrl,
      overrides: { image: null },
    }),
    cached('track', {
      id: hiddenAlbumTrackId,
      name: 'Track Two',
      artist: 'Artist Two',
      album: 'Unsanitized Hidden Album',
      album_id: hiddenAlbumId,
      image: validCover,
    }),
    cached('track', {
      id: hiddenTrackId,
      name: 'Explicitly Hidden Track',
      artist: 'Artist Three',
      album: 'Hidden Track Album',
      album_id: null,
      image: rejectedUrl,
      overrides: { image: null },
    }),
  ]);
  try {
    const catalog = createCatalog(db);
    expect(
      catalog.albumArtwork('Unsanitized Recovered Album', 'Artist One'),
    ).toEqual({
      image: validCover,
      source_track_id: validTrackId,
    });
    expect(
      catalog.albumArtwork('Unsanitized Hidden Album', 'Artist Two'),
    ).toBeNull();
    expect(
      catalog
        .trackArtworkIndex()
        .trackWithArtwork(
          'Explicitly Hidden Track',
          'Artist Three',
          `spotify:track:${hiddenTrackId}`,
        )?.overrides,
    ).toEqual({ image: null });
  } finally {
    recoverySpy.mockRestore();
  }
});
