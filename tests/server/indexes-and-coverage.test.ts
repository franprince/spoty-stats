import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../../src/server/database';
import { createExports } from '../../src/server/exporter';
import { exportBackup, importHistory } from '../../src/server/importer';
import { reconcile } from '../../src/server/importer/reconciliation';

const dbs: Database[] = [];
const dirs: string[] = [];
const managers: Awaited<ReturnType<typeof createExports>>[] = [];

afterEach(async () => {
  for (const manager of managers.splice(0)) await manager.close();
  for (const db of dbs.splice(0)) db.close();
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true });
});

function planDetails(
  db: Database,
  sql: string,
  params: (number | string)[] = [],
) {
  return db
    .query<{ detail: string }, (number | string)[]>(`EXPLAIN QUERY PLAN ${sql}`)
    .all(...params)
    .map((row) => row.detail);
}

describe('targeted indexes and import_coverage', () => {
  test('fresh database creates targeted indexes, import_coverage, and trigger at schema v2', () => {
    const db = openDatabase(':memory:');
    dbs.push(db);

    const version = db
      .query<{ version: number }, []>('SELECT version FROM schema_info')
      .get();
    expect(version).toEqual({ version: 2 });

    const indexes = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='index'",
      )
      .all()
      .map((row) => row.name);
    expect(indexes).toContain('observations_source_match');
    expect(indexes).toContain('import_observations_observation');
    expect(indexes).toContain('source_records_observation');
    expect(indexes).not.toContain('observations_match');

    const tables = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='table'",
      )
      .all()
      .map((row) => row.name);
    expect(tables).toContain('import_coverage');

    const triggers = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='trigger'",
      )
      .all()
      .map((row) => row.name);
    expect(triggers).toContain('record_import_coverage');
  });

  test('upgrading an existing v2 database drops observations_match, adds indexes, and idempotently backfills import_coverage', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spotystats-v2-upgrade-'));
    dirs.push(dir);
    const dbPath = join(dir, 'archive.db');

    // Create a pre-upgrade v2 database with observations_match and no import_coverage.
    const legacyV2 = new Database(dbPath, { create: true, strict: true });
    legacyV2.exec(`
      CREATE TABLE schema_info (version INTEGER PRIMARY KEY CHECK(version=2));
      INSERT INTO schema_info VALUES (2);
      CREATE TABLE state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT INTO state VALUES ('revision', '0');
      CREATE TABLE imports (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, source TEXT NOT NULL,
        imported_at TEXT NOT NULL, records INTEGER NOT NULL, rejected INTEGER NOT NULL
      );
      CREATE TABLE observations (
        id TEXT PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('extended','standard','recent')),
        content_type TEXT NOT NULL, occurred_at INTEGER NOT NULL,
        timestamp_kind TEXT NOT NULL, precision TEXT NOT NULL,
        title TEXT NOT NULL, artist TEXT NOT NULL, album TEXT, uri TEXT,
        ms_played INTEGER CHECK(ms_played >= 0), track_duration_ms INTEGER CHECK(track_duration_ms >= 0),
        skipped INTEGER CHECK(skipped IN (0,1)), reason_end TEXT,
        match_key TEXT NOT NULL, identity_key TEXT NOT NULL,
        occurrence INTEGER NOT NULL, raw_json TEXT NOT NULL
      );
      CREATE INDEX observations_date ON observations(occurred_at);
      CREATE INDEX observations_match ON observations(match_key, source);
      CREATE INDEX observations_identity ON observations(identity_key);
      CREATE TABLE import_observations (
        import_id TEXT NOT NULL REFERENCES imports(id), observation_id TEXT NOT NULL REFERENCES observations(id),
        PRIMARY KEY(import_id, observation_id)
      );
      CREATE TABLE source_records (
        import_id TEXT NOT NULL REFERENCES imports(id), row_number INTEGER NOT NULL,
        observation_id TEXT REFERENCES observations(id), raw_json TEXT NOT NULL,
        PRIMARY KEY(import_id,row_number)
      );
      INSERT INTO imports VALUES ('imp-ext', 'ext.json', 'extended', '2026-01-01T00:00:00Z', 3, 0);
      INSERT INTO imports VALUES ('imp-std', 'std.json', 'standard', '2026-01-02T00:00:00Z', 1, 0);
      INSERT INTO imports VALUES ('imp-rec', 'rec.json', 'recent', '2026-01-03T00:00:00Z', 3, 0);
      INSERT INTO observations VALUES
        ('ext-1', 'extended', 'music', 1000, 'end', 'second', 'A', 'Art', 'Alb', 'u1', 180000, NULL, 0, 'trackdone', 'mk1', 'ik1', 0, '{}'),
        ('ext-2', 'extended', 'music', 5000, 'end', 'second', 'B', 'Art', 'Alb', 'u2', 180000, NULL, 0, 'trackdone', 'mk2', 'ik2', 0, '{}'),
        ('ext-pod', 'extended', 'podcast', 2000, 'end', 'second', 'Ep', 'Show', NULL, 'u3', 600000, NULL, 0, 'trackdone', 'mk3', 'ik3', 0, '{}'),
        ('std-1', 'standard', 'music', 7000, 'end', 'minute', 'C', 'Art', NULL, NULL, 180000, NULL, NULL, NULL, 'mk4', 'ik4', 0, '{}'),
        ('rec-covered', 'recent', 'music', 3000, 'end', 'millisecond', 'R1', 'Art', NULL, 'u4', NULL, 180000, NULL, NULL, 'rmk1', 'rik1', 0, '{}'),
        ('rec-uncovered', 'recent', 'music', 9000, 'end', 'millisecond', 'R2', 'Art', NULL, 'u5', NULL, 180000, NULL, NULL, 'rmk2', 'rik2', 0, '{}'),
        ('rec-other-type', 'recent', 'podcast', 3000, 'end', 'millisecond', 'R3', 'Show', NULL, 'u6', NULL, 180000, NULL, NULL, 'rmk3', 'rik3', 0, '{}');
      INSERT INTO import_observations VALUES
        ('imp-ext', 'ext-1'),
        ('imp-ext', 'ext-2'),
        ('imp-ext', 'ext-pod'),
        ('imp-std', 'std-1'),
        ('imp-rec', 'rec-covered'),
        ('imp-rec', 'rec-uncovered'),
        ('imp-rec', 'rec-other-type');
    `);
    legacyV2.close();

    const upgraded = openDatabase(dbPath);
    dbs.push(upgraded);

    expect(
      upgraded
        .query<{ version: number }, []>('SELECT version FROM schema_info')
        .get(),
    ).toEqual({ version: 2 });

    const indexes = upgraded
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='index'",
      )
      .all()
      .map((row) => row.name);
    expect(indexes).toContain('observations_source_match');
    expect(indexes).toContain('import_observations_observation');
    expect(indexes).toContain('source_records_observation');
    expect(indexes).not.toContain('observations_match');

    const expectedCoverage = [
      {
        import_id: 'imp-ext',
        content_type: 'music',
        first_occurred_at: 1000,
        last_occurred_at: 5000,
      },
      {
        import_id: 'imp-ext',
        content_type: 'podcast',
        first_occurred_at: 2000,
        last_occurred_at: 2000,
      },
      {
        import_id: 'imp-std',
        content_type: 'music',
        first_occurred_at: 7000,
        last_occurred_at: 7000,
      },
    ];
    expect(
      upgraded
        .query(
          'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage ORDER BY import_id, content_type',
        )
        .all(),
    ).toEqual(expectedCoverage);

    reconcile(upgraded);
    expect(
      upgraded
        .query(
          'SELECT observation_id, status FROM reconciliation ORDER BY observation_id',
        )
        .all(),
    ).toEqual([{ observation_id: 'rec-covered', status: 'covered' }]);

    // Reopening is idempotent and preserves exact coverage rows.
    const reopened = openDatabase(dbPath);
    dbs.push(reopened);
    expect(
      reopened
        .query(
          'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage ORDER BY import_id, content_type',
        )
        .all(),
    ).toEqual(expectedCoverage);
  });

  test('trigger maintains import_coverage across imports and backup restores without exporting import_coverage', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'spotystats-coverage-export-'));
    dirs.push(dir);
    const dbPath = join(dir, 'archive.db');
    const db = openDatabase(dbPath);
    dbs.push(db);

    importHistory(db, 'ext.json', [
      {
        ts: '2026-01-01T12:00:00Z',
        ms_played: 180000,
        master_metadata_track_name: 'Song A',
        master_metadata_album_artist_name: 'Artist',
        master_metadata_album_album_name: 'Album',
        spotify_track_uri: 'spotify:track:aaaaaaaaaaaaaaaaaaaaaa',
        skipped: false,
      },
      {
        ts: '2026-01-05T12:00:00Z',
        ms_played: 180000,
        master_metadata_track_name: 'Song B',
        master_metadata_album_artist_name: 'Artist',
        master_metadata_album_album_name: 'Album',
        spotify_track_uri: 'spotify:track:bbbbbbbbbbbbbbbbbbbbbb',
        skipped: false,
      },
    ]);
    importHistory(db, 'recent.json', [
      {
        played_at: '2026-01-03T12:00:00Z',
        track: {
          id: 'cccccccccccccccccccccc',
          uri: 'spotify:track:cccccccccccccccccccccc',
          name: 'Covered Recent',
          artists: [{ name: 'Artist' }],
          duration_ms: 180000,
        },
      },
      {
        played_at: '2026-01-10T12:00:00Z',
        track: {
          id: 'dddddddddddddddddddddd',
          uri: 'spotify:track:dddddddddddddddddddddd',
          name: 'Uncovered Recent',
          artists: [{ name: 'Artist' }],
          duration_ms: 180000,
        },
      },
    ]);

    const coverageRows = db
      .query(
        'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage ORDER BY import_id, content_type',
      )
      .all();
    expect(coverageRows).toEqual([
      {
        import_id: expect.any(String),
        content_type: 'music',
        first_occurred_at: Date.parse('2026-01-01T12:00:00Z'),
        last_occurred_at: Date.parse('2026-01-05T12:00:00Z'),
      },
    ]);

    const fullBackup = exportBackup(db);
    expect(JSON.stringify(fullBackup)).not.toContain('import_coverage');

    const restored = openDatabase(':memory:');
    dbs.push(restored);
    importHistory(restored, 'backup.json', fullBackup);
    expect(
      restored
        .query(
          'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage ORDER BY import_id, content_type',
        )
        .all(),
    ).toEqual(coverageRows);
    expect(
      restored
        .query(
          'SELECT observation_id, status FROM reconciliation ORDER BY observation_id',
        )
        .all(),
    ).toEqual(
      db
        .query(
          'SELECT observation_id, status FROM reconciliation ORDER BY observation_id',
        )
        .all(),
    );

    const exporter = await createExports(db, dbPath);
    managers.push(exporter);
    const prepared = await exporter.prepare({ source: 'all' });
    const partialText = await (await exporter.download(prepared.id)).text();
    expect(partialText).not.toContain('import_coverage');
  });

  test('EXPLAIN QUERY PLAN uses targeted indexes and import_coverage with no full table scans on core archive tables', () => {
    const db = openDatabase(':memory:');
    dbs.push(db);

    const forbiddenScans = [
      /\bSCAN\s+(?:observations|o|s|e|r)\b/,
      /\bSCAN\s+(?:import_observations|io)\b/,
      /\bSCAN\s+source_records\b/,
    ];

    const matchedPlan = planDetails(
      db,
      `WITH extended AS (
        SELECT id, match_key, ROW_NUMBER() OVER(PARTITION BY match_key ORDER BY occurred_at,id) AS n
        FROM observations WHERE source='extended'
      ), standard AS (
        SELECT id, match_key, ROW_NUMBER() OVER(PARTITION BY match_key ORDER BY occurred_at,id) AS n
        FROM observations WHERE source='standard'
      )
      SELECT s.id,'matched',e.id,'reason'
      FROM standard s JOIN extended e ON s.match_key=e.match_key AND s.n=e.n`,
    );
    expect(
      matchedPlan.some((d) =>
        d.includes('USING COVERING INDEX observations_source_match'),
      ),
    ).toBe(true);
    expect(matchedPlan.some((d) => /\bSCAN\s+observations\b/.test(d))).toBe(
      false,
    );

    const reviewPlan = planDetails(
      db,
      `SELECT s.id,'review',NULL,'reason'
      FROM observations s WHERE s.source='standard' AND EXISTS (
        SELECT 1 FROM observations e WHERE e.source='extended' AND e.identity_key=s.identity_key
      )`,
    );
    expect(
      reviewPlan.some((d) =>
        d.includes('USING INDEX observations_source_match'),
      ),
    ).toBe(true);
    expect(
      reviewPlan.some((d) => d.includes('USING INDEX observations_identity')),
    ).toBe(true);
    for (const pattern of forbiddenScans)
      expect(reviewPlan.some((d) => pattern.test(d))).toBe(false);

    const coveredPlan = planDetails(
      db,
      `SELECT r.id,'covered',NULL,'reason'
      FROM observations r WHERE r.source='recent' AND EXISTS (
        SELECT 1 FROM import_coverage coverage
        WHERE coverage.content_type=r.content_type
          AND r.occurred_at BETWEEN coverage.first_occurred_at AND coverage.last_occurred_at
      )`,
    );
    expect(
      coveredPlan.some((d) =>
        d.includes('USING INDEX observations_source_match'),
      ),
    ).toBe(true);
    expect(coveredPlan.some((d) => d.includes('coverage'))).toBe(true);
    for (const pattern of forbiddenScans)
      expect(coveredPlan.some((d) => pattern.test(d))).toBe(false);

    const selected = `SELECT o.* FROM observations o
      JOIN observation_arrivals a ON a.observation_id=o.id
      WHERE a.seq>? AND a.seq<=?`;

    const exportImportsPlan = planDetails(
      db,
      `WITH selected AS (${selected})
      SELECT * FROM imports WHERE id IN (
        SELECT io.import_id FROM import_observations io JOIN selected o ON o.id=io.observation_id
        UNION SELECT s.import_id FROM source_records s JOIN selected o ON o.id=s.observation_id
      ) ORDER BY id`,
      [0, 50],
    );
    expect(
      exportImportsPlan.some((d) =>
        d.includes('import_observations_observation'),
      ),
    ).toBe(true);
    expect(
      exportImportsPlan.some((d) => d.includes('source_records_observation')),
    ).toBe(true);
    for (const pattern of forbiddenScans)
      expect(exportImportsPlan.some((d) => pattern.test(d))).toBe(false);

    const exportIoPlan = planDetails(
      db,
      `WITH selected AS (${selected})
      SELECT io.* FROM import_observations io
      JOIN selected o ON o.id=io.observation_id ORDER BY io.import_id,io.observation_id`,
      [0, 50],
    );
    expect(
      exportIoPlan.some((d) => d.includes('import_observations_observation')),
    ).toBe(true);
    for (const pattern of forbiddenScans)
      expect(exportIoPlan.some((d) => pattern.test(d))).toBe(false);

    const exportSrPlan = planDetails(
      db,
      `WITH selected AS (${selected})
      SELECT s.import_id,s.row_number,s.observation_id,
        CASE WHEN s.raw_json=o.raw_json THEN NULL ELSE s.raw_json END AS raw_json
      FROM source_records s JOIN selected o ON o.id=s.observation_id
      ORDER BY s.import_id,s.row_number`,
      [0, 50],
    );
    expect(
      exportSrPlan.some((d) => d.includes('source_records_observation')),
    ).toBe(true);
    for (const pattern of forbiddenScans)
      expect(exportSrPlan.some((d) => pattern.test(d))).toBe(false);
  });
});
