import { afterEach, expect, test } from 'bun:test';
import { importHistory } from '../../src/server/importer';
import { createArtists } from '../../src/server/artists';
import { mergeCatalog } from '../../src/server/catalog';
import { createApp } from '../../src/server/http';
import type { GlobalSearchResponse } from '../../src/shared/search';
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
      image: 'https://i.scdn.co/image/ab6761610000e5eb1111111111111111',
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
      image: 'https://i.scdn.co/image/ab67616d0000b2732222222222222222',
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
      image: 'https://i.scdn.co/image/ab67616d0000b2733333333333333333',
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
      image: 'https://i.scdn.co/image/ab6761610000e5eb1111111111111111',
    },
  });
  expect(body.tracks[0]).toMatchObject({
    name: 'Khruangbin Song 1',
    count: 2,
    catalog: {
      image: 'https://i.scdn.co/image/ab67616d0000b2732222222222222222',
    },
  });
  expect(body.albums[0]).toMatchObject({
    name: 'Khruangbin Album 1',
    count: 2,
    album_artwork: {
      image: 'https://i.scdn.co/image/ab67616d0000b2732222222222222222',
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
