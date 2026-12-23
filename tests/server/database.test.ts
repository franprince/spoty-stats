import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  bumpRevision,
  openDatabase,
  readArchiveCatalogStamp,
  createObservationContextWriter,
  readRevisionState,
  syncObservationArrivals,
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

afterEach(closeDatabases);

describe('readRevisionState', () => {
  test('returns all four seeded revision and lineage keys and reflects updates', () => {
    const db = database();
    const initial = readRevisionState(db);

    expect(initial.revision).toBe('0');
    expect(initial.catalog_revision).toBe('0');
    expect(initial.revision_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(initial.catalog_lineage).toMatch(/^[0-9a-f]{32}$/);

    bumpRevision(db);
    writeState(db, 'catalog_revision', '3');
    const updated = readRevisionState(db);

    expect(updated.revision).toBe('1');
    expect(updated.catalog_revision).toBe('3');
    expect(updated.revision_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(updated.catalog_lineage).toMatch(/^[0-9a-f]{32}$/);
    expect(updated.revision_lineage).not.toBe(initial.revision_lineage);
    expect(updated.catalog_lineage).not.toBe(initial.catalog_lineage);
  });

  test('omits missing keys without coercing absent rows', () => {
    const db = database();
    db.run(
      "DELETE FROM state WHERE key IN ('revision_lineage','catalog_lineage')",
    );
    expect(readRevisionState(db)).toEqual({
      revision: '0',
      catalog_revision: '0',
    });

    db.run("DELETE FROM state WHERE key IN ('revision','catalog_revision')");
    expect(readRevisionState(db)).toEqual({});
  });

  test('preserves caller-specific missing-key semantics across stamp readers', () => {
    const db = database();
    db.run(
      "DELETE FROM state WHERE key IN ('revision_lineage','catalog_lineage')",
    );

    const stampWithoutLineages = readStamp(db);
    expect(stampWithoutLineages).toEqual({
      revision: 0,
      catalog_revision: 0,
      revision_lineage: undefined,
      catalog_lineage: undefined,
    });

    const markerWithoutLineages = readBackupMarker(db);
    expect(markerWithoutLineages.revision).toBe(0);
    expect(JSON.parse(markerWithoutLineages.marker)).toEqual([
      0,
      null,
      0,
      null,
      0,
      '',
    ]);

    db.run("DELETE FROM state WHERE key IN ('revision','catalog_revision')");

    const stampMissingAll = readStamp(db);
    expect(Number.isNaN(stampMissingAll.revision)).toBe(true);
    expect(Number.isNaN(stampMissingAll.catalog_revision)).toBe(true);
    expect(stampMissingAll.revision_lineage).toBeUndefined();
    expect(stampMissingAll.catalog_lineage).toBeUndefined();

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

describe('syncObservationArrivals', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function tempDbPath() {
    const dir = mkdtempSync(join(tmpdir(), 'spoty-arrival-sync-'));
    tempDirs.push(dir);
    return join(dir, 'archive.db');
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

  function splitTopLevelSqlStatements(sql: string): string[] {
    const statements: string[] = [];
    let current = '';
    let blockDepth = 0;

    for (let i = 0; i < sql.length; i++) {
      const ch = sql[i];
      const next = sql[i + 1];

      // Skip line comments so leading comments do not mask statement keywords.
      if (ch === '-' && next === '-') {
        i += 2;
        while (i < sql.length && sql[i] !== '\n') i++;
        current += ' ';
        continue;
      }

      // Skip block comments.
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
        i++;
        current += ' ';
        continue;
      }

      // Copy single- and double-quoted literals verbatim without interpreting keywords or semicolons.
      if (ch === "'" || ch === '"') {
        const quote = ch;
        current += ch;
        i++;
        while (i < sql.length) {
          current += sql[i];
          if (sql[i] === quote) {
            if (sql[i + 1] === quote) {
              i++;
              current += sql[i];
            } else {
              break;
            }
          }
          i++;
        }
        continue;
      }

      // Track BEGIN/CASE ... END blocks so semicolons inside triggers stay inside their CREATE TRIGGER statement.
      if (/[A-Za-z_]/.test(ch)) {
        const start = i;
        while (i + 1 < sql.length && /[A-Za-z0-9_]/.test(sql[i + 1])) i++;
        const word = sql.slice(start, i + 1);
        const upper = word.toUpperCase();
        if (upper === 'BEGIN' || upper === 'CASE') blockDepth++;
        else if (upper === 'END' && blockDepth > 0) blockDepth--;
        current += word;
        continue;
      }

      if (ch === ';' && blockDepth === 0) {
        const trimmed = current.trim();
        if (trimmed) statements.push(trimmed);
        current = '';
        continue;
      }

      current += ch;
    }

    const trailing = current.trim();
    if (trailing) statements.push(trailing);
    return statements;
  }

  function recordExecutedStatements<T>(fn: () => T): {
    result: T;
    statements: string[];
  } {
    const statements: string[] = [];
    const originalRun = Database.prototype.run;
    const originalExec = Database.prototype.exec;

    Database.prototype.run = function (
      sql: string,
      ...args: unknown[]
    ): ReturnType<typeof originalRun> {
      statements.push(...splitTopLevelSqlStatements(sql));
      return originalRun.apply(this, [sql, ...args] as Parameters<
        typeof originalRun
      >);
    };
    Database.prototype.exec = function (
      sql: string,
      ...args: unknown[]
    ): ReturnType<typeof originalExec> {
      statements.push(...splitTopLevelSqlStatements(sql));
      return originalExec.apply(this, [sql, ...args] as Parameters<
        typeof originalExec
      >);
    };

    try {
      return { result: fn(), statements };
    } finally {
      Database.prototype.run = originalRun;
      Database.prototype.exec = originalExec;
    }
  }

  function hasTopLevelArrivalBackfillInsert(statements: string[]) {
    return statements.some((sql) =>
      /^INSERT\b[\s\S]*?\bINTO\s+observation_arrivals\b/i.test(sql),
    );
  }

  function hasTopLevelArrivalDelete(statements: string[]) {
    return statements.some((sql) =>
      /^DELETE\s+FROM\s+observation_arrivals\b/i.test(sql),
    );
  }

  test('skips the arrival backfill insert on up-to-date archives using covering indexes', () => {
    const dbPath = tempDbPath();
    const initial = openDatabase(dbPath);
    let expectedArrivals: { seq: number; observation_id: string }[];
    try {
      importHistory(initial, 'extended.json', sampleRecords(4));
      expectedArrivals = listArrivals(initial);
      expect(expectedArrivals).toHaveLength(4);

      // Verify the missing-arrival check uses covering indexes rather than scanning observation payloads.
      const plan = initial
        .query<{ detail: string }, []>(
          `EXPLAIN QUERY PLAN
           SELECT 1
           FROM observations o
           WHERE NOT EXISTS (
             SELECT 1 FROM observation_arrivals a WHERE a.observation_id=o.id
           )
           LIMIT 1`,
        )
        .all()
        .map((row) => row.detail);
      expect(
        plan.some((line) => line.includes('SCAN o USING COVERING INDEX')),
      ).toBe(true);
      expect(
        plan.some((line) => line.includes('SEARCH a USING COVERING INDEX')),
      ).toBe(true);
    } finally {
      initial.close();
    }

    // Reopening an up-to-date archive must not execute the backfill INSERT (even inside the init block) or delete arrival rows.
    const { result: reopened, statements } = recordExecutedStatements(() =>
      trackDatabase(openDatabase(dbPath)),
    );

    expect(
      statements.some((sql) =>
        /^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+observation_arrivals\b/i.test(
          sql,
        ),
      ),
    ).toBe(true);
    expect(
      statements.some((sql) =>
        /^CREATE\s+TRIGGER\s+IF\s+NOT\s+EXISTS\s+record_observation_arrival\b/i.test(
          sql,
        ),
      ),
    ).toBe(true);
    expect(hasTopLevelArrivalBackfillInsert(statements)).toBe(false);
    expect(hasTopLevelArrivalDelete(statements)).toBe(false);
    expect(listArrivals(reopened)).toEqual(expectedArrivals);

    // Direct call on an already-synced database also fast-paths with 0 changes.
    expect(syncObservationArrivals(reopened)).toBe(0);
    expect(listArrivals(reopened)).toEqual(expectedArrivals);
  });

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

    const { result: reopened, statements } = recordExecutedStatements(() =>
      trackDatabase(openDatabase(dbPath)),
    );
    expect(hasTopLevelArrivalBackfillInsert(statements)).toBe(true);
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

  test('preserves append-only arrival rows and skips backfill when only orphaned entries exist', () => {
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

    const { result: reopened, statements } = recordExecutedStatements(() =>
      trackDatabase(openDatabase(dbPath)),
    );

    expect(
      statements.some((sql) =>
        /^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+observation_arrivals\b/i.test(
          sql,
        ),
      ),
    ).toBe(true);
    expect(hasTopLevelArrivalBackfillInsert(statements)).toBe(false);
    expect(hasTopLevelArrivalDelete(statements)).toBe(false);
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
});
