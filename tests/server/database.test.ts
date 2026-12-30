import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  BACKFILL_OBSERVATION_ARRIVALS_SQL,
  backfillObservationArrivals,
  bumpRevision,
  bumpStoriesRevision,
  openDatabase,
  readArchiveCatalogStamp,
  createObservationContextWriter,
  readRevisionState,
  writeState,
} from '../../src/server/database';
import { createExports } from '../../src/server/exporter';
import { importHistory } from '../../src/server/importer';
import {
  insertObservations,
  parseObservation,
} from '../../src/server/importer/observations';
import { readStamp } from '../../src/server/analytics-cache/request';
import { getCoverage } from '../../src/server/analytics/coverage';
import { readBackupMarker } from '../../src/server/backups/marker';
import { catalogStats } from '../../src/server/catalog/storage';
import { createMetadata } from '../../src/server/metadata';
import { createSpotify } from '../../src/server/spotify';
import {
  closeDatabases,
  memory as database,
  onBeforeDatabaseClose,
  trackDatabase,
} from './fixtures/database';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';

afterEach(closeDatabases);
afterEach(removeTempDirs);

describe('readRevisionState', () => {
  test('returns all seeded revision and lineage keys and reflects updates', () => {
    const db = database();
    const initial = readRevisionState(db);

    expect(initial.revision).toBe('0');
    expect(initial.catalog_revision).toBe('0');
    expect(initial.stories_revision).toBe('0');
    expect(initial.revision_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(initial.catalog_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(initial.stories_lineage).toMatch(/^[0-9a-f]{32}$/);

    bumpRevision(db);
    writeState(db, 'catalog_revision', '3');
    bumpStoriesRevision(db);
    const updated = readRevisionState(db);

    expect(updated.revision).toBe('1');
    expect(updated.catalog_revision).toBe('3');
    expect(updated.stories_revision).toBe('1');
    expect(updated.revision_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(updated.catalog_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(updated.stories_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(updated.revision_lineage).not.toBe(initial.revision_lineage);
    expect(updated.catalog_lineage).not.toBe(initial.catalog_lineage);
    expect(updated.stories_lineage).not.toBe(initial.stories_lineage);
  });

  test('omits missing keys without coercing absent rows', () => {
    const db = database();
    db.run(
      "DELETE FROM state WHERE key IN ('revision_lineage','catalog_lineage','stories_lineage')",
    );
    expect(readRevisionState(db)).toEqual({
      revision: '0',
      catalog_revision: '0',
      stories_revision: '0',
    });

    db.run(
      "DELETE FROM state WHERE key IN ('revision','catalog_revision','stories_revision')",
    );
    expect(readRevisionState(db)).toEqual({});
  });

  test('preserves caller-specific missing-key semantics across stamp readers', () => {
    const db = database();
    db.run(
      "DELETE FROM state WHERE key IN ('revision_lineage','catalog_lineage','stories_lineage')",
    );

    const stampWithoutLineages = readStamp(db);
    expect(stampWithoutLineages).toEqual({
      revision: 0,
      catalog_revision: 0,
      stories_revision: 0,
      revision_lineage: undefined,
      catalog_lineage: undefined,
      stories_lineage: undefined,
    });

    const markerWithoutLineages = readBackupMarker(db);
    expect(markerWithoutLineages.revision).toBe(0);
    expect(JSON.parse(markerWithoutLineages.marker)).toEqual([
      0,
      null,
      0,
      null,
      0,
      null,
      0,
      '',
    ]);

    db.run(
      "DELETE FROM state WHERE key IN ('revision','catalog_revision','stories_revision')",
    );

    const stampMissingAll = readStamp(db);
    expect(Number.isNaN(stampMissingAll.revision)).toBe(true);
    expect(Number.isNaN(stampMissingAll.catalog_revision)).toBe(true);
    expect(stampMissingAll.stories_revision).toBe(0);
    expect(stampMissingAll.revision_lineage).toBeUndefined();
    expect(stampMissingAll.catalog_lineage).toBeUndefined();
    expect(stampMissingAll.stories_lineage).toBeUndefined();

    expect(() => readBackupMarker(db)).toThrow(
      'The archive revision is unreadable.',
    );

    expect(getCoverage(db).revision).toBe(0);
    expect(catalogStats(db)).toEqual({ entities: [] });

    const metadata = createMetadata(db, createSpotify(db, {}));
    expect(metadata.status().coverage).toEqual({
      tracks: 0,
      events: null,
      tracks_with_artwork: null,
      events_with_artwork: null,
    });
  });

  test('readArchiveCatalogStamp formats revision and catalog_revision including missing keys', () => {
    const db = database();
    expect(readArchiveCatalogStamp(db)).toBe('0:0');

    bumpRevision(db);
    writeState(db, 'catalog_revision', '4');
    expect(readArchiveCatalogStamp(db)).toBe('1:4');

    db.run("DELETE FROM state WHERE key='revision'");
    expect(readArchiveCatalogStamp(db)).toBe(':4');

    writeState(db, 'revision', '2');
    db.run("DELETE FROM state WHERE key='catalog_revision'");
    expect(readArchiveCatalogStamp(db)).toBe('2:');

    db.run("DELETE FROM state WHERE key='revision'");
    expect(readArchiveCatalogStamp(db)).toBe(':');
  });

  test('preserves rotate_revision_lineage across reopens and upgrades with an independent stories lineage trigger', () => {
    function stateTriggers(db: Database) {
      return db
        .query<{ rowid: number; name: string; sql: string }, []>(
          "SELECT rowid, name, sql FROM sqlite_master WHERE type='trigger' AND tbl_name='state' ORDER BY name",
        )
        .all();
    }

    function schemaVersion(db: Database) {
      return db
        .query<{ schema_version: number }, []>('PRAGMA schema_version')
        .get()!.schema_version;
    }

    // 1. New database: both triggers exist and reopening does not drop/recreate triggers or bump schema_version.
    const freshPath = join(createTempDir('spoty-lineage-new-'), 'archive.db');
    const fresh = openDatabase(freshPath);
    let freshVersion: number;
    let freshTriggers: { rowid: number; name: string; sql: string }[];
    try {
      freshTriggers = stateTriggers(fresh);
      expect(freshTriggers.map((t) => t.name)).toEqual([
        'rotate_revision_lineage',
        'rotate_stories_lineage',
      ]);
      freshVersion = schemaVersion(fresh);
    } finally {
      fresh.close();
    }

    const reopenedFresh = trackDatabase(openDatabase(freshPath));
    expect(schemaVersion(reopenedFresh)).toBe(freshVersion);
    expect(stateTriggers(reopenedFresh)).toEqual(freshTriggers);

    // 2. Existing pre-upgrade v2 database: upgrading preserves rotate_revision_lineage untouched and adds rotate_stories_lineage.
    const legacyPath = join(
      createTempDir('spoty-lineage-legacy-'),
      'archive.db',
    );
    const legacy = openDatabase(legacyPath);
    let legacyRevTrigger: { rowid: number; name: string; sql: string };
    try {
      legacy.run(`
        DELETE FROM state WHERE key IN ('stories_revision', 'stories_lineage');
        DROP TRIGGER IF EXISTS rotate_stories_lineage;
      `);
      const before = stateTriggers(legacy);
      expect(before.map((t) => t.name)).toEqual(['rotate_revision_lineage']);
      legacyRevTrigger = before[0];
    } finally {
      legacy.close();
    }

    const upgraded = openDatabase(legacyPath);
    let upgradedVersion: number;
    let upgradedTriggers: { rowid: number; name: string; sql: string }[];
    try {
      upgradedTriggers = stateTriggers(upgraded);
      expect(upgradedTriggers.map((t) => t.name)).toEqual([
        'rotate_revision_lineage',
        'rotate_stories_lineage',
      ]);
      expect(upgradedTriggers[0]).toEqual(legacyRevTrigger);
      upgradedVersion = schemaVersion(upgraded);
    } finally {
      upgraded.close();
    }

    const reopenedUpgraded = trackDatabase(openDatabase(legacyPath));
    expect(schemaVersion(reopenedUpgraded)).toBe(upgradedVersion);
    expect(stateTriggers(reopenedUpgraded)).toEqual(upgradedTriggers);
  });

  test('each counter rotates only its own lineage and aborted transactions preserve lineages in new and existing databases', () => {
    function assertIsolationAndRollback(db: Database) {
      const s0 = readRevisionState(db);
      expect(s0.revision).toBe('0');
      expect(s0.catalog_revision).toBe('0');
      expect(s0.stories_revision).toBe('0');
      expect(s0.revision_lineage).toMatch(/^[0-9a-f]{32}$/);
      expect(s0.catalog_lineage).toMatch(/^[0-9a-f]{32}$/);
      expect(s0.stories_lineage).toMatch(/^[0-9a-f]{32}$/);

      // Updating revision rotates only revision_lineage.
      bumpRevision(db);
      const s1 = readRevisionState(db);
      expect(s1.revision).toBe('1');
      expect(s1.revision_lineage).toMatch(/^[0-9a-f]{32}$/);
      expect(s1.revision_lineage).not.toBe(s0.revision_lineage);
      expect(s1.catalog_lineage).toBe(s0.catalog_lineage);
      expect(s1.stories_lineage).toBe(s0.stories_lineage);

      // Updating catalog_revision rotates only catalog_lineage.
      writeState(db, 'catalog_revision', '1');
      const s2 = readRevisionState(db);
      expect(s2.catalog_revision).toBe('1');
      expect(s2.catalog_lineage).toMatch(/^[0-9a-f]{32}$/);
      expect(s2.catalog_lineage).not.toBe(s1.catalog_lineage);
      expect(s2.revision_lineage).toBe(s1.revision_lineage);
      expect(s2.stories_lineage).toBe(s1.stories_lineage);

      // Updating stories_revision rotates only stories_lineage.
      bumpStoriesRevision(db);
      const s3 = readRevisionState(db);
      expect(s3.stories_revision).toBe('1');
      expect(s3.stories_lineage).toMatch(/^[0-9a-f]{32}$/);
      expect(s3.stories_lineage).not.toBe(s2.stories_lineage);
      expect(s3.revision_lineage).toBe(s2.revision_lineage);
      expect(s3.catalog_lineage).toBe(s2.catalog_lineage);

      // No-op updates (same value) do not rotate any lineage.
      writeState(db, 'revision', s3.revision!);
      writeState(db, 'catalog_revision', s3.catalog_revision!);
      writeState(db, 'stories_revision', s3.stories_revision!);
      expect(readRevisionState(db)).toEqual(s3);

      // Aborted transactions preserve counters and all three lineages.
      for (const mutate of [
        () => bumpRevision(db),
        () => writeState(db, 'catalog_revision', '99'),
        () => bumpStoriesRevision(db),
      ]) {
        expect(() =>
          db.transaction(() => {
            mutate();
            throw new Error('abort');
          })(),
        ).toThrow('abort');
        expect(readRevisionState(db)).toEqual(s3);
      }
    }

    // New database.
    assertIsolationAndRollback(database());

    // Existing pre-upgrade v2 database upgraded on openDatabase.
    const existingPath = join(
      createTempDir('spoty-lineage-existing-'),
      'archive.db',
    );
    const preUpgrade = openDatabase(existingPath);
    try {
      preUpgrade.run(`
        DELETE FROM state WHERE key IN ('stories_revision', 'stories_lineage');
        DROP TRIGGER IF EXISTS rotate_stories_lineage;
      `);
    } finally {
      preUpgrade.close();
    }
    const upgraded = trackDatabase(openDatabase(existingPath));
    assertIsolationAndRollback(upgraded);
  });
});

describe('createObservationContextWriter', () => {
  test('packs labels with empty-string fallbacks, replaces existing rows, and caches full-batch statements', () => {
    const db = database();
    const obs = Array.from({ length: 5 }, (_, i) =>
      parseObservation(
        {
          ts: `2026-01-0${i + 1}T10:00:00Z`,
          ms_played: 180000,
          master_metadata_track_name: `Song ${i}`,
          master_metadata_album_artist_name: `Artist ${i}`,
          platform: `Platform ${i}`,
          shuffle: i % 2 === 0,
          offline: false,
          reason_start: 'clickrow',
          reason_end: 'trackdone',
          conn_country: 'US',
        },
        'extended',
      ),
    );
    expect(insertObservations(db, obs)).toBe(obs.length);

    // Single-row write replaces existing row and fills missing labels with ''.
    const singleWriter = createObservationContextWriter(db);
    singleWriter.add(obs[0].id, ['iOS', 'Yes']);
    expect(singleWriter.flush()).toBe(1);
    expect(
      db
        .query(
          'SELECT platform, shuffle, offline, reason_start, reason_end, country FROM observation_context WHERE observation_id=?',
        )
        .get(obs[0].id),
    ).toEqual({
      platform: 'iOS',
      shuffle: 'Yes',
      offline: '',
      reason_start: '',
      reason_end: '',
      country: '',
    });

    // Batch writer buffers, reuses full-batch prepared statement, flushes remainder, and returns total count.
    const originalQuery = db.query.bind(db);
    let preparedFullBatches = 0;
    let preparedPartialBatches = 0;
    db.query = ((sql: string, ...args: unknown[]) => {
      if (sql.startsWith('INSERT OR REPLACE INTO observation_context')) {
        const rows = sql.split('VALUES ')[1].split('),(').length;
        if (rows === 2) preparedFullBatches++;
        else preparedPartialBatches++;
      }
      return originalQuery(sql, ...(args as []));
    }) as typeof db.query;

    try {
      const writer = createObservationContextWriter(db, 2);
      expect(writer.flush()).toBe(0);
      for (let i = 0; i < obs.length; i++) {
        writer.add(obs[i].id, [`P${i}`, 'No', 'Yes', 'playbtn', 'fwdbtn']);
      }
      expect(writer.flush()).toBe(5);
      // Repeated flush with empty buffer is a no-op returning cumulative count.
      expect(writer.flush()).toBe(5);
    } finally {
      db.query = originalQuery;
    }

    // 5 rows with batchSize=2 => two full batches (1 cached stmt) + 1 partial batch.
    expect(preparedFullBatches).toBe(1);
    expect(preparedPartialBatches).toBe(1);
    expect(
      db
        .query(
          'SELECT platform, shuffle, offline, reason_start, reason_end, country FROM observation_context WHERE observation_id=?',
        )
        .get(obs[4].id),
    ).toEqual({
      platform: 'P4',
      shuffle: 'No',
      offline: 'Yes',
      reason_start: 'playbtn',
      reason_end: 'fwdbtn',
      country: '',
    });
  });
});

describe('observation_arrivals backfill on openDatabase', () => {
  function tempDbPath() {
    return join(createTempDir('spoty-arrival-sync-'), 'archive.db');
  }

  function sampleRecords(count: number) {
    return Array.from({ length: count }, (_, i) => ({
      ts: `2026-01-${String(i + 1).padStart(2, '0')}T10:00:00Z`,
      ms_played: 180000,
      master_metadata_track_name: `Track ${i + 1}`,
      master_metadata_album_artist_name: `Artist ${i + 1}`,
      spotify_track_uri: `spotify:track:${String(i + 1).padStart(22, '0')}`,
    }));
  }

  function listArrivals(db: Database) {
    return db
      .query<{ seq: number; observation_id: string }, []>(
        'SELECT seq, observation_id FROM observation_arrivals ORDER BY seq',
      )
      .all();
  }

  function listObservationIdsByRowid(db: Database) {
    return db
      .query<{ id: string }, []>('SELECT id FROM observations ORDER BY rowid')
      .all()
      .map((row) => row.id);
  }

  test('backfills a pre-upgrade archive with an empty arrival log in original record order', () => {
    const dbPath = tempDbPath();
    const initial = openDatabase(dbPath);
    let expectedIds: string[];
    try {
      importHistory(initial, 'extended.json', sampleRecords(5));
      expectedIds = listObservationIdsByRowid(initial);
      initial.run('DELETE FROM observation_arrivals');
      expect(listArrivals(initial)).toEqual([]);
    } finally {
      initial.close();
    }

    const reopened = trackDatabase(openDatabase(dbPath));
    const arrivals = listArrivals(reopened);
    expect(arrivals.map((row) => row.observation_id)).toEqual(expectedIds);
  });

  test('appends only missing arrival entries in original record order while preserving existing sequence order', () => {
    const dbPath = tempDbPath();
    const initial = openDatabase(dbPath);
    let orderedIds: string[];
    let keptBefore: { seq: number; observation_id: string }[];
    try {
      importHistory(initial, 'extended.json', sampleRecords(5));
      orderedIds = listObservationIdsByRowid(initial);
      // Remove the 2nd and 4th observations from observation_arrivals.
      initial
        .query('DELETE FROM observation_arrivals WHERE observation_id IN (?,?)')
        .run(orderedIds[1], orderedIds[3]);
      keptBefore = listArrivals(initial);
      expect(keptBefore.map((row) => row.observation_id)).toEqual([
        orderedIds[0],
        orderedIds[2],
        orderedIds[4],
      ]);
    } finally {
      initial.close();
    }

    const reopened = trackDatabase(openDatabase(dbPath));
    const arrivals = listArrivals(reopened);
    // Existing entries keep their original seq numbers; missing entries are appended in rowid order.
    expect(arrivals.slice(0, 3)).toEqual(keptBefore);
    expect(arrivals.slice(3).map((row) => row.observation_id)).toEqual([
      orderedIds[1],
      orderedIds[3],
    ]);
    expect(arrivals[3].seq).toBeGreaterThan(keptBefore[2].seq);
    expect(arrivals[4].seq).toBeGreaterThan(arrivals[3].seq);
  });

  test('preserves append-only arrival rows when only orphaned entries exist', () => {
    const dbPath = tempDbPath();
    const initial = openDatabase(dbPath);
    let expectedArrivals: { seq: number; observation_id: string }[];
    try {
      importHistory(initial, 'extended.json', sampleRecords(3));
      initial.run('PRAGMA foreign_keys=OFF');
      initial.run(
        "INSERT INTO observation_arrivals(observation_id) VALUES ('orphan-1')",
      );
      initial.run('PRAGMA foreign_keys=ON');
      expectedArrivals = listArrivals(initial);
      expect(expectedArrivals).toHaveLength(4);
    } finally {
      initial.close();
    }

    const reopened = trackDatabase(openDatabase(dbPath));
    expect(listArrivals(reopened)).toEqual(expectedArrivals);
  });

  test('backfills missing arrival entries even when orphaned and missing counts are equal', async () => {
    const dbPath = tempDbPath();
    const initial = openDatabase(dbPath);
    let orderedIds: string[];
    let keptBefore: { seq: number; observation_id: string }[];
    try {
      importHistory(initial, 'extended.json', sampleRecords(4));
      orderedIds = listObservationIdsByRowid(initial);
      // Delete 1 observation arrival and insert 1 orphan so total row counts remain equal (4 vs 4).
      initial
        .query('DELETE FROM observation_arrivals WHERE observation_id=?')
        .run(orderedIds[1]);
      initial.run('PRAGMA foreign_keys=OFF');
      initial.run(
        "INSERT INTO observation_arrivals(observation_id) VALUES ('orphan-equal-count')",
      );
      initial.run('PRAGMA foreign_keys=ON');

      const counts = initial
        .query<{ observations: number; arrivals: number }, []>(
          `SELECT
            (SELECT COUNT(*) FROM observations) AS observations,
            (SELECT COUNT(*) FROM observation_arrivals) AS arrivals`,
        )
        .get()!;
      expect(counts).toEqual({ observations: 4, arrivals: 4 });
      keptBefore = listArrivals(initial);
    } finally {
      initial.close();
    }

    const reopened = trackDatabase(openDatabase(dbPath));
    const arrivals = listArrivals(reopened);
    // Existing append-only rows (including the orphan) are preserved; the missing observation is appended.
    expect(arrivals.slice(0, 4)).toEqual(keptBefore);
    expect(arrivals.slice(4).map((row) => row.observation_id)).toEqual([
      orderedIds[1],
    ]);
    expect(arrivals[4].seq).toBeGreaterThan(keptBefore[3].seq);

    // Read-only export must include all 4 observations with zero omissions.
    const exportsApi = await createExports(reopened, dbPath);
    onBeforeDatabaseClose(() => exportsApi.close());
    const prepared = await exportsApi.prepare({ source: 'all' });
    expect(prepared.observations).toBe(4);
    const download = await exportsApi.download(prepared.id);
    const backup = JSON.parse(await new Response(download.body).text());
    expect(backup.observations).toHaveLength(4);
  });

  test('read-only export includes every listening record after opening a pre-upgrade archive', async () => {
    const preUpgradePath = tempDbPath();
    const preInit = openDatabase(preUpgradePath);
    try {
      importHistory(preInit, 'extended.json', sampleRecords(4));
      preInit.run('DELETE FROM observation_arrivals');
    } finally {
      preInit.close();
    }

    const preOpened = trackDatabase(openDatabase(preUpgradePath));
    const preExports = await createExports(preOpened, preUpgradePath);
    onBeforeDatabaseClose(() => preExports.close());
    const prePrepared = await preExports.prepare({ source: 'all' });
    expect(prePrepared.observations).toBe(4);
    const preDownload = await preExports.download(prePrepared.id);
    const preBackup = JSON.parse(await new Response(preDownload.body).text());
    expect(preBackup.observations).toHaveLength(4);
  });

  test('uses covering index for observation_arrivals backfill', () => {
    const db = database();
    const plan = db
      .query<{ detail: string }, []>(
        `EXPLAIN QUERY PLAN ${BACKFILL_OBSERVATION_ARRIVALS_SQL}`,
      )
      .all()
      .map((row) => row.detail);
    expect(
      plan.some((detail) =>
        detail.includes('COVERING INDEX sqlite_autoindex_observations_1'),
      ),
    ).toBe(true);
  });

  test('backfillObservationArrivals recovers all missing rows in rowid order without altering existing seq', () => {
    const db = database();
    importHistory(db, 'extended.json', sampleRecords(5));
    const orderedIds = listObservationIdsByRowid(db);

    // Remove arrivals for rows 1, 3, and 4 (0-indexed).
    db.query(
      'DELETE FROM observation_arrivals WHERE observation_id IN (?,?,?)',
    ).run(orderedIds[1], orderedIds[3], orderedIds[4]);
    const keptBefore = listArrivals(db);
    expect(keptBefore.map((row) => row.observation_id)).toEqual([
      orderedIds[0],
      orderedIds[2],
    ]);

    backfillObservationArrivals(db);
    const afterFull = listArrivals(db);
    expect(afterFull.slice(0, keptBefore.length)).toEqual(keptBefore);
    expect(
      afterFull.slice(keptBefore.length).map((row) => row.observation_id),
    ).toEqual([orderedIds[1], orderedIds[3], orderedIds[4]]);
  });
});
