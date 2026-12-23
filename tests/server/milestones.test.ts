import { afterEach, expect, test } from 'bun:test';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { importHistory } from '../../src/server/importer';
import { addExclusion } from '../../src/server/exclusions';
import { createArtists } from '../../src/server/artists';
import { mergeCatalog } from '../../src/server/catalog';
import { createMilestones } from '../../src/server/milestones';
import { calculationFor } from '../../src/server/analytics-cache/request';
import { createAnalyticsService } from '../../src/server/analytics-cache/service';
import { createApp } from '../../src/server/http';
import {
  closeDatabases,
  at,
  event,
  filters,
  memory,
  uri,
} from './fixtures/database';

afterEach(closeDatabases);

/** `count` listens an hour apart, starting at `start`. */
const run = (
  start: string,
  count: number,
  make: (i: number) => [title: string, artist: string, extra?: object],
) => {
  const first = Date.parse(start);
  return Array.from({ length: count }, (_, i) => {
    const [title, artist, extra] = make(i);
    return event(first + i * 3600000, title, artist, extra);
  });
};
const ids = (items: { id: string }[]) => items.map((item) => item.id);

test('the Nth counted listen names its song and day; skips and exclusions shift it', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2019-12-30T10:00:00Z', 'Skipped', 'Skipper', { skipped: true }),
    event('2019-12-31T10:00:00Z', 'Mistake', 'Hidden'),
    // 1,000 listens from 1 January 2020 00:00 UTC, one an hour.
    ...run('2020-01-01T00:00:00Z', 1000, (i) => ['Song ' + i, 'Artist ' + i]),
    event('2020-03-01T10:00:00Z', 'Later', 'Later artist'),
  ]);
  const analytics = createAnalytics(db);
  const milestones = createMilestones(
    db,
    analytics,
    at('2026-11-18T12:00:00Z'),
  );
  const before = milestones(filters());
  expect(before).toMatchObject({
    today: '2026-11-18',
    content: 'music',
    events: 1002,
    first_day: '2019-12-31',
    total: 0,
    next: { listens: { from: 1000, threshold: 5000, remaining: 3998 } },
  });
  // The skipped listen is not counted, so "Mistake" is the first counted one.
  expect(before.reached).toEqual([
    {
      id: 'listens:1000',
      kind: 'listens',
      threshold: 1000,
      day: '2020-02-11',
      track: {
        key: uri('Artist 998Song 998'),
        name: 'Song 998',
        artist: 'Artist 998',
      },
    },
  ]);
  addExclusion(db, { kind: 'artist', key: 'hidden' });
  const after = milestones(filters());
  expect(after.events).toBe(1001);
  expect(after.reached[0]).toMatchObject({
    id: 'listens:1000',
    day: '2020-02-11',
    track: { name: 'Song 999' },
  });
  // 744 January listens fall outside the selection; 256 February ones and "Later" remain.
  const february = milestones(
    filters('&range=custom&from=2020-02-01&to=2020-03-31'),
  );
  expect(february.events).toBe(257);
  expect(february.reached).toEqual([]);
});

test("counting starts at the selection's first counted listen", () => {
  const db = memory();
  importHistory(
    db,
    'history.json',
    run('2021-01-01T00:00:00Z', 1500, (i) => ['Song ' + i, 'Artist ' + i]),
  );
  const milestones = createMilestones(
    db,
    createAnalytics(db),
    at('2026-11-18T12:00:00Z'),
  );
  expect(
    milestones(filters('&range=custom&from=2021-01-11&to=2021-12-31'))
      .reached[0],
  ).toMatchObject({
    id: 'listens:1000',
    day: '2021-02-21',
    track: { name: 'Song 1239' },
  });
});

test('the day reached is a local date in the selected timezone', () => {
  const db = memory();
  // The 1,000th listen ends at 02:30 UTC, 23:30 the day before in Buenos Aires.
  importHistory(db, 'history.json', [
    ...run('2020-01-01T00:00:00Z', 999, (i) => ['Song ' + i, 'Artist ' + i]),
    event('2020-03-10T02:30:00Z', 'Thousandth', 'Late'),
  ]);
  const milestones = createMilestones(db, createAnalytics(db));
  expect(milestones(filters()).reached[0]).toMatchObject({
    day: '2020-03-10',
    track: { name: 'Thousandth' },
  });
  expect(
    milestones(
      parseFilters(
        new URLSearchParams('timezone=America/Argentina/Buenos_Aires'),
      ),
    ).reached[0],
  ).toMatchObject({ day: '2020-03-09', track: { name: 'Thousandth' } });
});

test('hours milestones add measured time only and ignore unknown durations', () => {
  const db = memory();
  const hour = { ms_played: 3600000 };
  importHistory(db, 'history.json', [
    ...run('2021-01-01T00:00:00Z', 99, (i) => ['Song ' + i, 'Alpha', hour]),
    event('2021-02-01T10:00:00Z', 'Half', 'Alpha', { ms_played: 1800000 }),
  ]);
  importHistory(db, 'later.json', [
    event('2021-02-03T10:00:00Z', 'Crossing', 'Alpha', { ms_played: 1800000 }),
    event('2021-02-04T10:00:00Z', 'After', 'Alpha', hour),
  ]);
  // Recently played records between the two exports carry no measured duration.
  importHistory(
    db,
    'recent.json',
    Array.from({ length: 30 }, (_, i) => ({
      played_at: new Date(Date.parse('2021-02-02T00:00:00Z') + i * 3600000)
        .toISOString()
        .replace('.000Z', 'Z'),
      track: {
        uri: uri('Reported' + i),
        name: 'Reported ' + i,
        artists: [{ name: 'Alpha' }],
      },
    })),
  );
  const result = createMilestones(db, createAnalytics(db))(filters());
  expect(result).toMatchObject({
    events: 132,
    measured_events: 102,
    measured_ms: 101 * 3600000,
    next: { hours: { threshold: 500, remaining_ms: 399 * 3600000 } },
  });
  // 30 unmeasured listens on 2 February do not bring the mark forward.
  expect(result.reached).toEqual([
    { id: 'hours:100', kind: 'hours', threshold: 100, day: '2021-02-03' },
  ]);
  const empty = memory();
  importHistory(empty, 'recent.json', [
    {
      played_at: '2021-02-02T00:00:00Z',
      track: { uri: uri('Only'), name: 'Only', artists: [{ name: 'Alpha' }] },
    },
  ]);
  expect(
    createMilestones(empty, createAnalytics(empty))(filters()),
  ).toMatchObject({
    events: 1,
    measured_events: 0,
    next: { listens: { threshold: 1000, remaining: 999 }, hours: null },
  });
});

test('songs and artist entries cross their marks on the day it happened, newest first', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    // 600 + 400 listens of two spellings that the owner groups below.
    ...run('2022-01-01T00:00:00Z', 600, (i) => [
      i < 250 ? 'Anthem' : 'Other ' + i,
      'Alpha',
    ]),
    ...run('2022-03-01T00:00:00Z', 400, (i) => ['Alias ' + i, 'Alias']),
  ]);
  const artists = createArtists(db);
  const group = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'Combined',
    members: ['alpha', 'alias'],
  });
  const result = createMilestones(db, createAnalytics(db))(filters());
  expect(result.total).toBe(1);
  expect(
    result.reached.map((item) => [item.id, item.day, item.threshold]),
  ).toEqual([
    // Both land on the same listen: the archive total is listed first.
    ['listens:1000', '2022-03-17', 1000],
    [`artist:1000:${group.key}`, '2022-03-17', 1000],
    ['song:250:' + uri('AlphaAnthem'), '2022-01-11', 250],
  ]);
  expect(result.reached[1].artist).toEqual({
    key: group.key,
    name: 'Combined',
  });
  expect(result.reached[2].track).toEqual({
    key: uri('AlphaAnthem'),
    name: 'Anthem',
    artist: 'Alpha',
  });
});

test('only song milestones are capped; headline milestones are all kept', () => {
  const db = memory();
  // 105 songs with 250 listens each, interleaved an hour apart.
  importHistory(
    db,
    'history.json',
    run('2015-01-01T00:00:00Z', 26250, (i) => [
      'Song ' + (i % 105),
      'Artist ' + (i % 105),
    ]),
  );
  const result = createMilestones(db, createAnalytics(db))(filters());
  expect(result.total).toBe(105);
  expect(result.reached.filter((item) => item.kind === 'song')).toHaveLength(
    100,
  );
  // 26,250 listens of two minutes are 875 measured hours.
  expect(ids(result.reached)).toEqual(
    expect.arrayContaining([
      'listens:1000',
      'listens:5000',
      'listens:10000',
      'listens:25000',
      'hours:100',
      'hours:500',
    ]),
  );
  expect(result.reached.map((item) => item.day)).toEqual(
    result.reached
      .map((item) => item.day)
      .sort()
      .reverse(),
  );
  expect(result.next).toEqual({
    listens: { from: 25000, threshold: 50000, remaining: 23750 },
    hours: { from: 500, threshold: 1000, remaining_ms: 125 * 3600000 },
  });
});

test('anniversaries of a first recorded listen are found across a year end', () => {
  const db = memory();
  const twenty = (start: string, artist: string, count = 20) =>
    run(start + 'T08:00:00Z', count, (i) => [artist + ' song ' + i, artist]);
  importHistory(db, 'history.json', [
    ...twenty('2020-01-05', 'January', 30),
    ...twenty('2021-12-20', 'Today'),
    ...twenty('2022-01-19', 'Edge', 25),
    ...twenty('2022-01-20', 'Too far'),
    ...twenty('2023-12-19', 'Yesterday'),
    ...twenty('2023-12-28', 'Too few', 19),
    ...twenty('2026-12-25', 'This year'),
  ]);
  const analytics = createAnalytics(db);
  const result = createMilestones(
    db,
    analytics,
    at('2026-12-20T12:00:00Z'),
  )(filters());
  expect(result.today).toBe('2026-12-20');
  expect(result.upcoming).toEqual([
    {
      key: 'today',
      name: 'Today',
      first_day: '2021-12-20',
      day: '2026-12-20',
      years: 5,
      days_until: 0,
      events: 20,
    },
    {
      key: 'january',
      name: 'January',
      first_day: '2020-01-05',
      day: '2027-01-05',
      years: 7,
      days_until: 16,
      events: 30,
    },
    {
      key: 'edge',
      name: 'Edge',
      first_day: '2022-01-19',
      day: '2027-01-19',
      years: 5,
      days_until: 30,
      events: 25,
    },
  ]);
  // The local date decides what "today" is.
  const tokyo = createMilestones(
    db,
    analytics,
    at('2026-12-19T16:00:00Z'),
  )(parseFilters(new URLSearchParams('timezone=Asia/Tokyo')));
  expect(tokyo.today).toBe('2026-12-20');
  expect(tokyo.upcoming.map((item) => [item.key, item.days_until])).toEqual([
    ['today', 0],
    ['january', 16],
    ['edge', 30],
  ]);
});

test('Coming up and Next appear only on All history', () => {
  const db = memory();
  const twenty = (start: string, artist: string) =>
    run(start + 'T08:00:00Z', 20, (i) => [artist + ' song ' + i, artist]);
  importHistory(db, 'history.json', [
    ...twenty('2021-12-20', 'Today'),
    // First heard inside the 12-month window, with its anniversary in five days.
    ...twenty('2025-12-25', 'Recent'),
  ]);
  const milestones = createMilestones(
    db,
    createAnalytics(db),
    at('2026-12-20T12:00:00Z'),
  );
  const all = milestones(filters());
  expect(all.upcoming.map((item) => item.key)).toEqual(['today', 'recent']);
  // Below the first mark, both bars start from zero.
  expect(all.next).toMatchObject({
    listens: { from: 0, threshold: 1000 },
    hours: { from: 0, threshold: 100 },
  });
  const year = milestones(filters('&range=12m'));
  expect(year.upcoming).toEqual([]);
  expect(year.next).toBeNull();
});

test('a 29 February start is marked on 28 February in other years', () => {
  const db = memory();
  importHistory(
    db,
    'history.json',
    run('2024-02-29T08:00:00Z', 20, (i) => ['Leap ' + i, 'Leap']),
  );
  const analytics = createAnalytics(db);
  expect(
    createMilestones(db, analytics, at('2027-02-10T12:00:00Z'))(filters())
      .upcoming,
  ).toEqual([
    {
      key: 'leap',
      name: 'Leap',
      first_day: '2024-02-29',
      day: '2027-02-28',
      years: 3,
      days_until: 18,
      events: 20,
    },
  ]);
  expect(
    createMilestones(db, analytics, at('2028-02-10T12:00:00Z'))(filters())
      .upcoming[0],
  ).toMatchObject({ day: '2028-02-29', years: 4, days_until: 19 });
});

test('only the fifty most-recorded artists are considered for anniversaries', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    // Fifty artists with 21 listens each, first recorded outside the window.
    ...run('2020-06-01T00:00:00Z', 50 * 21, (i) => [
      'Song ' + i,
      'Busy ' + String(i % 50).padStart(2, '0'),
    ]),
    ...run('2021-12-25T00:00:00Z', 20, (i) => ['Quiet ' + i, 'Quiet']),
  ]);
  const analytics = createAnalytics(db);
  const clock = at('2026-12-20T12:00:00Z');
  expect(createMilestones(db, analytics, clock)(filters()).upcoming).toEqual(
    [],
  );
  importHistory(db, 'more.json', [
    event('2022-05-01T00:00:00Z', 'One more', 'Quiet'),
    event('2022-05-02T00:00:00Z', 'Two more', 'Quiet'),
  ]);
  expect(
    createMilestones(
      db,
      analytics,
      clock,
    )(filters()).upcoming.map((item) => [item.key, item.years, item.events]),
  ).toEqual([['quiet', 5, 22]]);
});

test('other content keeps archive totals and leaves song and artist marks to music', () => {
  const db = memory();
  importHistory(
    db,
    'history.json',
    Array.from({ length: 1000 }, (_, i) => ({
      ts: new Date(Date.parse('2022-12-20T00:00:00Z') + i * 3600000)
        .toISOString()
        .replace('.000Z', 'Z'),
      ms_played: 1800000,
      episode_name: 'Episode',
      episode_show_name: 'Show',
      spotify_episode_uri: 'spotify:episode:' + 'E'.repeat(22),
    })),
  );
  const milestones = createMilestones(
    db,
    createAnalytics(db),
    at('2026-12-20T12:00:00Z'),
  );
  expect(milestones(filters())).toMatchObject({
    events: 0,
    total: 0,
    reached: [],
    upcoming: [],
  });
  const podcasts = milestones(filters('&content=podcast'));
  expect(podcasts.content).toBe('podcast');
  expect(ids(podcasts.reached)).toEqual([
    'listens:1000',
    'hours:500',
    'hours:100',
  ]);
  expect(podcasts.reached[0].track).toEqual({
    key: 'spotify:episode:' + 'E'.repeat(22),
    name: 'Episode',
    artist: 'Show',
  });
  expect(podcasts.upcoming).toEqual([]);
  expect(podcasts.media).toEqual({});
  expect(ids(milestones(filters('&content=all')).reached)).toEqual(
    ids(podcasts.reached),
  );
});

test('mixed content handles non-music listens marks, unidentified artists, and multi-hour jumps', () => {
  const db = memory();
  const trackUri = 'spotify:track:' + 'U'.repeat(22);
  const episodeUri = 'spotify:episode:' + 'M'.repeat(22);
  importHistory(db, 'history.json', [
    // 250 plays of a song with an unidentified artist.
    ...run('2021-12-20T00:00:00Z', 250, () => [
      'Mystery Song',
      'Unidentified artist',
      { spotify_track_uri: trackUri, ms_played: 60000 },
    ]),
    // 750 podcast episodes so the 1,000th overall listen is a podcast episode,
    // and the 999th listen crosses both 100h and 500h in a single listen.
    ...Array.from({ length: 750 }, (_, i) => ({
      ts: new Date(Date.parse('2022-06-01T00:00:00Z') + i * 3600000)
        .toISOString()
        .replace('.000Z', 'Z'),
      ms_played: i === 748 ? 600 * 3600000 : 60000,
      episode_name: 'Episode ' + i,
      episode_show_name: 'Show',
      spotify_episode_uri: episodeUri,
    })),
  ]);
  const result = createMilestones(
    db,
    createAnalytics(db),
    at('2026-12-20T12:00:00Z'),
  )(filters('&content=all'));
  expect(result.total).toBe(1);
  expect(ids(result.reached)).toEqual([
    'listens:1000',
    'hours:100',
    'hours:500',
    'song:250:' + trackUri,
  ]);
  expect(result.reached[0].track).toEqual({
    key: episodeUri,
    name: 'Episode 749',
    artist: 'Show',
  });
  expect(result.reached[3].track).toEqual({
    key: trackUri,
    name: 'Mystery Song',
    artist: 'Unidentified artist',
  });
  // Unidentified artists are not tracked for artist milestones or anniversaries,
  // and non-music listens milestones do not emit media entries.
  expect(result.upcoming).toEqual([]);
  expect(result.media).toEqual({
    ['track:' + trackUri]: {
      kind: 'track',
      name: 'Mystery Song',
      artist: 'Unidentified artist',
      image: null,
      artwork_kind: null,
    },
  });
  expect(result.next).toEqual({
    listens: { from: 1000, threshold: 5000, remaining: 4000 },
    hours: {
      from: 500,
      threshold: 1000,
      remaining_ms: 1000 * 3600000 - (600 * 3600000 + 999 * 60000),
    },
  });
});

test('saved artwork is attached for the listed songs and artists only', () => {
  const db = memory();
  const trackId = 'T'.repeat(22),
    artistId = 'A'.repeat(22);
  importHistory(db, 'history.json', [
    ...run('2021-12-25T00:00:00Z', 250, () => [
      'Covered',
      'Alpha',
      { spotify_track_uri: 'spotify:track:' + trackId },
    ]),
    event('2022-06-01', 'Unlisted', 'Beta'),
  ]);
  mergeCatalog(
    db,
    'track',
    trackId,
    {
      name: 'Covered',
      artist: 'Alpha',
      image: 'https://i.scdn.co/image/cover',
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    artistId,
    {
      name: 'Alpha',
      artist: 'Alpha',
      image: 'https://i.scdn.co/image/portrait',
    },
    'spotify-api',
  );
  const result = createMilestones(
    db,
    createAnalytics(db),
    at('2026-12-20T12:00:00Z'),
  )(filters());
  expect(ids(result.reached)).toEqual(['song:250:spotify:track:' + trackId]);
  expect(result.upcoming.map((item) => item.key)).toEqual(['alpha']);
  expect(result.media).toEqual({
    ['track:spotify:track:' + trackId]: {
      kind: 'track',
      name: 'Covered',
      artist: 'Alpha',
      image: 'https://i.scdn.co/image/cover',
      artwork_kind: 'album',
    },
    'artist:alpha': {
      kind: 'artist',
      name: 'Alpha',
      image: 'https://i.scdn.co/image/portrait',
      artwork_kind: 'artist',
    },
  });
});

test('the request keeps the whole selection and always follows the clock', () => {
  const request = (kind: string, query: string) =>
    calculationFor(new URL(`http://local/api/${kind}?${query}`))!;
  for (const query of [
    'timezone=UTC&range=custom&from=2024-01-01&to=2024-02-01',
    'timezone=UTC&content=all&minimum_ms=30000',
  ])
    expect(request('milestones', query)).toMatchObject({
      kind: '/api/milestones',
      query: request('home-timeline', query).query,
      clock: true,
    });
  expect(() => request('milestones', 'timezone=Mars%2FPhobos')).toThrow(
    'Invalid timezone',
  );
  expect(() => request('milestones', 'content=vinyl')).toThrow(
    'Invalid report filter',
  );
});

test('the cached answer is recounted from the new local day after midnight', async () => {
  const db = memory();
  importHistory(
    db,
    'history.json',
    run('2021-10-28T15:00:00Z', 20, (i) => ['Song ' + i, 'Alpha']),
  );
  // 23:59:59 on 27 September in Buenos Aires: 31 days before the anniversary.
  let now = Date.parse('2026-09-28T02:59:59Z');
  const analyticsService = createAnalyticsService(db, { now: () => now });
  const app = createApp(db, {
    publicUrl: 'http://localhost:3001',
    analyticsService,
  });
  try {
    const get = () =>
      app.handle(
        new Request(
          'http://localhost:3001/api/milestones?timezone=America%2FArgentina%2FBuenos_Aires',
        ),
      );
    const before = await get();
    expect(before.status).toBe(200);
    expect(before.headers.get('X-Analytics-Day')).toBe('2026-09-27');
    expect(await before.json()).toMatchObject({
      today: '2026-09-27',
      upcoming: [],
    });
    expect((await get()).headers.get('X-Analytics-Cache')).toBe('hit');
    now += 2000;
    const after = await get();
    expect(after.headers.get('X-Analytics-Day')).toBe('2026-09-28');
    expect(after.headers.get('X-Analytics-Cache')).toBe('miss');
    expect(await after.json()).toMatchObject({
      today: '2026-09-28',
      upcoming: [{ key: 'alpha', day: '2026-10-28', years: 5, days_until: 30 }],
    });
  } finally {
    app.close();
  }
});
