import { Database } from 'bun:sqlite';
import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  openDatabase,
  syncObservationContext,
} from '../../src/server/database';
import {
  closeDatabases,
  filters,
  memory,
  trackDatabase,
} from './fixtures/database';
import { instrumentQueries } from './fixtures/instrumentation';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';
import { createAnalytics } from '../../src/server/analytics';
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

afterEach(closeDatabases);
afterEach(removeTempDirs);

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
  syncObservationContext(db);

  const analytics = createAnalytics(db);
  // Pre-load the analytics snapshot so subsequent db.query counts isolate contextIndex.
  analytics.exploreData(filters('timezone=UTC'));

  const queries = instrumentQueries(db, {
    predicates: {
      effectiveEventQueries: (sql) => sql.includes('effective_events'),
      contextTableScans: (sql) =>
        sql.includes('FROM observation_context') && !sql.includes('COUNT(*)'),
      observationsFallbackQueries: (sql) =>
        sql.includes('FROM observations WHERE id IN'),
    },
  });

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
    // Initial cold pass loads the columnar index once from observation_context
    // with zero JSON.parse calls and zero effective_events scans.
    const defaultResult = context(filters('timezone=UTC'));
    expect(defaultResult.eligible).toBe(100_000);
    expect(defaultResult.fields.platform.supplied).toBe(100_000);
    expect(index.retained()).toBe(true);
    expect(index.bytes()).toBeGreaterThan(0);
    expect(index.bytes()).toBeLessThan(1.5 * 1024 * 1024);
    expect(index.bytes()).toBeLessThan(CONTEXT_INDEX_BYTES);
    expect(queries.counts.effectiveEventQueries).toBe(0);
    expect(queries.counts.contextTableScans).toBe(1);
    expect(queries.counts.observationsFallbackQueries).toBe(0);
    expect(parseCalls).toBe(0);

    // Warm requests across all three views and timezones execute zero SQLite
    // queries against observation_context/effective_events and zero JSON.parse calls.
    queries.reset();
    parseCalls = 0;

    const placesUtc = places(filters('timezone=UTC'));
    const startsUtc = starts(filters('timezone=UTC'));
    const defaultNy = context(filters('timezone=America/New_York'));
    const placesNy = places(filters('timezone=America/New_York'));
    const startsNy = starts(filters('timezone=America/New_York'));

    expect(queries.counts.effectiveEventQueries).toBe(0);
    expect(queries.counts.contextTableScans).toBe(0);
    expect(queries.counts.observationsFallbackQueries).toBe(0);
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
    queries.restore();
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

test('observation_context stays in sync across imports, reopen backfill, direct SQL inserts, and raw_json updates', () => {
  const dir = createTempDir('spoty-ctx-sync-');
  const dbPath = join(dir, 'archive.db');
  const db1 = openDatabase(dbPath);
  try {
    // 1. Schema version remains 2.
    expect(
      db1
        .query<{ version: number }, []>('SELECT version FROM schema_info')
        .get()?.version,
    ).toBe(2);

    // 2. Import populates observation_context directly from parsed objects.
    importHistory(db1, 'extended.json', [
      {
        ts: '2026-01-05T10:00:00Z',
        ms_played: 180000,
        master_metadata_track_name: 'Song A',
        master_metadata_album_artist_name: 'Alpha',
        spotify_track_uri: 'spotify:track:1111111111111111111111',
        platform: '  iOS 17.4  ',
        shuffle: true,
        offline: false,
        reason_start: 'clickrow',
        reason_end: 'trackdone',
        conn_country: 'AR',
      },
    ]);
    const importedRow = db1
      .query<
        {
          platform: string;
          shuffle: string;
          offline: string;
          reason_start: string;
          reason_end: string;
          country: string;
        },
        []
      >(
        'SELECT platform, shuffle, offline, reason_start, reason_end, country FROM observation_context',
      )
      .get();
    expect(importedRow).toEqual({
      platform: 'iOS 17.4',
      shuffle: 'Yes',
      offline: 'No',
      reason_start: 'clickrow',
      reason_end: 'trackdone',
      country: 'AR',
    });

    // 3. Simulate an existing v2 archive before observation_context existed.
    db1.run('DELETE FROM observation_context');
    expect(
      db1
        .query<{ n: number }, []>(
          'SELECT COUNT(*) AS n FROM observation_context',
        )
        .get()?.n,
    ).toBe(0);
  } finally {
    db1.close();
  }

  // Reopening the v2 archive automatically backfills observation_context.
  const db2 = trackDatabase(openDatabase(dbPath));
  expect(
    db2
      .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM observation_context')
      .get()?.n,
  ).toBe(1);

  // 4. Direct SQL INSERT into observations is lazily synced on read.
  db2
    .prepare(
      `INSERT INTO observations (
          id, source, content_type, occurred_at, timestamp_kind, precision,
          title, artist, album, uri, ms_played, track_duration_ms, skipped,
          reason_end, match_key, identity_key, occurrence, raw_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'direct-1',
      'extended',
      'music',
      Date.UTC(2026, 0, 6, 12, 0, 0),
      'end',
      'second',
      'Direct Song',
      'Beta',
      null,
      'spotify:track:direct1',
      180000,
      180000,
      0,
      'fwdbtn',
      'mk-direct-1',
      'ik-direct-1',
      1,
      JSON.stringify({
        platform: 'Linux',
        shuffle: false,
        offline: true,
        reason_start: 'playbtn',
        reason_end: 'fwdbtn',
        conn_country: 'US',
      }),
    );
  db2.run(
    "UPDATE state SET value = CAST(value AS INTEGER) + 1 WHERE key = 'revision'",
  );

  const analytics = createAnalytics(db2);
  const ctx = createContext(db2, analytics, createContextIndex(db2));
  const afterInsert = ctx(filters('timezone=UTC'));
  expect(afterInsert.eligible).toBe(2);
  expect(afterInsert.fields.platform.values).toEqual(
    expect.arrayContaining([
      { name: 'iOS', count: 1 },
      { name: 'Linux', count: 1 },
    ]),
  );
  expect(afterInsert.fields.platform.raw).toEqual(
    expect.arrayContaining([
      { name: 'iOS 17.4', label: 'iOS', count: 1 },
      { name: 'Linux', label: 'Linux', count: 1 },
    ]),
  );

  // 5. Direct SQL UPDATE of raw_json invalidates and refreshes observation_context.
  db2.run(`UPDATE observations SET raw_json = ? WHERE id = 'direct-1'`, [
    JSON.stringify({ platform: 'macOS', conn_country: 'DE' }),
  ]);
  db2.run(
    "UPDATE state SET value = CAST(value AS INTEGER) + 1 WHERE key = 'revision'",
  );
  const reader = trackDatabase(
    new Database(dbPath, { readonly: true, strict: true }),
  );
  reader.run('PRAGMA query_only=ON');
  for (const budget of [0, CONTEXT_INDEX_BYTES]) {
    const report = createContext(
      reader,
      createAnalytics(reader),
      createContextIndex(reader, budget),
    );
    expect(
      report(filters('timezone=UTC')).fields.platform.values,
    ).toContainEqual({ name: 'macOS', count: 1 });
  }
  const afterValidUpdate = createContext(
    db2,
    analytics,
    createContextIndex(db2),
  )(filters('timezone=UTC'));
  expect(afterValidUpdate.fields.platform.values).toEqual(
    expect.arrayContaining([
      { name: 'iOS', count: 1 },
      { name: 'macOS', count: 1 },
    ]),
  );
  expect(afterValidUpdate.fields.platform.raw).toEqual(
    expect.arrayContaining([
      { name: 'iOS 17.4', label: 'iOS', count: 1 },
      { name: 'macOS', label: 'macOS', count: 1 },
    ]),
  );

  // SQLite REPLACE may skip delete triggers on the old row.
  syncObservationContext(db2);
  db2.run(`INSERT OR REPLACE INTO observations
      SELECT * FROM observations WHERE id = 'direct-1'`);
  expect(
    db2
      .query(
        "SELECT 1 FROM observation_context WHERE observation_id='direct-1'",
      )
      .get(),
  ).toBeNull();

  // 6. Malformed raw_json update clears all six context fields to ''.
  db2.run(
    "UPDATE observations SET raw_json = '{bad json' WHERE id = 'direct-1'",
  );
  db2.run(
    "UPDATE state SET value = CAST(value AS INTEGER) + 1 WHERE key = 'revision'",
  );
  const afterCorruptUpdate = createContext(
    db2,
    analytics,
    createContextIndex(db2),
  )(filters('timezone=UTC'));
  expect(afterCorruptUpdate.eligible).toBe(2);
  expect(afterCorruptUpdate.fields.platform.supplied).toBe(1);
  expect(afterCorruptUpdate.fields.country.supplied).toBe(1);
});

test('narrow date filters visit only rows inside the filtered window rather than scanning statisticalAll', () => {
  const db = memory();
  const platforms = ['iOS 17.4', 'OSX 14.3', 'Android OS 14'];
  const countries = ['US', 'AR', 'ES'];
  const reasons = ['clickrow', 'trackdone', 'fwdbtn'];
  // 20,000 events spaced 4 minutes apart (~55.5 days), so 28d selects ~half.
  seedExtendedObservations(db, 20_000, (i, ts) =>
    JSON.stringify({
      ts: new Date(ts).toISOString(),
      platform: platforms[i % platforms.length],
      shuffle: i % 2 === 0,
      offline: false,
      reason_start: reasons[i % reasons.length],
      reason_end: 'trackdone',
      conn_country: countries[i % countries.length],
    }),
  );
  syncObservationContext(db);

  const analytics = createAnalytics(db);
  const index = createContextIndex(db);
  const narrow = filters('timezone=UTC&range=28d&anchor=latest');
  const data = analytics.exploreData(narrow);
  expect(data.rows.length).toBeGreaterThan(0);
  expect(data.rows.length).toBeLessThan(data.statisticalAll.length);

  const scan = index.prepare(data.statisticalAll)!;
  expect(scan).toBeDefined();
  let visited = 0;
  scan.forEachRow(data.rows, () => {
    visited++;
  });
  expect(visited).toBe(data.rows.length);

  // Verify exact parity between cached code-based filtered scan and uncached fallback.
  const uncachedIndex = createContextIndex(db, 1);
  expect(createContext(db, analytics, index)(narrow)).toEqual(
    createContext(db, analytics, uncachedIndex)(narrow),
  );
  expect(createContextPlaces(analytics, index)(narrow)).toEqual(
    createContextPlaces(analytics, uncachedIndex)(narrow),
  );
  expect(createContextStarts(analytics, index)(narrow)).toEqual(
    createContextStarts(analytics, uncachedIndex)(narrow),
  );
});

test('widens a column from Uint8Array to Uint16Array when unique labels exceed 255', () => {
  const db = memory();
  const total = 300;
  seedExtendedObservations(db, total, (i, ts) =>
    JSON.stringify({
      ts: new Date(ts).toISOString(),
      platform: `device-${i}`,
      conn_country: 'US',
    }),
  );
  syncObservationContext(db);
  const analytics = createAnalytics(db);
  const data = analytics.exploreData(filters('timezone=UTC'));
  const index = createContextIndex(db);
  const scan = index.prepare(data.statisticalAll)!;
  expect(scan).toBeDefined();
  expect(index.retained()).toBe(true);
  expect(scan.columns[fieldAt('platform')]).toBeInstanceOf(Uint16Array);
  expect(scan.columns[fieldAt('country')]).toBeInstanceOf(Uint8Array);
  expect(createContext(db, analytics, index)(filters('timezone=UTC'))).toEqual(
    createContext(
      db,
      analytics,
      createContextIndex(db, 1),
    )(filters('timezone=UTC')),
  );
});

test('retains a 600,000-row extended archive with typical cardinality under the 8 MiB CONTEXT_INDEX_BYTES limit', () => {
  const db = memory();
  const total = 600_000;
  const platforms = ['iOS 17.4', 'OSX 14.3', 'Android OS 14', 'web_player'];
  const reasonsStart = ['clickrow', 'trackdone', 'fwdbtn', 'playbtn'];
  const reasonsEnd = ['trackdone', 'fwdbtn', 'endplay'];
  const countries = ['US', 'AR', 'GB', 'DE', 'ZZ'];

  // Seed observation_context directly alongside minimal observations for speed.
  db.run('BEGIN');
  const obsStmt = db.prepare(`
    INSERT INTO observations (
      id, source, content_type, occurred_at, timestamp_kind, precision,
      title, artist, album, uri, ms_played, track_duration_ms, skipped,
      reason_end, match_key, identity_key, occurrence, raw_json
    ) VALUES (?, 'extended', 'music', ?, 'end', 'second', 'T', 'A', NULL, NULL, 180000, 180000, 0, 'trackdone', ?, ?, 1, '{}')
  `);
  const ctxStmt = db.prepare(`
    INSERT INTO observation_context (
      observation_id, platform, shuffle, offline, reason_start, reason_end, country
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const baseTs = Date.UTC(2015, 0, 1, 0, 0, 0);
  const source: Observation[] = new Array(total);
  for (let i = 0; i < total; i++) {
    const id = `e-${i}`;
    const ts = baseTs + i * 60_000;
    obsStmt.run(id, ts, id, id);
    ctxStmt.run(
      id,
      platforms[i % platforms.length],
      i % 2 === 0 ? 'Yes' : 'No',
      i % 10 === 0 ? 'Yes' : 'No',
      reasonsStart[i % reasonsStart.length],
      reasonsEnd[i % reasonsEnd.length],
      countries[i % countries.length],
    );
    source[i] = {
      id,
      source: 'extended',
      content_type: 'music',
      occurred_at: ts,
      timestamp_kind: 'end',
      precision: 'second',
      title: 'T',
      artist: 'A',
      album: null,
      uri: null,
      ms_played: 180000,
      track_duration_ms: 180000,
      skipped: 0,
      reason_end: 'trackdone',
      match_key: id,
      identity_key: id,
      occurrence: 1,
      raw_json: '{}',
    };
  }
  db.run('COMMIT');

  const index = createContextIndex(db);
  const scan = index.prepare(source);
  expect(scan).toBeDefined();
  expect(index.retained()).toBe(true);
  expect(index.bytes()).toBeGreaterThan(600_000 * 10);
  expect(index.bytes()).toBeLessThan(CONTEXT_INDEX_BYTES);
  for (const col of scan!.columns) {
    expect(col).toBeInstanceOf(Uint8Array);
  }
}, 30_000);

test('caches an empty ContextScan in prepare without querying SQLite when source has no extended rows', () => {
  const db = memory();
  let queryCalls = 0;
  const originalQuery = db.query.bind(db);
  db.query = ((sql: string, ...args: unknown[]) => {
    queryCalls++;
    return originalQuery(sql, ...(args as []));
  }) as typeof db.query;

  try {
    const index = createContextIndex(db);
    const emptySource: Observation[] = [];

    const firstScan = index.prepare(emptySource);
    expect(firstScan).toBeDefined();
    expect(index.retained()).toBe(true);
    expect(index.bytes()).toBe(0);
    expect(queryCalls).toBe(0);

    let visited = 0;
    firstScan!.forEachRow(emptySource, () => {
      visited++;
    });
    expect(visited).toBe(0);

    // Repeating prepare on the same source reuses the cached scan handle.
    expect(index.prepare(emptySource)).toBe(firstScan);
    expect(queryCalls).toBe(0);

    // A source containing only non-extended observations also takes the zero-row fast path.
    const accountOnlySource: Observation[] = [
      {
        id: 'acc-1',
        source: 'account',
        content_type: 'music',
        occurred_at: Date.UTC(2026, 0, 1, 0, 0, 0),
        timestamp_kind: 'end',
        precision: 'minute',
        title: 'Song',
        artist: 'Artist',
        album: null,
        uri: null,
        ms_played: 120_000,
        track_duration_ms: null,
        skipped: null,
        reason_end: null,
        match_key: 'mk-acc-1',
        identity_key: 'ik-acc-1',
        occurrence: 1,
        raw_json: '{}',
      },
    ];
    const secondScan = index.prepare(accountOnlySource);
    expect(secondScan).toBeDefined();
    expect(secondScan).not.toBe(firstScan);
    expect(index.retained()).toBe(true);
    expect(index.bytes()).toBe(0);
    expect(queryCalls).toBe(0);
    secondScan!.forEachRow(accountOnlySource, () => {
      visited++;
    });
    expect(visited).toBe(0);
  } finally {
    db.query = originalQuery;
  }
});

test('ignores reconciled rows in observation_context and handles chunked read-only missing-row fallback with malformed JSON', () => {
  const dir = createTempDir('spoty-ctx-fallback-');
  const dbPath = join(dir, 'archive.db');
  const db = trackDatabase(openDatabase(dbPath));
  const total = 1_250;
  const platforms = ['iOS 17.4', 'OSX 14.3', 'Android OS 14'];
  const reasonsStart = ['clickrow', 'playbtn', 'fwdbtn'];
  const reasonsEnd = ['trackdone', 'fwdbtn', 'endplay'];
  const countries = ['US', 'AR', 'GB'];
  const expectedLabelsFor = (i: number): string[] => [
    platforms[i % platforms.length],
    i % 2 === 0 ? 'Yes' : 'No',
    i % 5 === 0 ? 'Yes' : 'No',
    reasonsStart[i % reasonsStart.length],
    reasonsEnd[i % reasonsEnd.length],
    countries[i % countries.length],
  ];

  seedExtendedObservations(db, total, (i, ts) =>
    i === 10
      ? '{not valid json'
      : JSON.stringify({
          ts: new Date(ts).toISOString(),
          platform: platforms[i % platforms.length],
          shuffle: i % 2 === 0,
          offline: i % 5 === 0,
          reason_start: reasonsStart[i % reasonsStart.length],
          reason_end: reasonsEnd[i % reasonsEnd.length],
          conn_country: countries[i % countries.length],
        }),
  );
  syncObservationContext(db);

  // Reconcile 50 rows that still exist in observation_context.
  db.run('BEGIN');
  const recStmt = db.prepare(
    "INSERT INTO reconciliation (observation_id, status, preferred_id, reason) VALUES (?, 'matched', 'ext-0', 'duplicate')",
  );
  for (let i = 1; i <= 50; i++) {
    recStmt.run(`ext-${i}`);
  }
  // Delete 1,100 rows (> 500 chunk size) from observation_context, including malformed ext-10.
  // Effective missing rows: ext-0 and ext-51..ext-1099 (1,050 rows -> 3 chunks: 500 + 500 + 50).
  db.run(
    'DELETE FROM observation_context WHERE CAST(substr(observation_id, 5) AS INTEGER) < 1100',
  );
  db.run("UPDATE state SET value = '2' WHERE key = 'revision'");
  db.run('COMMIT');

  // Reopen read-only with PRAGMA query_only=ON to ensure no writes occur.
  const reader = trackDatabase(
    new Database(dbPath, { readonly: true, strict: true }),
  );
  reader.run('PRAGMA query_only=ON');

  const analytics = createAnalytics(reader);
  const f = filters('timezone=UTC');
  const data = analytics.exploreData(f);
  expect(data.statisticalAll).toHaveLength(total - 50);

  // Valid missing rows spanning all three 500-row fallback chunks, plus a non-missing row.
  const chunkSampleIndices = [0, 51, 549, 550, 777, 1049, 1050, 1099, 1100];
  const assertExpectedLabels = (actual: Map<string, string[]>) => {
    expect(actual.size).toBe(total - 50);
    expect(actual.has('ext-1')).toBe(false);
    for (const idx of chunkSampleIndices) {
      expect(actual.get(`ext-${idx}`)).toEqual(expectedLabelsFor(idx));
    }
  };

  const queries = instrumentQueries(reader, {
    predicates: {
      observationsFallbackQueries: (sql) =>
        sql.includes('FROM observations WHERE id IN'),
    },
  });

  try {
    const cachedIndex = createContextIndex(reader);
    const uncachedIndex = createContextIndex(reader, 1);

    const cachedContext = createContext(reader, analytics, cachedIndex)(f);
    expect(queries.counts.observationsFallbackQueries).toBe(3);

    queries.reset();
    const uncachedContext = createContext(reader, analytics, uncachedIndex)(f);
    expect(queries.counts.observationsFallbackQueries).toBe(3);

    expect(cachedContext).toEqual(uncachedContext);
    expect(cachedContext.eligible).toBe(total - 50);
    for (const field of [
      'platform',
      'shuffle',
      'offline',
      'reason_start',
      'reason_end',
      'country',
    ] as const) {
      expect(cachedContext.fields[field].supplied).toBe(total - 50);
      expect(uncachedContext.fields[field].supplied).toBe(total - 50);
    }

    const cachedPlaces = createContextPlaces(analytics, cachedIndex)(f);
    const uncachedPlaces = createContextPlaces(analytics, uncachedIndex)(f);
    expect(cachedPlaces).toEqual(uncachedPlaces);

    const cachedStarts = createContextStarts(analytics, cachedIndex)(f);
    const uncachedStarts = createContextStarts(analytics, uncachedIndex)(f);
    expect(cachedStarts).toEqual(uncachedStarts);

    // Verify cached prepare() scan exposes all six expected labels for every chunk.
    const preparedScan = cachedIndex.prepare(data.statisticalAll)!;
    expect(preparedScan).toBeDefined();
    const preparedLabels = new Map<string, string[]>();
    preparedScan.forEachRow(data.statisticalAll, (row, slot) => {
      preparedLabels.set(
        row.id,
        preparedScan.columns.map(
          (col, idx) => preparedScan.dicts[idx][col[slot]],
        ),
      );
    });
    assertExpectedLabels(preparedLabels);

    // Verify uncached streamFiltered() exposes all six expected labels for every chunk.
    queries.reset();
    const streamedLabels = new Map<string, string[]>();
    uncachedIndex.streamFiltered(data.statisticalAll, (row, labels) => {
      streamedLabels.set(row.id, [...labels]);
    });
    expect(queries.counts.observationsFallbackQueries).toBe(3);
    assertExpectedLabels(streamedLabels);

    // Verify each() ignores reconciled rows and returns all six expected labels for every chunk
    // on both cached (cold and warm) and over-limit uncached paths.
    queries.reset();
    const eachCachedIndex = createContextIndex(reader);
    const eachCachedCold = new Map<string, string[]>();
    eachCachedIndex.each(data.statisticalAll, (id, labels) => {
      eachCachedCold.set(id, [...labels]);
    });
    expect(queries.counts.observationsFallbackQueries).toBe(3);
    expect(eachCachedIndex.retained()).toBe(true);
    assertExpectedLabels(eachCachedCold);

    queries.reset();
    const eachCachedWarm = new Map<string, string[]>();
    eachCachedIndex.each(data.statisticalAll, (id, labels) => {
      eachCachedWarm.set(id, [...labels]);
    });
    expect(queries.counts.observationsFallbackQueries).toBe(0);
    assertExpectedLabels(eachCachedWarm);

    queries.reset();
    const eachUncached = new Map<string, string[]>();
    createContextIndex(reader, 1).each(data.statisticalAll, (id, labels) => {
      eachUncached.set(id, [...labels]);
    });
    expect(queries.counts.observationsFallbackQueries).toBe(3);
    assertExpectedLabels(eachUncached);
    expect(eachCachedCold).toEqual(eachUncached);
    expect(eachCachedWarm).toEqual(eachUncached);
  } finally {
    queries.restore();
  }

  // Corrupt a non-reconciled missing row and verify read-only fallback resolves all 6 fields to ''
  // while valid missing rows from every chunk still resolve all 6 expected labels.
  db.run("UPDATE observations SET raw_json = '{bad json' WHERE id = 'ext-100'");
  db.run("UPDATE state SET value = '3' WHERE key = 'revision'");
  const freshAnalytics = createAnalytics(reader);
  const freshSource = freshAnalytics.exploreData(f).statisticalAll;
  const corruptedCached = new Map<string, string[]>();
  createContextIndex(reader).each(freshSource, (id, labels) => {
    corruptedCached.set(id, [...labels]);
  });
  const corruptedUncached = new Map<string, string[]>();
  createContextIndex(reader, 1).each(freshSource, (id, labels) => {
    corruptedUncached.set(id, [...labels]);
  });
  expect(corruptedCached.get('ext-100')).toEqual(['', '', '', '', '', '']);
  expect(corruptedUncached.get('ext-100')).toEqual(['', '', '', '', '', '']);
  for (const idx of [0, 550, 1050]) {
    expect(corruptedCached.get(`ext-${idx}`)).toEqual(expectedLabelsFor(idx));
    expect(corruptedUncached.get(`ext-${idx}`)).toEqual(expectedLabelsFor(idx));
  }
});

test('resets cached observation_context statement cleanly after early scan exit so subsequent scans read all rows without fallback', () => {
  const db = memory();
  seedExtendedObservations(db, 100, (i, ts) =>
    JSON.stringify({
      ts: new Date(ts).toISOString(),
      platform: `Platform ${i}`,
      conn_country: 'US',
    }),
  );
  syncObservationContext(db);

  // Reconcile the last row so matched === maxRows triggers an early exit before EOF.
  db.run(
    "INSERT INTO reconciliation (observation_id, status, preferred_id, reason) VALUES ('ext-99', 'matched', 'ext-0', 'duplicate')",
  );
  db.run("UPDATE state SET value = '2' WHERE key = 'revision'");

  const analytics = createAnalytics(db);
  const f = filters('timezone=UTC');
  const data = analytics.exploreData(f);

  const queries = instrumentQueries(db, {
    predicates: {
      contextTableScans: (sql) =>
        sql.includes('FROM observation_context') && !sql.includes('COUNT(*)'),
      observationsFallbackQueries: (sql) =>
        sql.includes('FROM observations WHERE id IN'),
    },
  });

  try {
    // First index exits early when matched === maxRows (99 of 100 rows).
    const first = createContextIndex(db);
    expect(first.prepare(data.statisticalAll)).toBeDefined();

    // Second index exits early mid-scan due to tight dictionary budget.
    const tight = createContextIndex(db, 1_200);
    expect(tight.prepare(data.statisticalAll)).toBeUndefined();

    // Third index on the same db must still read all 99 rows from observation_context
    // with zero fallback queries to observations.
    const third = createContextIndex(db);
    const scan = third.prepare(data.statisticalAll);
    expect(scan).toBeDefined();
    expect(queries.counts.contextTableScans).toBe(3);
    expect(queries.counts.observationsFallbackQueries).toBe(0);

    const firstRes = createContext(db, analytics, first)(f);
    const thirdRes = createContext(db, analytics, third)(f);
    expect(thirdRes).toEqual(firstRes);
    expect(thirdRes.eligible).toBe(99);
  } finally {
    queries.restore();
  }
});
