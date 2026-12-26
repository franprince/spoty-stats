import { afterEach, expect, test } from 'bun:test';
import { importHistory } from '../../src/server/importer';
import { createAnalytics } from '../../src/server/analytics';
import { parseRankingRequest } from '../../src/server/analytics/rankings';
import { calculationFor } from '../../src/server/analytics-cache/request';
import { createArtists } from '../../src/server/artists';
import { createTrackGroups } from '../../src/server/track-groups';
import { mergeCatalog } from '../../src/server/catalog';
import { addExclusion } from '../../src/server/exclusions';
import { createApp } from '../../src/server/http';
import type { RankingKind, RankingPage } from '../../src/shared/rankings';
import {
  closeDatabases,
  filters,
  memory,
  onBeforeDatabaseClose,
  uri,
} from './fixtures/database';

afterEach(closeDatabases);
const base = 'http://127.0.0.1:3005';
let minute = 0;
/** One counted music listen; every call lands on its own minute. */
const play = (
  n: number,
  extra: Record<string, unknown> = {},
  artist = 'Artist ' + n,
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
const request = (
  kind: RankingKind,
  offset = 0,
  limit = 50,
  search = '',
): ReturnType<typeof parseRankingRequest> =>
  parseRankingRequest(
    new URLSearchParams({
      kind,
      offset: String(offset),
      limit: String(limit),
      search,
    }),
  );
/** 130 tracks: three leaders, then 127 tied at one event each. */
function archive() {
  const db = memory();
  importHistory(db, 'history.json', [
    ...[1, 1, 1, 2, 2].map((n) => play(n)),
    // Same events as track 2, less measured time: ranked just below it.
    play(3, { ms_played: 100000 }),
    play(3, { ms_played: 100000 }),
    ...Array.from({ length: 127 }, (_, index) => play(index + 4)),
  ]);
  return db;
}

test('pages every ranked track in the report order, with ties in one stable order', () => {
  const analytics = createAnalytics(archive());
  const report = analytics.dashboard(filters());
  const pages = [0, 50, 100, 150].map((offset) =>
    analytics.rankings(filters(), request('tracks', offset)),
  );
  expect(pages.map((page) => [page.total, page.items.length])).toEqual([
    [130, 50],
    [130, 50],
    [130, 30],
    // Past the end: an empty page that still reports the total.
    [130, 0],
  ]);
  const paged = pages.flatMap((page) => page.items);
  expect(paged.map((item) => item.rank)).toEqual(
    Array.from({ length: 130 }, (_, index) => index + 1),
  );
  expect(paged.slice(0, 3).map((item) => [item.key, item.count])).toEqual([
    [uri(1), 3],
    [uri(2), 2],
    [uri(3), 2],
  ]);
  // Tied entries follow their key, on every page size and on every request.
  expect(paged.slice(3).map((item) => item.key)).toEqual(
    Array.from({ length: 127 }, (_, index) => uri(index + 4)),
  );
  const wide = [0, 100].flatMap(
    (offset) =>
      analytics.rankings(filters(), request('tracks', offset, 100)).items,
  );
  expect(wide).toEqual(paged);
  // The report keeps its 100 leaders and they are the head of the same ranking.
  expect(report.tracks).toHaveLength(100);
  expect(report.tracks).toEqual(
    paged.slice(0, 100).map(({ rank, ...item }) => (void rank, item)),
  );
  expect(report.summary.unique_tracks).toBe(130);
  expect(analytics.rankings(filters(), request('artists')).total).toBe(
    report.summary.unique_artists,
  );
  expect(report.summary.unique_albums).toBe(130);
  expect(analytics.rankings(filters(), request('albums')).total).toBe(
    report.summary.unique_albums,
  );
});

test('a search covers entries below the top 100 and keeps their true rank', () => {
  const analytics = createAnalytics(archive());
  const found = analytics.rankings(filters(), request('tracks', 0, 50, '129'));
  expect(found).toMatchObject({ kind: 'tracks', total: 1, offset: 0 });
  expect(found.items.map((item) => [item.name, item.rank])).toEqual([
    ['Song 129', 129],
  ]);
  // Matches the credited artist too, and pages the matches rather than the list.
  const byArtist = analytics.rankings(
    filters(),
    request('tracks', 10, 5, '  ARTIST 1 '),
  );
  expect(byArtist.total).toBe(42);
  // Artists 1, 10–19 and 100–130: the page starts at the eleventh match.
  expect(byArtist.items.map((item) => item.rank)).toEqual([
    19, 100, 101, 102, 103,
  ]);
  expect(
    analytics.rankings(filters(), request('tracks', 0, 50, 'nothing')),
  ).toMatchObject({ total: 0, items: [] });
  expect(
    analytics.rankings(filters(), request('tracks', 50, 50, '129')),
  ).toMatchObject({ total: 1, items: [] });
});

test('rankings respect exclusions, the minimum duration and the content filter', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    play(1),
    play(1),
    play(2, { ms_played: 20000 }),
    play(3, {}, 'Artist 1'),
    {
      ts: '2025-02-01T10:00:00Z',
      ms_played: 600000,
      episode_name: 'Episode',
      episode_show_name: 'Show',
      spotify_episode_uri: 'spotify:episode:' + 'e'.repeat(22),
    },
  ]);
  const analytics = createAnalytics(db);
  const names = (kind: RankingKind, query = '') =>
    analytics
      .rankings(filters(query), request(kind))
      .items.map((item) => item.name);
  // Songs 2 and 3 tie on events; more measured time ranks first.
  expect(names('tracks')).toEqual(['Song 1', 'Song 3', 'Song 2']);
  expect(names('artists')).toEqual(['Artist 1', 'Artist 2']);
  expect(names('tracks', '&minimum_ms=30000')).toEqual(['Song 1', 'Song 3']);
  expect(names('artists', '&minimum_ms=30000')).toEqual(['Artist 1']);
  expect(names('tracks', '&content=podcast')).toEqual(['Episode']);
  expect(names('artists', '&content=all')).toEqual([
    'Artist 1',
    'Show',
    'Artist 2',
  ]);
  expect(
    names('tracks', '&range=custom&from=2025-02-01&to=2025-02-28&content=all'),
  ).toEqual(['Episode']);
  addExclusion(db, { kind: 'artist', key: 'artist 1' });
  expect(names('tracks')).toEqual(['Song 2']);
  expect(names('artists')).toEqual(['Artist 2']);
  expect(names('albums')).toEqual(['Album 2']);
  expect(
    analytics.rankings(filters(), request('tracks', 0, 50, 'song 1')),
  ).toMatchObject({ total: 0, items: [] });
});

test('records without an album name are never ranked as albums', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    play(1),
    play(2, { master_metadata_album_album_name: null }),
    play(2, { master_metadata_album_album_name: null }),
  ]);
  const analytics = createAnalytics(db);
  const albums = analytics.rankings(filters(), request('albums'));
  expect(albums.total).toBe(1);
  expect(albums.items).toMatchObject([{ name: 'Album 1', rank: 1, count: 1 }]);
  const dashboard = analytics.dashboard(filters());
  expect(dashboard.albums).toHaveLength(1);
  expect(dashboard.summary.unique_albums).toBe(1);
  expect(analytics.rankings(filters(), request('tracks')).total).toBe(2);
});

test('a grouped artist is found by any member name and decorated like the report', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    play(1, {}, 'Alpha'),
    play(2, {}, 'アルファ'),
    play(3, {}, 'アルファ'),
    play(4, {}, 'Beta'),
    play(5, {}, 'Beta'),
    play(6, {}, 'Beta'),
    play(7, {}, 'Beta'),
  ]);
  mergeCatalog(
    db,
    'artist',
    'b'.repeat(22),
    { name: 'Beta', image: 'https://i.scdn.co/image/beta' },
    'spotify-api',
  );
  const artists = createArtists(db);
  const group = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'My artist',
    members: ['alpha', 'アルファ'],
  });
  const app = createApp(db, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());
  const get = async (path: string) => {
    const response = await app.handle(new Request(base + path));
    expect(response.status).toBe(200);
    return response.json();
  };
  const report = await get('/api/report');
  for (const search of ['alpha', 'アルファ', 'my ARTIST']) {
    const page: RankingPage = await get(
      '/api/rankings?kind=artists&search=' + encodeURIComponent(search),
    );
    expect(page).toMatchObject({ kind: 'artists', total: 1, limit: 50 });
    // Ranked second behind Beta, and identical to the report entry.
    expect(page.items).toEqual([{ ...report.artists[1], rank: 2 }]);
    expect(page.items[0]).toMatchObject({
      key: group.key,
      name: 'My artist',
      count: 3,
      artist_names: ['アルファ', 'Alpha'],
    });
  }
  for (const kind of ['tracks', 'artists', 'albums'] as const) {
    const page: RankingPage = await get('/api/rankings?kind=' + kind);
    expect(page.items).toEqual(
      report[kind].map((item: object, index: number) => ({
        ...item,
        rank: index + 1,
      })),
    );
  }
  const all: RankingPage = await get('/api/rankings?kind=artists');
  expect(all.items[0].catalog).toMatchObject({ id: 'b'.repeat(22) });
  const albums: RankingPage = await get('/api/rankings?kind=albums&limit=1');
  expect(albums.items[0]).toHaveProperty('album_artwork', null);
  expect(albums).toMatchObject({ total: 7, limit: 1 });
});

test('ranking requests are validated and canonicalized before the cache', async () => {
  const calculation = (query: string) =>
    calculationFor(new URL('/api/rankings?' + query, base));
  expect(calculation('kind=artists&search=%20B%C3%89TA%20')?.query).toBe(
    calculation('search=b%C3%A9ta&kind=artists&offset=0&limit=50&range=all')
      ?.query,
  );
  expect(calculation('kind=albums')).toMatchObject({
    kind: '/api/rankings',
    catalog: true,
    clock: false,
  });
  expect(calculation('kind=albums&range=28d')?.clock).toBe(true);
  expect(calculation('kind=tracks&offset=50')?.query).not.toBe(
    calculation('kind=tracks')?.query,
  );
  const app = createApp(memory(), { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());
  for (const [query, message] of [
    ['', 'Invalid ranking kind.'],
    ['kind=track', 'Invalid ranking kind.'],
    ['kind=moods', 'Invalid ranking kind.'],
    ['kind=tracks&limit=0', 'Invalid pagination.'],
    ['kind=tracks&limit=101', 'Invalid pagination.'],
    ['kind=tracks&limit=1.5', 'Invalid pagination.'],
    ['kind=tracks&offset=-1', 'Invalid pagination.'],
    ['kind=tracks&offset=1e400', 'Invalid pagination.'],
    ['kind=tracks&offset=abc', 'Invalid pagination.'],
    ['kind=tracks&search=' + 'a'.repeat(101), 'Ranking search is too long.'],
    ['kind=tracks&minimum_ms=5', 'Minimum duration must be 0 or 30000.'],
  ]) {
    expect(() => calculation(query)).toThrow(message);
    const response = await app.handle(
      new Request(base + '/api/rankings?' + query),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: message });
  }
  const empty = await app.handle(
    new Request(
      base + '/api/rankings?kind=tracks&limit=100&search=' + 'a'.repeat(100),
    ),
  );
  expect(await empty.json()).toEqual({
    kind: 'tracks',
    total: 0,
    offset: 0,
    limit: 100,
    items: [],
  });
});

test('the full ranking is counted once per selection, not once per page', () => {
  const db = archive();
  const analytics = createAnalytics(db);
  const first = analytics.rankings(filters(), request('tracks'));
  const again = analytics.rankings(filters(), request('tracks', 50));
  // Later pages are slices of the ranking retained with the selection.
  const stop = () => {
    throw new Error('The ranking was recounted.');
  };
  const original = Array.prototype.sort;
  Array.prototype.sort = stop;
  try {
    expect(
      analytics.rankings(filters(), request('tracks', 100, 50, 'song')).total,
    ).toBe(130);
    expect(analytics.rankings(filters(), request('albums')).total).toBe(130);
  } finally {
    Array.prototype.sort = original;
  }
  expect(first.items[0].rank).toBe(1);
  expect(again.items[0].rank).toBe(51);
  // A change to the archive drops the retained ranking.
  addExclusion(db, { kind: 'track', key: uri(1) });
  expect(analytics.rankings(filters(), request('tracks')).total).toBe(129);
  expect(analytics.rankings(filters(), request('tracks')).items[0].key).toBe(
    uri(2),
  );
});

/** A recent-plays listen: no measured time, and a track length only if given. */
const recent = (
  n: number,
  duration: number | null,
  id = uri(n).slice(14),
  hour = minute++,
) => ({
  // Hours apart, so no neighbouring listen suggests a skip.
  played_at: new Date(Date.UTC(2026, 0, 1) + hour * 3 * 3600000).toISOString(),
  track: {
    id,
    uri: 'spotify:track:' + id,
    name: 'Song ' + n,
    ...(duration === null ? {} : { duration_ms: duration }),
    artists: [{ name: 'Artist ' + n }],
    album: { name: 'Album ' + n },
  },
});

test('unmeasured listens add a separate track-length estimate without changing the order', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    // Mixed: two measured listens and two with only a track length.
    play(1),
    play(1, { ms_played: 30000 }),
    // Measured, but less than the track length of the unmeasured song 3.
    play(2, { ms_played: 60000 }),
  ]);
  importHistory(db, 'recent.json', [
    recent(1, 200000),
    recent(1, 200000),
    // Unmeasured with a known length, without one, and one of each.
    recent(3, 300000),
    recent(4, null),
    recent(5, 250000),
    recent(5, null),
  ]);
  const analytics = createAnalytics(db);
  const report = analytics.dashboard(filters());
  const tracks = analytics.rankings(filters(), request('tracks')).items;
  expect(
    tracks.map((item) => [
      item.name,
      item.count,
      item.measured_ms,
      item.measured_events,
      item.estimated_ms,
      item.estimated_events,
    ]),
  ).toEqual([
    ['Song 1', 4, 150000, 2, 400000, 2],
    // Estimates never break a tie on events: only measured time and key do.
    ['Song 5', 2, 0, 0, 250000, 1],
    ['Song 2', 1, 60000, 1, 0, 0],
    ['Song 3', 1, 0, 0, 300000, 1],
    ['Song 4', 1, 0, 0, 0, 0],
  ]);
  // Artists and albums carry the same estimate, and the report lists agree.
  for (const kind of ['artists', 'albums'] as const)
    expect(
      analytics
        .rankings(filters(), request(kind))
        .items.map((item) => [item.estimated_ms, item.estimated_events]),
    ).toEqual(tracks.map((item) => [item.estimated_ms, item.estimated_events]));
  expect(report.tracks).toEqual(
    tracks.map(({ rank, ...item }) => (void rank, item)),
  );
  // Per-entry estimates add up to the summary, which uses the same rule.
  const sum = (key: 'estimated_ms' | 'estimated_events') =>
    tracks.reduce((total, item) => total + item[key]!, 0);
  expect(report.summary).toMatchObject({
    estimated_ms: sum('estimated_ms'),
    estimated_events: sum('estimated_events'),
    measured_ms: 210000,
    measured_events: 3,
  });
  expect(sum('estimated_ms')).toBe(950000);
  // A minimum duration keeps measured listens only, so nothing is estimated.
  expect(
    analytics
      .rankings(filters('minimum_ms=30000'), request('tracks'))
      .items.map((item) => [item.name, item.count, item.estimated_events]),
  ).toEqual([
    ['Song 1', 2, 0],
    ['Song 2', 1, 0],
  ]);
});

test('a track group sums the estimates of its members', () => {
  const db = memory();
  const [first, second] = ['a'.repeat(22), 'b'.repeat(22)];
  importHistory(db, 'history.json', [
    play(1, { spotify_track_uri: 'spotify:track:' + first }),
  ]);
  importHistory(db, 'recent.json', [
    recent(1, 200000, first),
    recent(1, 210000, second),
    recent(1, null, second),
  ]);
  const analytics = createAnalytics(db);
  const groups = createTrackGroups(db);
  const review = groups.review();
  expect(review.suggestions).toHaveLength(1);
  expect(
    analytics
      .rankings(filters(), request('tracks'))
      .items.map((item) => [item.count, item.estimated_ms]),
  ).toEqual([
    [2, 200000],
    [2, 210000],
  ]);
  groups.join({
    revision: review.revision,
    groups: review.suggestions.map((group) => ({
      key: group.key,
      members: group.members.map((member) => member.key),
    })),
  });
  expect(analytics.rankings(filters(), request('tracks')).items).toMatchObject([
    {
      rank: 1,
      count: 4,
      measured_ms: 120000,
      measured_events: 1,
      estimated_ms: 410000,
      estimated_events: 2,
    },
  ]);
});

test('sort=measured_time ranks by measured_ms, then count, then key, without folding estimates', async () => {
  const db = memory();
  const shortMany = uri(1);
  const longFew = uri(2);
  const tiedHighCount = uri(3);
  const tiedLowCount = uri(4);
  const estimatedOnly = uri(5);
  const unknownOnly = uri(6);
  importHistory(db, 'history.json', [
    // 4 short listens -> 400_000 ms (No. 1 by events)
    play(
      1,
      { ms_played: 100000, spotify_track_uri: shortMany },
      'Artist Short',
    ),
    play(
      1,
      { ms_played: 100000, spotify_track_uri: shortMany },
      'Artist Short',
    ),
    play(
      1,
      { ms_played: 100000, spotify_track_uri: shortMany },
      'Artist Short',
    ),
    play(
      1,
      { ms_played: 100000, spotify_track_uri: shortMany },
      'Artist Short',
    ),
    // 2 long listens -> 1_200_000 ms (No. 1 by measured_time)
    play(2, { ms_played: 600000, spotify_track_uri: longFew }, 'Artist Long'),
    play(2, { ms_played: 600000, spotify_track_uri: longFew }, 'Artist Long'),
    // Tied on measured_ms = 500_000: higher count wins
    play(
      3,
      { ms_played: 250000, spotify_track_uri: tiedHighCount },
      'Artist Tie A',
    ),
    play(
      3,
      { ms_played: 250000, spotify_track_uri: tiedHighCount },
      'Artist Tie A',
    ),
    play(
      4,
      { ms_played: 500000, spotify_track_uri: tiedLowCount },
      'Artist Tie B',
    ),
  ]);
  importHistory(db, 'recent.json', [
    // Huge estimated duration (10_000_000 ms) but 0 measured_ms: must stay after measured rows.
    recent(5, 5000000, estimatedOnly.slice(14)),
    recent(5, 5000000, estimatedOnly.slice(14)),
    // Unknown duration (0 measured_ms, 0 estimated_ms)
    recent(6, null, unknownOnly.slice(14)),
  ]);
  const analytics = createAnalytics(db);
  const measuredRequest = (kind: RankingKind, search = '') =>
    parseRankingRequest(
      new URLSearchParams({ kind, sort: 'measured_time', search }),
    );
  // Default events order is preserved.
  expect(
    analytics.rankings(filters(), request('tracks')).items.map((i) => i.name),
  ).toEqual(['Song 1', 'Song 2', 'Song 3', 'Song 5', 'Song 4', 'Song 6']);
  // Measured-time order: longFew -> tiedHighCount -> tiedLowCount -> shortMany -> estimatedOnly -> unknownOnly
  const measured = analytics.rankings(filters(), measuredRequest('tracks'));
  expect(
    measured.items.map((i) => [i.rank, i.name, i.measured_ms, i.count]),
  ).toEqual([
    [1, 'Song 2', 1200000, 2],
    [2, 'Song 3', 500000, 2],
    [3, 'Song 4', 500000, 1],
    [4, 'Song 1', 400000, 4],
    [5, 'Song 5', 0, 2],
    [6, 'Song 6', 0, 1],
  ]);
  // Search keeps true measured-time rank.
  const searched = analytics.rankings(
    filters(),
    measuredRequest('tracks', 'Song 1'),
  );
  expect(searched.items.map((i) => [i.name, i.rank])).toEqual([['Song 1', 4]]);
  // Cache keys canonicalize omitted sort == sort=events, distinct from sort=measured_time.
  const calc = (query: string) =>
    calculationFor(new URL('/api/rankings?' + query, base));
  expect(calc('kind=tracks')?.query).toBe(
    calc('kind=tracks&sort=events')?.query,
  );
  expect(calc('kind=tracks&sort=measured_time')?.query).not.toBe(
    calc('kind=tracks')?.query,
  );
  // Invalid sort is rejected with 400.
  expect(() => calc('kind=tracks&sort=estimated')).toThrow(
    'Invalid ranking sort.',
  );
  const app = createApp(db, { publicUrl: base });
  onBeforeDatabaseClose(() => app.close());
  const bad = await app.handle(
    new Request(base + '/api/rankings?kind=tracks&sort=estimated'),
  );
  expect(bad.status).toBe(400);
  expect(await bad.json()).toEqual({ error: 'Invalid ranking sort.' });
  const ok = await app.handle(
    new Request(base + '/api/rankings?kind=tracks&sort=measured_time'),
  );
  expect(ok.status).toBe(200);
  const body = (await ok.json()) as RankingPage;
  expect(body.items[0].name).toBe('Song 2');
});

test('sort=measured_time breaks measured_ms+count ties by key, supports artists/albums search & paging, and preserves default events order', () => {
  const db = memory();
  const trackA = 'spotify:track:' + 'a'.repeat(22);
  const trackB = 'spotify:track:' + 'b'.repeat(22);
  const trackC = 'spotify:track:' + 'c'.repeat(22);
  const trackD = 'spotify:track:' + 'd'.repeat(22);
  const recent = (n: number, durationMs: number | null, id: string) => ({
    played_at: new Date(
      Date.UTC(2025, 0, 2) + minute++ * 10800000,
    ).toISOString(),
    track: {
      id,
      uri: 'spotify:track:' + id,
      name: 'Unmeasured ' + n,
      duration_ms: durationMs,
      artists: [{ name: 'Unmeasured Artist ' + n }],
      album: { name: 'Unmeasured Album ' + n },
    },
  });
  importHistory(db, 'history.json', [
    // Artist Short / Album Short: 3 short listens = 180_000 ms (No. 1 by events)
    play(
      1,
      {
        ms_played: 60000,
        spotify_track_uri: trackD,
        master_metadata_album_album_name: 'Short Album',
      },
      'Artist Short',
    ),
    play(
      1,
      {
        ms_played: 60000,
        spotify_track_uri: trackD,
        master_metadata_album_album_name: 'Short Album',
      },
      'Artist Short',
    ),
    play(
      1,
      {
        ms_played: 60000,
        spotify_track_uri: trackD,
        master_metadata_album_album_name: 'Short Album',
      },
      'Artist Short',
    ),
    // Track B & Track A: tied on measured_ms = 500_000 AND count = 1 -> key ASC puts trackA before trackB.
    play(
      2,
      {
        ms_played: 500000,
        spotify_track_uri: trackB,
        master_metadata_album_album_name: 'Tie Album B',
      },
      'Artist Tie B',
    ),
    play(
      3,
      {
        ms_played: 500000,
        spotify_track_uri: trackA,
        master_metadata_album_album_name: 'Tie Album A',
      },
      'Artist Tie A',
    ),
    // Grouped artist members: 2 listens totaling 800_000 ms (No. 1 by measured_time)
    play(
      4,
      {
        ms_played: 700000,
        spotify_track_uri: trackC,
        master_metadata_album_album_name: 'Long Album',
      },
      'Member Alias',
    ),
    play(
      4,
      {
        ms_played: 100000,
        spotify_track_uri: trackC,
        master_metadata_album_album_name: 'Long Album Part 2',
      },
      'Member Alias Two',
    ),
  ]);
  importHistory(db, 'recent.json', [
    // Two unmeasured tracks tied on measured_ms = 0 and count = 1 -> key ASC breaks tie.
    recent(2, 9000000, 'z'.repeat(22)),
    recent(1, 1000000, 'y'.repeat(22)),
  ]);
  const artists = createArtists(db);
  artists.group({
    key: 'member alias',
    revision: artists.configuration('member alias').revision,
    name: 'Grouped Collective',
    members: ['member alias', 'member alias two'],
  });
  const analytics = createAnalytics(db);
  const query = (
    kind: RankingKind,
    params: Record<string, string> = {},
  ): RankingPage =>
    analytics.rankings(
      filters(),
      parseRankingRequest(new URLSearchParams({ kind, ...params })),
    );

  // Tracks: measured_ms DESC -> count DESC -> key ASC (both measured > 0 and measured == 0).
  const tracksMeasured = query('tracks', { sort: 'measured_time' });
  expect(tracksMeasured.items.map((item) => [item.rank, item.key])).toEqual([
    [1, trackC],
    [2, trackA],
    [3, trackB],
    [4, trackD],
    [5, 'spotify:track:' + 'y'.repeat(22)],
    [6, 'spotify:track:' + 'z'.repeat(22)],
  ]);

  // Pagination under sort=measured_time returns the exact slice with true ranks.
  const tracksPage2 = query('tracks', {
    sort: 'measured_time',
    offset: '2',
    limit: '2',
  });
  expect(tracksPage2.total).toBe(6);
  expect(tracksPage2.items.map((item) => [item.rank, item.key])).toEqual([
    [3, trackB],
    [4, trackD],
  ]);

  // Artists & albums also reorder by measured_time, and artist search matches group member names.
  const artistsMeasured = query('artists', { sort: 'measured_time' });
  expect(artistsMeasured.items.slice(0, 4).map((item) => item.name)).toEqual([
    'Grouped Collective',
    'Artist Tie A',
    'Artist Tie B',
    'Artist Short',
  ]);
  const memberSearch = query('artists', {
    sort: 'measured_time',
    search: 'member alias',
  });
  expect(memberSearch.total).toBe(1);
  expect(memberSearch.items.map((item) => [item.rank, item.name])).toEqual([
    [1, 'Grouped Collective'],
  ]);
  const albumsMeasured = query('albums', { sort: 'measured_time' });
  expect(albumsMeasured.items.slice(0, 4).map((item) => item.name)).toEqual([
    'Long Album',
    'Tie Album A',
    'Tie Album B',
    'Short Album',
  ]);
  const albumSearch = query('albums', {
    sort: 'measured_time',
    search: 'short album',
  });
  expect(albumSearch.items.map((item) => [item.rank, item.name])).toEqual([
    [4, 'Short Album'],
  ]);

  // Default order (omitted sort, empty sort, sort=events) and dashboard remain untouched after measured_time calls.
  const defaultTracks = query('tracks');
  const emptySortTracks = query('tracks', { sort: '' });
  const explicitEventsTracks = query('tracks', { sort: 'events' });
  expect(defaultTracks.items[0].key).toBe(trackD);
  expect(emptySortTracks).toEqual(defaultTracks);
  expect(explicitEventsTracks).toEqual(defaultTracks);
  expect(analytics.dashboard(filters()).tracks[0].key).toBe(trackD);
  expect(
    query('albums', { search: 'short album' }).items.map((item) => [
      item.rank,
      item.name,
    ]),
  ).toEqual([[1, 'Short Album']]);

  // Canonicalization treats omitted, empty, and explicit sort=events identically and rejects uppercase/invalid values.
  const calc = (qs: string) =>
    calculationFor(new URL('/api/rankings?' + qs, base));
  expect(calc('kind=artists&sort=')?.query).toBe(calc('kind=artists')?.query);
  expect(() => calc('kind=artists&sort=EVENTS')).toThrow(
    'Invalid ranking sort.',
  );
});
