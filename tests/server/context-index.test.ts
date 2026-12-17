import { afterEach, expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { createAnalytics, parseFilters } from '../../src/server/analytics';
import {
  CONTEXT_INDEX_BYTES,
  createContextIndex,
  fieldAt,
} from '../../src/server/explore/context-index';
import { createContext } from '../../src/server/explore/context';
import { createContextPlaces } from '../../src/server/explore/context-places';
import { createContextStarts } from '../../src/server/explore/context-starts';
import { importHistory } from '../../src/server/importer';
import { addExclusion } from '../../src/server/exclusions';
import type { Observation } from '../../src/shared/types';

const databases: ReturnType<typeof openDatabase>[] = [];
const memory = () => {
  const db = openDatabase(':memory:');
  databases.push(db);
  return db;
};
afterEach(() => {
  for (const db of databases.splice(0)) db.close();
});

const filters = (query = '') => parseFilters(new URLSearchParams(query));

function seedExtendedObservations(
  db: ReturnType<typeof openDatabase>,
  count: number,
  rawFor: (i: number, ts: number) => string,
) {
  db.run('BEGIN');
  const stmt = db.prepare(`
    INSERT INTO observations (
      id, source, content_type, occurred_at, timestamp_kind, precision,
      title, artist, album, uri, ms_played, track_duration_ms, skipped,
      reason_end, match_key, identity_key, occurrence, raw_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const baseTs = Date.UTC(2020, 0, 1, 0, 0, 0);
  for (let i = 0; i < count; i++) {
    const ts = baseTs + i * 240_000;
    const artistIdx = i % 50;
    const trackIdx = i % 500;
    stmt.run(
      `ext-${i}`,
      'extended',
      'music',
      ts,
      'end',
      'second',
      `Track ${trackIdx}`,
      `Artist ${artistIdx}`,
      `Album ${trackIdx % 100}`,
      `spotify:track:t${String(trackIdx).padStart(16, '0')}`,
      180000,
      180000,
      0,
      'trackdone',
      `mk-${i}`,
      `ik-${i}`,
      1,
      rawFor(i, ts),
    );
  }
  db.run("UPDATE state SET value = '1' WHERE key = 'revision'");
  db.run('COMMIT');
}

test('retains a 100k-event extended archive under 8 MiB (< 3 MiB) and serves all views with zero follow-up SQLite or JSON.parse work', () => {
  const db = memory();
  const platforms = ['iOS 17.4', 'OSX 14.3', 'Android OS 14', 'web_player'];
  const reasonsStart = ['clickrow', 'trackdone', 'fwdbtn', 'playbtn'];
  const reasonsEnd = ['trackdone', 'fwdbtn', 'endplay'];
  const countries = ['US', 'AR', 'GB', 'DE', 'ZZ'];

  seedExtendedObservations(db, 100_000, (i, ts) =>
    JSON.stringify({
      ts: new Date(ts).toISOString(),
      platform: platforms[i % platforms.length],
      shuffle: i % 2 === 0,
      offline: i % 10 === 0,
      reason_start: reasonsStart[i % reasonsStart.length],
      reason_end: reasonsEnd[i % reasonsEnd.length],
      conn_country: countries[i % countries.length],
      ip_addr: '198.51.100.1',
    }),
  );

  const analytics = createAnalytics(db);
  // Pre-load the analytics snapshot so subsequent db.query counts isolate contextIndex.
  analytics.exploreData(filters('timezone=UTC'));

  let effectiveEventQueries = 0;
  const originalQuery = db.query.bind(db);
  db.query = ((sql: string, ...args: unknown[]) => {
    if (sql.includes('effective_events')) effectiveEventQueries++;
    return originalQuery(sql, ...(args as []));
  }) as typeof db.query;

  const index = createContextIndex(db);
  const context = createContext(db, analytics, index);
  const places = createContextPlaces(analytics, index);
  const starts = createContextStarts(analytics, index);

  const originalParse = JSON.parse;
  let parseCalls = 0;
  JSON.parse = ((...args: Parameters<typeof JSON.parse>) => {
    parseCalls++;
    return originalParse(...args);
  }) as typeof JSON.parse;

  try {
    // Initial cold pass loads the columnar index once.
    const defaultResult = context(filters('timezone=UTC'));
    expect(defaultResult.eligible).toBe(100_000);
    expect(defaultResult.fields.platform.supplied).toBe(100_000);
    expect(index.retained()).toBe(true);
    expect(index.bytes()).toBeGreaterThan(0);
    expect(index.bytes()).toBeLessThan(3 * 1024 * 1024);
    expect(index.bytes()).toBeLessThan(CONTEXT_INDEX_BYTES);
    expect(effectiveEventQueries).toBe(1);
    expect(parseCalls).toBe(100_000);

    // Warm requests across all three views and timezones execute zero SQLite
    // queries against effective_events and zero JSON.parse calls.
    effectiveEventQueries = 0;
    parseCalls = 0;

    const placesUtc = places(filters('timezone=UTC'));
    const startsUtc = starts(filters('timezone=UTC'));
    const defaultNy = context(filters('timezone=America/New_York'));
    const placesNy = places(filters('timezone=America/New_York'));
    const startsNy = starts(filters('timezone=America/New_York'));

    expect(effectiveEventQueries).toBe(0);
    expect(parseCalls).toBe(0);
    expect(placesUtc.eligible).toBe(100_000);
    expect(placesUtc.devices.supplied).toBe(100_000);
    expect(startsUtc.eligible).toBe(100_000);
    expect(startsUtc.supplied).toBe(100_000);
    expect(defaultNy.eligible).toBe(100_000);
    expect(placesNy.eligible).toBe(100_000);
    expect(startsNy.eligible).toBe(100_000);
  } finally {
    JSON.parse = originalParse;
    db.query = originalQuery;
  }
}, 20_000);

test('cached columnar output matches uncached streaming output across all three views, including malformed, skipped, and excluded rows', () => {
  const db = memory();
  importHistory(db, 'extended.json', [
    {
      ts: '2026-01-05T10:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Song A',
      master_metadata_album_artist_name: 'Alpha',
      master_metadata_album_album_name: 'Album A',
      spotify_track_uri: 'spotify:track:1111111111111111111111',
      platform: 'iOS 17.4',
      shuffle: true,
      offline: false,
      reason_start: 'clickrow',
      reason_end: 'trackdone',
      conn_country: 'AR',
      ip_addr: '203.0.113.10',
    },
    {
      ts: '2026-01-06T11:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Song B',
      master_metadata_album_artist_name: 'Beta',
      master_metadata_album_album_name: 'Album B',
      spotify_track_uri: 'spotify:track:2222222222222222222222',
      platform: 'Linux desktop',
      shuffle: false,
      offline: true,
      reason_start: 'trackdone',
      reason_end: 'fwdbtn',
      conn_country: 'ZZ',
    },
    {
      ts: '2026-01-07T12:00:00Z',
      ms_played: 1000,
      skipped: true,
      master_metadata_track_name: 'Skipped Song',
      master_metadata_album_artist_name: 'Alpha',
      spotify_track_uri: 'spotify:track:3333333333333333333333',
      platform: 'Android',
      reason_start: 'fwdbtn',
      conn_country: 'US',
    },
    {
      ts: '2026-01-08T13:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Excluded Song',
      master_metadata_album_artist_name: 'Gamma',
      spotify_track_uri: 'spotify:track:4444444444444444444444',
      platform: 'Windows',
      reason_start: 'playbtn',
      conn_country: 'ES',
    },
  ]);
  // Corrupt one valid extended row's raw_json to verify malformed handling parity.
  db.run(
    "UPDATE observations SET raw_json = '{not valid json' WHERE title = 'Song B'",
  );
  addExclusion(db, { kind: 'artist', key: 'gamma' });

  const analytics = createAnalytics(db);
  const cachedIndex = createContextIndex(db);
  const uncachedIndex = createContextIndex(db, 1);

  const cachedContext = createContext(db, analytics, cachedIndex);
  const cachedPlaces = createContextPlaces(analytics, cachedIndex);
  const cachedStarts = createContextStarts(analytics, cachedIndex);

  const uncachedContext = createContext(db, analytics, uncachedIndex);
  const uncachedPlaces = createContextPlaces(analytics, uncachedIndex);
  const uncachedStarts = createContextStarts(analytics, uncachedIndex);

  // First call builds cache; second call reads from columnar cache.
  const coldDefault = cachedContext(filters());
  expect(cachedIndex.retained()).toBe(true);
  const warmDefault = cachedContext(filters());
  const warmPlaces = cachedPlaces(filters());
  const warmStarts = cachedStarts(filters());

  expect(warmDefault).toEqual(coldDefault);
  expect(warmDefault).toEqual(uncachedContext(filters()));
  expect(warmPlaces).toEqual(uncachedPlaces(filters()));
  expect(warmStarts).toEqual(uncachedStarts(filters()));
  expect(uncachedIndex.retained()).toBe(false);
  expect(uncachedIndex.bytes()).toBe(0);
});

test('discards the partial cache mid-scan when dictionary strings exceed limit while streaming all rows', () => {
  const db = memory();
  seedExtendedObservations(db, 5, (i, ts) =>
    JSON.stringify({
      ts: new Date(ts).toISOString(),
      platform: `Unique Platform Name Number ${i} With Extra Padding`,
      conn_country: 'US',
    }),
  );
  const analytics = createAnalytics(db);
  const source = analytics.exploreData(filters()).statisticalAll;
  // Initial typed-array footprint is 5 * 16 = 80 bytes; allow 120 bytes so
  // allocation starts but dictionary interning overflows mid-scan.
  const index = createContextIndex(db, 120);
  const seen: string[] = [];
  index.each(source, (id, labels) => {
    seen.push(`${id}:${labels[fieldAt('platform')]}`);
  });
  expect(index.retained()).toBe(false);
  expect(index.bytes()).toBe(0);
  expect(seen).toHaveLength(5);
  expect(seen[4]).toContain('Unique Platform Name Number 4');
});

test('widens a column from Uint16Array to Uint32Array when unique labels exceed 65,535', () => {
  const db = memory();
  const total = 65_540;
  seedExtendedObservations(db, total, (i, ts) =>
    JSON.stringify({
      ts: new Date(ts).toISOString(),
      platform: `p-${i}`,
      conn_country: 'US',
    }),
  );
  const analytics = createAnalytics(db);
  const source: Observation[] = analytics.exploreData(filters()).statisticalAll;
  expect(source).toHaveLength(total);

  // Large limit permits widening from Uint16Array to Uint32Array.
  const roomy = createContextIndex(db, 32 * 1024 * 1024);
  const platformIdx = fieldAt('platform');
  const countryIdx = fieldAt('country');

  const coldSample = new Map<string, string>();
  roomy.each(source, (id, labels) => {
    if (
      id === 'ext-0' ||
      id === 'ext-65534' ||
      id === 'ext-65535' ||
      id === 'ext-65536' ||
      id === 'ext-65539'
    ) {
      coldSample.set(id, `${labels[platformIdx]}|${labels[countryIdx]}`);
    }
  });
  expect(roomy.retained()).toBe(true);

  const warmSample = new Map<string, string>();
  let warmCount = 0;
  roomy.each(source, (id, labels) => {
    warmCount++;
    if (
      id === 'ext-0' ||
      id === 'ext-65534' ||
      id === 'ext-65535' ||
      id === 'ext-65536' ||
      id === 'ext-65539'
    ) {
      warmSample.set(id, `${labels[platformIdx]}|${labels[countryIdx]}`);
    }
  });
  expect(warmCount).toBe(total);
  expect(warmSample).toEqual(coldSample);
  expect(warmSample.get('ext-0')).toBe('p-0|US');
  expect(warmSample.get('ext-65534')).toBe('p-65534|US');
  expect(warmSample.get('ext-65535')).toBe('p-65535|US');
  expect(warmSample.get('ext-65536')).toBe('p-65536|US');
  expect(warmSample.get('ext-65539')).toBe('p-65539|US');

  // A limit that cannot accommodate the widened column discards the cache cleanly.
  const tight = createContextIndex(db, roomy.bytes() - 1);
  let tightCount = 0;
  tight.each(source, () => {
    tightCount++;
  });
  expect(tightCount).toBe(total);
  expect(tight.retained()).toBe(false);
  expect(tight.bytes()).toBe(0);
}, 20_000);
