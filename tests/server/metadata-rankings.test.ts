import { afterEach, expect, test } from 'bun:test';
import { openDatabase, readState } from '../../src/server/database';
import {
  closeDatabases,
  filters,
  memory,
  onBeforeDatabaseClose,
  uri,
} from './fixtures/database';
import { createCountingCatalog } from './fixtures/instrumentation';
import { importHistory } from '../../src/server/importer';
import { createAnalytics } from '../../src/server/analytics';
import { parseRankingRequest } from '../../src/server/analytics/rankings';
import { calculationFor } from '../../src/server/analytics-cache/request';
import {
  createMetadataRankings,
  releaseYear,
} from '../../src/server/metadata-rankings';
import { createListeningStories } from '../../src/server/listening-stories';
import {
  genreAllocator,
  unknownGenre,
} from '../../src/server/genre-attribution';
import { createArtists } from '../../src/server/artists';
import {
  createCatalog,
  ingestSpotifyCatalog,
  mergeCatalog,
} from '../../src/server/catalog';
import { addExclusion } from '../../src/server/exclusions';
import { createApp } from '../../src/server/http';
import type { MetadataRankingKind } from '../../src/shared/rankings';
import type {
  DecadeRankingPage,
  GenreRankingPage,
} from '../../src/shared/metadata-rankings';

afterEach(closeDatabases);
const base = 'http://127.0.0.1:3005';
const id = (n: number, prefix = '') =>
  prefix + String(n).padStart(22 - prefix.length, '0');
let minute = 0;
/** One counted music listen; every call lands on its own minute. */
const play = (
  n: number,
  artist = 'Artist ' + n,
  extra: Record<string, unknown> = {},
) => ({
  ts: new Date(Date.UTC(2025, 0, 1) + minute++ * 600000).toISOString(),
  ms_played: 120000,
  master_metadata_track_name: 'Song ' + n,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: 'Album ' + n,
  spotify_track_uri: uri(n),
  skipped: false,
  ...extra,
});
const episode = {
  ts: '2025-02-01T10:00:00Z',
  ms_played: 600000,
  episode_name: 'Episode',
  episode_show_name: 'Show',
  spotify_episode_uri: 'spotify:episode:' + 'e'.repeat(22),
};
const request = <K extends MetadataRankingKind>(
  kind: K,
  search = '',
  offset = 0,
  limit = 50,
) => ({
  ...parseRankingRequest(
    new URLSearchParams({
      kind,
      offset: String(offset),
      limit: String(limit),
      search,
    }),
  ),
  kind,
});
function lists(db: ReturnType<typeof openDatabase>) {
  const analytics = createAnalytics(db);
  const rankings = createMetadataRankings(db, analytics);
  return {
    analytics,
    genres: (query = '', ...page: [string?, number?, number?]) =>
      rankings(filters(query), request('genres', ...page)) as GenreRankingPage,
    decades: (query = '', ...page: [string?, number?, number?]) =>
      rankings(
        filters(query),
        request('decades', ...page),
      ) as DecadeRankingPage,
  };
}
const artist = (n: number, name: string, genres: string[]) =>
  mergeCatalog(db(), 'artist', id(n, 'a'), { name, genres }, 'spotify-api');
let current: ReturnType<typeof openDatabase>;
const db = () => current;
/** A saved track on a saved album, as the Spotify catalog supplies them. */
const savedTrack = (
  n: number,
  release: string | null,
  precision: string | null = 'day',
  artists = [{ id: id(n, 'a'), name: 'Artist ' + n }],
  album = n,
) =>
  ingestSpotifyCatalog(db(), 'track', {
    id: id(n),
    name: 'Song ' + n,
    artists,
    album: {
      id: id(album, 'b'),
      name: 'Album ' + album,
      artists,
      ...(release === null
        ? {}
        : { release_date: release, release_date_precision: precision }),
    },
  });

/**
 * Eleven music listens and one episode:
 * Alpha (rock, pop) ×4 · Beta (rock) ×2 · Gamma (not in the catalog) ×3 ·
 * a Delta track credited to Delta (jazz) and Echo (no genres) ×2.
 */
function genreArchive() {
  current = memory();
  importHistory(current, 'history.json', [
    ...[1, 1, 1, 1].map((n) => play(n, 'Alpha')),
    play(2, 'Beta'),
    play(2, 'Beta', { ms_played: 60000 }),
    ...[3, 3, 3].map((n) => play(n, 'Gamma')),
    play(4, 'Delta'),
    play(4, 'Delta'),
    episode,
  ]);
  // Tags are trimmed, lower-cased and counted once.
  artist(1, 'Alpha', ['Rock', ' pop ', 'rock']);
  artist(2, 'Beta', ['rock']);
  artist(4, 'Delta', ['jazz']);
  savedTrack(4, '2001-05-01', 'day', [
    { id: id(4, 'a'), name: 'Delta' },
    { id: id(5, 'a'), name: 'Echo' },
  ]);
  return current;
}

test('genres split each listen among its artists and their tags, and keep Unknown apart', () => {
  const { genres } = lists(genreArchive());
  const page = genres();
  expect(page).toMatchObject({
    kind: 'genres',
    total: 3,
    offset: 0,
    limit: 50,
  });
  expect(
    page.items.map((item) => [
      item.rank,
      item.key,
      item.name,
      item.count,
      item.measured_ms,
      item.artist_count,
      item.share,
    ]),
  ).toEqual([
    // Alpha's four listens give half each to rock and pop; Beta's two are rock.
    [1, 'genre:rock', 'rock', 4, 4 * 60000 + 180000, 2, 0.3636],
    [2, 'genre:pop', 'pop', 2, 240000, 1, 0.1818],
    // Each Delta listen is half Delta (jazz) and half Echo (no genres).
    [3, 'genre:jazz', 'jazz', 1, 120000, 1, 0.0909],
  ]);
  // Gamma has no catalog match and Echo no genres: 3 + 2 × ½ stay Unknown.
  expect(page.coverage).toEqual({
    music_events: 11,
    known_events: 7,
    unknown_events: 4,
    measured_ms: 11 * 120000 - 60000,
    unknown_measured_ms: 3 * 120000 + 120000,
  });
  // Nothing is spread: the genres and Unknown add up to the music listens.
  expect(
    page.items.reduce((sum, item) => sum + item.count, 0) +
      page.coverage.unknown_events,
  ).toBe(page.coverage.music_events);
  expect(page.items[0].artists).toEqual([
    {
      key: 'alpha',
      name: 'Alpha',
      artist: 'Alpha',
      count: 2,
      measured_ms: 240000,
      detail: true,
    },
    {
      key: 'beta',
      name: 'Beta',
      artist: 'Beta',
      count: 2,
      measured_ms: 180000,
      detail: true,
    },
  ]);
  expect(page.items[2].artists.map((leader) => leader.name)).toEqual(['Delta']);
  expect(page.items[0]).toMatchObject({
    measured_events: 4,
    estimated_ms: 0,
    estimated_events: 0,
  });
});

test('the Genres ranking and Stories count the same allocation', () => {
  const db = genreArchive();
  const { analytics, genres } = lists(db);
  const [month] = createListeningStories(db, analytics)(filters()).months;
  const page = genres();
  for (const item of page.items)
    expect(month.genres.find((genre) => genre.key === item.key)).toMatchObject({
      events: item.count,
      measured_ms: item.measured_ms,
    });
  expect(month.genres.find((genre) => genre.key === 'unknown')?.events).toBe(
    page.coverage.unknown_events,
  );
  expect(month.genre_coverage).toBeCloseTo(
    page.coverage.known_events / page.coverage.music_events,
  );
});

test('genre search, paging and true ranks', () => {
  const { genres } = lists(genreArchive());
  expect(genres('', ' PO ')).toMatchObject({
    total: 1,
    items: [{ name: 'pop', rank: 2 }],
  });
  expect(genres('', 'o').items.map((item) => item.name)).toEqual([
    'rock',
    'pop',
  ]);
  // Artist names are not genre names.
  expect(genres('', 'alpha')).toMatchObject({ total: 0, items: [] });
  const second = genres('', '', 1, 1);
  expect(second).toMatchObject({ total: 3, offset: 1, limit: 1 });
  expect(second.items.map((item) => [item.name, item.rank])).toEqual([
    ['pop', 2],
  ]);
  expect(genres('', '', 50)).toMatchObject({ total: 3, items: [] });
  // The coverage describes the selection, not the page or the search.
  expect(genres('', 'nothing').coverage).toEqual(genres().coverage);
});

test('genres follow exclusions, filters and artist groups, and are music only', () => {
  const db = genreArchive();
  const { genres } = lists(db);
  const counts = (query = '') =>
    Object.fromEntries(
      genres(query).items.map((item) => [item.name, item.count]),
    );
  // Beta's second listen is under the minimum duration.
  expect(counts('&minimum_ms=30000')).toEqual({ rock: 4, pop: 2, jazz: 1 });
  expect(genres('&minimum_ms=30000').coverage.music_events).toBe(11);
  expect(
    counts('&minimum_ms=30000&range=custom&from=2025-01-01&to=2025-01-01'),
  ).toEqual(counts('&minimum_ms=30000'));
  expect(genres('&range=custom&from=2024-01-01&to=2024-12-31')).toMatchObject({
    total: 0,
    items: [],
    coverage: { music_events: 0, known_events: 0, unknown_events: 0 },
  });
  // The episode is never counted: all content keeps the music listens only,
  // and a podcast filter is read as the music of the same period settings.
  expect(genres('&content=all')).toEqual(genres());
  expect(genres('&content=podcast')).toEqual(genres());
  addExclusion(db, { kind: 'artist', key: 'alpha' });
  expect(counts()).toEqual({ rock: 2, jazz: 1 });
  expect(genres().coverage).toMatchObject({
    music_events: 7,
    known_events: 3,
    unknown_events: 4,
  });
  // Grouping Gamma with Beta: the group is one artist entry. Its name has no
  // unambiguous catalog match, so nothing is inferred from the members' names…
  const artists = createArtists(db);
  const group = artists.group({
    key: 'beta',
    revision: artists.configuration('beta').revision,
    name: 'The Betas',
    members: ['beta', 'gamma'],
  });
  expect(counts()).toEqual({ jazz: 1 });
  expect(genres().coverage.unknown_events).toBe(6);
  // …until the owner chooses the group's profile: all five listens are rock.
  artists.profile({
    key: group.key,
    revision: artists.configuration(group.key).revision,
    id: id(2, 'a'),
  });
  expect(counts()).toEqual({ rock: 5, jazz: 1 });
  expect(genres().items[0]).toMatchObject({
    artist_count: 1,
    artists: [{ key: group.key, name: 'The Betas', count: 5 }],
  });
});

/**
 * Song 1 (1999-12-31) ×3 · Song 2 (2000, year only) ×2 · Song 3 (1994-07) ·
 * Song 4 saved without a date · Song 5 not saved · Song 6 dated 0000.
 */
function decadeArchive() {
  current = memory();
  importHistory(current, 'history.json', [
    ...[1, 1, 1, 2, 2, 3, 4, 5, 6].map((n) => play(n)),
    play(3, 'Artist 3', { master_metadata_album_album_name: null }),
    episode,
  ]);
  savedTrack(1, '1999-12-31');
  savedTrack(2, '2000', 'year');
  savedTrack(3, '1994-07', 'month');
  savedTrack(4, null);
  savedTrack(6, '0000', 'year');
  return current;
}

test('decades group listens by saved release year, with Unknown kept apart', () => {
  expect(
    ['1999-12-31', '2000', '1994-07', '0000', '', null, undefined, 'soon'].map(
      releaseYear,
    ),
  ).toEqual([1999, 2000, 1994, null, null, null, null, null]);
  const { decades } = lists(decadeArchive());
  const page = decades();
  expect(page).toMatchObject({ kind: 'decades', total: 2 });
  expect(
    page.items.map((item) => [
      item.rank,
      item.key,
      item.name,
      item.count,
      item.measured_ms,
      item.album_count,
      item.album_events,
      item.share,
    ]),
  ).toEqual([
    // 1999 and 2000 fall on different sides of the decade boundary.
    [1, 'decade:1990', '1990s', 5, 600000, 2, 5, 0.5],
    [2, 'decade:2000', '2000s', 2, 240000, 1, 2, 0.2],
  ]);
  expect(page.items[0].years).toEqual([
    { year: 1994, count: 2, measured_ms: 240000 },
    { year: 1999, count: 3, measured_ms: 360000 },
  ]);
  // Year-only precision is enough for a decade and a year.
  expect(page.items[1].years).toEqual([
    { year: 2000, count: 2, measured_ms: 240000 },
  ]);
  // No saved date, no saved track, and the provider's 0000 are all Unknown.
  expect(page.coverage).toEqual({
    music_events: 10,
    known_events: 7,
    unknown_events: 3,
    measured_ms: 1200000,
    unknown_measured_ms: 360000,
  });
  expect(page.items[0].albums).toEqual([
    {
      key: 'artist 1:album 1',
      name: 'Album 1',
      artist: 'Artist 1',
      count: 3,
      measured_ms: 360000,
      detail: true,
    },
    // One record names no album: it joins the album saved with its track.
    {
      key: 'artist 3:album 3',
      name: 'Album 3',
      artist: 'Artist 3',
      count: 2,
      measured_ms: 240000,
      detail: true,
    },
  ]);
});

test('the saved track date wins; the album dates a listen only when the track has none', () => {
  current = memory();
  importHistory(current, 'history.json', [
    play(1),
    // Song 8 is not saved, but its record names the saved Album 7.
    play(8, 'Artist 7', { master_metadata_album_album_name: 'Album 7' }),
    // No album in the record and no saved track: nothing dates this listen.
    play(9, 'Artist 7', { master_metadata_album_album_name: null }),
    // Saved, dated, but the standard export names no album.
    play(7, 'Artist 7', { master_metadata_album_album_name: null }),
  ]);
  savedTrack(1, '2000-01-01');
  // The track's own date disagrees with its album record.
  mergeCatalog(
    current,
    'track',
    id(1),
    { release_date: '1999', release_date_precision: 'year' },
    'spotify-api',
  );
  savedTrack(7, '1985-03-02');
  const { decades } = lists(current);
  const page = decades();
  expect(page.items.map((item) => [item.name, item.count])).toEqual([
    ['1980s', 2],
    ['1990s', 1],
  ]);
  expect(page.coverage).toMatchObject({ known_events: 3, unknown_events: 1 });
  expect(page.items[0].albums).toEqual([
    {
      key: 'artist 7:album 7',
      name: 'Album 7',
      artist: 'Artist 7',
      count: 2,
      measured_ms: 240000,
      detail: true,
    },
  ]);
  // Without a record naming the album there are no album details to open.
  addExclusion(current, { kind: 'track', key: uri(8) });
  expect(decades().items[0]).toMatchObject({
    count: 1,
    album_count: 1,
    albums: [{ name: 'Album 7', count: 1, detail: false }],
  });
});

test('decade search, paging, filters and exclusions', () => {
  const db = decadeArchive();
  const { decades } = lists(db);
  expect(decades('', '1990S').items.map((item) => item.name)).toEqual([
    '1990s',
  ]);
  // A release year finds its decade and keeps the decade's true rank.
  expect(decades('', '2000')).toMatchObject({
    total: 1,
    items: [{ name: '2000s', rank: 2 }],
  });
  expect(decades('', '1995')).toMatchObject({ total: 0, items: [] });
  expect(decades('', '', 1, 1).items.map((item) => item.name)).toEqual([
    '2000s',
  ]);
  expect(decades('&content=audiobook')).toEqual(decades());
  expect(decades('&content=all')).toEqual(decades());
  addExclusion(db, { kind: 'track', key: uri(1) });
  expect(decades().items.map((item) => [item.name, item.count])).toEqual([
    ['1990s', 2],
    ['2000s', 2],
  ]);
  expect(decades().coverage).toMatchObject({
    music_events: 7,
    known_events: 4,
    unknown_events: 3,
  });
});

test('a catalog change alone changes both lists, in the service and over HTTP', async () => {
  current = memory();
  importHistory(current, 'history.json', [play(1), play(1), play(2)]);
  const { genres, decades, analytics } = lists(current);
  const app = createApp(current, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());
  const get = async (kind: string) => {
    const response = await app.handle(
      new Request(base + '/api/rankings?kind=' + kind),
    );
    expect(response.status).toBe(200);
    return response.json();
  };
  const empty = {
    total: 0,
    items: [],
    coverage: { music_events: 3, known_events: 0, unknown_events: 3 },
  };
  // No catalog at all: empty lists, every listen Unknown, nothing fabricated.
  for (const page of [genres(), decades()]) expect(page).toMatchObject(empty);
  expect(await get('genres')).toMatchObject(empty);
  expect(await get('decades')).toMatchObject(empty);
  const tracks = await get('tracks');
  const report = analytics.dashboard(filters());
  const archive = readState(current, 'revision');

  artist(1, 'Artist 1', ['shoegaze']);
  savedTrack(1, '1991-11-04');
  expect(readState(current, 'revision')).toBe(archive);
  const named = [{ name: 'shoegaze', count: 2, rank: 1 }];
  const dated = [{ name: '1990s', count: 2, rank: 1 }];
  expect(genres().items).toMatchObject(named);
  expect(decades().items).toMatchObject(dated);
  expect((await get('genres')).items).toMatchObject(named);
  expect((await get('decades')).items).toMatchObject(dated);

  // New genres and a corrected date for the same artist and track.
  artist(1, 'Artist 1', ['dream pop', 'shoegaze']);
  mergeCatalog(
    current,
    'track',
    id(1),
    { release_date: '2011-11-04', release_date_precision: 'day' },
    'spotify-api',
  );
  expect(readState(current, 'revision')).toBe(archive);
  for (const page of [genres(), await get('genres')])
    expect(
      page.items.map((item: { name: string; count: number }) => [
        item.name,
        item.count,
      ]),
    ).toEqual([
      ['dream pop', 1],
      ['shoegaze', 1],
    ]);
  for (const page of [decades(), await get('decades')])
    expect(page.items).toMatchObject([{ name: '2010s', count: 2 }]);
  // The record-based rankings and the report never moved.
  const decorated = await get('tracks');
  expect(
    decorated.items.map(({ catalog, ...item }: { catalog: unknown }) => {
      void catalog;
      return item;
    }),
  ).toEqual(
    tracks.items.map(({ catalog, ...item }: { catalog: unknown }) => {
      void catalog;
      return item;
    }),
  );
  expect(analytics.dashboard(filters())).toEqual(report);
  expect(report).not.toHaveProperty('genres');
  expect(report).not.toHaveProperty('decades');
  // An archive change still drops the retained lists.
  addExclusion(current, { kind: 'track', key: uri(1) });
  expect(genres()).toMatchObject({
    total: 0,
    coverage: { music_events: 1, unknown_events: 1 },
  });
});

test('metadata ranking requests are validated and stamped with the catalog', async () => {
  const calculation = (query: string) =>
    calculationFor(new URL('/api/rankings?' + query, base));
  for (const kind of ['genres', 'decades'])
    expect(calculation('kind=' + kind)).toMatchObject({
      kind: '/api/rankings',
      catalog: true,
      clock: false,
    });
  expect(calculation('kind=genres&range=28d')?.clock).toBe(true);
  expect(calculation('kind=genres&search=%20ROCK ')?.query).toBe(
    calculation('search=rock&kind=genres&offset=0&limit=50')?.query,
  );
  const app = createApp(memory(), { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());
  for (const [query, message] of [
    ['kind=genre', 'Invalid ranking kind.'],
    ['kind=genres&limit=101', 'Invalid pagination.'],
    ['kind=decades&offset=-1', 'Invalid pagination.'],
    ['kind=genres&search=' + 'a'.repeat(101), 'Ranking search is too long.'],
  ]) {
    const response = await app.handle(
      new Request(base + '/api/rankings?' + query),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: message });
  }
  // The record-based engine never serves, and so never retains, these kinds.
  expect(() =>
    createAnalytics(memory()).rankings(filters(), request('genres')),
  ).toThrow('This ranking is counted from the saved catalog.');
});

test('decades handle URI tracks, local tracks, fallback album dates, and empty catalogs consistently', () => {
  current = memory();
  importHistory(current, 'history.json', [
    // URI track dated directly by track release_date (repeated to exercise URI cache).
    play(1, 'Artist 1'),
    play(1, 'Artist 1', { master_metadata_album_album_name: null }),
    // Local file URI (local:music: prefix) falling through to (artist, title) lookup.
    play(2, 'Artist 2', {
      master_metadata_album_album_name: null,
      spotify_track_uri: 'local:music:artist-2:song-2',
    }),
    // Undated URI track appearing under two different album names: each falls back to its own album.
    play(3, 'Artist 3', { master_metadata_album_album_name: 'Album 30' }),
    play(3, 'Artist 3', { master_metadata_album_album_name: 'Album 30' }),
    play(3, 'Artist 3', { master_metadata_album_album_name: 'Album 31' }),
    // Undated URI track with an album not in the catalog (stays Unknown).
    play(3, 'Artist 3', { master_metadata_album_album_name: 'Missing Album' }),
  ]);
  // Standard export listen (null URI) matching the same saved track by (artist, title).
  importHistory(current, 'StreamingHistory_music_0.json', [
    {
      endTime: '2025-01-02 10:00',
      msPlayed: 120000,
      trackName: 'Song 2',
      artistName: 'Artist 2',
    },
  ]);

  // Empty catalog: all listens stay Unknown with exact coverage totals.
  const { decades } = lists(current);
  expect(decades()).toMatchObject({
    kind: 'decades',
    total: 0,
    items: [],
    coverage: {
      music_events: 8,
      known_events: 0,
      unknown_events: 8,
      measured_ms: 8 * 120000,
      unknown_measured_ms: 8 * 120000,
    },
  });

  savedTrack(1, '1995-05-01');
  savedTrack(2, '2004-08-12');
  savedTrack(3, null);
  savedTrack(
    30,
    '1982-03-01',
    'day',
    [{ id: id(3, 'a'), name: 'Artist 3' }],
    30,
  );
  savedTrack(
    31,
    '1991-11-15',
    'day',
    [{ id: id(3, 'a'), name: 'Artist 3' }],
    31,
  );

  const page = decades();
  expect(
    page.items.map((item) => [
      item.rank,
      item.name,
      item.count,
      item.measured_ms,
      item.album_count,
      item.album_events,
    ]),
  ).toEqual([
    [1, '1990s', 3, 360000, 2, 3],
    [2, '1980s', 2, 240000, 1, 2],
    [3, '2000s', 2, 240000, 1, 2],
  ]);
  expect(page.items[0].years).toEqual([
    { year: 1991, count: 1, measured_ms: 120000 },
    { year: 1995, count: 2, measured_ms: 240000 },
  ]);
  expect(page.items[0].albums).toEqual([
    {
      key: 'artist 1:album 1',
      name: 'Album 1',
      artist: 'Artist 1',
      count: 2,
      measured_ms: 240000,
      detail: true,
    },
    {
      key: 'artist 3:album 31',
      name: 'Album 31',
      artist: 'Artist 3',
      count: 1,
      measured_ms: 120000,
      detail: true,
    },
  ]);
  expect(page.items[1].albums).toEqual([
    {
      key: 'artist 3:album 30',
      name: 'Album 30',
      artist: 'Artist 3',
      count: 2,
      measured_ms: 240000,
      detail: true,
    },
  ]);
  // Local track had no album on the observation, so it joins the track's saved album with detail: false.
  expect(page.items[2].albums).toEqual([
    {
      key: 'artist 2:album 2',
      name: 'Album 2',
      artist: 'Artist 2',
      count: 2,
      measured_ms: 240000,
      detail: false,
    },
  ]);
  expect(page.coverage).toEqual({
    music_events: 8,
    known_events: 7,
    unknown_events: 1,
    measured_ms: 8 * 120000,
    unknown_measured_ms: 120000,
  });
});

test('decades snapshots the catalog once instead of calling catalog.find per track', () => {
  current = memory();
  importHistory(current, 'history.json', [
    play(1),
    play(1),
    play(2),
    play(2),
    play(3, 'Artist 1', { master_metadata_album_album_name: 'Album 1' }),
    play(3, 'Artist 1', { master_metadata_album_album_name: 'Album 1' }),
  ]);

  // Empty catalog: snapshot is taken once and snapshot.find is never called.
  const { catalog: spyCatalog, counts, reset } = createCountingCatalog(current);

  const analytics = createAnalytics(current);
  const rankings = createMetadataRankings(
    current,
    analytics,
    Date.now,
    spyCatalog,
  );
  const emptyPage = rankings(
    filters(),
    request('decades'),
  ) as DecadeRankingPage;
  expect(emptyPage.items).toEqual([]);
  expect(emptyPage.coverage).toMatchObject({
    music_events: 6,
    known_events: 0,
    unknown_events: 6,
  });
  expect(counts.snapshot).toBe(1);
  expect(counts.directFind).toBe(0);
  expect(counts.snapshotFind).toBe(0);

  // Populated catalog: snapshot is called once, catalog.find 0 times, and
  // snapshot.find only once per distinct track (3) + fallback album (1).
  savedTrack(1, '1999-01-01');
  savedTrack(2, '2005-06-01');
  reset();
  const populatedPage = rankings(
    filters(),
    request('decades'),
  ) as DecadeRankingPage;
  expect(populatedPage.items.map((item) => [item.name, item.count])).toEqual([
    ['1990s', 4],
    ['2000s', 2],
  ]);
  expect(counts.snapshot).toBe(1);
  expect(counts.directFind).toBe(0);
  expect(counts.snapshotFind).toBe(4);

  // Fallback when a catalog stub omits snapshot(): falls back to catalog.find().
  const realCatalog = createCatalog(current);
  let stubFindCalls = 0;
  const stubWithoutSnapshot = {
    ...realCatalog,
    snapshot: undefined,
    find: (...args: Parameters<typeof realCatalog.find>) => {
      stubFindCalls++;
      return realCatalog.find(...args);
    },
  } as unknown as ReturnType<typeof createCatalog>;
  const fallbackRankings = createMetadataRankings(
    current,
    analytics,
    Date.now,
    stubWithoutSnapshot,
  );
  const fallbackPage = fallbackRankings(
    filters(),
    request('decades'),
  ) as DecadeRankingPage;
  expect(fallbackPage.items).toEqual(populatedPage.items);
  expect(stubFindCalls).toBe(4);
});

test('genreAllocator two-level cache preserves parity, reference identity, and edge cases', () => {
  current = memory();
  artist(1, 'Alpha', ['Rock', 'Pop']);
  artist(2, 'Beta', ['Jazz']);
  artist(3, 'Gamma', ['Ambient']);
  artist(4, 'a:b', ['Shoegaze']);
  artist(5, 'a', ['Dub']);
  savedTrack(1, '2020-01-01', 'day', [
    { id: id(1, 'a'), name: 'Alpha' },
    { id: id(2, 'a'), name: 'Beta' },
    { id: id(1, 'a'), name: 'Alpha' },
  ]);

  const realCatalog = createCatalog(current);
  let snapshotFindCalls = 0;
  const spyCatalog: ReturnType<typeof createCatalog> = {
    ...realCatalog,
    snapshot: () => {
      const snap = realCatalog.snapshot();
      return {
        ...snap,
        find: (...args) => {
          snapshotFindCalls++;
          return snap.find(...args);
        },
      };
    },
  };

  const profiles = new Map<string, string>([['gamma', id(3, 'a')]]);
  const allocate = genreAllocator(spyCatalog, profiles);

  // Non-music content returns unknownAllocation without touching the catalog.
  const podAlloc = allocate(
    {
      content_type: 'podcast',
      title: 'Ep 1',
      artist: 'Show',
      uri: 'spotify:episode:' + 'e'.repeat(22),
    },
    { key: 'show', name: 'Show' },
  );
  expect([...podAlloc.entries()]).toEqual([[unknownGenre, 1]]);
  expect(snapshotFindCalls).toBe(0);

  // Profiled artist bypasses track lookup and reuses artistIdAllocations map.
  const gammaRow = {
    content_type: 'music' as const,
    title: 'Track G',
    artist: 'Gamma',
    uri: uri(99),
  };
  const gammaFirst = allocate(gammaRow, { key: 'gamma', name: 'Gamma' });
  const gammaSecond = allocate(gammaRow, { key: 'gamma', name: 'Gamma' });
  expect(gammaSecond).toBe(gammaFirst);
  expect([...gammaFirst.entries()]).toEqual([['ambient', 1]]);
  expect(snapshotFindCalls).toBe(0);

  // Multi-credit track deduplicates credits and caches by (artist.key, uri).
  const collabRow = {
    content_type: 'music' as const,
    title: 'Song 1',
    artist: 'Alpha',
    uri: uri(1),
  };
  const collabFirst = allocate(collabRow, { key: 'alpha', name: 'Alpha' });
  const findsAfterFirst = snapshotFindCalls;
  const collabSecond = allocate(collabRow, { key: 'alpha', name: 'Alpha' });
  expect(collabSecond).toBe(collabFirst);
  expect(snapshotFindCalls).toBe(findsAfterFirst);
  expect([...collabFirst.entries()]).toEqual([
    ['rock', 0.25],
    ['pop', 0.25],
    ['jazz', 0.5],
  ]);

  // Null URI with empty title maps cleanly as an inner key and caches on repeat.
  const emptyTitleRow = {
    content_type: 'music' as const,
    title: '',
    artist: 'Alpha',
    uri: null,
  };
  const emptyFirst = allocate(emptyTitleRow, { key: 'alpha', name: 'Alpha' });
  const findsAfterEmpty = snapshotFindCalls;
  const emptySecond = allocate(emptyTitleRow, { key: 'alpha', name: 'Alpha' });
  expect(emptySecond).toBe(emptyFirst);
  expect(snapshotFindCalls).toBe(findsAfterEmpty);
  expect([...emptyFirst.entries()]).toEqual([
    ['rock', 0.5],
    ['pop', 0.5],
  ]);

  // Same artist with null URI and non-empty title uses a separate inner entry,
  // but shares the fallback allocation map reference.
  const namedFallbackRow = {
    content_type: 'music' as const,
    title: 'Unknown Track',
    artist: 'Alpha',
    uri: null,
  };
  const namedFallbackFirst = allocate(namedFallbackRow, {
    key: 'alpha',
    name: 'Alpha',
  });
  expect(namedFallbackFirst).toBe(emptyFirst);

  // Colon-containing artist keys never collide across the two-level cache.
  const colonA = allocate(
    { content_type: 'music', title: 'c', artist: 'a:b', uri: null },
    { key: 'a:b', name: 'a:b' },
  );
  const colonB = allocate(
    { content_type: 'music', title: 'b:c', artist: 'a', uri: null },
    { key: 'a', name: 'a' },
  );
  expect([...colonA.entries()]).toEqual([['shoegaze', 1]]);
  expect([...colonB.entries()]).toEqual([['dub', 1]]);
});

test('genres ranking matches Stories for null-uri and multi-credit listens', () => {
  current = memory();
  importHistory(current, 'history.json', [
    play(1, 'Alpha'),
    play(1, 'Alpha'),
    play(2, 'Beta', {
      spotify_track_uri: null,
      master_metadata_track_name: 'Unindexed Track',
    }),
    play(2, 'Beta', {
      spotify_track_uri: null,
      master_metadata_track_name: 'Unindexed Track',
    }),
  ]);
  artist(1, 'Alpha', ['rock', 'pop']);
  artist(2, 'Beta', ['jazz']);
  savedTrack(1, '2020-01-01', 'day', [
    { id: id(1, 'a'), name: 'Alpha' },
    { id: id(2, 'a'), name: 'Beta' },
  ]);

  const { analytics, genres } = lists(current);
  const page = genres();
  const [month] = createListeningStories(current, analytics)(filters()).months;

  expect(page.items.map((item) => [item.name, item.count])).toEqual([
    ['jazz', 3],
    ['pop', 0.5],
    ['rock', 0.5],
  ]);
  for (const item of page.items) {
    expect(month.genres.find((g) => g.key === item.key)).toMatchObject({
      events: item.count,
      measured_ms: item.measured_ms,
    });
  }
});

test('sort=measured_time reorders genres, decades, and expanded leaders by measured_ms', () => {
  current = memory();
  importHistory(current, 'history.json', [
    // Pop / 2020s: 3 short listens (300_000 ms) across Artist Short (2x 50s) and Artist Deep (1x 200s)
    play(1, 'Artist Short', {
      ms_played: 50000,
      master_metadata_album_album_name: 'Short EP',
    }),
    play(1, 'Artist Short', {
      ms_played: 50000,
      master_metadata_album_album_name: 'Short EP',
    }),
    play(2, 'Artist Deep', {
      ms_played: 200000,
      master_metadata_album_album_name: 'Deep LP',
    }),
    // Ambient / 1990s: 1 long listen (900_000 ms)
    play(3, 'Artist Ambient', {
      ms_played: 900000,
      master_metadata_album_album_name: 'Long Suite',
    }),
  ]);
  artist(1, 'Artist Short', ['pop']);
  artist(2, 'Artist Deep', ['pop']);
  artist(3, 'Artist Ambient', ['ambient']);
  savedTrack(1, '2021-01-01', 'day', [
    { id: id(1, 'a'), name: 'Artist Short' },
  ]);
  savedTrack(2, '2022-01-01', 'day', [{ id: id(2, 'a'), name: 'Artist Deep' }]);
  savedTrack(3, '1997-01-01', 'day', [
    { id: id(3, 'a'), name: 'Artist Ambient' },
  ]);

  const analytics = createAnalytics(current);
  const rankings = createMetadataRankings(current, analytics);
  const bySort = <K extends MetadataRankingKind>(
    kind: K,
    sort: 'events' | 'measured_time',
  ) =>
    rankings(filters(), {
      ...parseRankingRequest(new URLSearchParams({ kind, sort })),
      kind,
    });

  // Events order: pop first (3 listens), Artist Short first inside pop (2 listens).
  const genresByEvents = bySort('genres', 'events') as GenreRankingPage;
  expect(genresByEvents.items.map((item) => item.name)).toEqual([
    'pop',
    'ambient',
  ]);
  expect(genresByEvents.items[0].artists.map((a) => a.name)).toEqual([
    'Artist Short',
    'Artist Deep',
  ]);

  // Measured-time order: ambient first (900s), and Artist Deep first inside pop (200s vs 100s).
  const genresByTime = bySort('genres', 'measured_time') as GenreRankingPage;
  expect(genresByTime.items.map((item) => [item.rank, item.name])).toEqual([
    [1, 'ambient'],
    [2, 'pop'],
  ]);
  expect(genresByTime.items[1].artists.map((a) => a.name)).toEqual([
    'Artist Deep',
    'Artist Short',
  ]);

  // Decades: 2020s first by events, 1990s first by measured_time, and Deep LP first inside 2020s.
  const decadesByEvents = bySort('decades', 'events') as DecadeRankingPage;
  expect(decadesByEvents.items.map((item) => item.name)).toEqual([
    '2020s',
    '1990s',
  ]);
  expect(decadesByEvents.items[0].albums.map((a) => a.name)).toEqual([
    'Short EP',
    'Deep LP',
  ]);

  const decadesByTime = bySort('decades', 'measured_time') as DecadeRankingPage;
  expect(decadesByTime.items.map((item) => [item.rank, item.name])).toEqual([
    [1, '1990s'],
    [2, '2020s'],
  ]);
  expect(decadesByTime.items[1].albums.map((a) => a.name)).toEqual([
    'Deep LP',
    'Short EP',
  ]);

  expect(
    calculationFor(
      new URL('/api/rankings?kind=genres&sort=measured_time', base),
    )?.query,
  ).not.toBe(calculationFor(new URL('/api/rankings?kind=genres', base))?.query);
});

test('metadata sort=measured_time handles tiebreakers, unmeasured estimates, search, leader limit, and HTTP validation', async () => {
  current = memory();
  const recent = (
    n: number,
    artistName: string,
    albumName: string,
    durationMs: number | null,
  ) => ({
    played_at: new Date(
      Date.UTC(2025, 0, 2) + minute++ * 7200000,
    ).toISOString(),
    track: {
      id: id(n),
      uri: uri(n),
      name: 'Recent ' + n,
      duration_ms: durationMs,
      artists: [{ name: artistName }],
      album: { name: albumName },
    },
  });
  // Genre "rock" / 2010s has 11 artists (exceeding metadataLeaderLimit=10):
  // Artists 1..10 have 2 short listens each (20_000 ms each), Artist 11 has 1 long listen (500_000 ms).
  // Under events, Artist 11 is cut off outside the top 10; under measured_time, Artist 11 must be leader #1.
  const shortIds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  importHistory(current, 'history.json', [
    ...shortIds.flatMap((n) => [
      play(n, 'Short Artist ' + n, {
        ms_played: 10000,
        master_metadata_album_album_name: 'Short Album ' + n,
      }),
      play(n, 'Short Artist ' + n, {
        ms_played: 10000,
        master_metadata_album_album_name: 'Short Album ' + n,
      }),
    ]),
    play(11, 'Long Artist 11', {
      ms_played: 500000,
      master_metadata_album_album_name: 'Long Album 11',
    }),
    // Two genres ("alpha" and "beta") tied on measured_ms=300_000 and count=1 -> key ASC puts "alpha" first.
    play(12, 'Artist Beta', {
      ms_played: 300000,
      master_metadata_album_album_name: 'Beta Album',
    }),
    play(13, 'Artist Alpha', {
      ms_played: 300000,
      master_metadata_album_album_name: 'Alpha Album',
    }),
    // Genre "gamma" tied on measured_ms=300_000 with count=2 -> higher count beats alpha/beta.
    play(14, 'Artist Gamma', {
      ms_played: 150000,
      master_metadata_album_album_name: 'Gamma Album',
    }),
    play(14, 'Artist Gamma', {
      ms_played: 150000,
      master_metadata_album_album_name: 'Gamma Album',
    }),
  ]);
  // Unmeasured genre "zephyr" / 1980s with huge estimated duration (10_000_000 ms) but 0 measured_ms.
  importHistory(current, 'recent.json', [
    recent(15, 'Artist Zephyr', 'Zephyr Album', 5000000),
    recent(15, 'Artist Zephyr', 'Zephyr Album', 5000000),
  ]);

  for (const n of shortIds) artist(n, 'Short Artist ' + n, ['rock']);
  artist(11, 'Long Artist 11', ['rock']);
  artist(12, 'Artist Beta', ['beta']);
  artist(13, 'Artist Alpha', ['alpha']);
  artist(14, 'Artist Gamma', ['gamma']);
  artist(15, 'Artist Zephyr', ['zephyr']);

  for (const n of shortIds)
    savedTrack(n, '2015-01-01', 'day', [
      { id: id(n, 'a'), name: 'Short Artist ' + n },
    ]);
  savedTrack(11, '2016-01-01', 'day', [
    { id: id(11, 'a'), name: 'Long Artist 11' },
  ]);
  savedTrack(12, '2001-01-01', 'day', [
    { id: id(12, 'a'), name: 'Artist Beta' },
  ]);
  savedTrack(13, '1991-01-01', 'day', [
    { id: id(13, 'a'), name: 'Artist Alpha' },
  ]);
  savedTrack(14, '1971-01-01', 'day', [
    { id: id(14, 'a'), name: 'Artist Gamma' },
  ]);
  savedTrack(15, '1981-01-01', 'day', [
    { id: id(15, 'a'), name: 'Artist Zephyr' },
  ]);

  const analytics = createAnalytics(current);
  const rankings = createMetadataRankings(current, analytics);
  const run = <K extends MetadataRankingKind>(
    kind: K,
    params: Record<string, string> = {},
  ) =>
    rankings(filters(), {
      ...parseRankingRequest(new URLSearchParams({ kind, ...params })),
      kind,
    });

  // Measured-time order: rock (700s) -> gamma (300s, count 2) -> alpha (300s, count 1) -> beta (300s, count 1) -> zephyr (0ms measured, 10_000s estimated).
  const genresMeasured = run('genres', {
    sort: 'measured_time',
  }) as GenreRankingPage;
  expect(
    genresMeasured.items.map((item) => [
      item.rank,
      item.name,
      item.measured_ms,
      item.count,
    ]),
  ).toEqual([
    [1, 'rock', 700000, 21],
    [2, 'gamma', 300000, 2],
    [3, 'alpha', 300000, 1],
    [4, 'beta', 300000, 1],
    [5, 'zephyr', 0, 2],
  ]);

  // Leader slicing happens AFTER byMeasuredTime: Long Artist 11 leads rock in measured_time, absent from events top 10.
  expect(genresMeasured.items[0].artists[0].name).toBe('Long Artist 11');
  const genresDefault = run('genres') as GenreRankingPage;
  expect(
    genresDefault.items[0].artists.some((a) => a.name === 'Long Artist 11'),
  ).toBe(false);
  expect(run('genres', { sort: 'events' })).toEqual(genresDefault);

  // Search under sort=measured_time preserves true measured-time ranks, distinct from events search ranks.
  const searchedMeasured = run('genres', {
    sort: 'measured_time',
    search: 'zephyr',
  }) as GenreRankingPage;
  expect(searchedMeasured.items.map((item) => [item.rank, item.name])).toEqual([
    [5, 'zephyr'],
  ]);
  const searchedDefault = run('genres', {
    search: 'zephyr',
  }) as GenreRankingPage;
  expect(searchedDefault.items.map((item) => [item.rank, item.name])).toEqual([
    [3, 'zephyr'],
  ]);

  // Decades: Long Album 11 leads 2010s in measured_time and 1980s (unmeasured) is last.
  const decadesMeasured = run('decades', {
    sort: 'measured_time',
  }) as DecadeRankingPage;
  expect(decadesMeasured.items.map((item) => [item.rank, item.name])).toEqual([
    [1, '2010s'],
    [2, '1970s'],
    [3, '1990s'],
    [4, '2000s'],
    [5, '1980s'],
  ]);
  expect(decadesMeasured.items[0].albums[0].name).toBe('Long Album 11');
  const decadesPaged = run('decades', {
    sort: 'measured_time',
    offset: '2',
    limit: '2',
  }) as DecadeRankingPage;
  expect(decadesPaged.items.map((item) => [item.rank, item.name])).toEqual([
    [3, '1990s'],
    [4, '2000s'],
  ]);
  const decadeSearchMeasured = run('decades', {
    sort: 'measured_time',
    search: '1981',
  }) as DecadeRankingPage;
  expect(
    decadeSearchMeasured.items.map((item) => [item.rank, item.name]),
  ).toEqual([[5, '1980s']]);
  const decadeSearchDefault = run('decades', {
    search: '1981',
  }) as DecadeRankingPage;
  expect(
    decadeSearchDefault.items.map((item) => [item.rank, item.name]),
  ).toEqual([[3, '1980s']]);

  // HTTP endpoint supports sort=measured_time for genres/decades and rejects invalid sort with 400.
  const app = createApp(current, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());
  const httpGenres = await app.handle(
    new Request(base + '/api/rankings?kind=genres&sort=measured_time'),
  );
  expect(httpGenres.status).toBe(200);
  expect(((await httpGenres.json()) as GenreRankingPage).items[1].name).toBe(
    'gamma',
  );
  const httpBad = await app.handle(
    new Request(base + '/api/rankings?kind=decades&sort=estimated'),
  );
  expect(httpBad.status).toBe(400);
  expect(await httpBad.json()).toEqual({ error: 'Invalid ranking sort.' });
  expect(
    calculationFor(new URL('/api/rankings?kind=decades', base))?.query,
  ).toBe(
    calculationFor(new URL('/api/rankings?kind=decades&sort=events', base))
      ?.query,
  );
});
