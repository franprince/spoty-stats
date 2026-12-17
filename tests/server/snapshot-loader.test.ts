import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  bumpRevision,
  openDatabase,
  readState,
  writeState,
} from '../../src/server/database';
import { createAnalytics } from '../../src/server/analytics/engine';
import { getCoverage } from '../../src/server/analytics/coverage';
import { parseFilters } from '../../src/server/analytics';
import {
  buildNeighborIntervals,
  needsNeighborIntervalForSkip,
  skippedMusicEventIds,
  statisticalEvents as standaloneStatisticalEvents,
} from '../../src/server/activity-estimates';
import {
  addExclusion,
  exclusionMatcher,
  listExclusions,
} from '../../src/server/exclusions';
import { importHistory } from '../../src/server/importer';
import type { Coverage, Observation, Source } from '../../shared/types';

const dbs: Database[] = [];

afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
});

const defaultFilters = parseFilters(new URLSearchParams('timezone=UTC'));

function uncachedCoverage(db: Database): Coverage {
  const revision = Number(readState(db, 'revision'));
  const totals = db
    .query<{ observations: number; rejected: number }, []>(
      `SELECT (SELECT COUNT(*) FROM observations) AS observations,
              (SELECT COUNT(*) FROM rejected_records) AS rejected`,
    )
    .get()!;
  const recRows = db
    .query<{ status: string; count: number }, []>(
      'SELECT status, COUNT(*) AS count FROM reconciliation GROUP BY status',
    )
    .all();
  let reconciled = 0;
  let review = 0;
  for (const row of recRows) {
    if (row.status === 'review') review += row.count;
    else reconciled += row.count;
  }
  const sourceRows = db
    .query<{ source: Source; count: number; first: number; last: number }, []>(
      'SELECT source, COUNT(*) AS count, MIN(occurred_at) AS first, MAX(occurred_at) AS last FROM effective_events GROUP BY source',
    )
    .all();
  let effective = 0;
  let firstMs: number | null = null;
  let lastMs: number | null = null;
  for (const s of sourceRows) {
    effective += s.count;
    if (firstMs === null || s.first < firstMs) firstMs = s.first;
    if (lastMs === null || s.last > lastMs) lastMs = s.last;
  }
  return {
    observations: totals.observations,
    effective,
    first: firstMs === null ? null : new Date(firstMs).toISOString(),
    last: lastMs === null ? null : new Date(lastMs).toISOString(),
    reconciled,
    review,
    rejected: totals.rejected,
    sources: sourceRows.map((s) => ({
      ...s,
      first: new Date(s.first).toISOString(),
      last: new Date(s.last).toISOString(),
    })),
    revision,
  };
}

function referenceFilterSets(db: Database) {
  const all = db
    .query<Observation, []>(
      'SELECT id,source,content_type,occurred_at,timestamp_kind,precision,title,artist,album,uri,ms_played,track_duration_ms,skipped FROM effective_events ORDER BY occurred_at,id',
    )
    .all();
  const skipped = skippedMusicEventIds(
    all,
    all.some(needsNeighborIntervalForSkip)
      ? buildNeighborIntervals(all)
      : new Map(),
  );
  const excluded = exclusionMatcher(listExclusions(db));
  const excludedIds = new Set(all.filter(excluded).map((row) => row.id));
  const includedAll = all.filter((row) => !excludedIds.has(row.id));
  const insightArchive = all.filter(
    (row) => !skipped.has(row.id) || excludedIds.has(row.id),
  );
  const statisticalAll = insightArchive.filter(
    (row) => !excludedIds.has(row.id),
  );
  return { all, excludedIds, includedAll, insightArchive, statisticalAll };
}

function trackUri(n: number) {
  return `spotify:track:${String(n).padStart(22, '0')}`;
}

function extendedRow(
  i: number,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    ts: new Date(Date.UTC(2025, 0, 1, 10, i, 0)).toISOString(),
    ms_played: 180000,
    master_metadata_track_name: `Track ${i}`,
    master_metadata_album_artist_name: `Artist ${i % 3}`,
    master_metadata_album_album_name: `Album ${i % 2}`,
    spotify_track_uri: trackUri(i),
    skipped: false,
    ...overrides,
  };
}

function spyArchiveQueries(db: Database) {
  const queries: string[] = [];
  const spy = spyOn(db, 'query').mockImplementation(((
    sql: string,
    ...rest: unknown[]
  ) => {
    queries.push(sql);
    return (
      Object.getPrototypeOf(db).query as (
        s: string,
        ...args: unknown[]
      ) => unknown
    ).call(db, sql, ...rest);
  }) as typeof db.query);
  return {
    queries,
    restore: () => spy.mockRestore(),
  };
}

describe('snapshot loader optimization', () => {
  test('cold loadSnapshot scans observations once without LEFT JOIN when reconciliation is empty, skips effective_events in getCoverage, and reuses arrays without copying', () => {
    const db = openDatabase(':memory:');
    dbs.push(db);
    importHistory(db, 'extended.json', [
      extendedRow(1),
      extendedRow(2),
      extendedRow(3),
    ]);

    const { queries, restore } = spyArchiveQueries(db);
    try {
      const analytics = createAnalytics(db);
      const report = analytics.report(defaultFilters);
      const explore = analytics.exploreData(defaultFilters);
      const statEvents = analytics.statisticalEvents();

      const obsQueries = queries.filter((sql) => /\bobservations\b/.test(sql));
      const effectiveQueries = queries.filter((sql) =>
        /\beffective_events\b/.test(sql),
      );
      const joinQueries = queries.filter((sql) =>
        /\bLEFT\s+JOIN\s+reconciliation\b/i.test(sql),
      );

      expect(obsQueries).toHaveLength(1);
      expect(obsQueries[0]).toContain(
        'FROM observations ORDER BY occurred_at,id',
      );
      expect(effectiveQueries).toHaveLength(0);
      expect(joinQueries).toHaveLength(0);

      // Zero-copy fast path when exclusions and skipped music events are absent.
      expect(explore.all).toBe(explore.statisticalAll);
      expect(statEvents).toBe(explore.all);
      expect(report.coverage).toEqual(uncachedCoverage(db));

      // Subsequent standalone getCoverage reuses cache with zero effective_events or observations scans.
      const beforeStandalone = queries.length;
      const cov = getCoverage(db);
      const standaloneQueries = queries.slice(beforeStandalone);
      expect(cov).toEqual(report.coverage);
      expect(
        standaloneQueries.filter((sql) => /\beffective_events\b/.test(sql)),
      ).toHaveLength(0);
      expect(
        standaloneQueries.filter((sql) => /\bobservations\b/.test(sql)),
      ).toHaveLength(0);
    } finally {
      restore();
    }
  });

  test('cold loadSnapshot scans effective_events once when reconciliation has rows, matches effective_events row-for-row, and performs zero effective_events scans in getCoverage', () => {
    const db = openDatabase(':memory:');
    dbs.push(db);
    importHistory(db, 'extended.json', [
      extendedRow(1),
      extendedRow(2),
      extendedRow(3),
    ]);
    importHistory(db, 'StreamingHistory_music_0.json', [
      {
        endTime: '2025-01-01 10:01',
        artistName: 'Artist 1',
        trackName: 'Track 1',
        msPlayed: 180000,
      },
      {
        endTime: '2025-01-01 11:00',
        artistName: 'Artist 9',
        trackName: 'Unique Standard',
        msPlayed: 150000,
      },
    ]);

    const recCount = db
      .query<{ count: number }, []>(
        'SELECT COUNT(*) AS count FROM reconciliation',
      )
      .get()!.count;
    expect(recCount).toBeGreaterThan(0);

    const { queries, restore } = spyArchiveQueries(db);
    try {
      const analytics = createAnalytics(db);
      const dashboard = analytics.dashboard(defaultFilters);
      const statEvents = analytics.statisticalEvents();

      const obsQueries = queries.filter((sql) => /\bobservations\b/.test(sql));
      const effectiveQueries = queries.filter((sql) =>
        /\beffective_events\b/.test(sql),
      );

      expect(obsQueries).toHaveLength(0);
      expect(effectiveQueries).toHaveLength(1);
      expect(effectiveQueries[0]).toContain(
        'FROM effective_events ORDER BY occurred_at,id',
      );

      // Subsequent standalone getCoverage reuses the cache populated during loadSnapshot.
      const beforeStandalone = queries.length;
      const cov = getCoverage(db);
      const standaloneQueries = queries.slice(beforeStandalone);
      expect(cov).toEqual(dashboard.coverage);
      expect(
        standaloneQueries.filter((sql) => /\beffective_events\b/.test(sql)),
      ).toHaveLength(0);

      // Verify exact row-for-row match against effective_events and uncached SQL coverage.
      restore();
      const ref = referenceFilterSets(db);
      expect(statEvents).toEqual(ref.statisticalAll);
      expect(dashboard.coverage).toEqual(uncachedCoverage(db));
      expect(dashboard.summary.events).toBe(ref.statisticalAll.length);
    } finally {
      restore();
    }
  });

  test('produces identical Coverage, dashboard, report, exploreData, and statisticalEvents across empty, non-reconciled, reconciled, skipped, and excluded archives', () => {
    const assertMatchesReference = (db: Database, label: string) => {
      const analytics = createAnalytics(db);
      const dashboard = analytics.dashboard(defaultFilters);
      const report = analytics.report(defaultFilters);
      const explore = analytics.exploreData(defaultFilters);
      const statEvents = analytics.statisticalEvents();
      const expectedCoverage = uncachedCoverage(db);
      const ref = referenceFilterSets(db);

      expect(dashboard.coverage, `${label}: dashboard.coverage`).toEqual(
        expectedCoverage,
      );
      expect(report.coverage, `${label}: report.coverage`).toEqual(
        expectedCoverage,
      );
      expect(getCoverage(db), `${label}: getCoverage`).toEqual(
        expectedCoverage,
      );
      expect(statEvents, `${label}: statisticalEvents`).toEqual(
        ref.statisticalAll,
      );
      expect(
        explore.statisticalAll,
        `${label}: explore.statisticalAll`,
      ).toEqual(ref.statisticalAll);
      expect(explore.all, `${label}: explore.all`).toEqual(ref.includedAll);
      expect(
        dashboard.summary.events,
        `${label}: dashboard.summary.events`,
      ).toBe(ref.statisticalAll.length);
      expect(report.summary.events, `${label}: report.summary.events`).toBe(
        ref.statisticalAll.length,
      );
      expect(
        statEvents.map((row) => row.id),
        `${label}: matches standalone statisticalEvents`,
      ).toEqual(standaloneStatisticalEvents(db).map((row) => row.id));
    };

    // 1. Empty archive
    const emptyDb = openDatabase(':memory:');
    dbs.push(emptyDb);
    assertMatchesReference(emptyDb, 'empty');

    // 2. Non-reconciled archive (no skips, no exclusions)
    const cleanDb = openDatabase(':memory:');
    dbs.push(cleanDb);
    importHistory(cleanDb, 'clean.json', [
      extendedRow(1),
      extendedRow(2),
      extendedRow(3),
    ]);
    assertMatchesReference(cleanDb, 'non-reconciled');

    // 3. Skipped only (no exclusions)
    const skippedDb = openDatabase(':memory:');
    dbs.push(skippedDb);
    importHistory(skippedDb, 'skipped.json', [
      extendedRow(1, { skipped: false }),
      extendedRow(2, { skipped: true, ms_played: 5000 }),
      extendedRow(3, { skipped: false }),
    ]);
    const skippedAnalytics = createAnalytics(skippedDb);
    const skippedExplore = skippedAnalytics.exploreData(defaultFilters);
    // When exclusions are absent, includedAll reuses the base array while statisticalAll omits skips.
    expect(skippedExplore.all).toHaveLength(3);
    expect(skippedExplore.statisticalAll).toHaveLength(2);
    assertMatchesReference(skippedDb, 'skipped-only');

    // 4. Excluded only (no skips)
    const excludedDb = openDatabase(':memory:');
    dbs.push(excludedDb);
    importHistory(excludedDb, 'excluded.json', [
      extendedRow(1),
      extendedRow(2),
      extendedRow(3),
    ]);
    addExclusion(excludedDb, { kind: 'track', key: trackUri(2) });
    assertMatchesReference(excludedDb, 'excluded-only');

    // 5. Combined: reconciled + skipped + excluded + row that is BOTH skipped and excluded + rejected record
    const combinedDb = openDatabase(':memory:');
    dbs.push(combinedDb);
    importHistory(combinedDb, 'combined-ext.json', [
      extendedRow(1, { skipped: false }),
      extendedRow(2, { skipped: true, ms_played: 3000 }), // skipped only
      extendedRow(3, { skipped: false }), // excluded only
      extendedRow(4, { skipped: true, ms_played: 2000 }), // BOTH skipped and excluded
      extendedRow(5, { skipped: false }),
      { invalid: true }, // rejected record
    ]);
    importHistory(combinedDb, 'StreamingHistory_music_0.json', [
      {
        endTime: '2025-01-01 10:01',
        artistName: 'Artist 1',
        trackName: 'Track 1',
        msPlayed: 180000,
      },
      {
        endTime: '2025-01-01 12:00',
        artistName: 'Artist 4',
        trackName: 'Standard Track',
        msPlayed: 200000,
      },
    ]);
    addExclusion(combinedDb, { kind: 'track', key: trackUri(3) });
    addExclusion(combinedDb, { kind: 'track', key: trackUri(4) });
    assertMatchesReference(combinedDb, 'combined');

    // Verify coverageCache populated via loadSnapshot resists caller mutation and invalidates on lineage/revision changes.
    const covBefore = getCoverage(combinedDb);
    covBefore.effective = 9999;
    covBefore.sources[0].count = 9999;
    expect(getCoverage(combinedDb)).toEqual(uncachedCoverage(combinedDb));

    writeState(combinedDb, 'revision_lineage', 'rotated-snapshot-lineage');
    expect(getCoverage(combinedDb)).toEqual(uncachedCoverage(combinedDb));

    bumpRevision(combinedDb);
    expect(getCoverage(combinedDb)).toEqual(uncachedCoverage(combinedDb));
  });

  test('a write committed mid-load never caches coverage from mixed snapshots', () => {
    const dir = mkdtempSync(join(tmpdir(), 'snapshot-race-'));
    const path = join(dir, 'archive.db');
    const writer = openDatabase(path);
    dbs.push(writer);
    importHistory(writer, 'extended.json', [
      extendedRow(1),
      extendedRow(2),
      extendedRow(3),
    ]);
    // The analytics worker reads on its own read-only connection.
    const reader = new Database(path, { readonly: true, strict: true });
    reader.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=0;');
    dbs.push(reader);
    let committed = false;
    const spy = spyOn(reader, 'query').mockImplementation(((
      sql: string,
      ...rest: unknown[]
    ) => {
      // Commit an import after the reconciliation counts are read but before
      // the events query runs: a standard-history duplicate that reconciles plus one new play.
      if (!committed && /ORDER BY occurred_at,id/.test(sql)) {
        committed = true;
        importHistory(writer, 'standard.json', [
          {
            endTime: '2025-01-01 10:01',
            msPlayed: 180000,
            trackName: 'Track 1',
            artistName: 'Artist 1',
          },
        ]);
        importHistory(writer, 'more.json', [extendedRow(4)]);
      }
      return (
        Object.getPrototypeOf(reader).query as (
          s: string,
          ...args: unknown[]
        ) => unknown
      ).call(reader, sql, ...rest);
    }) as typeof reader.query);
    try {
      const analytics = createAnalytics(reader);
      const first = analytics.report(defaultFilters).coverage;
      expect(committed).toBe(true);
      // The first load saw one consistent snapshot: the archive before the import.
      expect(first).toMatchObject({ observations: 3, effective: 3, review: 0 });
      expect(first.reconciled).toBe(0);
      // The next request sees the new revision and reloads everything.
      const truth = uncachedCoverage(writer);
      expect(truth.observations).toBeGreaterThan(truth.effective);
      expect(analytics.report(defaultFilters).coverage).toEqual(truth);
      expect(analytics.exploreData(defaultFilters).all).toHaveLength(
        truth.effective,
      );
    } finally {
      spy.mockRestore();
      reader.close();
      writer.close();
      dbs.splice(0);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
