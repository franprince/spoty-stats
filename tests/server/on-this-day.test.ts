import { afterEach, expect, test } from 'bun:test';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { importHistory } from '../../src/server/importer';
import { addExclusion } from '../../src/server/exclusions';
import { createArtists } from '../../src/server/artists';
import { mergeCatalog } from '../../src/server/catalog';
import {
  byListens,
  computeOnThisDayYears,
  createOnThisDay,
  identifiedArtist,
  parseDay,
} from '../../src/server/on-this-day';
import { calendar } from '../../src/server/analytics/calendar';
import type { Observation } from '../../src/shared/types';
import type {
  OnThisDayEntry,
  OnThisDayYear,
} from '../../src/shared/on-this-day';
import { calculationFor } from '../../src/server/analytics-cache/request';
import { dependsOnDay, pathPolicy } from '../../src/shared/analytics-cache';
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

const reported = (played_at: string, name: string, artist = 'Alpha') => ({
  played_at,
  track: { uri: uri(artist + name), name, artists: [{ name: artist }] },
});

test('earlier years are listed newest first with totals and the top three', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2022-11-18T08:00:00Z', 'One', 'Alpha'),
    event('2022-11-18T09:00:00Z', 'One', 'Alpha'),
    event('2022-11-18T10:00:00Z', 'Two', 'Alpha'),
    event('2022-11-18T11:00:00Z', 'Three', 'Beta'),
    event('2022-11-18T12:00:00Z', 'Four', 'Gamma'),
    event('2022-11-18T13:00:00Z', 'Five', 'Delta'),
    event('2022-11-19T08:00:00Z', 'Next day', 'Omega'),
    // 2023 has no record on this date and must simply be absent.
    event('2023-11-17T08:00:00Z', 'Day before', 'Omega'),
    event('2024-11-18T08:00:00Z', 'Six', 'Beta', { ms_played: 30000 }),
    // The current year is not an earlier year.
    event('2026-11-18T08:00:00Z', 'Today', 'Omega'),
  ]);
  const panel = createOnThisDay(
    db,
    createAnalytics(db),
    at('2026-11-18T15:00:00Z'),
  );
  const result = panel(filters());
  expect(result).toMatchObject({
    day: '2026-11-18',
    today: true,
    content: 'music',
    first_day: '2022-11-18',
  });
  expect(
    result.years.map((year) => [year.year, year.day, year.events]),
  ).toEqual([
    [2024, '2024-11-18', 1],
    [2022, '2022-11-18', 6],
  ]);
  const [recent, old] = result.years;
  expect(recent).toMatchObject({ measured_ms: 30000, measured_events: 1 });
  expect(old).toMatchObject({ measured_ms: 720000, measured_events: 6 });
  expect(old.artists.map((item) => [item.name, item.events])).toEqual([
    ['Alpha', 3],
    ['Beta', 1],
    ['Delta', 1],
  ]);
  expect(
    old.songs.map((item) => [item.name, item.artist, item.events]),
  ).toEqual([
    ['One', 'Alpha', 2],
    ['Five', 'Delta', 1],
    ['Four', 'Gamma', 1],
  ]);
  // A requested day is described relative to its own year.
  const stepped = panel(filters(), '2026-11-19');
  expect(stepped).toMatchObject({ day: '2026-11-19', today: false });
  expect(stepped.years.map((year) => year.day)).toEqual(['2022-11-19']);
  expect(panel(filters(), '2024-11-18').years.map((y) => y.year)).toEqual([
    2022,
  ]);
});

test('ties in the top three are ordered by measured time, then by name', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2024-05-05T08:00:00Z', 'Zulu song', 'Zulu'),
    event('2024-05-05T09:00:00Z', 'Mike song', 'Mike'),
    event('2024-05-05T10:00:00Z', 'Echo song', 'Echo'),
    event('2024-05-05T11:00:00Z', 'Alpha song', 'Alpha'),
    event('2024-05-05T12:00:00Z', 'Long song', 'Yankee', {
      ms_played: 300000,
    }),
  ]);
  const read = () =>
    createOnThisDay(db, createAnalytics(db))(filters(), '2025-05-05').years[0];
  const year = read();
  expect(year.artists.map((item) => item.key)).toEqual([
    'yankee',
    'alpha',
    'echo',
  ]);
  expect(year.songs.map((item) => item.name)).toEqual([
    'Long song',
    'Alpha song',
    'Echo song',
  ]);
  expect(read()).toEqual(year);
});

test('local dates follow the selected timezone at the day boundary', () => {
  const db = memory();
  // 23:30 on 17 November in Buenos Aires is already 18 November in UTC.
  importHistory(db, 'history.json', [
    event('2024-11-18T02:30:00Z', 'Late', 'Alpha'),
    event('2024-11-18T03:30:00Z', 'Early', 'Beta'),
  ]);
  const clock = at('2026-11-18T02:30:00Z');
  const panel = createOnThisDay(db, createAnalytics(db), clock);
  const local = '&timezone=America%2FArgentina%2FBuenos_Aires';
  const buenosAires = parseFilters(new URLSearchParams(local.slice(1)));
  const today = panel(buenosAires);
  expect(today.day).toBe('2026-11-17');
  expect(today.years.map((year) => [year.day, year.events])).toEqual([
    ['2024-11-17', 1],
  ]);
  expect(today.years[0].songs[0].name).toBe('Late');
  expect(
    panel(buenosAires, '2026-11-18').years.map((year) => [
      year.day,
      year.songs[0].name,
    ]),
  ).toEqual([['2024-11-18', 'Early']]);
  const utc = panel(filters());
  expect(utc.day).toBe('2026-11-18');
  expect(utc.years[0]).toMatchObject({ day: '2024-11-18', events: 2 });
});

test('29 February matches leap years only', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2016-02-29', 'Leap 2016'),
    event('2019-02-28', 'Not a leap day'),
    event('2019-03-01', 'Also not a leap day'),
    event('2020-02-29', 'Leap 2020'),
    event('2024-02-29', 'Leap 2024'),
  ]);
  const panel = createOnThisDay(
    db,
    createAnalytics(db),
    at('2024-02-29T12:00:00Z'),
  );
  expect(panel(filters()).years.map((year) => year.day)).toEqual([
    '2020-02-29',
    '2016-02-29',
  ]);
  expect(panel(filters(), '2028-02-29').years.map((year) => year.year)).toEqual(
    [2024, 2020, 2016],
  );
  expect(panel(filters(), '2025-02-28').years.map((year) => year.day)).toEqual([
    '2019-02-28',
  ]);
  expect(() => parseDay('2025-02-29')).toThrow('valid YYYY-MM-DD');
});

test('no earlier years and an empty archive are reported as such', () => {
  const db = memory();
  const panel = createOnThisDay(
    db,
    createAnalytics(db),
    at('2026-11-18T12:00:00Z'),
  );
  expect(panel(filters())).toEqual({
    day: '2026-11-18',
    today: true,
    content: 'music',
    first_day: null,
    years: [],
    media: {},
  });
  importHistory(db, 'history.json', [event('2026-03-01'), event('2026-11-18')]);
  expect(panel(filters())).toMatchObject({
    first_day: '2026-03-01',
    years: [],
  });
});

test('skips, exclusions, artist groups and content follow the analytics engine', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2024-07-04T08:00:00Z', 'Kept', 'Alpha'),
    event('2024-07-04T09:00:00Z', 'Skipped', 'Alpha', { skipped: true }),
    event('2024-07-04T10:00:00Z', 'Excluded', 'Hidden'),
    event('2024-07-04T11:00:00Z', 'Alias song', 'Alias'),
    {
      ts: '2024-07-04T12:00:00Z',
      ms_played: 600000,
      episode_name: 'Episode',
      episode_show_name: 'Show',
      spotify_episode_uri: 'spotify:episode:' + 'E'.repeat(22),
    },
    {
      ts: '2024-07-04T13:00:00Z',
      ms_played: 60000,
      master_metadata_track_name: 'No credit',
      master_metadata_album_artist_name: null,
      spotify_track_uri: uri('nocredit'),
      skipped: false,
    },
  ]);
  importHistory(db, 'recent.json', [
    reported('2023-07-04T08:00:00Z', 'Reported'),
  ]);
  addExclusion(db, { kind: 'artist', key: 'hidden' });
  const artists = createArtists(db);
  const group = artists.group({
    key: 'alpha',
    revision: artists.configuration('alpha').revision,
    name: 'Combined',
    members: ['alpha', 'alias'],
  });
  const panel = createOnThisDay(db, createAnalytics(db));
  const music = panel(filters(), '2025-07-04');
  expect(music.years.map((year) => [year.year, year.events])).toEqual([
    [2024, 3],
    [2023, 1],
  ]);
  // Unidentified credits stay in the day's total but never lead a list.
  expect(music.years[0].artists).toEqual([
    {
      key: group.key,
      name: 'Combined',
      events: 2,
      measured_ms: 240000,
      measured_events: 2,
    },
  ]);
  expect(music.years[0].songs.map((item) => item.name).sort()).toEqual([
    'Alias song',
    'Kept',
    'No credit',
  ]);
  // A listen without a measured duration is unknown, not zero.
  expect(music.years[1]).toMatchObject({
    events: 1,
    measured_ms: 0,
    measured_events: 0,
  });
  const all = panel(filters('&content=all'), '2025-07-04').years[0];
  expect(all.events).toBe(4);
  expect(all.artists.map((item) => item.name)).toContain('Show');
  expect(all.songs.some((item) => item.name === 'Episode')).toBe(false);
  const podcasts = panel(filters('&content=podcast'), '2025-07-04');
  expect(podcasts.years).toHaveLength(1);
  expect(podcasts.years[0]).toMatchObject({ events: 1, songs: [] });
});

test('saved artwork is attached for the listed artists and songs only', () => {
  const db = memory();
  const trackId = 'T'.repeat(22),
    artistId = 'A'.repeat(22);
  importHistory(db, 'history.json', [
    event('2024-07-04', 'Covered', 'Alpha', {
      spotify_track_uri: 'spotify:track:' + trackId,
    }),
    event('2024-07-05', 'Other day', 'Beta'),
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
  const result = createOnThisDay(db, createAnalytics(db))(
    filters(),
    '2026-07-04',
  );
  expect(result.media).toEqual({
    'artist:alpha': {
      kind: 'artist',
      name: 'Alpha',
      image: 'https://i.scdn.co/image/portrait',
      artwork_kind: 'artist',
    },
    ['track:spotify:track:' + trackId]: {
      kind: 'track',
      name: 'Covered',
      artist: 'Alpha',
      image: 'https://i.scdn.co/image/cover',
      artwork_kind: 'album',
    },
  });
});

test('only years inside the selection are listed', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2019-11-18T08:00:00Z'),
    event('2020-11-18T08:00:00Z'),
    event('2021-11-18T08:00:00Z'),
    event('2022-11-18T08:00:00Z'),
  ]);
  const onThisDay = createOnThisDay(
    db,
    createAnalytics(db),
    at('2026-11-18T12:00:00Z'),
  )(filters('&range=custom&from=2020-01-01&to=2021-12-31'));
  expect(onThisDay.years.map((y) => y.year)).toEqual([2021, 2020]);
  expect(onThisDay.first_day).toBe('2020-11-18');
});

test('requests are validated and only the undated form follows the clock', () => {
  const request = (query: string) =>
    calculationFor(new URL('http://local/api/on-this-day?' + query))!;
  const undated = 'timezone=UTC&range=28d&anchor=today&minimum_ms=30000';
  expect(request(undated)).toMatchObject({
    kind: '/api/on-this-day',
    query: calculationFor(new URL('http://local/api/home-timeline?' + undated))!
      .query,
    clock: true,
    catalog: true,
  });
  expect(request('timezone=UTC&range=all&day=2024-02-29').clock).toBe(false);
  expect(request('timezone=UTC&range=28d&day=2024-02-29').clock).toBe(true);
  for (const day of [
    '2025-02-29',
    '2025-13-01',
    '20250101',
    '1899-12-31',
    '2101-01-01',
    'today',
  ])
    expect(() => request('day=' + day)).toThrow('valid YYYY-MM-DD');
  expect(() => request('timezone=Mars%2FPhobos')).toThrow('Invalid timezone');
  expect(() => request('content=vinyl')).toThrow('Invalid report filter');
});

test('the cached answer rolls over at local midnight; dated answers stay cached', async () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2024-09-27T12:00:00Z', 'Before midnight'),
    event('2024-09-28T12:00:00Z', 'After midnight'),
  ]);
  // 23:59:59 on 27 September in Buenos Aires.
  let now = Date.parse('2026-09-28T02:59:59Z');
  const analyticsService = createAnalyticsService(db, { now: () => now });
  const app = createApp(db, {
    publicUrl: 'http://localhost:3001',
    analyticsService,
  });
  try {
    const get = (query = '') =>
      app.handle(
        new Request(
          'http://localhost:3001/api/on-this-day?timezone=America%2FArgentina%2FBuenos_Aires' +
            query,
        ),
      );
    const before = await get();
    expect(before.headers.get('X-Analytics-Day')).toBe('2026-09-27');
    expect(before.headers.get('X-Analytics-Cache')).toBe('miss');
    expect((await before.json()).years[0].songs[0].name).toBe(
      'Before midnight',
    );
    expect((await get()).headers.get('X-Analytics-Cache')).toBe('hit');
    const dated = await get('&day=2026-09-27');
    expect(dated.headers.get('X-Analytics-Day')).toBe('');
    expect(await dated.json()).toMatchObject({ today: false });
    now += 2000;
    const after = await get();
    expect(after.headers.get('X-Analytics-Day')).toBe('2026-09-28');
    expect(after.headers.get('X-Analytics-Cache')).toBe('miss');
    const body = await after.json();
    expect(body).toMatchObject({ day: '2026-09-28', today: true });
    expect(body.years[0].songs[0].name).toBe('After midnight');
    expect(
      (await get('&day=2026-09-27')).headers.get('X-Analytics-Cache'),
    ).toBe('hit');
    expect((await get('&day=2026-02-30')).status).toBe(400);
  } finally {
    app.close();
  }
});

test('entity details embed on_this_day placements for artists and tracks with tie-sharing ranks, null when absent, and omit for albums', () => {
  const db = memory();
  const trackUri = (id: string) => 'spotify:track:' + id.padEnd(22, 'x');
  importHistory(db, 'history.json', [
    // 2025-11-18: Alpha and Beta tie at 2 plays (share place 1), Gamma has 1 (place 3), Zeta has 1 (outside top 3 by name)
    event('2025-11-18T08:00:00Z', 'One', 'Alpha', {
      spotify_track_uri: trackUri('one'),
      ms_played: 120000,
    }),
    event('2025-11-18T09:00:00Z', 'One', 'Alpha', {
      spotify_track_uri: trackUri('one'),
      ms_played: 120000,
    }),
    event('2025-11-18T10:00:00Z', 'Two', 'Beta', {
      spotify_track_uri: trackUri('two'),
      ms_played: 90000,
    }),
    event('2025-11-18T11:00:00Z', 'Two', 'Beta', {
      spotify_track_uri: trackUri('two'),
      ms_played: 90000,
    }),
    event('2025-11-18T12:00:00Z', 'Three', 'Gamma', {
      spotify_track_uri: trackUri('three'),
      ms_played: 60000,
    }),
    event('2025-11-18T13:00:00Z', 'Four', 'Zeta', {
      spotify_track_uri: trackUri('four'),
      ms_played: 60000,
    }),
    // 2023-11-18: Beta leads alone with 3 plays (place 1)
    event('2023-11-18T08:00:00Z', 'Two', 'Beta', {
      spotify_track_uri: trackUri('two'),
      ms_played: 60000,
    }),
    event('2023-11-18T09:00:00Z', 'Two', 'Beta', {
      spotify_track_uri: trackUri('two'),
      ms_played: 60000,
    }),
    event('2023-11-18T10:00:00Z', 'Two', 'Beta', {
      spotify_track_uri: trackUri('two'),
      ms_played: 60000,
    }),
    // Different day: Epsilon never placed on 11-18
    event('2025-05-01T10:00:00Z', 'Five', 'Epsilon', {
      spotify_track_uri: trackUri('five'),
      ms_played: 60000,
    }),
    // Same year as today (2026-11-18): must not count as a prior year
    event('2026-11-18T08:00:00Z', 'Five', 'Epsilon', {
      spotify_track_uri: trackUri('five'),
      ms_played: 60000,
    }),
  ]);
  const analytics = createAnalytics(db, at('2026-11-18T12:00:00Z'));
  const f = filters('&range=all');

  const beta = analytics.details(f, 'artist', 'beta')!;
  expect(beta.on_this_day).toEqual({
    day: '2026-11-18',
    places: [
      {
        year: 2025,
        place: 1,
        events: 2,
        measured_ms: 180000,
        measured_events: 2,
      },
      {
        year: 2023,
        place: 1,
        events: 3,
        measured_ms: 180000,
        measured_events: 3,
      },
    ],
  });

  const gamma = analytics.details(f, 'artist', 'gamma')!;
  expect(gamma.on_this_day).toEqual({
    day: '2026-11-18',
    places: [
      {
        year: 2025,
        place: 3,
        events: 1,
        measured_ms: 60000,
        measured_events: 1,
      },
    ],
  });

  // Track placement matches song top-three with tie-sharing rank
  const trackTwo = analytics.details(f, 'track', trackUri('two'))!;
  expect(trackTwo.on_this_day).toEqual({
    day: '2026-11-18',
    places: [
      {
        year: 2025,
        place: 1,
        events: 2,
        measured_ms: 180000,
        measured_events: 2,
      },
      {
        year: 2023,
        place: 1,
        events: 3,
        measured_ms: 180000,
        measured_events: 3,
      },
    ],
  });

  // Non-placing artist and track return explicit null
  expect(analytics.details(f, 'artist', 'zeta')!.on_this_day).toBeNull();
  expect(analytics.details(f, 'artist', 'epsilon')!.on_this_day).toBeNull();
  expect(
    analytics.details(f, 'track', trackUri('five'))!.on_this_day,
  ).toBeNull();

  // Album requests omit on_this_day completely
  const album = analytics.details(f, 'album', 'beta:beta album')!;
  expect('on_this_day' in album).toBe(false);
  expect(album.on_this_day).toBeUndefined();
});

test('calculationFor and dependsOnDay mark /api/entity clock-dependent and rotate cache at local midnight', async () => {
  const entityPolicy = pathPolicy('/api/entity');
  expect(entityPolicy.clock).toBe('today');
  expect(
    dependsOnDay(
      entityPolicy,
      new URLSearchParams('timezone=UTC&range=all&kind=artist&key=alpha'),
    ),
  ).toBe(true);
  expect(
    dependsOnDay(
      entityPolicy,
      new URLSearchParams(
        'timezone=UTC&range=custom&from=2024-01-01&to=2024-12-31&kind=artist&key=alpha',
      ),
    ),
  ).toBe(true);
  expect(
    calculationFor(
      new URL(
        'http://local/api/entity?timezone=UTC&range=all&kind=artist&key=alpha',
      ),
    )?.clock,
  ).toBe(true);
  expect(
    calculationFor(
      new URL(
        'http://local/api/entity?timezone=UTC&range=custom&from=2024-01-01&to=2024-12-31&kind=track&key=k1',
      ),
    )?.clock,
  ).toBe(true);

  const db = memory();
  importHistory(db, 'history.json', [
    event('2024-09-27T12:00:00Z', 'Before midnight', 'Alpha'),
    event('2024-09-28T12:00:00Z', 'After midnight', 'Beta'),
  ]);
  // 23:59:59 on 27 September in Buenos Aires.
  let now = Date.parse('2026-09-28T02:59:59Z');
  const analyticsService = createAnalyticsService(db, { now: () => now });
  const app = createApp(db, {
    publicUrl: 'http://localhost:3001',
    analyticsService,
  });
  try {
    const getEntity = (key: string) =>
      app.handle(
        new Request(
          `http://localhost:3001/api/entity?timezone=America%2FArgentina%2FBuenos_Aires&range=all&kind=artist&key=${key}`,
        ),
      );
    const before = await getEntity('alpha');
    expect(before.headers.get('X-Analytics-Day')).toBe('2026-09-27');
    expect(before.headers.get('X-Analytics-Cache')).toBe('miss');
    expect((await before.json()).on_this_day).toEqual({
      day: '2026-09-27',
      places: [
        {
          year: 2024,
          place: 1,
          events: 1,
          measured_ms: 120000,
          measured_events: 1,
        },
      ],
    });
    expect((await getEntity('alpha')).headers.get('X-Analytics-Cache')).toBe(
      'hit',
    );
    // Cross local midnight into 2026-09-28
    now += 2000;
    const after = await getEntity('alpha');
    expect(after.headers.get('X-Analytics-Day')).toBe('2026-09-28');
    expect(after.headers.get('X-Analytics-Cache')).toBe('miss');
    expect((await after.json()).on_this_day).toBeNull();
  } finally {
    app.close();
  }
});

function makeObservation(
  id: string,
  iso: string,
  artist: string,
  title: string,
  extra: Partial<Observation> = {},
): Observation {
  return {
    id,
    source: 'extended',
    content_type: 'music',
    occurred_at: Date.parse(iso),
    timestamp_kind: 'end',
    precision: 'second',
    title,
    artist,
    album: `${artist} Album`,
    uri: `spotify:track:${id.padEnd(22, '0').slice(0, 22)}`,
    ms_played: 120000,
    track_duration_ms: 180000,
    skipped: 0,
    ...extra,
  };
}

function linearComputeOnThisDayYears(
  rows: readonly Observation[],
  day: string,
  local: (timestamp: number) => { day: string },
  resolveArtist: (row: Observation) => { key: string; name: string },
  keyForTrack: (row: Observation) => string,
  onMusicRow?: (
    row: Observation,
    artist: { key: string; name: string },
    trackKey: string,
  ) => void,
): OnThisDayYear[] {
  const monthDay = day.slice(5);
  const before = day.slice(0, 4);
  type Bucket = Omit<OnThisDayYear, 'artists' | 'songs'> & {
    artists: Map<string, OnThisDayEntry>;
    songs: Map<string, OnThisDayEntry>;
  };
  const buckets = new Map<string, Bucket>();
  const count = (
    map: Map<string, OnThisDayEntry>,
    entry: OnThisDayEntry,
    ms: number | null,
  ) => {
    const item = map.get(entry.key) ?? entry;
    item.events++;
    item.measured_ms += ms ?? 0;
    item.measured_events += Number(ms !== null);
    map.set(entry.key, item);
  };
  for (const row of rows) {
    const localDay = local(row.occurred_at).day;
    if (localDay.slice(0, 4) >= before) break;
    if (localDay.slice(5) !== monthDay) continue;
    let bucket = buckets.get(localDay);
    if (!bucket) {
      bucket = {
        year: Number(localDay.slice(0, 4)),
        day: localDay,
        events: 0,
        measured_ms: 0,
        measured_events: 0,
        artists: new Map(),
        songs: new Map(),
      };
      buckets.set(localDay, bucket);
    }
    bucket.events++;
    bucket.measured_ms += row.ms_played ?? 0;
    bucket.measured_events += Number(row.ms_played !== null);
    const artist = resolveArtist(row);
    if (identifiedArtist(artist.key))
      count(
        bucket.artists,
        {
          key: artist.key,
          name: artist.name,
          events: 0,
          measured_ms: 0,
          measured_events: 0,
        },
        row.ms_played,
      );
    if (row.content_type !== 'music') continue;
    const trackKey = keyForTrack(row);
    onMusicRow?.(row, artist, trackKey);
    count(
      bucket.songs,
      {
        key: trackKey,
        name: row.title,
        artist: row.artist,
        events: 0,
        measured_ms: 0,
        measured_events: 0,
      },
      row.ms_played,
    );
  }
  const top = (map: Map<string, OnThisDayEntry>) =>
    [...map.values()].sort(byListens).slice(0, 3);
  return [...buckets.values()]
    .sort((a, b) => b.year - a.year)
    .map((bucket) => ({
      ...bucket,
      artists: top(bucket.artists),
      songs: top(bucket.songs),
    }));
}

test('computeOnThisDayYears matches linear scan output and onMusicRow order across timezones, DST transitions, leap days, and year boundaries', () => {
  const rows: Observation[] = [];
  let seq = 0;
  const pushAt = (
    iso: string,
    artist: string,
    title: string,
    extra: Partial<Observation> = {},
  ) => {
    seq++;
    rows.push(makeObservation(`row${seq}`, iso, artist, title, extra));
  };

  for (const year of [2016, 2019, 2020, 2023, 2024, 2025, 2026]) {
    const hours = ['00:15', '05:30', '10:30', '14:15', '18:45', '23:30'];
    // Year boundaries (12-31 of prior year, 01-01, 12-31, and 01-01 of next year)
    for (const hour of hours) {
      pushAt(
        `${year - 1}-12-31T${hour}:00Z`,
        'Alpha',
        `NYE-${year - 1}-${hour}`,
      );
      pushAt(`${year}-01-01T${hour}:00Z`, 'Beta', `NYD-${year}-${hour}`);
      pushAt(`${year}-12-31T${hour}:00Z`, 'Gamma', `End-${year}-${hour}`);
    }
    // Leap day window (Feb 28, Feb 29 on leap years, Mar 01)
    for (const hour of ['01:00', '12:00', '23:00']) {
      pushAt(`${year}-02-28T${hour}:00Z`, 'Delta', `Feb28-${year}-${hour}`);
      if ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0) {
        pushAt(
          `${year}-02-29T${hour}:00Z`,
          'LeapArtist',
          `Leap-${year}-${hour}`,
        );
      }
      pushAt(`${year}-03-01T${hour}:00Z`, 'Echo', `Mar01-${year}-${hour}`);
    }
    // DST transition windows (US spring/fall and Chile/Santiago fall/spring)
    for (const md of ['03-10', '04-06', '09-07', '11-03']) {
      for (const hour of [
        '00:30',
        '03:30',
        '05:30',
        '06:30',
        '15:00',
        '23:30',
      ]) {
        pushAt(
          `${year}-${md}T${hour}:00Z`,
          seq % 5 === 0 ? '' : 'DstArtist',
          `DST-${year}-${md}-${hour}`,
          {
            content_type: seq % 4 === 0 ? 'podcast' : 'music',
            ms_played: seq % 3 === 0 ? null : 60000 + (seq % 5) * 10000,
          },
        );
      }
    }
  }
  rows.sort(
    (a, b) => a.occurred_at - b.occurred_at || a.id.localeCompare(b.id),
  );

  const resolveArtist = (row: Observation) => ({
    key: row.artist ? row.artist.toLowerCase() : 'unidentified artist',
    name: row.artist || 'Unidentified artist',
  });
  const keyForTrack = (row: Observation) => row.uri ?? row.title;

  const timezones = [
    'UTC',
    'America/New_York',
    'Pacific/Kiritimati',
    'Pacific/Niue',
    'Asia/Kathmandu',
    'America/Santiago',
  ];
  const targetDays = [
    '2026-01-01',
    '2026-12-31',
    '2028-02-29',
    '2026-03-10',
    '2026-04-06',
    '2026-09-07',
    '2026-11-03',
  ];

  let nonEmptyComparisons = 0;
  for (const tz of timezones) {
    const local = calendar(tz);
    for (const day of targetDays) {
      const actualCallbacks: string[] = [];
      const expectedCallbacks: string[] = [];
      const actual = computeOnThisDayYears(
        rows,
        day,
        local,
        resolveArtist,
        keyForTrack,
        (row, artist, trackKey) =>
          actualCallbacks.push(`${row.id}:${artist.key}:${trackKey}`),
      );
      const expected = linearComputeOnThisDayYears(
        rows,
        day,
        local,
        resolveArtist,
        keyForTrack,
        (row, artist, trackKey) =>
          expectedCallbacks.push(`${row.id}:${artist.key}:${trackKey}`),
      );
      expect(actual).toEqual(expected);
      expect(actualCallbacks).toEqual(expectedCallbacks);
      if (actual.length > 0) nonEmptyComparisons++;
    }
  }
  expect(nonEmptyComparisons).toBe(timezones.length * targetDays.length);
});

test('computeOnThisDayYears handles empty and single-year archives', () => {
  const baseLocal = calendar('America/New_York');
  const resolveArtist = (row: Observation) => ({
    key: row.artist.toLowerCase(),
    name: row.artist,
  });
  const keyForTrack = (row: Observation) => row.uri ?? row.title;

  // Empty archive makes zero local() calls and returns [].
  let emptyCalls = 0;
  expect(
    computeOnThisDayYears(
      [],
      '2026-06-15',
      (ts) => {
        emptyCalls++;
        return baseLocal(ts);
      },
      resolveArtist,
      keyForTrack,
    ),
  ).toEqual([]);
  expect(emptyCalls).toBe(0);

  // Single-year archive in the target year returns [] immediately.
  const sameYearRows = [
    makeObservation('a', '2026-01-15T12:00:00Z', 'Alpha', 'One'),
    makeObservation('b', '2026-06-15T12:00:00Z', 'Alpha', 'Two'),
  ];
  let sameYearCalls = 0;
  expect(
    computeOnThisDayYears(
      sameYearRows,
      '2026-06-15',
      (ts) => {
        sameYearCalls++;
        return baseLocal(ts);
      },
      resolveArtist,
      keyForTrack,
    ),
  ).toEqual([]);
  expect(sameYearCalls).toBe(1);

  // Single-year archive in a prior year returns matching rows in order.
  const priorYearRows = [
    makeObservation('p1', '2024-06-14T12:00:00Z', 'Alpha', 'Before'),
    makeObservation('p2', '2024-06-15T12:00:00Z', 'Alpha', 'Match 1'),
    makeObservation('p3', '2024-06-15T18:00:00Z', 'Beta', 'Match 2'),
    makeObservation('p4', '2024-06-16T12:00:00Z', 'Alpha', 'After'),
  ];
  const actualCallbacks: string[] = [];
  const expectedCallbacks: string[] = [];
  const actual = computeOnThisDayYears(
    priorYearRows,
    '2026-06-15',
    baseLocal,
    resolveArtist,
    keyForTrack,
    (row) => actualCallbacks.push(row.id),
  );
  const expected = linearComputeOnThisDayYears(
    priorYearRows,
    '2026-06-15',
    baseLocal,
    resolveArtist,
    keyForTrack,
    (row) => expectedCallbacks.push(row.id),
  );
  expect(actual).toEqual(expected);
  expect(actual.map((y) => [y.year, y.events])).toEqual([[2024, 2]]);
  expect(actualCallbacks).toEqual(['p2', 'p3']);
  expect(actualCallbacks).toEqual(expectedCallbacks);
});

test('computeOnThisDayYears binary-searches per-year windows instead of scanning the full archive', () => {
  const count = 10_000;
  const start = Date.UTC(2021, 0, 1, 0, 0, 0);
  const end = Date.UTC(2026, 0, 1, 0, 0, 0);
  const step = Math.floor((end - start) / count);
  const rows: Observation[] = Array.from({ length: count }, (_, i) =>
    makeObservation(
      `ev${i}`,
      new Date(start + i * step).toISOString(),
      `Artist ${i % 20}`,
      `Track ${i % 50}`,
    ),
  );

  const baseLocal = calendar('America/New_York');
  const resolveArtist = (row: Observation) => ({
    key: row.artist.toLowerCase(),
    name: row.artist,
  });
  const keyForTrack = (row: Observation) => row.uri ?? row.title;

  let localCalls = 0;
  const actual = computeOnThisDayYears(
    rows,
    '2026-06-15',
    (ts) => {
      localCalls++;
      return baseLocal(ts);
    },
    resolveArtist,
    keyForTrack,
  );
  const expected = linearComputeOnThisDayYears(
    rows,
    '2026-06-15',
    baseLocal,
    resolveArtist,
    keyForTrack,
  );

  expect(actual).toEqual(expected);
  expect(actual).toHaveLength(5);
  // A full linear scan calls local() 10,000 times; padded 3-day windows inspect < 2% of rows.
  expect(localCalls).toBeLessThan(count * 0.05);
});

test('nearest recorded month-days are returned on empty dates and omitted when populated or without earlier years', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2023-12-21T10:00:00Z', 'Before', 'Alpha'),
    event('2024-12-26T10:00:00Z', 'After', 'Beta'),
    // Current year listens must not count as earlier-year jump targets.
    event('2026-12-23T10:00:00Z', 'This year before', 'Gamma'),
    event('2026-12-25T10:00:00Z', 'This year after', 'Delta'),
  ]);
  const panel = createOnThisDay(
    db,
    createAnalytics(db),
    at('2026-12-24T12:00:00Z'),
  );
  const empty = panel(filters());
  expect(empty.years).toEqual([]);
  expect(empty.nearest).toEqual({ previous: '12-21', next: '12-26' });

  // Populated dates omit nearest and add no extra scan.
  const populated = panel(filters(), '2026-12-21');
  expect(populated.years).toHaveLength(1);
  expect('nearest' in populated).toBe(false);

  // When a filter scopes out all earlier-year listens, nearest is omitted.
  const noEarlier = panel(
    filters('&range=custom&from=2026-01-01&to=2026-12-31'),
  );
  expect(noEarlier.years).toEqual([]);
  expect('nearest' in noEarlier).toBe(false);
});

test('nearest recorded month-days wrap across December 31 and January 1', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2024-01-02T10:00:00Z', 'Early Jan', 'Alpha'),
    event('2024-12-30T10:00:00Z', 'Late Dec', 'Beta'),
  ]);
  const panel = createOnThisDay(db, createAnalytics(db));

  // Jan 1 wraps backward to Dec 30 and steps forward to Jan 2.
  expect(panel(filters(), '2026-01-01').nearest).toEqual({
    previous: '12-30',
    next: '01-02',
  });
  // Dec 31 steps backward to Dec 30 and wraps forward to Jan 2.
  expect(panel(filters(), '2026-12-31').nearest).toEqual({
    previous: '12-30',
    next: '01-02',
  });
});

test('nearest recorded month-days include February 29 only when recorded in an earlier leap year', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2025-02-27T10:00:00Z', 'Feb 27', 'Alpha'),
    event('2025-03-01T10:00:00Z', 'Mar 1', 'Beta'),
  ]);
  const panel = createOnThisDay(db, createAnalytics(db));
  expect(panel(filters(), '2026-02-28').nearest).toEqual({
    previous: '02-27',
    next: '03-01',
  });

  importHistory(db, 'leap.json', [
    event('2024-02-29T10:00:00Z', 'Leap day', 'Gamma'),
  ]);
  expect(panel(filters(), '2026-02-28').nearest).toEqual({
    previous: '02-27',
    next: '02-29',
  });
  expect(panel(filters(), '2026-03-02').nearest).toEqual({
    previous: '03-01',
    next: '02-27',
  });
});

test('nearest recorded month-days return the same date for previous and next when only one earlier date exists', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    event('2023-07-04T09:00:00Z', 'Only date A', 'Alpha'),
    event('2024-07-04T15:00:00Z', 'Only date B', 'Beta'),
  ]);
  const panel = createOnThisDay(db, createAnalytics(db));
  expect(panel(filters(), '2026-12-24').nearest).toEqual({
    previous: '07-04',
    next: '07-04',
  });
});

test('nearest recorded month-days cap cutoff at current year when requesting next leap year for 29 February', () => {
  const db = memory();
  importHistory(db, 'history.json', [
    // Only listened in 2026 (current year): must never be offered when asking for 2028-02-29.
    event('2026-02-28T10:00:00Z', 'Current year Feb 28', 'Gamma'),
    event('2026-03-01T10:00:00Z', 'Current year Mar 1', 'Delta'),
  ]);
  const panel = createOnThisDay(
    db,
    createAnalytics(db),
    at('2026-02-28T12:00:00Z'),
  );
  const onlyCurrentYear = panel(filters(), '2028-02-29');
  expect(onlyCurrentYear.years).toEqual([]);
  expect('nearest' in onlyCurrentYear).toBe(false);

  // With earlier-year listens, 2028-02-29 must ignore closer 2026-only days and offer earlier-year dates.
  importHistory(db, 'earlier.json', [
    event('2025-02-25T10:00:00Z', 'Earlier Feb 25', 'Alpha'),
    event('2025-03-05T10:00:00Z', 'Earlier Mar 5', 'Beta'),
  ]);
  const withEarlier = panel(filters(), '2028-02-29');
  expect(withEarlier.years).toEqual([]);
  expect(withEarlier.nearest).toEqual({ previous: '02-25', next: '03-05' });
});
