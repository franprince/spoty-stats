import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import { createExplore } from '../../src/server/explore';
import { createContextIndex } from '../../src/server/explore/context-index';
import {
  countryKey,
  countryName,
  createContextPlaces,
} from '../../src/server/explore/context-places';
import { platformFamily } from '../../src/server/explore/platform-family';
import { importHistory } from '../../src/server/importer';
import { addExclusion } from '../../src/server/exclusions';
import { createApp } from '../../src/server/http';

const databases: ReturnType<typeof openDatabase>[] = [];
const memory = () => {
  const db = openDatabase(':memory:');
  databases.push(db);
  return db;
};
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

let serial = 0;
/** One extended-export music row at the given instant. */
const play = (ts: string, extra: Record<string, unknown> = {}) => ({
  ts,
  ms_played: 120000,
  master_metadata_track_name: 'Song ' + serial++,
  master_metadata_album_artist_name: 'Alpha',
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: 'spotify:track:' + serial,
  skipped: false,
  ...extra,
});
const filters = (options = '') => parseFilters(new URLSearchParams(options));
const places = (db: ReturnType<typeof openDatabase>, options = '') =>
  createExplore(db, createAnalytics(db)).contextPlaces(filters(options));

test('platform text is grouped conservatively and unrecognized text is Other', () => {
  const table: [string, string][] = [
    ['Android OS 11 API 30 (samsung, SM-G991B)', 'android'],
    ['Android-tablet OS 7.0 API 24 (samsung, SM-T813)', 'android'],
    ['android', 'android'],
    ['iOS 15.1 (iPhone13,2)', 'ios'],
    ['iOS 9.3.5 (iPad2,5)', 'ios'],
    ['ios', 'ios'],
    ['iPhone OS 4.3.3 (iPhone3,1)', 'ios'],
    ['OS X 12.0.1 [arm 2]', 'macos'],
    ['OS X 10.15.7 [x86 8]', 'macos'],
    ['osx', 'macos'],
    ['macOS 14.1', 'macos'],
    ['Windows 10 (10.0.19044; x64)', 'windows'],
    ['Windows 7 (6.1.7601; x64; SP1; S)', 'windows'],
    ['windows', 'windows'],
    ['Linux [x86-64 0]', 'linux'],
    ['linux', 'linux'],
    ['web_player windows 10;chrome 96.0.4664.110;desktop', 'web'],
    ['web_player osx 10.15.7;safari 15.1;desktop', 'web'],
    ['web_player android 11;chrome 96.0.4664.104;mobile', 'web'],
    ['WebPlayer (websocket RFC6455)', 'web'],
    ['Partner sonos_ppc Sonos;Play1;;', 'tv'],
    ['Partner google cast_tv;Chromecast;;', 'tv'],
    ['Partner android_tv Sony;BRAVIA4KGB;;', 'tv'],
    ['Partner amazon_salmon Amazon;Echo_Dot;;', 'tv'],
    ['Partner scee_ps4 Sony;PS4;;', 'tv'],
    ['Partner microsoft_xboxone Microsoft;XboxOne;;', 'tv'],
    ['Partner webos_tv LG;webOS_TV;;', 'tv'],
    ['android_tv', 'tv'],
    ['ps4', 'tv'],
    ['tvOS 15.0 (AppleTV6,2)', 'tv'],
    ['Android OS 9 API 28 (Sony, BRAVIA 4K GB)', 'tv'],
    // Not recognized: never guessed from a partial resemblance.
    ['Partner garmin_watch Garmin;Venu;;', 'other'],
    ['Partner tesla_model3 Tesla;;;', 'other'],
    ['Windows Phone 8.1 (8.10.14219.0; ARM)', 'other'],
    ['webplayerish', 'other'],
    ['androidish thing', 'other'],
    ['linuxmint', 'other'],
    ['ChromeOS 96', 'other'],
    ['not_applicable', 'other'],
    ['unknown', 'other'],
    ['', 'other'],
  ];
  expect(table.map(([text]) => [text, platformFamily(text)])).toEqual(table);
  expect(platformFamily('  ANDROID os 12  ')).toBe('android');
});

test('connection countries keep unknown, placeholder and unrecognized values apart', () => {
  expect(
    [undefined, '', 'ZZ', 'zz', 'ar', 'ES', 'XK', 'Spain', 'A1'].map(
      countryKey,
    ),
  ).toEqual([
    'unknown',
    'unknown',
    'unknown',
    'unknown',
    'AR',
    'ES',
    'XK',
    'unrecognized',
    'unrecognized',
  ]);
  expect(
    ['AR', 'ES', 'BV', 'XK', 'unknown', 'unrecognized'].map(countryName),
  ).toEqual([
    'Argentina',
    'Spain',
    'Bouvet Island',
    'XK',
    'Unknown',
    'Unrecognized value',
  ]);
});

test('devices and places are counted per local month for counted extended events only', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    play('2026-01-05T10:00:00Z', {
      platform: 'Android OS 11 API 30 (samsung, SM-G991B)',
      conn_country: 'AR',
      ip_addr: 'secret-private-address',
    }),
    play('2026-01-05T11:00:00Z', { platform: 'android', conn_country: 'AR' }),
    play('2026-01-20T10:00:00Z', {
      platform: 'web_player windows 10;chrome 96.0.4664.110;desktop',
      conn_country: 'ZZ',
    }),
    // No platform and no country: stays in every denominator as unknown.
    play('2026-01-21T10:00:00Z'),
    play('2026-01-22T10:00:00Z', { platform: '', conn_country: '' }),
    // February has no extended event at all; March resumes elsewhere.
    play('2026-03-02T10:00:00Z', {
      platform: 'mystery device 9000',
      conn_country: 'ES',
    }),
    play('2026-03-03T10:00:00Z', {
      platform: 'Android OS 11 API 30 (samsung, SM-G991B)',
      conn_country: 'Spain',
    }),
    play('2026-03-03T12:00:00Z', {
      platform: 'iOS 15.1 (iPhone13,2)',
      conn_country: 'ES',
    }),
    // Skipped by the export's own flag, so not a counted listen.
    play('2026-03-04T10:00:00Z', {
      platform: 'Linux [x86-64 0]',
      conn_country: 'FR',
      skipped: true,
    }),
    {
      ts: '2026-03-05T10:00:00Z',
      ms_played: 600000,
      episode_name: 'Episode',
      episode_show_name: 'Show',
      spotify_episode_uri: 'spotify:episode:e',
      platform: 'OS X 12.0.1 [arm 2]',
      conn_country: 'ES',
    },
  ]);
  importHistory(db, 'account.json', [
    {
      endTime: '2026-04-01 12:00',
      trackName: 'Basic song',
      artistName: 'Alpha',
      msPlayed: 180000,
    },
  ]);
  const result = places(db, 'content=all');
  expect(result.selection).toBe(10);
  expect(result.eligible).toBe(9);
  expect(result.devices.supplied).toBe(7);
  expect(result.devices.families).toEqual([
    {
      key: 'android',
      name: 'Android',
      events: 3,
      days: 2,
      first_day: '2026-01-05',
      last_day: '2026-03-03',
    },
    {
      key: 'ios',
      name: 'iOS',
      events: 1,
      days: 1,
      first_day: '2026-03-03',
      last_day: '2026-03-03',
    },
    {
      key: 'macos',
      name: 'macOS',
      events: 1,
      days: 1,
      first_day: '2026-03-05',
      last_day: '2026-03-05',
    },
    {
      key: 'web',
      name: 'Web player',
      events: 1,
      days: 1,
      first_day: '2026-01-20',
      last_day: '2026-01-20',
    },
    {
      key: 'other',
      name: 'Other',
      events: 1,
      days: 1,
      first_day: '2026-03-02',
      last_day: '2026-03-02',
    },
  ]);
  expect(result.devices.raw).toEqual([
    {
      name: 'Android OS 11 API 30 (samsung, SM-G991B)',
      family: 'android',
      count: 2,
    },
    { name: 'android', family: 'android', count: 1 },
    { name: 'iOS 15.1 (iPhone13,2)', family: 'ios', count: 1 },
    { name: 'mystery device 9000', family: 'other', count: 1 },
    { name: 'OS X 12.0.1 [arm 2]', family: 'macos', count: 1 },
    {
      name: 'web_player windows 10;chrome 96.0.4664.110;desktop',
      family: 'web',
      count: 1,
    },
  ]);
  expect(result.devices.raw_more).toEqual({ values: 0, events: 0 });
  expect(result.places).toMatchObject({
    known: 5,
    placeholder: 1,
    missing: 2,
    unrecognized: 1,
  });
  expect(result.places.countries).toEqual([
    {
      key: 'ES',
      name: 'Spain',
      events: 3,
      days: 3,
      first_day: '2026-03-02',
      last_day: '2026-03-05',
    },
    {
      key: 'AR',
      name: 'Argentina',
      events: 2,
      days: 1,
      first_day: '2026-01-05',
      last_day: '2026-01-05',
    },
    {
      key: 'unrecognized',
      name: 'Unrecognized value',
      events: 1,
      days: 1,
      first_day: '2026-03-03',
      last_day: '2026-03-03',
    },
    {
      key: 'unknown',
      name: 'Unknown',
      events: 3,
      days: 3,
      first_day: '2026-01-20',
      last_day: '2026-01-22',
    },
  ]);
  expect(result.months).toEqual([
    {
      month: '2026-01',
      eligible: 5,
      devices: [
        { key: 'android', count: 2 },
        { key: 'web', count: 1 },
      ],
      places: [
        { key: 'AR', count: 2 },
        { key: 'unknown', count: 3 },
      ],
    },
    // A month without a record is kept as a gap, not dropped.
    { month: '2026-02', eligible: 0, devices: [], places: [] },
    {
      month: '2026-03',
      eligible: 4,
      devices: [
        { key: 'android', count: 1 },
        { key: 'ios', count: 1 },
        { key: 'macos', count: 1 },
        { key: 'other', count: 1 },
      ],
      places: [
        { key: 'ES', count: 3 },
        { key: 'unrecognized', count: 1 },
      ],
    },
  ]);
  // Every country count adds up to the stated denominator.
  expect(
    result.places.countries.reduce((sum, item) => sum + item.events, 0),
  ).toBe(result.eligible);
  expect(JSON.stringify(result)).not.toContain('secret-private-address');
  expect(places(db, 'content=music').eligible).toBe(8);
});

test('malformed raw rows stay in the denominator as unknown', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    play('2026-01-05T10:00:00Z', { platform: 'ios', conn_country: 'AR' }),
    play('2026-01-06T10:00:00Z', { platform: 'ios', conn_country: 'AR' }),
  ]);
  db.run(
    "UPDATE observations SET raw_json='{not json' WHERE occurred_at=(SELECT MAX(occurred_at) FROM observations)",
  );
  const result = places(db);
  expect(result.eligible).toBe(2);
  expect(result.devices.supplied).toBe(1);
  expect(result.places).toMatchObject({ known: 1, missing: 1 });
  expect(
    result.places.countries.map((item) => [item.key, item.events]),
  ).toEqual([
    ['AR', 1],
    ['unknown', 1],
  ]);
});

test('months and days follow the selected timezone, exclusions and filters', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    // 02:00 UTC on 1 February is still 31 January in Buenos Aires.
    play('2026-02-01T02:00:00Z', { platform: 'android', conn_country: 'AR' }),
    play('2026-02-01T12:00:00Z', { platform: 'android', conn_country: 'AR' }),
    play('2026-02-02T12:00:00Z', {
      platform: 'linux',
      conn_country: 'UY',
      master_metadata_album_artist_name: 'Hidden',
    }),
    play('2026-02-03T12:00:00Z', {
      platform: 'windows',
      conn_country: 'CL',
      ms_played: 1000,
    }),
  ]);
  expect(places(db).months.map((item) => [item.month, item.eligible])).toEqual([
    ['2026-02', 4],
  ]);
  const local = places(db, 'timezone=America/Argentina/Buenos_Aires');
  expect(local.months.map((item) => [item.month, item.eligible])).toEqual([
    ['2026-01', 1],
    ['2026-02', 3],
  ]);
  expect(local.devices.families[0]).toMatchObject({
    key: 'android',
    days: 2,
    first_day: '2026-01-31',
    last_day: '2026-02-01',
  });
  addExclusion(db, { kind: 'artist', key: 'hidden' });
  const filtered = places(
    db,
    'timezone=America/Argentina/Buenos_Aires&minimum_ms=30000',
  );
  expect(filtered.eligible).toBe(2);
  expect(filtered.places.countries.map((item) => item.key)).toEqual(['AR']);
  expect(filtered.devices.families.map((item) => item.key)).toEqual([
    'android',
  ]);
  const january = places(
    db,
    'timezone=America/Argentina/Buenos_Aires&range=custom&from=2026-01-01&to=2026-01-31',
  );
  expect(january.eligible).toBe(1);
  expect(january.months.map((item) => item.month)).toEqual(['2026-01']);
});

test('only the twelve most common raw platform values are listed and the rest are summed', () => {
  const db = memory();
  importHistory(
    db,
    'extended.json',
    Array.from({ length: 15 }, (_, i) =>
      Array.from({ length: i < 3 ? 1 : 2 }, (_, n) =>
        play(`2026-01-${String(i + 1).padStart(2, '0')}T1${n}:00:00Z`, {
          platform: 'device ' + String(i).padStart(2, '0'),
        }),
      ),
    ).flat(),
  );
  const result = places(db);
  expect(result.devices.supplied).toBe(27);
  expect(result.devices.raw).toHaveLength(12);
  expect(result.devices.raw_more).toEqual({ values: 3, events: 3 });
  expect(result.devices.families).toMatchObject([{ key: 'other', events: 27 }]);
});

test('an index over its memory bound still answers by reading the archive again', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    play('2026-01-05T10:00:00Z', { platform: 'ios', conn_country: 'AR' }),
    play('2026-02-05T10:00:00Z', { platform: 'linux', conn_country: 'ES' }),
  ]);
  const analytics = createAnalytics(db);
  const roomy = createContextIndex(db);
  const tight = createContextIndex(db, 1);
  const expected = createContextPlaces(analytics, roomy)(filters());
  expect(expected.months).toHaveLength(2);
  const bounded = createContextPlaces(analytics, tight);
  expect(bounded(filters())).toEqual(expected);
  expect(bounded(filters())).toEqual(expected);
  expect(roomy.retained()).toBe(true);
  expect(tight.retained()).toBe(false);
});

test('the places view is a validated, cached variant of the context endpoint', async () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    play('2026-01-05T10:00:00Z', { platform: 'ios', conn_country: 'AR' }),
  ]);
  const app = createApp(db, { publicUrl: 'http://127.0.0.1:3005' });
  const get = (query: string) =>
    app.handle(
      new Request('http://127.0.0.1:3005/api/explore/context' + query),
    );
  try {
    const cold = await get('?view=places');
    expect(cold.status).toBe(200);
    const body = await cold.json();
    expect(body.places.countries[0]).toMatchObject({
      key: 'AR',
      name: 'Argentina',
    });
    const warm = await get('?timezone=UTC&view=places');
    expect(warm.headers.get('X-Analytics-Cache')).toBe('hit');
    expect(await warm.json()).toEqual(body);
    expect((await get('?view=places&view=starts')).status).toBe(200);
    expect((await get('?view=PLACES')).status).toBe(400);
  } finally {
    app.close();
  }
});
