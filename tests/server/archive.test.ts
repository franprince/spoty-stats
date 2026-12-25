import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  backfillImportCoverage,
  openDatabase,
} from '../../src/server/database';
import {
  exportBackup,
  importHistory,
  parseObservation,
} from '../../src/server/importer';
import { fingerprintImport, hash } from '../../src/server/importer/values';
import { isRecord } from '../../src/shared/guards';
import {
  calendar,
  createAnalytics,
  getCoverage,
  parseFilters,
} from '../../src/server/analytics';
import * as activityEstimates from '../../src/server/activity-estimates';
import { coverage } from '../../src/server/explore/coverage';
import {
  closeDatabases,
  filters,
  memory as database,
} from './fixtures/database';
import { instrumentQueries } from './fixtures/instrumentation';

afterEach(closeDatabases);
const ext = (
  ts = '2026-01-01T12:00:00Z',
  ms = 180000,
  title = 'Repeat',
  artist = 'Artist',
) => ({
  ts,
  ms_played: ms,
  master_metadata_track_name: title,
  master_metadata_album_artist_name: artist,
  master_metadata_album_album_name: 'Album',
  spotify_track_uri: 'spotify:track:' + title,
  skipped: false,
  reason_end: 'trackdone',
  custom_field: 'preserved',
});
const std = (
  endTime = '2026-01-01 12:00',
  msPlayed = 180000,
  trackName = 'Repeat',
  artistName = 'Artist',
) => ({ endTime, msPlayed, trackName, artistName });

describe('lossless archive', () => {
  test('estimates reported play time from the previous older event', () => {
    const db = database();
    const reported = (playedAt: string, name: string) => ({
      played_at: playedAt,
      track: {
        uri: `spotify:track:${name}`,
        name,
        artists: [{ name: 'Artist' }],
      },
    });
    importHistory(db, 'recent', [
      reported('2026-01-01T12:00:00Z', 'Older'),
      reported('2026-01-01T12:02:00Z', 'Middle'),
      reported('2026-01-01T12:07:00Z', 'Newer'),
    ]);

    const middle = createAnalytics(db)
      .history(filters(), 0, 10)
      .items.find((item) => item.title === 'Middle');
    expect(middle?.neighbor_interval_ms).toBe(120000);
  });

  test('hides inferred skipped songs from activity and excludes them from statistics', () => {
    const db = database();
    const reported = (playedAt: string, name: string) => ({
      played_at: playedAt,
      track: {
        uri: `spotify:track:${name}`,
        name,
        duration_ms: 200000,
        artists: [{ name: 'Artist' }],
      },
    });
    importHistory(db, 'recent', [
      reported('2026-01-01T12:00:00Z', 'First'),
      reported('2026-01-01T12:01:00Z', 'Skipped at 30%'),
      reported('2026-01-01T12:03:00Z', 'Skipped at 60%'),
      reported('2026-01-01T12:05:10Z', 'Kept at 65%'),
      reported('2026-01-01T12:06:20Z', 'Kept at 70%'),
      reported('2026-01-01T12:09:20Z', 'Kept at 90%'),
    ]);
    const analytics = createAnalytics(db);
    const report = analytics.dashboard(filters());
    expect(report.summary.events).toBe(3);
    // The dashboard report's JSON keeps a stable key order.
    expect(Object.keys(report)).toEqual([
      'filters',
      'period',
      'coverage',
      'summary',
      'tracks',
      'artists',
      'albums',
    ]);
    expect(report.tracks.map((row) => row.name).sort()).toEqual([
      'First',
      'Kept at 65%',
      'Kept at 90%',
    ]);
    const history = analytics.history(filters(), 0, 10);
    expect(history.total).toBe(3);
    expect(history.items.map((row) => row.title)).toEqual([
      'Kept at 90%',
      'Kept at 65%',
      'First',
    ]);
    expect(getCoverage(db).effective).toBe(6);
  });

  test('buildNeighborIntervals handles unique, duplicate, interleaved, single-row, and unsorted inputs', () => {
    const { buildNeighborIntervals } = activityEstimates;

    // Empty and single-row inputs produce no intervals
    expect(buildNeighborIntervals([])).toEqual(new Map());
    expect(
      buildNeighborIntervals([
        { id: 'a', timestamp_kind: 'end', occurred_at: 1000 },
      ]),
    ).toEqual(new Map());

    // Unique sorted timestamps
    expect(
      buildNeighborIntervals([
        { id: 'a', timestamp_kind: 'end', occurred_at: 1000 },
        { id: 'b', timestamp_kind: 'end', occurred_at: 4000 },
        { id: 'c', timestamp_kind: 'end', occurred_at: 9000 },
      ]),
    ).toEqual(
      new Map([
        ['b', 3000],
        ['c', 5000],
      ]),
    );

    // Duplicate timestamp groups suppress all rows in the group and prevent
    // the next unique row of the same kind from using the duplicate group as an anchor
    expect(
      buildNeighborIntervals([
        { id: 'd1', timestamp_kind: 'end', occurred_at: 1000 },
        { id: 'd2', timestamp_kind: 'end', occurred_at: 1000 },
        { id: 'u1', timestamp_kind: 'end', occurred_at: 2000 },
        { id: 'u2', timestamp_kind: 'end', occurred_at: 3500 },
        { id: 'm1', timestamp_kind: 'end', occurred_at: 5000 },
        { id: 'm2', timestamp_kind: 'end', occurred_at: 5000 },
        { id: 'm3', timestamp_kind: 'end', occurred_at: 5000 },
        { id: 'u3', timestamp_kind: 'end', occurred_at: 8000 },
        { id: 't1', timestamp_kind: 'end', occurred_at: 9000 },
        { id: 't2', timestamp_kind: 'end', occurred_at: 9000 },
      ]),
    ).toEqual(new Map([['u2', 1500]]));

    // Interleaved 'end' and 'reported' rows are tracked independently
    expect(
      buildNeighborIntervals([
        { id: 'e1', timestamp_kind: 'end', occurred_at: 1000 },
        { id: 'r1', timestamp_kind: 'reported', occurred_at: 1000 },
        { id: 'e2', timestamp_kind: 'end', occurred_at: 2500 },
        { id: 'r2', timestamp_kind: 'reported', occurred_at: 3000 },
        { id: 'r3', timestamp_kind: 'reported', occurred_at: 3000 },
        { id: 'e3', timestamp_kind: 'end', occurred_at: 5000 },
        { id: 'r4', timestamp_kind: 'reported', occurred_at: 6000 },
      ]),
    ).toEqual(
      new Map([
        ['e2', 1500],
        ['e3', 2500],
      ]),
    );

    // Unsorted fallback preserves exact two-pass behavior for unique, duplicate, and interleaved rows
    expect(
      buildNeighborIntervals([
        { id: 'e1', timestamp_kind: 'end', occurred_at: 5000 },
        { id: 'r1', timestamp_kind: 'reported', occurred_at: 1000 },
        { id: 'e2', timestamp_kind: 'end', occurred_at: 1000 },
        { id: 'e3', timestamp_kind: 'end', occurred_at: 3000 },
        { id: 'r2', timestamp_kind: 'reported', occurred_at: 2500 },
        { id: 'e4', timestamp_kind: 'end', occurred_at: 4000 },
        { id: 'e5', timestamp_kind: 'end', occurred_at: 3000 },
      ]),
    ).toEqual(
      new Map([
        ['r2', 1500],
        // e3@3000 is duplicated by e5@3000 so neither e3 nor e4 gets an interval
      ]),
    );
    expect(
      buildNeighborIntervals([
        { id: 'a', timestamp_kind: 'end', occurred_at: 3000 },
        { id: 'b', timestamp_kind: 'end', occurred_at: 1000 },
        { id: 'c', timestamp_kind: 'end', occurred_at: 2000 },
      ]),
    ).toEqual(new Map([['c', 1000]]));
  });

  test('findNeighborInterval matches buildNeighborIntervals across edge cases and mixed-kind gaps', () => {
    const { buildNeighborIntervals, findNeighborInterval } = activityEstimates;
    type IntervalEvent = {
      id: string;
      timestamp_kind: 'end' | 'reported';
      occurred_at: number;
    };

    const assertMatchesBuild = (events: IntervalEvent[]) => {
      const expected = buildNeighborIntervals(events);
      const cache: activityEstimates.NeighborIntervalCache = {};
      for (const row of events) {
        const expectedValue = expected.get(row.id) ?? null;
        expect(findNeighborInterval(events, row)).toBe(expectedValue);
        expect(findNeighborInterval(events, row, cache)).toBe(expectedValue);
      }
      // Re-run with populated cache to exercise cached per-kind lookup paths
      for (const row of events) {
        const expectedValue = expected.get(row.id) ?? null;
        expect(findNeighborInterval(events, row, cache)).toBe(expectedValue);
      }
    };

    // Empty and single-row inputs
    expect(
      findNeighborInterval([], { timestamp_kind: 'end', occurred_at: 1000 }),
    ).toBeNull();
    assertMatchesBuild([{ id: 'a', timestamp_kind: 'end', occurred_at: 1000 }]);

    // Unique sorted timestamps
    assertMatchesBuild([
      { id: 'a', timestamp_kind: 'end', occurred_at: 1000 },
      { id: 'b', timestamp_kind: 'end', occurred_at: 4000 },
      { id: 'c', timestamp_kind: 'end', occurred_at: 9000 },
    ]);

    // Duplicate timestamp groups suppress all rows in the group and block the next anchor
    assertMatchesBuild([
      { id: 'd1', timestamp_kind: 'end', occurred_at: 1000 },
      { id: 'd2', timestamp_kind: 'end', occurred_at: 1000 },
      { id: 'u1', timestamp_kind: 'end', occurred_at: 2000 },
      { id: 'u2', timestamp_kind: 'end', occurred_at: 3500 },
      { id: 'm1', timestamp_kind: 'end', occurred_at: 5000 },
      { id: 'm2', timestamp_kind: 'end', occurred_at: 5000 },
      { id: 'm3', timestamp_kind: 'end', occurred_at: 5000 },
      { id: 'u3', timestamp_kind: 'end', occurred_at: 8000 },
      { id: 't1', timestamp_kind: 'end', occurred_at: 9000 },
      { id: 't2', timestamp_kind: 'end', occurred_at: 9000 },
    ]);

    // Interleaved 'end' and 'reported' rows (including shared timestamps across kinds)
    assertMatchesBuild([
      { id: 'e1', timestamp_kind: 'end', occurred_at: 1000 },
      { id: 'r1', timestamp_kind: 'reported', occurred_at: 1000 },
      { id: 'e2', timestamp_kind: 'end', occurred_at: 2500 },
      { id: 'r2', timestamp_kind: 'reported', occurred_at: 3000 },
      { id: 'r3', timestamp_kind: 'reported', occurred_at: 3000 },
      { id: 'e3', timestamp_kind: 'end', occurred_at: 5000 },
      { id: 'r4', timestamp_kind: 'reported', occurred_at: 6000 },
      { id: 'r5', timestamp_kind: 'reported', occurred_at: 7500 },
    ]);

    // Long mixed-kind gap (>64 opposite-kind rows) exercises lazy per-kind timestamp cache
    const longGap: IntervalEvent[] = [
      { id: 'r0', timestamp_kind: 'reported', occurred_at: 1000 },
    ];
    for (let i = 0; i < 100; i++) {
      longGap.push({
        id: `e${i}`,
        timestamp_kind: 'end',
        occurred_at: 2000 + i * 1000,
      });
    }
    longGap.push({
      id: 'r1',
      timestamp_kind: 'reported',
      occurred_at: 105000,
    });
    const gapCache: activityEstimates.NeighborIntervalCache = {};
    expect(
      findNeighborInterval(longGap, longGap[longGap.length - 1], gapCache),
    ).toBe(104000);
    expect(gapCache.reported).toEqual([1000, 105000]);
    expect(gapCache.end).toBeUndefined();
    assertMatchesBuild(longGap);

    // Single reported row after >64 end rows returns null and caches only reported timestamps
    const trailingReported: IntervalEvent[] = [];
    for (let i = 0; i < 100; i++) {
      trailingReported.push({
        id: `e${i}`,
        timestamp_kind: 'end',
        occurred_at: 1000 + i * 1000,
      });
    }
    trailingReported.push({
      id: 'r-only',
      timestamp_kind: 'reported',
      occurred_at: 105000,
    });
    const trailingCache: activityEstimates.NeighborIntervalCache = {};
    expect(
      findNeighborInterval(
        trailingReported,
        trailingReported[trailingReported.length - 1],
        trailingCache,
      ),
    ).toBeNull();
    expect(trailingCache.reported).toEqual([105000]);
    expect(trailingCache.end).toBeUndefined();
    assertMatchesBuild(trailingReported);

    // Excluded timing anchor remains in the full sorted array
    const withExcludedAnchor: IntervalEvent[] = [
      { id: 'visible-1', timestamp_kind: 'end', occurred_at: 1000 },
      { id: 'excluded-anchor', timestamp_kind: 'end', occurred_at: 4000 },
      { id: 'visible-2', timestamp_kind: 'end', occurred_at: 7000 },
    ];
    expect(
      findNeighborInterval(withExcludedAnchor, withExcludedAnchor[2]),
    ).toBe(3000);
  });

  test('analytics computes history neighbor intervals on demand on measured archives without calling buildNeighborIntervals', () => {
    const db = database();
    importHistory(db, 'measured.json', [
      ext('2026-01-01T12:00:00Z', 180000, 'One'),
      ext('2026-01-01T12:03:00Z', 180000, 'Two'),
    ]);
    const spy = spyOn(activityEstimates, 'buildNeighborIntervals');
    try {
      const analytics = createAnalytics(db);
      expect(analytics.dashboard(filters()).summary.events).toBe(2);
      expect(spy).not.toHaveBeenCalled();

      const firstPage = analytics.history(filters(), 0, 10);
      expect(spy).not.toHaveBeenCalled();
      expect(
        firstPage.items.find((item) => item.title === 'Two')
          ?.neighbor_interval_ms,
      ).toBe(180000);
      expect(
        firstPage.items.find((item) => item.title === 'One')
          ?.neighbor_interval_ms,
      ).toBeNull();

      // Subsequent history reads also avoid building a full-archive interval map
      analytics.history(filters(), 0, 10);
      expect(spy).not.toHaveBeenCalled();

      // Revision change keeps on-demand lookup without invoking buildNeighborIntervals
      importHistory(db, 'measured2.json', [
        ext('2026-01-01T12:08:00Z', 180000, 'Three'),
      ]);
      expect(analytics.dashboard(filters()).summary.events).toBe(3);
      expect(spy).not.toHaveBeenCalled();

      const updatedPage = analytics.history(filters(), 0, 10);
      expect(spy).not.toHaveBeenCalled();
      expect(
        updatedPage.items.find((item) => item.title === 'Three')
          ?.neighbor_interval_ms,
      ).toBe(300000);
    } finally {
      spy.mockRestore();
    }
  });

  test('preserves zero and partial listening, raw fields, and actual duration', () => {
    const db = database();
    const result = importHistory(db, 'history.json', [
      ext(),
      ext('2026-01-01T12:01:00Z', 0),
      { ...ext('2026-01-01T12:02:00Z', 1500), skipped: true },
    ]);
    expect(result.inserted).toBe(3);
    const report = createAnalytics(db).dashboard(filters());
    expect(report.summary.measured_ms).toBe(180000);
    expect(report.summary.events).toBe(2);
    expect(createAnalytics(db).history(filters(), 0, 10).total).toBe(2);
    const backup = exportBackup(db);
    expect(JSON.stringify(backup)).toContain('custom_field');
    expect(
      db
        .query(
          'SELECT COUNT(*) AS n FROM observations WHERE track_duration_ms IS NOT NULL',
        )
        .get(),
    ).toEqual({ n: 0 });
  });
  test('same-file reimport and reordered JSON do not alter totals', () => {
    const db = database();
    const rows = [ext(), ext('2026-01-01T12:04:00Z')];
    expect(importHistory(db, 'a.json', rows).inserted).toBe(2);
    const revision = getCoverage(db).revision;
    expect(
      importHistory(db, 'renamed.json', rows.slice().reverse())
        .already_imported,
    ).toBe(true);
    expect(getCoverage(db).revision).toBe(revision);
    expect(getCoverage(db).effective).toBe(2);
  });
  test('raw variants of the same event are preserved without counting it twice', () => {
    const db = database();
    importHistory(db, 'a', [ext()]);
    importHistory(db, 'b', [
      { ...ext(), custom_field: 'updated source field' },
    ]);
    expect(getCoverage(db).effective).toBe(1);
    const backup = exportBackup(db);
    expect(backup.source_records.length).toBe(2);
    expect(JSON.stringify(backup)).toContain('updated source field');
    const restored = database();
    importHistory(restored, 'backup', backup);
    expect(exportBackup(restored).source_records).toEqual(
      backup.source_records,
    );
  });
  test('repeated observations within one API response do not duplicate the same event', () => {
    const db = database();
    const row = {
      played_at: '2026-01-01T12:00:00Z',
      track: {
        name: 'Repeat',
        uri: 'spotify:track:1',
        artists: [{ name: 'Artist' }],
      },
    };
    importHistory(db, 'recent', [row, row]);
    expect(getCoverage(db).effective).toBe(1);
    expect(exportBackup(db).source_records.length).toBe(2);
  });
  test('legitimate repeat plays within five minutes and exact repeated records survive', () => {
    const db = database();
    const same = ext();
    importHistory(db, 'a.json', [same, same, ext('2026-01-01T12:03:00Z')]);
    expect(getCoverage(db).effective).toBe(3);
    importHistory(db, 'more.json', [
      same,
      same,
      ext('2026-01-01T12:03:00Z'),
      ext('2026-01-01T12:06:00Z'),
    ]);
    expect(getCoverage(db).effective).toBe(4);
  });
  test('cross-source reconciliation is one-to-one and independent of import order', () => {
    for (const reverse of [false, true]) {
      const db = database();
      const sources: [string, unknown[]][] = [
        ['extended', [ext(), ext('2026-01-01T12:00:30Z')]],
        ['standard', [std(), std(), std('2026-01-02 12:00')]],
      ];
      if (reverse) sources.reverse();
      for (const [name, rows] of sources) importHistory(db, name, rows);
      const coverage = getCoverage(db);
      expect(coverage.observations).toBe(5);
      expect(coverage.effective).toBe(3);
      expect(coverage.reconciled).toBe(2);
      expect(coverage.review).toBe(0);
    }
  });
  test('ambiguous overlaps are retained for review and missing artist IDs do not collapse artists', () => {
    const db = database();
    importHistory(db, 'extended', [ext()]);
    importHistory(db, 'standard', [
      std(undefined, 500),
      std('2026-01-02 12:00', 30000, 'Other', 'Other artist'),
    ]);
    expect(getCoverage(db).review).toBe(1);
    expect(getCoverage(db).observations).toBe(3);
    const report = createAnalytics(db).dashboard(filters());
    expect(report.summary.unique_artists).toBe(2);
    expect(report.summary.events).toBe(2);
  });
  test('malformed rows remain in rejected records and do not abort valid records', () => {
    const db = database();
    const result = importHistory(db, 'mixed', [
      ext(),
      null,
      { ...ext(), ms_played: -1 },
      { ...ext(), ts: '2026-02-30T10:00:00Z' },
    ]);
    expect(result.inserted).toBe(1);
    expect(result.rejected).toBe(3);
    expect(exportBackup(db).rejected_records.length).toBe(3);
  });
  test('format detection tolerates malformed records before the first valid record', () => {
    const db = database();
    const result = importHistory(db, 'mixed', [
      null,
      { unexpected: true },
      ext(),
    ]);
    expect(result.inserted).toBe(1);
    expect(result.rejected).toBe(2);
    expect(exportBackup(db).source_records.length).toBe(3);
  });
  test('test mode refuses the real archive path before opening it', () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'test';
    try {
      expect(() => openDatabase('data/listening.db')).toThrow('Tests must use');
    } finally {
      if (previous === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previous;
    }
  });
  test('rejects account metadata as history', () => {
    expect(() =>
      importHistory(database(), 'Payments.json', { payments: [] }),
    ).toThrow();
    expect(() =>
      importHistory(database(), 'library.json', [{ uri: 'spotify:track:1' }]),
    ).toThrow();
  });
  test('podcasts, audiobooks and unidentified content are retained', () => {
    const db = database();
    importHistory(db, 'extended', [
      {
        ts: '2026-01-01T12:00:00Z',
        ms_played: 100,
        episode_name: 'Episode',
        episode_show_name: 'Show',
        spotify_episode_uri: 'spotify:episode:x',
      },
      {
        ts: '2026-01-01T13:00:00Z',
        ms_played: 200,
        audiobook_title: 'Book',
        audiobook_chapter_title: 'Chapter',
      },
      { ts: '2026-01-01T14:00:00Z', ms_played: 0 },
    ]);
    expect(getCoverage(db).effective).toBe(3);
    expect(createAnalytics(db).dashboard(filters()).summary.events).toBe(0);
    expect(
      createAnalytics(db).dashboard(filters('content=all')).summary.events,
    ).toBe(3);
  });
  test('backup round trip preserves sources, raw records, rejects, counts and repeated imports', () => {
    const db = database();
    importHistory(db, 'a', [ext(), null]);
    importHistory(db, 'b', [std(), std('2026-01-02 13:00')]);
    const backup = exportBackup(db);
    const restored = database();
    expect(importHistory(restored, 'backup', backup).inserted).toBe(3);
    expect(exportBackup(restored).observations).toEqual(backup.observations);
    expect(exportBackup(restored).imports).toEqual(backup.imports);
    expect(exportBackup(restored).rejected_records).toEqual(
      backup.rejected_records,
    );
    expect(getCoverage(restored).effective).toBe(2);
    expect(importHistory(restored, 'backup', backup).inserted).toBe(0);
  });
  test('corrupt backup rolls back the entire import', () => {
    const db = database();
    importHistory(db, 'a', [ext()]);
    const backup = exportBackup(db) as { observations: { id: string }[] };
    backup.observations[0].id = 'tampered';
    const restored = database();
    expect(() => importHistory(restored, 'bad', backup)).toThrow();
    expect(restored.query('SELECT COUNT(*) AS n FROM imports').get()).toEqual({
      n: 0,
    });
    expect(getCoverage(restored).observations).toBe(0);
    const triggers = restored
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name",
      )
      .all()
      .map((r) => r.name);
    expect(triggers).toContain('record_observation_arrival');
    expect(triggers).toContain('record_import_coverage');
    // Verify rolled-back triggers still fire on subsequent normal imports.
    importHistory(restored, 'after-rollback', [ext()]);
    expect(
      restored.query('SELECT COUNT(*) AS n FROM observation_arrivals').get(),
    ).toEqual({ n: 1 });
    expect(
      restored.query('SELECT COUNT(*) AS n FROM import_coverage').get(),
    ).toEqual({ n: 1 });
  });
  test('backup restore eliminates N+1 observation raw_json lookups and falls back on partial backups', () => {
    const db = database();
    const startMs = Date.UTC(2026, 0, 1, 12, 0, 0);
    const rows = Array.from({ length: 65 }, (_, i) =>
      ext(
        new Date(startMs + i * 60_000).toISOString(),
        180000,
        `Track ${i}`,
        `Artist ${i % 5}`,
      ),
    );
    importHistory(db, 'multi-chunk.json', rows);
    importHistory(db, 'variant.json', [
      { ...rows[0], custom_field: 'variant-copy' },
    ]);
    const backup = exportBackup(db);
    expect(backup.source_records.some((r) => r.raw_json === null)).toBe(true);

    const restored = database();
    const queries = instrumentQueries(restored, {
      predicates: {
        rawJsonLookups: (sql) =>
          /SELECT\s+raw_json\s+FROM\s+observations/i.test(sql),
      },
    });
    try {
      const result = importHistory(restored, 'backup.json', backup);
      expect(result.inserted).toBe(65);
      expect(queries.counts.rawJsonLookups).toBe(0);
    } finally {
      queries.restore();
    }

    expect(exportBackup(restored).source_records).toEqual(
      backup.source_records,
    );
    expect(
      restored
        .query('SELECT observation_id FROM observation_arrivals ORDER BY seq')
        .all(),
    ).toEqual(
      backup.observations.map((o) => ({
        observation_id: (o as { id: string }).id,
      })),
    );
    expect(
      restored
        .query(
          'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage ORDER BY import_id, content_type',
        )
        .all(),
    ).toEqual(
      db
        .query(
          'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage ORDER BY import_id, content_type',
        )
        .all(),
    );

    // Partial backup referencing an observation already in the database must fall back to SQLite lookup.
    const existingObs = backup.observations[0] as {
      id: string;
      raw_json: string;
    };
    const partialBackup = {
      ...backup,
      imports: [
        {
          id: 'partial-import-1',
          name: 'partial.json',
          source: 'extended',
          imported_at: '2026-01-02T00:00:00Z',
          records: 1,
          rejected: 0,
        },
      ],
      observations: [],
      import_observations: [
        { import_id: 'partial-import-1', observation_id: existingObs.id },
      ],
      rejected_records: [],
      source_records: [
        {
          import_id: 'partial-import-1',
          row_number: 0,
          observation_id: existingObs.id,
          raw_json: null,
        },
      ],
    };
    const partialResult = importHistory(
      restored,
      'partial.json',
      partialBackup,
    );
    expect(partialResult.inserted).toBe(0);
    expect(
      restored
        .query<{ raw_json: string }, [string]>(
          'SELECT raw_json FROM source_records WHERE import_id=?',
        )
        .get('partial-import-1')?.raw_json,
    ).toBe(existingObs.raw_json);

    // Missing reference in a partial backup still fails and rolls back.
    const brokenPartial = {
      ...partialBackup,
      imports: [
        {
          id: 'partial-import-missing',
          name: 'missing.json',
          source: 'extended',
          imported_at: '2026-01-02T00:00:00Z',
          records: 1,
          rejected: 0,
        },
      ],
      import_observations: [],
      source_records: [
        {
          import_id: 'partial-import-missing',
          row_number: 0,
          observation_id: 'nonexistent-observation-id',
          raw_json: null,
        },
      ],
    };
    expect(() =>
      importHistory(restored, 'missing.json', brokenPartial),
    ).toThrow('Missing raw source record reference.');
    expect(
      restored
        .query('SELECT COUNT(*) AS n FROM imports WHERE id=?')
        .get('partial-import-missing'),
    ).toEqual({ n: 0 });
  });
  test('raw source references resolve to the observation copy SQLite kept', () => {
    // Same identity, different raw payloads: INSERT OR IGNORE keeps the first
    // copy (or the row already in the archive), so the raw reference must too.
    const first = { ...ext(), custom_field: 'first' };
    const second = { ...ext(), custom_field: 'second' };
    const parsedFirst = parseObservation(first, 'extended', 0);
    const parsedSecond = parseObservation(second, 'extended', 0);
    expect(parsedSecond.id).toBe(parsedFirst.id);
    const backup = (id: string, observations: object[]) => ({
      format: 'spoty-stats-archive',
      version: 9,
      exclusions: [],
      track_groups: [],
      artist_groups: [],
      artist_profiles: [],
      chapters: [],
      artist_origins: [],
      era_names: [],
      imports: [
        {
          id,
          name: `${id}.json`,
          source: 'extended',
          imported_at: '2026-01-02T00:00:00Z',
          records: 1,
          rejected: 0,
        },
      ],
      observations,
      import_observations: [{ import_id: id, observation_id: parsedFirst.id }],
      rejected_records: [],
      source_records: [
        {
          import_id: id,
          row_number: 0,
          observation_id: parsedFirst.id,
          raw_json: null,
        },
      ],
    });
    const asBackupRow = (row: typeof parsedFirst) => ({
      id: row.id,
      source: row.source,
      occurrence: row.occurrence,
      raw_json: row.raw_json,
    });
    const storedRaw = (db: ReturnType<typeof database>, importId: string) =>
      db
        .query<{ raw_json: string }, [string]>(
          'SELECT raw_json FROM source_records WHERE import_id=?',
        )
        .get(importId)?.raw_json;

    const restored = database();
    importHistory(
      restored,
      'dup.json',
      backup('dup', [asBackupRow(parsedFirst), asBackupRow(parsedSecond)]),
    );
    expect(
      restored
        .query<{ raw_json: string }, []>('SELECT raw_json FROM observations')
        .all(),
    ).toEqual([{ raw_json: parsedFirst.raw_json }]);
    expect(storedRaw(restored, 'dup')).toBe(parsedFirst.raw_json);

    // A later restore carrying another copy keeps the stored observation.
    importHistory(
      restored,
      'again.json',
      backup('again', [asBackupRow(parsedSecond)]),
    );
    expect(storedRaw(restored, 'again')).toBe(parsedFirst.raw_json);
  });
  test('backup restore into a non-empty archive merges import_coverage and preserves observation_arrivals', () => {
    const target = database();
    importHistory(target, 'existing.json', [
      ext('2026-01-05T12:00:00Z', 180000, 'Mid'),
    ]);
    const existingImportId = (
      target.query('SELECT id FROM imports').get() as { id: string }
    ).id;
    const existingArrivals = target
      .query<{ seq: number; observation_id: string }, []>(
        'SELECT seq, observation_id FROM observation_arrivals ORDER BY seq',
      )
      .all();
    expect(existingArrivals).toHaveLength(1);

    // Build a backup that extends the existing import's coverage window and adds a second import.
    const sourceDb = database();
    importHistory(sourceDb, 'second.json', [
      ext('2026-01-01T12:00:00Z', 180000, 'Early'),
      ext('2026-01-10T12:00:00Z', 180000, 'Late'),
    ]);
    const backup = exportBackup(sourceDb);
    const secondObs = backup.observations as { id: string }[];
    backup.import_observations.push(
      { import_id: existingImportId, observation_id: secondObs[0].id },
      { import_id: existingImportId, observation_id: secondObs[1].id },
    );

    const result = importHistory(target, 'merge.json', backup);
    expect(result.inserted).toBe(2);

    const mergedCoverage = target
      .query<
        {
          import_id: string;
          content_type: string;
          first_occurred_at: number;
          last_occurred_at: number;
        },
        []
      >(
        'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage ORDER BY import_id, content_type',
      )
      .all();
    expect(mergedCoverage).toHaveLength(2);
    const existingCov = mergedCoverage.find(
      (r) => r.import_id === existingImportId,
    );
    expect(existingCov).toEqual({
      import_id: existingImportId,
      content_type: 'music',
      first_occurred_at: Date.parse('2026-01-01T12:00:00Z'),
      last_occurred_at: Date.parse('2026-01-10T12:00:00Z'),
    });

    const allArrivals = target
      .query<{ seq: number; observation_id: string }, []>(
        'SELECT seq, observation_id FROM observation_arrivals ORDER BY seq',
      )
      .all();
    expect(allArrivals).toHaveLength(3);
    expect(allArrivals[0]).toEqual(existingArrivals[0]);
    expect(allArrivals[1].seq).toBeGreaterThan(allArrivals[0].seq);
    expect(allArrivals[2].seq).toBeGreaterThan(allArrivals[1].seq);

    // Confirm triggers are restored and active for subsequent normal imports.
    importHistory(target, 'post-restore.json', [
      ext('2026-01-12T12:00:00Z', 180000, 'After'),
    ]);
    expect(
      target.query('SELECT COUNT(*) AS n FROM observation_arrivals').get(),
    ).toEqual({ n: 4 });
    expect(
      target.query('SELECT COUNT(*) AS n FROM import_coverage').get(),
    ).toEqual({ n: 3 });
  });
  test('incremental history import and backup restore recover pre-existing arrival gaps without altering existing arrival order', () => {
    const target = database();
    importHistory(target, 'initial.json', [
      ext('2026-01-01T10:00:00Z', 180000, 'First'),
      ext('2026-01-02T10:00:00Z', 180000, 'Second'),
    ]);
    const initialIds = target
      .query<{ id: string }, []>('SELECT id FROM observations ORDER BY rowid')
      .all()
      .map((r) => r.id);

    // Simulate a pre-existing arrival gap on row 1.
    target
      .query('DELETE FROM observation_arrivals WHERE observation_id=?')
      .run(initialIds[0]);
    const keptBeforeInc = target
      .query<{ seq: number; observation_id: string }, []>(
        'SELECT seq, observation_id FROM observation_arrivals ORDER BY seq',
      )
      .all();
    expect(keptBeforeInc.map((r) => r.observation_id)).toEqual([initialIds[1]]);

    // Incremental history import must recover the earlier gap and append all missing rows in rowid order.
    const incRes = importHistory(target, 'incremental.json', [
      ext('2026-01-03T10:00:00Z', 180000, 'Third'),
      ext('2026-01-04T10:00:00Z', 180000, 'Fourth'),
    ]);
    expect(incRes.inserted).toBe(2);

    const afterInc = target
      .query<{ seq: number; observation_id: string }, []>(
        'SELECT seq, observation_id FROM observation_arrivals ORDER BY seq',
      )
      .all();
    const allIdsAfterInc = target
      .query<{ id: string }, []>('SELECT id FROM observations ORDER BY rowid')
      .all()
      .map((r) => r.id);
    expect(afterInc.slice(0, keptBeforeInc.length)).toEqual(keptBeforeInc);
    expect(
      afterInc.slice(keptBeforeInc.length).map((r) => r.observation_id),
    ).toEqual([initialIds[0], allIdsAfterInc[2], allIdsAfterInc[3]]);
    expect(afterInc).toHaveLength(allIdsAfterInc.length);

    // Simulate another pre-existing arrival gap before restoring a backup into the populated archive.
    target
      .query('DELETE FROM observation_arrivals WHERE observation_id=?')
      .run(allIdsAfterInc[2]);
    const keptBeforeRestore = target
      .query<{ seq: number; observation_id: string }, []>(
        'SELECT seq, observation_id FROM observation_arrivals ORDER BY seq',
      )
      .all();
    expect(keptBeforeRestore.map((r) => r.observation_id)).toEqual([
      initialIds[1],
      initialIds[0],
      allIdsAfterInc[3],
    ]);

    const sourceDb = database();
    importHistory(sourceDb, 'backup-src.json', [
      ext('2026-01-05T10:00:00Z', 180000, 'Fifth'),
    ]);
    const backup = exportBackup(sourceDb);
    const restoreRes = importHistory(target, 'restore.json', backup);
    expect(restoreRes.inserted).toBe(1);

    const afterRestore = target
      .query<{ seq: number; observation_id: string }, []>(
        'SELECT seq, observation_id FROM observation_arrivals ORDER BY seq',
      )
      .all();
    const allIdsAfterRestore = target
      .query<{ id: string }, []>('SELECT id FROM observations ORDER BY rowid')
      .all()
      .map((r) => r.id);
    expect(afterRestore.slice(0, keptBeforeRestore.length)).toEqual(
      keptBeforeRestore,
    );
    expect(
      afterRestore.slice(keptBeforeRestore.length).map((r) => r.observation_id),
    ).toEqual([allIdsAfterInc[2], allIdsAfterRestore[4]]);
    expect(afterRestore).toHaveLength(allIdsAfterRestore.length);
  });
  test('batched history import preserves arrivals, scoped coverage, rejected rows, and triggers on empty and populated archives', () => {
    const db = database();
    const startMs = Date.UTC(2026, 0, 1, 0, 0, 0);
    // 520 rows cross all batch thresholds (50 observations, 225 source/rejected, 450 links).
    const batch1: unknown[] = [];
    const expectedIds1: string[] = [];
    for (let i = 0; i < 520; i++) {
      if (i % 40 === 13) {
        batch1.push({ ts: 'not-a-timestamp', ms_played: 1000 });
        continue;
      }
      if (i % 50 === 7) {
        const pod = {
          ts: new Date(startMs + i * 60_000).toISOString(),
          ms_played: 300_000,
          episode_name: `Episode ${i}`,
          episode_show_name: 'Show',
          spotify_episode_uri: `spotify:episode:${i}`,
        };
        batch1.push(pod);
        expectedIds1.push(parseObservation(pod, 'extended', 0).id);
        continue;
      }
      const row = ext(
        new Date(startMs + i * 60_000).toISOString(),
        180_000,
        `Track ${i}`,
        `Artist ${i % 10}`,
      );
      batch1.push(row);
      expectedIds1.push(parseObservation(row, 'extended', 0).id);
    }

    const stages: { stage: string; processed: number; total: number }[] = [];
    const res1 = importHistory(db, 'batch1.json', batch1, undefined, (p) =>
      stages.push(p),
    );
    expect(res1.inserted).toBe(expectedIds1.length);
    expect(res1.rejected).toBe(13);
    expect(stages).toEqual([
      { stage: 'validating', processed: 0, total: 520 },
      { stage: 'importing', processed: 0, total: 520 },
      { stage: 'importing', processed: 250, total: 520 },
      { stage: 'importing', processed: 500, total: 520 },
      { stage: 'reconciling', processed: 520, total: 520 },
    ]);

    // Exact arrival sequence order on empty archive.
    const arrivals1 = db
      .query<{ observation_id: string }, []>(
        'SELECT observation_id FROM observation_arrivals ORDER BY seq',
      )
      .all()
      .map((r) => r.observation_id);
    expect(arrivals1).toEqual(expectedIds1);

    // Rejected and source_records match exact counts and error reasons.
    const rejectedRows = db
      .query<{ row_number: number; reason: string; raw_json: string }, []>(
        'SELECT row_number, reason, raw_json FROM rejected_records ORDER BY row_number',
      )
      .all();
    expect(rejectedRows).toHaveLength(13);
    expect(rejectedRows[0]).toEqual({
      row_number: 13,
      reason: 'Timestamp must be UTC in the source export format.',
      raw_json: JSON.stringify({ ts: 'not-a-timestamp', ms_played: 1000 }),
    });
    expect(db.query('SELECT COUNT(*) AS n FROM source_records').get()).toEqual({
      n: 520,
    });

    // Second batched import into the already-populated archive (standard export).
    const batch2 = Array.from({ length: 260 }, (_, i) =>
      std(
        `2026-02-${String(1 + Math.floor(i / 24)).padStart(2, '0')} ${String(i % 24).padStart(2, '0')}:00`,
        120_000,
        `Std ${i}`,
        'Std Artist',
      ),
    );
    const expectedIds2 = batch2.map(
      (r) => parseObservation(r, 'standard', 0).id,
    );
    const res2 = importHistory(db, 'batch2.json', batch2);
    expect(res2.inserted).toBe(260);
    expect(res2.rejected).toBe(0);

    // Third import with already-existing observations (inserted=0, linked>0) must still record coverage.
    const variantBatch = [
      { ...(batch1[0] as Record<string, unknown>), extra_meta: 'copy' },
      { ...(batch1[1] as Record<string, unknown>), extra_meta: 'copy' },
    ];
    const res3 = importHistory(db, 'variant.json', variantBatch);
    expect(res3.inserted).toBe(0);
    expect(res3.rejected).toBe(0);

    // Arrival order appends batch2 after batch1 without altering existing sequence.
    const allArrivals = db
      .query<{ observation_id: string }, []>(
        'SELECT observation_id FROM observation_arrivals ORDER BY seq',
      )
      .all()
      .map((r) => r.observation_id);
    expect(allArrivals).toEqual([...expectedIds1, ...expectedIds2]);

    // Scoped import_coverage matches a full-table backfill on the populated archive.
    const coverageBeforeFull = db
      .query(
        'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage ORDER BY import_id, content_type',
      )
      .all();
    expect(coverageBeforeFull).toHaveLength(4); // batch1 music+podcast, batch2 music, variant music
    db.run('DELETE FROM import_coverage');
    backfillImportCoverage(db);
    const coverageAfterFull = db
      .query(
        'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage ORDER BY import_id, content_type',
      )
      .all();
    expect(coverageBeforeFull).toEqual(coverageAfterFull);

    // Archive triggers are restored and active after bulk imports.
    const triggers = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name",
      )
      .all()
      .map((r) => r.name);
    expect(triggers).toContain('record_observation_arrival');
    expect(triggers).toContain('record_import_coverage');
  });
  test('recent sync batches inserts without trigger DDL and reconciles covered listens', () => {
    const db = database();
    importHistory(db, 'ext.json', [
      ext('2026-03-01T10:00:00Z', 180_000, 'Start'),
      ext('2026-03-01T12:00:00Z', 180_000, 'End'),
    ]);

    const execSpy = spyOn(db, 'exec');
    try {
      const startMs = Date.UTC(2026, 2, 1, 11, 0, 0);
      // 65 records cross the 50-row observation batch size; first 30 fall inside [10:00, 12:00], rest after 12:00.
      const recentRecords = Array.from({ length: 65 }, (_, i) => ({
        played_at: new Date(startMs + i * 120_000).toISOString(),
        track: {
          id: String(i).padStart(22, 'r'),
          uri: `spotify:track:${String(i).padStart(22, 'r')}`,
          name: `Recent ${i}`,
          artists: [{ name: 'Recent Artist' }],
          duration_ms: 180_000,
        },
      }));
      const res = importHistory(db, 'recent.json', recentRecords, 'recent');
      expect(res.inserted).toBe(65);
      expect(res.rejected).toBe(0);

      // Recent imports must not drop or recreate archive triggers.
      const ddlCalls = execSpy.mock.calls.filter(([sql]) =>
        /(?:DROP|CREATE)\s+TRIGGER/i.test(String(sql)),
      );
      expect(ddlCalls).toHaveLength(0);
    } finally {
      execSpy.mockRestore();
    }

    // Active triggers recorded arrivals for all 65 recent observations and did not add recent import_coverage.
    expect(
      db.query('SELECT COUNT(*) AS n FROM observation_arrivals').get(),
    ).toEqual({ n: 67 });
    expect(db.query('SELECT COUNT(*) AS n FROM import_coverage').get()).toEqual(
      { n: 1 },
    );

    // reconcileRecent marked the 31 listens at [11:00..12:00] covered and left the 34 listens after 12:00 effective.
    expect(
      db
        .query(
          "SELECT COUNT(*) AS n FROM reconciliation WHERE status='covered'",
        )
        .get(),
    ).toEqual({ n: 31 });
  });
  test('mid-import failure rolls back transaction and keeps archive triggers intact', () => {
    const db = database();
    const startMs = Date.UTC(2026, 3, 1, 0, 0, 0);
    const records = Array.from({ length: 300 }, (_, i) =>
      ext(new Date(startMs + i * 60_000).toISOString(), 180_000, `Song ${i}`),
    );

    expect(() =>
      importHistory(db, 'abort.json', records, 'extended', (progress) => {
        if (progress.stage === 'importing' && progress.processed === 250) {
          throw new Error('Simulated mid-import failure');
        }
      }),
    ).toThrow('Simulated mid-import failure');

    expect(db.query('SELECT COUNT(*) AS n FROM imports').get()).toEqual({
      n: 0,
    });
    expect(db.query('SELECT COUNT(*) AS n FROM observations').get()).toEqual({
      n: 0,
    });
    const triggers = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='trigger' ORDER BY name",
      )
      .all()
      .map((r) => r.name);
    expect(triggers).toContain('record_observation_arrival');
    expect(triggers).toContain('record_import_coverage');

    // Triggers still work after rollback.
    importHistory(db, 'recover.json', [ext()]);
    expect(
      db.query('SELECT COUNT(*) AS n FROM observation_arrivals').get(),
    ).toEqual({ n: 1 });
    expect(db.query('SELECT COUNT(*) AS n FROM import_coverage').get()).toEqual(
      { n: 1 },
    );
  });
  test('100k-event backup restore completes with zero N+1 raw_json queries and exact derived tables', () => {
    const count = 100_000;
    const startMs = Date.UTC(2020, 0, 1, 0, 0, 0);
    const importId = 'imp-bench-100k';
    const observations = new Array(count);
    const links = new Array(count);
    const sourceRecords = new Array(count);
    for (let i = 0; i < count; i++) {
      const rawObj = {
        ts: new Date(startMs + i * 60_000).toISOString(),
        ms_played: 180000,
        master_metadata_track_name: `Track ${i % 5000}`,
        master_metadata_album_artist_name: `Artist ${i % 500}`,
        master_metadata_album_album_name: `Album ${i % 1000}`,
        spotify_track_uri: `spotify:track:${String(i % 5000).padStart(22, 'a')}`,
        skipped: false,
        reason_end: 'trackdone',
      };
      const parsed = parseObservation(rawObj, 'extended', 0);
      observations[i] = parsed;
      links[i] = { import_id: importId, observation_id: parsed.id };
      sourceRecords[i] = {
        import_id: importId,
        row_number: i,
        observation_id: parsed.id,
        raw_json: null,
      };
    }
    const backup = {
      format: 'spoty-stats-archive',
      version: 9,
      exclusions: [],
      artist_groups: [],
      artist_profiles: [],
      chapters: [],
      artist_origins: [],
      era_names: [],
      track_groups: [],
      exported_at: '2026-01-01T00:00:00Z',
      catalog: [],
      associations: [],
      imports: [
        {
          id: importId,
          name: 'bench.json',
          source: 'extended',
          imported_at: '2026-01-01T00:00:00Z',
          records: count,
          rejected: 0,
        },
      ],
      observations,
      import_observations: links,
      rejected_records: [],
      source_records: sourceRecords,
    };

    const restored = database();
    const queries = instrumentQueries(restored, {
      predicates: {
        rawJsonLookups: (sql) =>
          /SELECT\s+raw_json\s+FROM\s+observations/i.test(sql),
      },
    });
    try {
      const result = importHistory(restored, 'bench.json', backup);
      expect(result.inserted).toBe(count);
      expect(queries.counts.rawJsonLookups).toBe(0);
    } finally {
      queries.restore();
    }
    expect(
      restored.query('SELECT COUNT(*) AS n FROM observation_arrivals').get(),
    ).toEqual({ n: count });
    expect(
      restored.query('SELECT COUNT(*) AS n FROM source_records').get(),
    ).toEqual({ n: count });
    expect(
      restored
        .query(
          'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage',
        )
        .all(),
    ).toEqual([
      {
        import_id: importId,
        content_type: 'music',
        first_occurred_at: startMs,
        last_occurred_at: startMs + (count - 1) * 60_000,
      },
    ]);
  }, 30_000);
  test('full backup stays consistent when another connection commits between its reads', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spotystats-backup-snapshot-'));
    const path = join(dir, 'archive.db');
    const reader = openDatabase(path);
    const writer = openDatabase(path);
    const originalQuery = reader.query.bind(reader);
    let committed = false;
    const query = spyOn(reader, 'query').mockImplementation((sql: string) => {
      if (sql === 'SELECT * FROM observations ORDER BY id' && !committed) {
        committed = true;
        importHistory(writer, 'late.json', [ext('2026-01-02T00:00:00Z')]);
      }
      return originalQuery(sql);
    });
    try {
      importHistory(writer, 'first.json', [ext()]);
      const backup = exportBackup(reader);
      expect(committed).toBe(true);
      expect(backup.observations).toHaveLength(1);
      expect(backup.imports).toHaveLength(1);
      expect(backup.source_records).toHaveLength(1);
      const restored = database();
      expect(importHistory(restored, 'snapshot.json', backup).inserted).toBe(1);
      expect(restored.query('PRAGMA foreign_key_check').all()).toEqual([]);
      expect(
        writer.query('SELECT COUNT(*) AS n FROM observations').get(),
      ).toEqual({ n: 2 });
    } finally {
      query.mockRestore();
      reader.close();
      writer.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test('database persists and rejects legacy database paths', () => {
    expect(() => openDatabase('data/spoty.db')).toThrow('Legacy');
    const dir = mkdtempSync(join(tmpdir(), 'spotystats-test-'));
    try {
      const path = join(dir, 'archive.db');
      const db = openDatabase(path);
      importHistory(db, 'a', [ext()]);
      db.close();
      const reopened = openDatabase(path);
      expect(getCoverage(reopened).effective).toBe(1);
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('statistics semantics', () => {
  test('recent activity never invents listened duration or skip flags', () => {
    const db = database();
    importHistory(db, 'recent', [
      {
        played_at: '2026-02-01T12:00:00Z',
        track: {
          name: 'Track',
          uri: 'spotify:track:x',
          duration_ms: 200000,
          artists: [{ name: 'Artist' }],
        },
      },
    ]);
    const report = createAnalytics(db).dashboard(filters());
    expect(report.summary.measured_events).toBe(0);
    expect(report.summary.measured_ms).toBe(0);
    expect(report.summary.estimated_ms).toBe(200000);
    expect(
      createAnalytics(db).dashboard(filters('minimum_ms=30000')).summary.events,
    ).toBe(0);
  });
  test('an export supersedes provisional events in its interval', () => {
    const db = database();
    importHistory(db, 'recent', [
      {
        played_at: '2026-01-01T12:01:00Z',
        track: {
          name: 'Repeat',
          uri: 'spotify:track:Repeat',
          duration_ms: 180000,
          artists: [{ name: 'Artist' }],
        },
      },
    ]);
    importHistory(db, 'extended', [ext(), ext('2026-01-01T12:04:00Z')]);
    expect(getCoverage(db).effective).toBe(2);
    expect(getCoverage(db).reconciled).toBe(1);
  });
  test('new data invalidates cached statistics on the same day', () => {
    const db = database();
    const analytics = createAnalytics(db);
    importHistory(db, 'a', [ext()]);
    expect(analytics.dashboard(filters()).summary.events).toBe(1);
    importHistory(db, 'b', [ext('2026-01-01T12:05:00Z')]);
    expect(analytics.dashboard(filters()).summary.events).toBe(2);
  });
  test('timezone and DST apply consistently to report and activity filters', () => {
    const db = database();
    importHistory(db, 'a', [
      ext('2026-03-08T04:30:00Z'),
      ext('2026-03-08T07:30:00Z'),
    ]);
    const analytics = createAnalytics(db);
    const f = filters(
      'range=custom&from=2026-03-07&to=2026-03-07&timezone=America/New_York',
    );
    expect(analytics.dashboard(f).summary.events).toBe(1);
    expect(analytics.history(f, 0, 50).total).toBe(1);
    expect(
      calendar('America/New_York')(Date.parse('2026-03-08T07:30:00Z')),
    ).toEqual({ day: '2026-03-08', hour: 3 });
    expect(
      calendar('Asia/Kathmandu')(Date.parse('2026-03-08T18:20:00Z')).day,
    ).toBe('2026-03-09');
  });
  test('calendar cache promotes hits across generations and preserves DST, half-hour, and quarter-hour offsets', () => {
    const formatSpy = spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    try {
      const ny = calendar('America/New_York', 4);
      const beforeDst = Date.parse('2026-03-08T06:55:00Z');
      const afterDst = Date.parse('2026-03-08T07:05:00Z');
      const fallBack1 = Date.parse('2026-11-01T05:30:00Z');
      const fallBack2 = Date.parse('2026-11-01T06:30:00Z');
      // Insert 3 distinct buckets on DST transition days to trigger rotation
      // (generationLimit = 2): each DST day probes start/end offsets once (2 calls)
      // then falls back to the 15-minute bucket cache (1 call per uncached bucket).
      expect(ny(beforeDst)).toEqual({ day: '2026-03-08', hour: 1 });
      expect(formatSpy).toHaveBeenCalledTimes(3);
      expect(ny(afterDst)).toEqual({ day: '2026-03-08', hour: 3 });
      expect(formatSpy).toHaveBeenCalledTimes(4);
      expect(ny(fallBack1)).toEqual({ day: '2026-11-01', hour: 1 });
      expect(formatSpy).toHaveBeenCalledTimes(7);
      // Reading beforeDst promotes it from previous into current without re-formatting.
      expect(ny(beforeDst)).toEqual({ day: '2026-03-08', hour: 1 });
      expect(formatSpy).toHaveBeenCalledTimes(7);
      // Trigger another rotation with fallBack2; beforeDst stays warm in previous.
      expect(ny(fallBack2)).toEqual({ day: '2026-11-01', hour: 1 });
      expect(formatSpy).toHaveBeenCalledTimes(8);
      expect(ny(beforeDst)).toEqual({ day: '2026-03-08', hour: 1 });
      expect(formatSpy).toHaveBeenCalledTimes(8);
    } finally {
      formatSpy.mockRestore();
    }

    // Half-hour (Asia/Kolkata, UTC+5:30) and quarter-hour (Asia/Kathmandu, UTC+5:45) offsets.
    const kolkata = calendar('Asia/Kolkata', 4);
    expect(kolkata(Date.parse('2026-03-08T18:25:00Z'))).toEqual({
      day: '2026-03-08',
      hour: 23,
    });
    expect(kolkata(Date.parse('2026-03-08T18:35:00Z'))).toEqual({
      day: '2026-03-09',
      hour: 0,
    });
    const kathmandu = calendar('Asia/Kathmandu', 4);
    expect(kathmandu(Date.parse('2026-03-08T18:10:00Z'))).toEqual({
      day: '2026-03-08',
      hour: 23,
    });
    expect(kathmandu(Date.parse('2026-03-08T18:20:00Z'))).toEqual({
      day: '2026-03-09',
      hour: 0,
    });
  });
  test('calendar sequential scans exceeding maxEntries do not trigger quadratic eviction', () => {
    const deleteSpy = spyOn(Map.prototype, 'delete');
    try {
      const startMs = Date.UTC(2024, 0, 1);
      const maxEntries = 2000;
      for (const extra of [1, 1000]) {
        const total = maxEntries + extra;
        const local = calendar('America/New_York', maxEntries);
        const t0 = performance.now();
        for (let pass = 0; pass < 3; pass++) {
          for (let i = 0; i < total; i++) {
            const ts = startMs + i * 900000;
            const res = local(ts);
            if (i === 0) expect(res).toEqual({ day: '2023-12-31', hour: 19 });
          }
        }
        const elapsedMs = performance.now() - t0;
        expect(elapsedMs).toBeLessThan(5000);
      }
      expect(deleteSpy).not.toHaveBeenCalled();
    } finally {
      deleteSpy.mockRestore();
    }
  });
  test('calendar matches raw Intl.DateTimeFormat across edge cases and caches per-day offsets', () => {
    const zones = ['UTC', 'America/New_York', 'Asia/Kolkata', 'Asia/Kathmandu'];
    const timestamps = [
      Date.parse('2026-03-08T06:55:00Z'), // spring-forward before
      Date.parse('2026-03-08T07:05:00Z'), // spring-forward after
      Date.parse('2026-11-01T05:30:00Z'), // fall-back 1
      Date.parse('2026-11-01T06:30:00Z'), // fall-back 2
      Date.parse('2024-02-29T00:00:00Z'), // leap-day start
      Date.parse('2024-02-29T18:35:00Z'), // leap-day evening
      Date.parse('2024-02-29T23:59:59.999Z'), // leap-day end
      -86_400_000, // negative epoch: 1969-12-31T00:00:00.000Z
      -1, // negative epoch: 1969-12-31T23:59:59.999Z
      Date.parse('1969-07-20T20:17:40Z'), // negative epoch mid-year
    ];
    for (const tz of zones) {
      const raw = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hourCycle: 'h23',
      });
      const local = calendar(tz);
      for (const ts of timestamps) {
        const parts = Object.fromEntries(
          raw.formatToParts(ts).map((p) => [p.type, p.value]),
        );
        expect(local(ts)).toEqual({
          day: `${parts.year}-${parts.month}-${parts.day}`,
          hour: Number(parts.hour),
        });
      }
    }

    const nonDstDay = [
      Date.parse('2026-01-15T00:15:00Z'),
      Date.parse('2026-01-15T06:30:00Z'),
      Date.parse('2026-01-15T18:45:00Z'),
      Date.parse('2026-01-15T23:59:59.999Z'),
    ];
    const formatSpy = spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    try {
      const utc = calendar('UTC');
      for (const ts of [...timestamps, ...nonDstDay]) utc(ts);
      expect(formatSpy).toHaveBeenCalledTimes(0);

      for (const tz of ['America/New_York', 'Asia/Kolkata', 'Asia/Kathmandu']) {
        formatSpy.mockClear();
        const local = calendar(tz);
        for (const ts of nonDstDay) local(ts);
        expect(formatSpy.mock.calls.length).toBeLessThanOrEqual(2);
      }
    } finally {
      formatSpy.mockRestore();
    }
  });
  test('coverage reuses exploreData.local and select skips local() when range is all', () => {
    const db = database();
    importHistory(db, 'a', [
      ext('2025-01-10T12:00:00Z'),
      ext('2025-02-11T12:00:00Z'),
      ext('2025-03-12T12:00:00Z'),
      ext('2025-04-13T12:00:00Z'),
      ext('2025-05-14T12:00:00Z'),
    ]);
    const analytics = createAnalytics(db, () =>
      Date.parse('2025-06-15T12:00:00Z'),
    );

    // Verify select() skips local(row.occurred_at) when from and to are null (range=all):
    // only today (2025-06-15) and latest event (2025-05-14) are probed (2 + 2 = 4 calls).
    const formatSpy = spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    try {
      const page = analytics.history(
        filters('range=all&timezone=America/New_York'),
        0,
        50,
      );
      expect(page.total).toBe(5);
      expect(formatSpy.mock.calls.length).toBeLessThanOrEqual(4);

      // Revision updates preserve the timezone calendar cache (today and 2025-05-14 stay cached).
      formatSpy.mockClear();
      importHistory(db, 'b', [ext('2025-05-14T15:00:00Z')]);
      const updated = analytics.history(
        filters('range=all&timezone=America/New_York'),
        0,
        50,
      );
      expect(updated.total).toBe(6);
      expect(formatSpy).toHaveBeenCalledTimes(0);
    } finally {
      formatSpy.mockRestore();
    }

    // Verify coverage() reuses data.local instead of allocating a fresh calendar().
    let localCalls = 0;
    const baseExploreData = analytics.exploreData;
    const wrapped = {
      ...analytics,
      exploreData: (f: ReturnType<typeof parseFilters>) => {
        const data = baseExploreData(f);
        return {
          ...data,
          local: (ts: number) => {
            localCalls++;
            return data.local(ts);
          },
        };
      },
    };
    const result = coverage(wrapped, 'America/New_York', 2025);
    expect(result.days).toHaveLength(5);
    expect(localCalls).toBeGreaterThanOrEqual(6);
  });
  test('latest recorded windows remain useful for an outdated export; today stays empty', () => {
    const db = database();
    importHistory(db, 'a', [ext()]);
    const analytics = createAnalytics(db);
    expect(
      analytics.dashboard(filters('range=28d'), Date.parse('2026-09-08'))
        .summary.events,
    ).toBe(1);
    expect(
      analytics.dashboard(
        filters('range=28d&anchor=today'),
        Date.parse('2026-09-08'),
      ).summary.events,
    ).toBe(0);
  });
  test('skipped songs are excluded from statistics; minimum-duration filter is reversible', () => {
    const db = database();
    importHistory(db, 'a', [
      ext(),
      { ...ext('2026-01-01T12:04:00Z', 1000), skipped: true },
    ]);
    importHistory(db, 'b', [std('2026-02-01 12:00')]);
    const analytics = createAnalytics(db);
    expect(
      analytics.dashboard(filters('minimum_ms=30000')).summary.events,
    ).toBe(2);
    expect(analytics.dashboard(filters()).summary.events).toBe(2);
  });
  test('validates filters and detects malformed timestamps', () => {
    expect(() => filters('timezone=invalid')).toThrow();
    expect(() =>
      filters('range=custom&from=2026-02-30&to=2026-03-01'),
    ).toThrow();
    expect(() =>
      parseObservation({ ...ext(), ts: '2026-01-01T12:60:00Z' }, 'extended'),
    ).toThrow();
  });
  test('history search handles Unicode, case-insensitivity, pagination bounds, empty search, and revision invalidation', () => {
    const db = database();
    importHistory(db, 'unicode.json', [
      {
        ...ext('2026-01-01T12:00:00Z', 180000, 'Cafe\u0301', 'Bjo\u0308rk'),
        master_metadata_album_album_name: 'De\u0301but',
      },
      {
        ...ext('2026-01-01T12:05:00Z', 180000, 'NIGHTCALL', 'Kavinsky'),
        master_metadata_album_album_name: null,
      },
      {
        ...ext('2026-01-01T12:10:00Z', 180000, 'Caf\u00e9 Society', 'Other'),
        master_metadata_album_album_name: 'Late Nights',
      },
    ]);
    const analytics = createAnalytics(db);

    // Empty and whitespace-only search return all rows in reverse chronological order
    const allEmpty = analytics.history(filters(), 0, 10, '');
    expect(allEmpty.total).toBe(3);
    expect(allEmpty.items.map((row) => row.title)).toEqual([
      'Caf\u00e9 Society',
      'NIGHTCALL',
      'Cafe\u0301',
    ]);
    const page2 = analytics.history(filters(), 1, 1, '   ');
    expect(page2.total).toBe(3);
    expect(page2.items.map((row) => row.title)).toEqual(['NIGHTCALL']);

    // Unicode NFC/NFD equivalence and case-insensitive matching across title, artist, and album
    const cafeSearch = analytics.history(filters(), 0, 10, 'CAF\u00c9');
    expect(cafeSearch.total).toBe(2);
    expect(cafeSearch.items.map((row) => row.title)).toEqual([
      'Caf\u00e9 Society',
      'Cafe\u0301',
    ]);
    const pagedSearch = analytics.history(filters(), 1, 1, 'cafe\u0301');
    expect(pagedSearch.total).toBe(2);
    expect(pagedSearch.items.map((row) => row.title)).toEqual(['Cafe\u0301']);

    // Matches artist with Unicode and album name, and rows with null album
    expect(analytics.history(filters(), 0, 10, 'bj\u00f6rk').total).toBe(1);
    expect(analytics.history(filters(), 0, 10, 'd\u00e9but').total).toBe(1);
    const nullAlbum = analytics.history(filters(), 0, 10, 'nightcall kavinsky');
    expect(nullAlbum.total).toBe(1);
    expect(nullAlbum.items[0]?.album).toBeNull();

    // Offsets beyond total and non-positive limits return an empty page and skip getNeighborIntervals()
    const fresh = createAnalytics(db);
    const spy = spyOn(activityEstimates, 'buildNeighborIntervals');
    try {
      const beyond = fresh.history(filters(), 10, 5, 'caf\u00e9');
      expect(beyond).toEqual({ total: 2, items: [], offset: 10, limit: 5 });
      const zeroLimit = fresh.history(filters(), 0, 0, '');
      expect(zeroLimit).toEqual({ total: 3, items: [], offset: 0, limit: 0 });
      const beyondEmpty = fresh.history(filters(), 3, 10, '');
      expect(beyondEmpty).toEqual({
        total: 3,
        items: [],
        offset: 3,
        limit: 10,
      });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }

    // New import bumps revision, invalidates search caches, and makes new rows searchable
    importHistory(db, 'unicode2.json', [
      {
        ...ext('2026-01-01T12:20:00Z', 180000, 'Caf\u00e9 Finale', 'Artist'),
        master_metadata_album_album_name: 'Encore',
      },
    ]);
    const afterImport = analytics.history(filters(), 0, 10, 'caf\u00e9');
    expect(afterImport.total).toBe(3);
    expect(afterImport.items.map((row) => row.title)).toEqual([
      'Caf\u00e9 Finale',
      'Caf\u00e9 Society',
      'Cafe\u0301',
    ]);
  });
  test('history search normalizes identical metadata once per revision and stays fast on repeated searches', () => {
    const db = database();
    const startMs = Date.parse('2026-01-01T00:00:00Z');
    const rows = Array.from({ length: 500 }, (_, i) => {
      const track = i % 5;
      return {
        ...ext(
          new Date(startMs + i * 60000).toISOString(),
          180000,
          `Track ${track}`,
          `Artist ${track}`,
        ),
        master_metadata_album_album_name: `Album ${track}`,
      };
    });
    importHistory(db, 'repeats.json', rows);
    const analytics = createAnalytics(db);
    const normalizeSpy = spyOn(String.prototype, 'normalize');
    const toLowerCaseSpy = spyOn(String.prototype, 'toLowerCase');
    try {
      // First search normalizes the query term once + each of the 5 distinct metadata tuples once
      // without invoking Unicode NFC normalization on plain ASCII strings
      const first = analytics.history(filters(), 0, 20, 'Track 2');
      expect(first.total).toBe(100);
      expect(first.items).toHaveLength(20);
      expect(normalizeSpy).not.toHaveBeenCalled();
      expect(toLowerCaseSpy).toHaveBeenCalledTimes(1 + 5);

      // Subsequent searches in the same revision only normalize the search term
      toLowerCaseSpy.mockClear();
      for (let i = 0; i < 10; i++) {
        const res = analytics.history(filters(), 0, 20, `Track ${i % 5}`);
        expect(res.total).toBe(100);
      }
      expect(normalizeSpy).not.toHaveBeenCalled();
      expect(toLowerCaseSpy).toHaveBeenCalledTimes(10);

      // Different filter selections on the same revision reuse cached row search text
      toLowerCaseSpy.mockClear();
      const filtered = analytics.history(
        filters('minimum_ms=30000&timezone=America/New_York'),
        0,
        20,
        'Track 3',
      );
      expect(filtered.total).toBe(100);
      expect(normalizeSpy).not.toHaveBeenCalled();
      expect(toLowerCaseSpy).toHaveBeenCalledTimes(1);

      // Importing new data invalidates the revision cache; next search re-normalizes only distinct tuples
      importHistory(db, 'repeats2.json', [
        {
          ...ext(
            new Date(startMs + 500 * 60000).toISOString(),
            180000,
            'Track 2',
            'Artist 2',
          ),
          master_metadata_album_album_name: 'Album 2',
        },
      ]);
      normalizeSpy.mockClear();
      toLowerCaseSpy.mockClear();
      const afterImport = analytics.history(filters(), 0, 20, 'Track 2');
      expect(afterImport.total).toBe(101);
      expect(normalizeSpy).not.toHaveBeenCalled();
      expect(toLowerCaseSpy).toHaveBeenCalledTimes(1 + 5);
    } finally {
      normalizeSpy.mockRestore();
      toLowerCaseSpy.mockRestore();
    }
  });

  test('fingerprintImport matches legacy hash(source + stable.sort.join) across edge cases', () => {
    const legacyStable = (value: unknown): string => {
      if (Array.isArray(value))
        return '[' + value.map(legacyStable).join(',') + ']';
      if (isRecord(value))
        return (
          '{' +
          Object.keys(value)
            .sort()
            .map((k) => JSON.stringify(k) + ':' + legacyStable(value[k]))
            .join(',') +
          '}'
        );
      return JSON.stringify(value);
    };
    const legacyFingerprint = (source: string, rows: unknown[]) =>
      hash(source + '\n' + rows.map(legacyStable).sort().join('\n'));

    // Empty and single-row inputs (preserves source + '\n' prefix)
    expect(fingerprintImport('extended', [])).toBe(
      legacyFingerprint('extended', []),
    );
    expect(fingerprintImport('extended', [])).toBe(
      '098af94cd5a93a86c7851bc4d04d5a64adb7f4edb1bc8344ebb781722471a052',
    );
    expect(fingerprintImport('standard', [std()])).toBe(
      legacyFingerprint('standard', [std()]),
    );

    // Reordered rows and reordered object keys produce identical digests
    const rowA = ext('2026-01-01T12:00:00Z', 180000, 'Alpha', 'Artist A');
    const rowB = ext('2026-01-01T12:05:00Z', 240000, 'Beta', 'Artist B');
    const rowAReorderedKeys = Object.fromEntries(
      Object.entries(rowA).reverse(),
    );
    const rowBReorderedKeys = Object.fromEntries(
      Object.entries(rowB).reverse(),
    );
    const expectedOrderless = legacyFingerprint('extended', [rowA, rowB]);
    expect(expectedOrderless).toBe(
      'a23f50450743b8559341536a5d4e622eb2d8d6b318597db6ec25da03ca255290',
    );
    expect(fingerprintImport('extended', [rowA, rowB])).toBe(expectedOrderless);
    expect(
      fingerprintImport('extended', [rowBReorderedKeys, rowAReorderedKeys]),
    ).toBe(expectedOrderless);

    // Nested recent records with multiple distinct object shapes
    const recentRows = [
      {
        played_at: '2026-01-01T12:00:00.000Z',
        context: { type: 'playlist', uri: 'spotify:playlist:1' },
        track: {
          uri: 'spotify:track:1',
          name: 'First',
          duration_ms: 210000,
          album: { name: 'Album 1', release_date: '2025-01-01' },
          artists: [
            { name: 'Artist 1', id: 'a1' },
            { name: 'Artist 2', id: 'a2' },
          ],
        },
      },
      {
        track: {
          artists: [{ id: 'a3', name: 'Artist 3' }],
          album: { release_date: '2025-02-01', name: 'Album 2' },
          duration_ms: 195000,
          name: 'Second',
          uri: 'spotify:track:2',
        },
        context: null,
        played_at: '2026-01-01T12:04:00.000Z',
      },
    ];
    expect(fingerprintImport('recent', recentRows)).toBe(
      legacyFingerprint('recent', recentRows),
    );

    // Arrays, primitives, empty objects, undefined values, and non-ASCII/Unicode keys & values
    const edgeRows: unknown[] = [
      null,
      true,
      false,
      0,
      -42.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '',
      'Caf\u00e9 \ud83c\udfb5',
      undefined,
      {},
      [],
      [1, null, undefined, 'x', [], {}],
      [undefined, undefined],
      { a: undefined, b: null, c: [1, undefined, { z: 1, a: 2 }] },
      {
        '\u00e9': 'accented',
        'z\u0301': 'combining',
        '\ud83c\udfb5': 'emoji-key',
        'a"b\\c\n': 'escaped-key',
        Z: 1,
        a: 2,
      },
    ];
    expect(fingerprintImport('extended', edgeRows)).toBe(
      legacyFingerprint('extended', edgeRows),
    );

    // More than 16 distinct shapes to exercise bounded cache eviction
    const manyShapes = Array.from({ length: 24 }, (_, i) => ({
      [`k_${i}`]: i,
      shared: `row-${i}`,
      nested: { [`n_${i}`]: i % 2 === 0 ? null : i },
    }));
    expect(fingerprintImport('extended', manyShapes)).toBe(
      legacyFingerprint('extended', manyShapes),
    );

    // importHistory stores the identical legacy digest in imports.id
    const db = database();
    importHistory(db, 'canonical.json', [rowA, rowB]);
    const stored = db.query<{ id: string }, []>('SELECT id FROM imports').get();
    expect(stored?.id).toBe(expectedOrderless);
    expect(
      importHistory(db, 'reordered-keys.json', [
        rowBReorderedKeys,
        rowAReorderedKeys,
      ]).already_imported,
    ).toBe(true);
  });
});
