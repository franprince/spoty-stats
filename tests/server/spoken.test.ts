import { afterEach, expect, test } from 'bun:test';
import { bumpRevision, openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { importHistory, parseObservation } from '../../src/server/importer';
import { insertObservation } from '../../src/server/importer/observations';
import { addExclusion } from '../../src/server/exclusions';
import { createSpoken, SPOKEN_RECENT } from '../../src/server/spoken';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { calculationFor } from '../../src/server/analytics-cache/request';
import { createApp } from '../../src/server/http';

const base = 'http://localhost:3001';
const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const close of cleanups.splice(0).reverse()) close();
});
function database() {
  const db = openDatabase(':memory:');
  cleanups.push(() => db.close());
  return db;
}
const slug = (text: string) => text.toLowerCase().replaceAll(' ', '-');
const episode = (ts: string, show: string, title: string, ms = 600000) => ({
  ts,
  ms_played: ms,
  episode_name: title,
  episode_show_name: show,
  spotify_episode_uri: 'spotify:episode:' + slug(show + ' ' + title),
});
const chapter = (ts: string, book: string, title: string, ms = 900000) => ({
  ts,
  ms_played: ms,
  audiobook_title: book,
  audiobook_chapter_title: title,
  audiobook_chapter_uri: 'spotify:chapter:' + slug(book + ' ' + title),
});
const song = (ts: string, artist: string, title = 'Song') => ({
  ts,
  ms_played: 200000,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: 'spotify:track:' + slug(artist + ' ' + title),
  skipped: false,
});
const filters = (q = '') =>
  parseFilters(
    new URLSearchParams({
      range: 'all',
      timezone: 'UTC',
      ...Object.fromEntries(new URLSearchParams(q)),
    }),
  );
const spoken = (db: ReturnType<typeof openDatabase>) =>
  createSpoken(createAnalytics(db));

test('shows rank by measured time, then recorded events, then key; unmeasured shows stay unknown', () => {
  const db = database();
  importHistory(db, 'a.json', [
    episode('2025-01-01T10:00:00Z', 'Long Show', 'One', 3600000),
    episode('2025-01-02T10:00:00Z', 'Busy Show', 'One', 600000),
    episode('2025-01-03T10:00:00Z', 'Busy Show', 'Two', 600000),
    episode('2025-01-04T10:00:00Z', 'Busy Show', 'Three', 600000),
    episode('2025-01-05T10:00:00Z', 'Calm Show', 'One', 900000),
    episode('2025-01-06T10:00:00Z', 'Calm Show', 'Two', 900000),
    // Equal time and events: the key decides, in either import order.
    episode('2025-01-07T10:00:00Z', 'Tie B', 'One', 300000),
    episode('2025-01-08T10:00:00Z', 'Tie A', 'One', 300000),
  ]);
  // No export leaves spoken time unmeasured; a fixture row covers the unknown case.
  for (const [i, ts] of [
    '2025-01-09T10:00:00Z',
    '2025-01-10T10:00:00Z',
  ].entries())
    insertObservation(db, {
      ...parseObservation(episode(ts, 'Silent Show', 'Part ' + i), 'extended'),
      ms_played: null,
    });
  bumpRevision(db);
  const { podcast, audiobook } = spoken(db).overview(filters());
  expect(podcast.shows.map((s) => s.name)).toEqual([
    'Long Show',
    'Busy Show',
    'Calm Show',
    'Tie A',
    'Tie B',
    'Silent Show',
  ]);
  expect(podcast.shows[1]).toMatchObject({
    key: 'busy show',
    events: 3,
    measured_ms: 1800000,
    measured_events: 3,
    episodes: 3,
    days: 3,
    first_day: '2025-01-02',
    last_day: '2025-01-04',
  });
  expect(podcast.shows.at(-1)).toMatchObject({
    events: 2,
    measured_ms: 0,
    measured_events: 0,
    episodes: 2,
  });
  expect(podcast).toMatchObject({
    events: 10,
    measured_events: 8,
    shows_total: 6,
    episodes: 10,
    days: 10,
    first_day: '2025-01-01',
    last_day: '2025-01-10',
  });
  // The unmeasured show leads nothing while any measured show exists.
  expect(podcast.months).toHaveLength(1);
  expect(podcast.months[0].leader).toMatchObject({ name: 'Long Show' });
  expect(audiobook).toMatchObject({
    events: 0,
    shows: [],
    months: [],
    recent: [],
    first_day: null,
    last_day: null,
  });
});

test('one episode heard on several days is one episode with several recorded events', () => {
  const db = database();
  importHistory(db, 'a.json', [
    episode('2025-03-01T08:00:00Z', 'Show', 'Long talk', 1200000),
    episode('2025-03-01T19:00:00Z', 'Show', 'Long talk', 600000),
    episode('2025-03-04T08:00:00Z', 'Show', 'Long talk', 300000),
    episode('2025-03-02T08:00:00Z', 'Show', 'Short talk', 900000),
  ]);
  const service = spoken(db);
  expect(service.overview(filters()).podcast.shows[0]).toMatchObject({
    events: 4,
    episodes: 2,
    days: 3,
  });
  const page = service.episodes(filters(), 'podcast', 'show');
  expect(page).toMatchObject({ total: 2, offset: 0, limit: 25 });
  expect(page.items).toEqual([
    {
      key: 'spotify:episode:show-long-talk',
      title: 'Long talk',
      events: 3,
      measured_ms: 2100000,
      measured_events: 3,
      days: 2,
      first_day: '2025-03-01',
      last_day: '2025-03-04',
    },
    {
      key: 'spotify:episode:show-short-talk',
      title: 'Short talk',
      events: 1,
      measured_ms: 900000,
      measured_events: 1,
      days: 1,
      first_day: '2025-03-02',
      last_day: '2025-03-02',
    },
  ]);
});

test('episodes page in a stable order and unknown shows return an empty page', () => {
  const db = database();
  importHistory(
    db,
    'a.json',
    Array.from({ length: 30 }, (_, i) =>
      episode(
        `2025-04-${String(i + 1).padStart(2, '0')}T08:00:00Z`,
        'Daily',
        'Episode ' + String(i).padStart(2, '0'),
        i < 3 ? 900000 - i * 1000 : 600000,
      ),
    ),
  );
  const service = spoken(db);
  const first = service.episodes(filters(), 'podcast', 'daily', 0, 25);
  const second = service.episodes(filters(), 'podcast', 'daily', 25, 25);
  expect(first.total).toBe(30);
  expect(first.items).toHaveLength(25);
  expect(second.items).toHaveLength(5);
  const titles = [...first.items, ...second.items].map((item) => item.title);
  expect(titles.slice(0, 3)).toEqual([
    'Episode 00',
    'Episode 01',
    'Episode 02',
  ]);
  // The 27 tied episodes follow their identity keys.
  expect(titles.slice(3)).toEqual(titles.slice(3).toSorted());
  expect(new Set(titles).size).toBe(30);
  expect(service.episodes(filters(), 'podcast', 'missing')).toMatchObject({
    total: 0,
    items: [],
  });
  // A podcast key never resolves on the audiobook side.
  expect(service.episodes(filters(), 'audiobook', 'daily').total).toBe(0);
});

test('podcasts and audiobooks stay apart; music, unidentified records and music exclusions never mix in', () => {
  const db = database();
  importHistory(db, 'a.json', [
    episode('2025-05-01T10:00:00Z', 'Echo', 'Pilot', 600000),
    chapter('2025-05-02T10:00:00Z', 'Echo', 'Chapter 1', 1200000),
    chapter('2025-05-03T10:00:00Z', 'Echo', 'Chapter 2', 1200000),
    song('2025-05-04T10:00:00Z', 'Echo'),
    song('2025-05-05T10:00:00Z', 'Echo', 'Other'),
    { ts: '2025-05-06T10:00:00Z', ms_played: 5000 },
  ]);
  const analytics = createAnalytics(db);
  const service = createSpoken(analytics);
  const before = service.overview(filters());
  expect(before.podcast).toMatchObject({ events: 1, shows_total: 1 });
  expect(before.podcast.shows[0]).toMatchObject({
    name: 'Echo',
    measured_ms: 600000,
    episodes: 1,
  });
  expect(before.audiobook).toMatchObject({
    events: 2,
    shows_total: 1,
    episodes: 2,
    measured_ms: 2400000,
  });
  expect(before.audiobook.recent.map((r) => r.title)).toEqual([
    'Chapter 2',
    'Chapter 1',
  ]);
  expect(
    service.episodes(filters(), 'audiobook', 'echo').items.map((i) => i.title),
  ).toEqual(['Chapter 1', 'Chapter 2']);
  // Owner exclusions are music rules: the same-named show and book are untouched.
  addExclusion(db, { kind: 'artist', key: 'echo' });
  expect(
    analytics.report(parseFilters(new URLSearchParams('timezone=UTC'))).summary
      .events,
  ).toBe(0);
  expect(service.overview(filters())).toEqual(before);
});

test('standard exports supply podcasts by name; the skip rule leaves short spoken records counted', () => {
  const db = database();
  importHistory(db, 'standard.json', [
    {
      endTime: '2025-06-01 10:00',
      msPlayed: 4000,
      episodeName: 'Intro',
      podcastName: 'Plain Show',
    },
    {
      endTime: '2025-06-02 10:00',
      msPlayed: 45000,
      episodeName: 'Intro',
      podcastName: 'Plain Show',
    },
  ]);
  importHistory(db, 'extended.json', [
    {
      ...episode('2025-06-03T10:00:00Z', 'Flagged Show', 'One', 2000),
      skipped: true,
    },
  ]);
  const service = spoken(db);
  const all = service.overview(filters());
  expect(all.minimum_ms).toBe(0);
  expect(all.podcast.shows.map((s) => [s.name, s.events])).toEqual([
    ['Plain Show', 2],
    ['Flagged Show', 1],
  ]);
  expect(service.episodes(filters(), 'podcast', 'plain show').items).toEqual([
    expect.objectContaining({
      key: 'local:podcast:plain show:intro',
      events: 2,
      measured_ms: 49000,
    }),
  ]);
  // The existing Count filter is the only duration threshold that applies.
  const long = service.overview(filters('&minimum_ms=30000'));
  expect(long.minimum_ms).toBe(30000);
  expect(long.podcast).toMatchObject({ events: 1, measured_ms: 45000 });
});

test('months follow the selected timezone and period, with a leader per month', () => {
  const db = database();
  importHistory(db, 'a.json', [
    episode('2025-01-10T12:00:00Z', 'Alpha Cast', 'One', 1800000),
    episode('2025-01-11T12:00:00Z', 'Beta Cast', 'One', 600000),
    episode('2025-01-12T12:00:00Z', 'Beta Cast', 'Two', 600000),
    // 01:30 UTC on 1 February is still 31 January in Buenos Aires.
    episode('2025-02-01T01:30:00Z', 'Beta Cast', 'Three', 900000),
    episode('2025-04-05T12:00:00Z', 'Gamma Cast', 'One', 300000),
    episode('2025-04-06T12:00:00Z', 'Delta Cast', 'One', 300000),
    song('2025-06-01T12:00:00Z', 'Band'),
  ]);
  const service = spoken(db);
  const utc = service.overview(filters()).podcast;
  expect(utc.months.map((m) => [m.month, m.events, m.shows])).toEqual([
    ['2025-01', 3, 2],
    ['2025-02', 1, 1],
    ['2025-03', 0, 0],
    ['2025-04', 2, 2],
  ]);
  expect(utc.months.map((m) => m.leader?.name ?? null)).toEqual([
    'Alpha Cast',
    'Beta Cast',
    null,
    // Equal time and events: the key decides.
    'Delta Cast',
  ]);
  expect(utc.months[0]).toMatchObject({
    measured_ms: 3000000,
    measured_events: 3,
    leader: { events: 1, measured_ms: 1800000, measured_events: 1 },
  });
  const local = service.overview(
    parseFilters(
      new URLSearchParams('range=all&timezone=America/Argentina/Buenos_Aires'),
    ),
  ).podcast;
  expect(local.months.map((m) => [m.month, m.events])).toEqual([
    ['2025-01', 4],
    ['2025-02', 0],
    ['2025-03', 0],
    ['2025-04', 2],
  ]);
  // Beta Cast now has 35 measured minutes in January against Alpha Cast's 30.
  expect(local.months[0].leader).toMatchObject({
    name: 'Beta Cast',
    events: 3,
  });
  expect(local.recent.find((r) => r.title === 'Three')?.day).toBe('2025-01-31');
  const custom = service.overview(
    filters('&range=custom&from=2025-01-11&to=2025-02-28'),
  );
  expect(custom.period).toEqual({ from: '2025-01-11', to: '2025-02-28' });
  expect(custom.podcast).toMatchObject({
    events: 3,
    shows_total: 1,
    first_day: '2025-01-11',
    last_day: '2025-02-01',
  });
  // A rolling window ends on the latest record of any content type (the June song).
  const rolling = service.overview(filters('&range=28d'));
  expect(rolling.period).toEqual({ from: '2025-05-05', to: '2025-06-01' });
  expect(rolling.podcast.events).toBe(0);
  expect(service.overview(filters('&range=6m')).podcast.events).toBe(6);
});

test('recently recorded lists the latest events first and stops at the cap', () => {
  const db = database();
  importHistory(
    db,
    'a.json',
    Array.from({ length: 14 }, (_, i) =>
      episode(
        `2025-07-${String(i + 1).padStart(2, '0')}T08:00:00Z`,
        'Daily',
        'Day ' + (i + 1),
      ),
    ),
  );
  const { recent } = spoken(db).overview(filters()).podcast;
  expect(recent).toHaveLength(SPOKEN_RECENT);
  expect(recent[0]).toMatchObject({
    day: '2025-07-14',
    show: 'Daily',
    title: 'Day 14',
    ms_played: 600000,
  });
  expect(recent.at(-1)?.title).toBe('Day 5');
});

test('the Content filter is ignored and shares one cache entry', async () => {
  const db = database();
  importHistory(db, 'a.json', [
    episode('2025-01-10T12:00:00Z', 'Alpha Cast', 'One'),
    chapter('2025-01-11T12:00:00Z', 'Book', 'Chapter 1'),
    song('2025-01-12T12:00:00Z', 'Band'),
  ]);
  const queries = ['', 'music', 'podcast', 'audiobook', 'all', 'unknown'].map(
    (content) =>
      calculationFor(
        new URL(
          '/api/spoken?timezone=UTC' + (content && '&content=' + content),
          base,
        ),
      )!,
  );
  expect(new Set(queries.map((q) => q.query)).size).toBe(1);
  expect(queries[0]).toMatchObject({
    kind: '/api/spoken',
    catalog: false,
    clock: false,
  });
  expect(new URLSearchParams(queries[0].query).get('content')).toBe('all');
  const episodeQueries = ['music', 'podcast'].map((content) =>
    calculationFor(
      new URL(
        `/api/spoken/episodes?timezone=UTC&kind=podcast&show=alpha%20cast&content=${content}`,
        base,
      ),
    )!,
  );
  expect(episodeQueries[0].query).toBe(episodeQueries[1].query);
  expect(
    Object.fromEntries(new URLSearchParams(episodeQueries[0].query)),
  ).toMatchObject({
    kind: 'podcast',
    show: 'alpha cast',
    offset: '0',
    limit: '25',
  });
  expect(
    calculationFor(new URL('/api/spoken?timezone=UTC&range=28d', base)),
  ).toMatchObject({ clock: true });
  for (const bad of [
    'kind=music&show=x',
    'kind=podcast',
    'kind=podcast&show=' + 'x'.repeat(501),
    'kind=podcast&show=x&offset=-1',
    'kind=podcast&show=x&limit=101',
    'kind=podcast&show=x&limit=0',
  ])
    expect(() =>
      calculationFor(new URL('/api/spoken/episodes?' + bad, base)),
    ).toThrow();

  const cache = createAnalyticsService(db);
  cleanups.push(() => cache.close());
  const get = async (path: string) => {
    const url = new URL(path, base);
    return (await cache.handle(new Request(url), url))!;
  };
  const cold = await get('/api/spoken?timezone=UTC&content=music');
  expect(cold.headers.get('X-Analytics-Cache')).toBe('miss');
  expect(cold.headers.has('X-Analytics-Catalog-Revision')).toBe(false);
  const body = await cold.json();
  expect(body.podcast.events).toBe(1);
  expect(body.audiobook.events).toBe(1);
  for (const content of ['podcast', 'audiobook', 'all', 'unknown']) {
    const warm = await get('/api/spoken?timezone=UTC&content=' + content);
    expect(warm.headers.get('X-Analytics-Cache')).toBe('hit');
    expect(await warm.json()).toEqual(body);
  }
  expect(cache.stats.computations).toBe(1);
  const page = await get(
    '/api/spoken/episodes?timezone=UTC&kind=audiobook&show=book&content=music',
  );
  expect(
    (await page.json()).items.map((i: { title: string }) => i.title),
  ).toEqual(['Chapter 1']);
  expect(
    (
      await get(
        '/api/spoken/episodes?timezone=UTC&kind=audiobook&show=book&content=all',
      )
    ).headers.get('X-Analytics-Cache'),
  ).toBe('hit');
  // New records replace the cached answer.
  importHistory(db, 'b.json', [
    episode('2025-01-13T12:00:00Z', 'Alpha Cast', 'Two'),
  ]);
  expect(
    (await (await get('/api/spoken?timezone=UTC')).json()).podcast.events,
  ).toBe(2);
});

test('the HTTP routes serve both views and reject invalid requests', async () => {
  const db = database();
  importHistory(db, 'a.json', [
    episode('2025-01-10T12:00:00Z', 'Alpha Cast', 'One'),
  ]);
  const app = createApp(db, { publicUrl: base });
  cleanups.push(() => app.close());
  const overview = await app.handle(
    new Request(base + '/api/spoken?timezone=UTC&content=music'),
  );
  expect(overview.status).toBe(200);
  expect((await overview.json()).podcast.shows[0].name).toBe('Alpha Cast');
  const page = await app.handle(
    new Request(
      base + '/api/spoken/episodes?timezone=UTC&kind=podcast&show=alpha%20cast',
    ),
  );
  expect((await page.json()).total).toBe(1);
  const invalid = await app.handle(
    new Request(base + '/api/spoken/episodes?kind=album&show=x'),
  );
  expect(invalid.status).toBe(400);
});

test('reuses cached spoken aggregates across overview() and episodes() without rescanning rows', () => {
  const db = database();
  importHistory(db, 'a.json', [
    episode('2025-01-01T10:00:00Z', 'Show A', 'Ep 1', 1200000),
    episode('2025-01-02T10:00:00Z', 'Show A', 'Ep 2', 900000),
    episode('2025-01-03T10:00:00Z', 'Show A', 'Ep 3', 900000),
    episode('2025-01-04T10:00:00Z', 'Show B', 'Ep 1', 600000),
    chapter('2025-01-05T10:00:00Z', 'Book A', 'Ch 1', 1500000),
    song('2025-01-06T10:00:00Z', 'Band', 'Track 1'),
    song('2025-01-07T10:00:00Z', 'Band', 'Track 2'),
  ]);
  const baseAnalytics = createAnalytics(db);
  let resolveArtistCalls = 0;
  let keyForTrackCalls = 0;
  const instrumented = {
    ...baseAnalytics,
    exploreData(f: ReturnType<typeof parseFilters>) {
      const data = baseAnalytics.exploreData(f);
      return {
        ...data,
        resolveArtist(row: (typeof data.rows)[number]) {
          resolveArtistCalls++;
          return data.resolveArtist(row);
        },
        keyForTrack(row: (typeof data.rows)[number]) {
          keyForTrackCalls++;
          return data.keyForTrack(row);
        },
      };
    },
  };
  const service = createSpoken(instrumented);

  const ov1 = service.overview(filters());
  expect(ov1.podcast.events).toBe(4);
  expect(ov1.audiobook.events).toBe(1);
  // Only the 5 spoken rows are resolved during the initial collect().
  expect(resolveArtistCalls).toBe(5);
  expect(keyForTrackCalls).toBe(5);

  // Subsequent overview() and episodes() calls (including different content
  // filters, multiple shows, pages, unknown shows, and opposite kinds) reuse
  // the cached spoken index without rescanning rows.
  expect(service.overview(filters('&content=music'))).toEqual(ov1);
  const page1 = service.episodes(
    filters('&content=podcast'),
    'podcast',
    'show a',
    0,
    2,
  );
  const page2 = service.episodes(
    filters('&content=all'),
    'podcast',
    'show a',
    2,
    2,
  );
  const showB = service.episodes(filters(), 'podcast', 'show b', 0, 25);
  const bookA = service.episodes(filters(), 'audiobook', 'book a', 0, 25);
  const missing = service.episodes(
    filters(),
    'podcast',
    'does not exist',
    0,
    25,
  );
  const opposite = service.episodes(filters(), 'audiobook', 'show a', 0, 25);

  expect(resolveArtistCalls).toBe(5);
  expect(keyForTrackCalls).toBe(5);

  expect(page1.total).toBe(3);
  expect(page1.items.map((item) => item.title)).toEqual(['Ep 1', 'Ep 2']);
  expect(page2.items.map((item) => item.title)).toEqual(['Ep 3']);
  expect(showB.items.map((item) => item.title)).toEqual(['Ep 1']);
  expect(bookA.items.map((item) => item.title)).toEqual(['Ch 1']);
  expect(missing).toMatchObject({ total: 0, items: [] });
  expect(opposite).toMatchObject({ total: 0, items: [] });

  // Mutating a returned page array must not corrupt the cached sortedEpisodes.
  page1.items.reverse();
  const page1Again = service.episodes(filters(), 'podcast', 'show a', 0, 2);
  expect(page1Again.items.map((item) => item.title)).toEqual(['Ep 1', 'Ep 2']);
  expect(resolveArtistCalls).toBe(5);
});

test('lazy-sorted episodes match uncached tie-breaking and pagination across slices', () => {
  const db = database();
  importHistory(db, 'a.json', [
    // Highest measured_ms
    episode('2025-02-01T10:00:00Z', 'Cast', 'Top Time', 1800000),
    // Tied measured_ms (1200000), higher events wins (2 vs 1)
    episode('2025-02-02T10:00:00Z', 'Cast', 'More Events', 600000),
    episode('2025-02-03T10:00:00Z', 'Cast', 'More Events', 600000),
    episode('2025-02-04T10:00:00Z', 'Cast', 'Single Event', 1200000),
    // Tied measured_ms (600000) and events (1), key decides (Alpha before Beta)
    episode('2025-02-05T10:00:00Z', 'Cast', 'Tie Beta', 600000),
    episode('2025-02-06T10:00:00Z', 'Cast', 'Tie Alpha', 600000),
  ]);
  const cachedService = spoken(db);
  // Warm via second page first, then request first, overlapping, and past-end pages.
  for (const [offset, limit] of [
    [2, 2],
    [0, 2],
    [1, 3],
    [4, 2],
    [10, 5],
  ]) {
    const freshService = spoken(db);
    expect(
      cachedService.episodes(filters(), 'podcast', 'cast', offset, limit),
    ).toEqual(
      freshService.episodes(filters(), 'podcast', 'cast', offset, limit),
    );
  }
  const full = cachedService.episodes(filters(), 'podcast', 'cast', 0, 10);
  expect(full.items.map((item) => item.title)).toEqual([
    'Top Time',
    'More Events',
    'Single Event',
    'Tie Alpha',
    'Tie Beta',
  ]);
});

test('invalidates cached spoken aggregates on importHistory, bumpRevision, timezone, filters, and clock changes', () => {
  const db = database();
  importHistory(db, 'a.json', [
    // 2025-02-01T01:30:00Z is 2025-02-01 in UTC and 2025-01-31 in Buenos Aires.
    episode('2025-02-01T01:30:00Z', 'Boundary Show', 'First', 20000),
    episode('2025-02-10T12:00:00Z', 'Boundary Show', 'Second', 600000),
  ]);
  let now = Date.parse('2025-02-10T12:00:00Z');
  const baseAnalytics = createAnalytics(db, () => now);
  let resolveArtistCalls = 0;
  const instrumented = {
    ...baseAnalytics,
    exploreData(f: ReturnType<typeof parseFilters>) {
      const data = baseAnalytics.exploreData(f);
      return {
        ...data,
        resolveArtist(row: (typeof data.rows)[number]) {
          resolveArtistCalls++;
          return data.resolveArtist(row);
        },
      };
    },
  };
  const service = createSpoken(instrumented);

  // Initial UTC selection.
  const utc = service.episodes(filters(), 'podcast', 'boundary show');
  expect(utc.total).toBe(2);
  expect(utc.items.find((e) => e.title === 'First')?.first_day).toBe(
    '2025-02-01',
  );
  const callsAfterUtc = resolveArtistCalls;
  expect(callsAfterUtc).toBe(2);

  // Timezone change invalidates and computes local day boundaries accurately.
  const ba = service.episodes(
    filters('&timezone=America/Argentina/Buenos_Aires'),
    'podcast',
    'boundary show',
  );
  expect(ba.items.find((e) => e.title === 'First')?.first_day).toBe(
    '2025-01-31',
  );
  expect(resolveArtistCalls).toBe(callsAfterUtc + 2);

  // Filter change (minimum_ms) invalidates.
  const min30s = service.episodes(
    filters('&minimum_ms=30000'),
    'podcast',
    'boundary show',
  );
  expect(min30s.total).toBe(1);
  expect(min30s.items[0].title).toBe('Second');

  // Filter change (custom range) invalidates.
  const custom = service.episodes(
    filters('&range=custom&from=2025-02-05&to=2025-02-28'),
    'podcast',
    'boundary show',
  );
  expect(custom.total).toBe(1);
  expect(custom.items[0].title).toBe('Second');

  // Returning to the original UTC selection hits the cache.
  const beforeHit = resolveArtistCalls;
  expect(service.episodes(filters(), 'podcast', 'boundary show').total).toBe(2);
  expect(resolveArtistCalls).toBe(beforeHit);

  // bumpRevision() invalidates even without new rows.
  bumpRevision(db);
  expect(service.episodes(filters(), 'podcast', 'boundary show').total).toBe(2);
  expect(resolveArtistCalls).toBe(beforeHit + 2);

  // importHistory() invalidates and exposes new episodes immediately.
  importHistory(db, 'b.json', [
    episode('2025-02-11T12:00:00Z', 'Boundary Show', 'Third', 900000),
  ]);
  const afterImport = service.episodes(filters(), 'podcast', 'boundary show');
  expect(afterImport.total).toBe(3);
  expect(afterImport.items[0].title).toBe('Third');

  // Local midnight rollover invalidates rolling today-anchored selections.
  const rollingToday = filters('&range=28d&anchor=today');
  expect(service.episodes(rollingToday, 'podcast', 'boundary show').total).toBe(
    2,
  );
  now = Date.parse('2025-02-11T15:00:00Z');
  expect(service.episodes(rollingToday, 'podcast', 'boundary show').total).toBe(
    3,
  );
});
