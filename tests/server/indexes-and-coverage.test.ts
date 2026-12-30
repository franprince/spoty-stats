import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  bumpRevision,
  openDatabase,
  readState,
  writeState,
} from '../../src/server/database';
import { getCoverage } from '../../src/server/analytics/coverage';
import {
  catalogStats,
  mergeCatalog,
  restoreCatalog,
  setImageOverride,
} from '../../src/server/catalog';
import { createExports } from '../../src/server/exporter';
import { CONTEXT_ROWS_SQL } from '../../src/server/explore/context-index';
import { exportBackup, importHistory } from '../../src/server/importer';
import { reconcile } from '../../src/server/importer/reconciliation';
import { createMetadata } from '../../src/server/metadata';
import { routeArchive } from '../../src/server/routes/archive';
import { createSpotify } from '../../src/server/spotify';
import {
  closeDatabases,
  memory,
  onBeforeDatabaseClose,
  trackDatabase,
} from './fixtures/database';
import { createTempDir, removeTempDirs } from './fixtures/temp-dir';

afterEach(closeDatabases);
afterEach(removeTempDirs);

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

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasIndexedSearch(
  details: string[],
  table: string,
  indexes: readonly string[],
  predicate: string,
) {
  const indexAlternation = indexes.map(escapeRegex).join('|');
  const pattern = new RegExp(
    `\\bSEARCH ${escapeRegex(table)} (?:EXISTS )?USING (?:COVERING )?INDEX (?:${indexAlternation}) \\(${escapeRegex(predicate)}\\)`,
  );
  return details.some((detail) => pattern.test(detail));
}

describe('targeted indexes and import_coverage', () => {
  test('fresh database creates targeted indexes, import_coverage, and trigger at schema v2', () => {
    const db = memory();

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
    expect(indexes).toContain('observations_date_id');
    expect(indexes).toContain('observations_source_date_id');
    expect(indexes).toContain('observations_source_match');
    expect(
      db
        .query<{ name: string }, []>(
          "PRAGMA index_info('observations_source_date_id')",
        )
        .all()
        .map((row) => row.name),
    ).toEqual(['source', 'occurred_at', 'id']);
    expect(indexes).toContain('import_observations_observation');
    expect(indexes).toContain('source_records_observation');
    expect(indexes).not.toContain('observations_date');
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

  test('upgrading an existing v2 database drops observations_date and observations_match, adds indexes, and idempotently backfills import_coverage', () => {
    const dir = createTempDir('spotystats-v2-upgrade-');
    const dbPath = join(dir, 'archive.db');

    // Create a pre-upgrade v2 database with observations_match and no import_coverage.
    const legacyV2 = new Database(dbPath, { create: true, strict: true });
    legacyV2.run(`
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

    const upgraded = trackDatabase(openDatabase(dbPath));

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
    expect(indexes).toContain('observations_date_id');
    expect(indexes).toContain('observations_source_date_id');
    expect(indexes).toContain('observations_source_match');
    expect(indexes).toContain('import_observations_observation');
    expect(indexes).toContain('source_records_observation');
    expect(indexes).not.toContain('observations_date');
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

    // Reopening is idempotent and preserves exact coverage rows and indexes.
    const reopened = trackDatabase(openDatabase(dbPath));
    const reopenedIndexes = reopened
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='index'",
      )
      .all()
      .map((row) => row.name);
    expect(reopenedIndexes).toContain('observations_date_id');
    expect(reopenedIndexes).toContain('observations_source_date_id');
    expect(reopenedIndexes).not.toContain('observations_date');
    expect(
      reopened
        .query(
          'SELECT import_id, content_type, first_occurred_at, last_occurred_at FROM import_coverage ORDER BY import_id, content_type',
        )
        .all(),
    ).toEqual(expectedCoverage);
  });

  test('trigger maintains import_coverage across imports and backup restores without exporting import_coverage', async () => {
    const dir = createTempDir('spotystats-coverage-export-');
    const dbPath = join(dir, 'archive.db');
    const db = trackDatabase(openDatabase(dbPath));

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

    const restored = memory();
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
    onBeforeDatabaseClose(() => exporter.close());
    const prepared = await exporter.prepare({ source: 'all' });
    const partialText = await (await exporter.download(prepared.id)).text();
    expect(partialText).not.toContain('import_coverage');
  });

  test('EXPLAIN QUERY PLAN uses targeted indexes and import_coverage with no full table scans on core archive tables', () => {
    const db = memory();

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

    const reviewSql = `SELECT s.id,'review',NULL,'reason'
      FROM observations s WHERE s.source='standard' AND EXISTS (
        SELECT 1 FROM observations e WHERE e.source='extended' AND e.identity_key=s.identity_key
      )`;
    const reviewPlan = planDetails(db, reviewSql);
    expect(
      hasIndexedSearch(
        reviewPlan,
        's',
        ['observations_source_date_id', 'observations_source_match'],
        'source=?',
      ),
    ).toBe(true);
    expect(
      hasIndexedSearch(
        reviewPlan,
        'e',
        ['observations_identity'],
        'identity_key=?',
      ),
    ).toBe(true);
    for (const pattern of forbiddenScans)
      expect(reviewPlan.some((d) => pattern.test(d))).toBe(false);

    const coveredSql = `SELECT r.id,'covered',NULL,'reason'
      FROM observations r WHERE r.source='recent' AND EXISTS (
        SELECT 1 FROM import_coverage coverage
        WHERE coverage.content_type=r.content_type
          AND r.occurred_at BETWEEN coverage.first_occurred_at AND coverage.last_occurred_at
      )`;
    const coveredPlan = planDetails(db, coveredSql);
    expect(
      hasIndexedSearch(
        coveredPlan,
        'r',
        ['observations_source_date_id', 'observations_source_match'],
        'source=?',
      ),
    ).toBe(true);
    expect(coveredPlan.some((d) => d.includes('coverage'))).toBe(true);
    for (const pattern of forbiddenScans)
      expect(coveredPlan.some((d) => pattern.test(d))).toBe(false);

    const sourceDateSql = `SELECT id FROM observations WHERE source='extended' AND occurred_at>=? AND occurred_at<?`;
    const sourceDatePlan = planDetails(db, sourceDateSql, [1000, 5000]);
    expect(
      hasIndexedSearch(
        sourceDatePlan,
        'observations',
        ['observations_source_date_id'],
        'source=? AND occurred_at>? AND occurred_at<?',
      ),
    ).toBe(true);
    expect(
      sourceDatePlan.some((d) => d.includes('observations_source_match')),
    ).toBe(false);
    for (const pattern of forbiddenScans)
      expect(sourceDatePlan.some((d) => pattern.test(d))).toBe(false);

    // When observations_source_date_id is added to an existing archive after
    // observations_source_match, SQLite selects observations_source_date_id and
    // must still exploit (source=?) on both reconciliation queries.
    const upgradedOrderDb = memory();
    upgradedOrderDb.run(`
      DROP INDEX observations_source_date_id;
      CREATE INDEX observations_source_date_id ON observations(source, occurred_at, id);
    `);
    const upgradedReviewPlan = planDetails(upgradedOrderDb, reviewSql);
    expect(
      hasIndexedSearch(
        upgradedReviewPlan,
        's',
        ['observations_source_date_id'],
        'source=?',
      ),
    ).toBe(true);
    expect(
      hasIndexedSearch(
        upgradedReviewPlan,
        'e',
        ['observations_identity'],
        'identity_key=?',
      ),
    ).toBe(true);
    const upgradedCoveredPlan = planDetails(upgradedOrderDb, coveredSql);
    expect(
      hasIndexedSearch(
        upgradedCoveredPlan,
        'r',
        ['observations_source_date_id'],
        'source=?',
      ),
    ).toBe(true);

    // Regression guard: if the chosen index stops exploiting the relevant filter
    // predicates (e.g. falls back to observations_source_match (source=?) for a
    // source+date query, or loses the leading source predicate on review/covered),
    // hasIndexedSearch rejects the plan.
    const degradedDb = memory();
    degradedDb.run(`
      DROP INDEX observations_source_date_id;
      DROP INDEX observations_source_match;
      CREATE INDEX observations_source_date_id ON observations(occurred_at, source, id);
      CREATE INDEX observations_source_match ON observations(match_key, source, occurred_at, id);
    `);
    expect(
      hasIndexedSearch(
        planDetails(degradedDb, reviewSql),
        's',
        ['observations_source_date_id', 'observations_source_match'],
        'source=?',
      ),
    ).toBe(false);
    expect(
      hasIndexedSearch(
        planDetails(degradedDb, coveredSql),
        'r',
        ['observations_source_date_id', 'observations_source_match'],
        'source=?',
      ),
    ).toBe(false);
    expect(
      hasIndexedSearch(
        planDetails(degradedDb, sourceDateSql, [1000, 5000]),
        'observations',
        ['observations_source_date_id'],
        'source=? AND occurred_at>? AND occurred_at<?',
      ),
    ).toBe(false);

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

  test('EXPLAIN QUERY PLAN uses observations_date_id for effective_events ordering and recordedSpan without temp B-tree', () => {
    const db = memory();
    const hasFullTableScan = (details: string[], table: string) =>
      details.some(
        (detail) =>
          new RegExp(`\\bSCAN ${table}\\b`).test(detail) &&
          !detail.includes('USING INDEX') &&
          !detail.includes('USING COVERING INDEX'),
      );

    const snapshotPlan = planDetails(
      db,
      'SELECT id,source,content_type,occurred_at,timestamp_kind,precision,title,artist,album,uri,ms_played,track_duration_ms,skipped FROM effective_events ORDER BY occurred_at,id',
    );
    expect(
      snapshotPlan.some((d) => d.includes('USING INDEX observations_date_id')),
    ).toBe(true);
    expect(snapshotPlan.some((d) => d.includes('TEMP B-TREE'))).toBe(false);

    for (const order of ['ASC', 'DESC'] as const) {
      const spanPlan = planDetails(
        db,
        `SELECT occurred_at FROM effective_events ORDER BY occurred_at ${order} LIMIT 1`,
      );
      expect(hasFullTableScan(spanPlan, 'o')).toBe(false);
      expect(hasFullTableScan(spanPlan, 'observations')).toBe(false);
      expect(spanPlan.some((d) => d.includes('observations_date_id'))).toBe(
        true,
      );
      expect(spanPlan.some((d) => d.includes('TEMP B-TREE'))).toBe(false);
    }
  });

  test('EXPLAIN QUERY PLAN scans observation_context directly for CONTEXT_ROWS_SQL without observations join, reconciliation subquery, or temp B-tree', () => {
    const db = memory();
    const contextPlan = planDetails(db, CONTEXT_ROWS_SQL);
    expect(
      contextPlan.some((d) => /\bSCAN observation_context\b/.test(d)),
    ).toBe(true);
    expect(contextPlan.some((d) => /\bobservations\b/.test(d))).toBe(false);
    expect(contextPlan.some((d) => d.includes('observations_date_id'))).toBe(
      false,
    );
    expect(
      contextPlan.some((d) => d.includes('observations_source_date_id')),
    ).toBe(false);
    expect(
      contextPlan.some((d) => d.includes('observations_source_match')),
    ).toBe(false);
    expect(contextPlan.some((d) => /\breconciliation\b/.test(d))).toBe(false);
    expect(contextPlan.some((d) => d.includes('TEMP B-TREE'))).toBe(false);
  });
});

describe('metadata indexes, coverage cache, and batched backlog writes', () => {
  const trackId = (index: number) => String(index).padStart(22, 'a');
  const image = 'https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e02abc';

  function makePlay(index: number, offsetSeconds = 0) {
    return {
      ts: new Date(Date.UTC(2026, 0, 1, 12, 0, offsetSeconds)).toISOString(),
      ms_played: 180000,
      master_metadata_track_name: `Song ${index}`,
      master_metadata_album_artist_name: `Artist ${index}`,
      master_metadata_album_album_name: `Album ${index}`,
      spotify_track_uri: `spotify:track:${trackId(index)}`,
    };
  }

  function connectedSpotify(db: Database, fetcher?: typeof fetch) {
    writeState(
      db,
      'spotify_tokens',
      JSON.stringify({
        access_token: 'fake',
        refresh_token: 'refresh',
        expires_at: Date.now() + 3600000,
      }),
    );
    return createSpotify(db, {
      clientId: 'test',
      redirectUri: 'http://127.0.0.1:3005/api/spotify/callback',
      ...(fetcher ? { fetch: fetcher } : {}),
    });
  }

  test('openDatabase preserves schema version 2 and ensures metadata indexes exist on new and existing archives', () => {
    const dir = createTempDir('spoty-metadata-indexes-');
    const dbPath = join(dir, 'archive.db');
    const first = openDatabase(dbPath);
    expect(
      first
        .query<{ version: number }, []>('SELECT version FROM schema_info')
        .all(),
    ).toEqual([{ version: 2 }]);
    first.run(`
      DROP INDEX observations_uri;
      DROP INDEX observations_content_uri_id;
      CREATE INDEX observations_content_uri ON observations(content_type, uri) WHERE uri IS NOT NULL;
      DROP INDEX metadata_jobs_recent;
      DROP INDEX metadata_jobs_tick_priority;
      CREATE INDEX metadata_jobs_tick ON metadata_jobs(provider, status, next_attempt, priority DESC, updated_at);
    `);
    first.close();

    const reopened = trackDatabase(openDatabase(dbPath));
    const indexes = reopened
      .query<{ name: string; sql: string | null }, []>(
        "SELECT name, sql FROM sqlite_master WHERE type='index' AND name IN ('observations_uri','observations_content_uri','observations_content_uri_id','metadata_jobs_recent','metadata_jobs_tick','metadata_jobs_tick_priority')",
      )
      .all();
    expect(indexes.map((row) => row.name).sort()).toEqual([
      'metadata_jobs_recent',
      'metadata_jobs_tick_priority',
      'observations_content_uri_id',
      'observations_uri',
    ]);
    const uriIndex = indexes.find((row) => row.name === 'observations_uri');
    expect(uriIndex?.sql).toContain('WHERE uri IS NOT NULL');
    const contentUriIndex = indexes.find(
      (row) => row.name === 'observations_content_uri_id',
    );
    expect(contentUriIndex?.sql).toContain(
      'observations(content_type, uri, id)',
    );
    expect(contentUriIndex?.sql).toContain('WHERE uri IS NOT NULL');
    const tickPriorityIndex = indexes.find(
      (row) => row.name === 'metadata_jobs_tick_priority',
    );
    expect(tickPriorityIndex?.sql).toContain(
      'metadata_jobs(provider, status, priority DESC, updated_at, next_attempt)',
    );
    expect(
      reopened
        .query<{ version: number }, []>('SELECT version FROM schema_info')
        .all(),
    ).toEqual([{ version: 2 }]);

    // Reopening is idempotent and keeps the upgraded indexes without recreating legacy indexes.
    const reopenedAgain = trackDatabase(openDatabase(dbPath));
    const reopenedAgainIndexes = reopenedAgain
      .query<{ name: string; sql: string | null }, []>(
        "SELECT name, sql FROM sqlite_master WHERE type='index' AND name IN ('observations_content_uri','observations_content_uri_id','metadata_jobs_tick','metadata_jobs_tick_priority')",
      )
      .all();
    expect(reopenedAgainIndexes.map((row) => row.name).sort()).toEqual([
      'metadata_jobs_tick_priority',
      'observations_content_uri_id',
    ]);
    const reopenedContentUri = reopenedAgainIndexes.find(
      (row) => row.name === 'observations_content_uri_id',
    );
    expect(reopenedContentUri?.sql).toContain(
      'observations(content_type, uri, id)',
    );
    expect(reopenedContentUri?.sql).toContain('WHERE uri IS NOT NULL');
    const reopenedTickPriority = reopenedAgainIndexes.find(
      (row) => row.name === 'metadata_jobs_tick_priority',
    );
    expect(reopenedTickPriority?.sql).toContain(
      'metadata_jobs(provider, status, priority DESC, updated_at, next_attempt)',
    );
    expect(
      reopenedAgain
        .query<{ version: number }, []>('SELECT version FROM schema_info')
        .all(),
    ).toEqual([{ version: 2 }]);
  });

  test('EXPLAIN QUERY PLAN uses indexes without full table scans for observations uri, status().recent, and tick()', () => {
    const db = memory();
    const hasFullTableScan = (details: string[], table: string) =>
      details.some(
        (detail) =>
          new RegExp(`\\bSCAN ${table}\\b`).test(detail) &&
          !detail.includes('USING INDEX') &&
          !detail.includes('USING COVERING INDEX'),
      );

    const oembedPlan = planDetails(
      db,
      'SELECT title,artist,album FROM observations WHERE uri=? LIMIT 1',
      [`spotify:track:${trackId(1)}`],
    );
    expect(hasFullTableScan(oembedPlan, 'observations')).toBe(false);
    expect(
      oembedPlan.some((detail) =>
        detail.includes('SEARCH observations USING INDEX observations_uri'),
      ),
    ).toBe(true);

    const trackGroupsPlan = planDetails(
      db,
      "SELECT title,artist,album FROM observations WHERE content_type='music' AND uri=? ORDER BY occurred_at,id LIMIT 1",
      [`spotify:track:${trackId(1)}`],
    );
    expect(hasFullTableScan(trackGroupsPlan, 'observations')).toBe(false);
    expect(
      trackGroupsPlan.some((detail) =>
        detail.includes(
          'SEARCH observations USING INDEX observations_content_uri_id',
        ),
      ),
    ).toBe(true);

    const backlogPlan = planDetails(
      db,
      `WITH h AS (
        SELECT uri,substr(uri,15) AS id,COUNT(*) AS n FROM effective_events
        WHERE content_type='music' AND uri>='spotify:track:' AND uri<'spotify:track;'
        GROUP BY uri
      )
      SELECT h.id,h.n FROM h
      LEFT JOIN catalog c ON c.kind='track' AND c.id=h.id
      LEFT JOIN metadata_jobs j ON j.job_key='spotify-api:track:'||h.id
      WHERE (j.job_key IS NULL OR (j.status IN ('done','failed','unavailable') AND j.next_attempt<=?)) AND
      (c.id IS NULL OR c.has_image=0 OR c.has_album_id=0 OR c.has_release_date=0)
      ORDER BY (c.id IS NULL OR c.has_image=0) DESC, h.n DESC, h.uri LIMIT ?`,
      [1000, 100],
    );
    expect(hasFullTableScan(backlogPlan, 'observations')).toBe(false);
    expect(hasFullTableScan(backlogPlan, 'o')).toBe(false);
    expect(backlogPlan.some((detail) => detail.includes('CO-ROUTINE h'))).toBe(
      true,
    );
    expect(
      backlogPlan.some(
        (detail) =>
          detail.includes(
            'SEARCH o USING COVERING INDEX observations_content_uri_id',
          ) && detail.includes('content_type=? AND uri>? AND uri<?'),
      ),
    ).toBe(true);
    expect(
      backlogPlan.some((detail) => detail.includes('TEMP B-TREE FOR GROUP BY')),
    ).toBe(false);
    expect(backlogPlan.some((detail) => detail.includes('SCAN h'))).toBe(true);

    const recentPlan = planDetails(
      db,
      'SELECT * FROM metadata_jobs ORDER BY updated_at DESC,job_key LIMIT 20',
    );
    expect(hasFullTableScan(recentPlan, 'metadata_jobs')).toBe(false);
    expect(
      recentPlan.some((detail) =>
        detail.includes('USING INDEX metadata_jobs_recent'),
      ),
    ).toBe(true);
    expect(recentPlan.some((detail) => detail.includes('TEMP B-TREE'))).toBe(
      false,
    );

    const tickQueuedPlan = planDetails(
      db,
      "SELECT * FROM metadata_jobs WHERE provider='spotify-api' AND status='queued' AND next_attempt<=? ORDER BY priority DESC, updated_at LIMIT 1",
      [1000],
    );
    expect(hasFullTableScan(tickQueuedPlan, 'metadata_jobs')).toBe(false);
    expect(
      tickQueuedPlan.some((detail) =>
        detail.includes(
          'SEARCH metadata_jobs USING INDEX metadata_jobs_tick_priority',
        ),
      ),
    ).toBe(true);
    expect(
      tickQueuedPlan.some((detail) => detail.includes('TEMP B-TREE')),
    ).toBe(false);
    expect(
      tickQueuedPlan.some((detail) => detail.includes('MULTI-INDEX OR')),
    ).toBe(false);

    const tickRunningPlan = planDetails(
      db,
      "SELECT * FROM metadata_jobs WHERE provider='spotify-api' AND status='running' AND lease_until<=? AND next_attempt<=? ORDER BY priority DESC, updated_at LIMIT 1",
      [1000, 1000],
    );
    expect(hasFullTableScan(tickRunningPlan, 'metadata_jobs')).toBe(false);
    expect(
      tickRunningPlan.some((detail) =>
        detail.includes(
          'SEARCH metadata_jobs USING INDEX metadata_jobs_tick_priority',
        ),
      ),
    ).toBe(true);
    expect(
      tickRunningPlan.some((detail) => detail.includes('TEMP B-TREE')),
    ).toBe(false);
    expect(
      tickRunningPlan.some((detail) => detail.includes('MULTI-INDEX OR')),
    ).toBe(false);
  });

  test('tick() selects highest-priority runnable job across queued and expired running rows, breaks ties by updated_at, and skips backed-off rows', async () => {
    const db = memory();
    const clock = Date.parse('2026-06-01T12:00:00.000Z');
    const fetched: string[] = [];
    const spotify = connectedSpotify(db, (async (input) => {
      const target = String(input).split('/').at(-1) ?? '';
      fetched.push(target);
      return new Response(
        JSON.stringify({ id: target, name: `Track ${target}`, artists: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch);
    const metadata = createMetadata(db, spotify, { now: () => clock });
    metadata.configure(true, 10);

    const insertJob = db.query(
      `INSERT INTO metadata_jobs (job_key, kind, entity_id, provider, status, priority, attempts, next_attempt, lease_until, error, updated_at)
       VALUES (?, 'track', ?, ?, ?, ?, 0, ?, ?, NULL, ?)`,
    );

    const backedOffHigh = trackId(1);
    const activeRunningHigh = trackId(2);
    const expiredRunningHigh = trackId(3);
    const queuedTieEarlier = trackId(4);
    const expiredRunningTieLater = trackId(5);
    const expiredRunningTieEarlier = trackId(6);
    const queuedTieLater = trackId(7);
    const otherProviderHigh = trackId(8);

    // Highest priority but backed off (next_attempt > clock): must be skipped.
    insertJob.run(
      `spotify-api:track:${backedOffHigh}`,
      backedOffHigh,
      'spotify-api',
      'queued',
      100,
      clock + 60_000,
      0,
      '2026-06-01T10:00:00.000Z',
    );
    // High priority running with active lease (lease_until > clock): must be skipped.
    insertJob.run(
      `spotify-api:track:${activeRunningHigh}`,
      activeRunningHigh,
      'spotify-api',
      'running',
      90,
      0,
      clock + 60_000,
      '2026-06-01T10:00:00.000Z',
    );
    // Different provider with high priority: must be ignored.
    insertJob.run(
      `spotify-oembed:track:${otherProviderHigh}`,
      otherProviderHigh,
      'spotify-oembed',
      'queued',
      200,
      0,
      0,
      '2026-06-01T09:00:00.000Z',
    );
    // 1st pick: expired running job with highest runnable priority (50).
    insertJob.run(
      `spotify-api:track:${expiredRunningHigh}`,
      expiredRunningHigh,
      'spotify-api',
      'running',
      50,
      clock - 1000,
      clock - 1000,
      '2026-06-01T11:30:00.000Z',
    );
    // Priority 30 tie: queued updated earlier beats expired running updated later.
    insertJob.run(
      `spotify-api:track:${queuedTieEarlier}`,
      queuedTieEarlier,
      'spotify-api',
      'queued',
      30,
      0,
      0,
      '2026-06-01T11:00:00.000Z',
    );
    insertJob.run(
      `spotify-api:track:${expiredRunningTieLater}`,
      expiredRunningTieLater,
      'spotify-api',
      'running',
      30,
      0,
      clock,
      '2026-06-01T11:05:00.000Z',
    );
    // Priority 20 tie: expired running updated earlier beats queued updated later.
    insertJob.run(
      `spotify-api:track:${expiredRunningTieEarlier}`,
      expiredRunningTieEarlier,
      'spotify-api',
      'running',
      20,
      0,
      clock - 500,
      '2026-06-01T10:15:00.000Z',
    );
    insertJob.run(
      `spotify-api:track:${queuedTieLater}`,
      queuedTieLater,
      'spotify-api',
      'queued',
      20,
      0,
      0,
      '2026-06-01T10:45:00.000Z',
    );

    for (let i = 0; i < 6; i++) {
      await metadata.tick();
    }

    expect(fetched).toEqual([
      expiredRunningHigh,
      queuedTieEarlier,
      expiredRunningTieLater,
      expiredRunningTieEarlier,
      queuedTieLater,
    ]);
  });

  test('status().coverage caches by archive and catalog revisions/lineages while keeping dynamic fields live', () => {
    const db = memory();
    const id1 = trackId(1);
    const id2 = trackId(2);
    importHistory(db, 'history.json', [makePlay(1, 0), makePlay(1, 10)]);
    const spotify = connectedSpotify(db);
    const metadata = createMetadata(db, spotify);

    const initial = metadata.status();
    expect(initial.coverage).toEqual({
      tracks: 1,
      events: 2,
      tracks_with_artwork: 0,
      events_with_artwork: 0,
    });

    // Mutating the returned coverage object must not corrupt the cached value.
    initial.coverage.tracks = 999;
    expect(metadata.status().coverage.tracks).toBe(1);

    // Direct catalog insert without bumping catalog_revision/lineage proves cache reuse.
    db.query(
      'INSERT INTO catalog (kind, id, data_json, has_image) VALUES (?, ?, ?, ?)',
    ).run('track', id1, JSON.stringify({ id: id1, name: 'Song 1', image }), 1);
    expect(metadata.status().coverage).toEqual({
      tracks: 1,
      events: 2,
      tracks_with_artwork: 0,
      events_with_artwork: 0,
    });

    // Changing catalog_lineage alone invalidates the cache immediately.
    writeState(db, 'catalog_lineage', 'rotated-catalog-lineage');
    expect(metadata.status().coverage).toEqual({
      tracks: 1,
      events: 2,
      tracks_with_artwork: 1,
      events_with_artwork: 2,
    });

    // Importing history bumps revision and updates coverage immediately.
    importHistory(db, 'history-2.json', [makePlay(2, 20)]);
    expect(metadata.status().coverage).toEqual({
      tracks: 2,
      events: 3,
      tracks_with_artwork: 1,
      events_with_artwork: 2,
    });

    // Updating catalog via mergeCatalog bumps catalog_revision and updates coverage immediately.
    mergeCatalog(db, 'track', id2, { name: 'Song 2', image }, 'spotify-oembed');
    expect(metadata.status().coverage).toEqual({
      tracks: 2,
      events: 3,
      tracks_with_artwork: 2,
      events_with_artwork: 3,
    });

    setImageOverride(db, 'track', id2, null, true);
    expect(metadata.status().coverage.tracks_with_artwork).toBe(2);
    // Deleting catalog row without bumping revisions keeps the cached value until revision_lineage changes.
    db.query("DELETE FROM catalog WHERE kind='track' AND id=?").run(id2);
    expect(metadata.status().coverage.tracks_with_artwork).toBe(2);
    writeState(db, 'revision_lineage', 'rotated-revision-lineage');
    expect(metadata.status().coverage).toEqual({
      tracks: 2,
      events: 3,
      tracks_with_artwork: 1,
      events_with_artwork: 2,
    });

    // Dynamic status fields remain live even when coverage is served from cache.
    expect(metadata.status().enabled).toBe(false);
    expect(metadata.status().jobs).toEqual([]);
    expect(metadata.status().recent).toEqual([]);
    metadata.startBacklog(10);
    const afterBacklog = metadata.status();
    expect(afterBacklog.enabled).toBe(true);
    expect(afterBacklog.jobs).toEqual([{ status: 'queued', count: 2 }]);
    expect(afterBacklog.recent).toHaveLength(2);
    expect(afterBacklog.coverage).toEqual({
      tracks: 2,
      events: 3,
      tracks_with_artwork: 1,
      events_with_artwork: 2,
    });

    // Bumping archive revision invalidates coverage immediately.
    db.query("DELETE FROM catalog WHERE kind='track' AND id=?").run(id1);
    bumpRevision(db);
    expect(metadata.status().coverage).toEqual({
      tracks: 2,
      events: 3,
      tracks_with_artwork: 0,
      events_with_artwork: 0,
    });
  });

  test('coverage cache is scoped per createMetadata instance across separate databases', () => {
    const d1 = memory();
    const d2 = memory();
    importHistory(d1, 'one.json', [makePlay(1, 0)]);
    importHistory(d2, 'two.json', [
      makePlay(1, 0),
      makePlay(2, 10),
      makePlay(3, 20),
    ]);

    writeState(d1, 'revision_lineage', 'same-rev');
    writeState(d2, 'revision_lineage', 'same-rev');
    writeState(d1, 'catalog_lineage', 'same-cat');
    writeState(d2, 'catalog_lineage', 'same-cat');

    const m1 = createMetadata(d1, connectedSpotify(d1));
    const m2 = createMetadata(d2, connectedSpotify(d2));

    expect(m1.status().coverage.tracks).toBe(1);
    expect(m2.status().coverage.tracks).toBe(3);
    expect(m1.status().coverage.tracks).toBe(1);
  });

  test('startBacklog enqueues candidate tracks atomically in one transaction and preserves skip and priority rules', () => {
    const db = memory();
    importHistory(db, 'batch.json', [
      makePlay(1, 0),
      makePlay(1, 10),
      makePlay(1, 20),
      makePlay(2, 30),
      makePlay(2, 40),
      makePlay(3, 50),
      makePlay(4, 60),
      makePlay(5, 70),
    ]);

    const nowMs = Date.UTC(2026, 0, 2, 0, 0, 0);
    const metadata = createMetadata(db, connectedSpotify(db), {
      now: () => nowMs,
    });

    db.query(
      `INSERT INTO metadata_jobs (job_key,kind,entity_id,provider,status,priority,attempts,next_attempt,lease_until,error,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      `spotify-api:track:${trackId(3)}`,
      'track',
      trackId(3),
      'spotify-api',
      'queued',
      99,
      0,
      0,
      0,
      null,
      '2026-01-01T00:00:00.000Z',
    );
    db.query(
      `INSERT INTO metadata_jobs (job_key,kind,entity_id,provider,status,priority,attempts,next_attempt,lease_until,error,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      `spotify-api:track:${trackId(4)}`,
      'track',
      trackId(4),
      'spotify-api',
      'blocked',
      5,
      1,
      0,
      0,
      'blocked',
      '2026-01-01T00:00:00.000Z',
    );
    db.query(
      `INSERT INTO metadata_jobs (job_key,kind,entity_id,provider,status,priority,attempts,next_attempt,lease_until,error,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      `spotify-api:track:${trackId(5)}`,
      'track',
      trackId(5),
      'spotify-api',
      'done',
      1,
      1,
      nowMs + 86400000,
      0,
      null,
      '2026-01-01T00:00:00.000Z',
    );

    expect(metadata.startBacklog(10)).toEqual({ selected: 2 });
    expect(readState(db, 'metadata_enabled')).toBe('true');

    const queued = db
      .query<{ entity_id: string; priority: number; status: string }, []>(
        "SELECT entity_id, priority, status FROM metadata_jobs WHERE status='queued' ORDER BY priority DESC, entity_id",
      )
      .all();
    expect(queued).toEqual([
      { entity_id: trackId(3), priority: 99, status: 'queued' },
      { entity_id: trackId(1), priority: 3, status: 'queued' },
      { entity_id: trackId(2), priority: 2, status: 'queued' },
    ]);

    const atomicDb = memory();
    importHistory(atomicDb, 'valid.json', [makePlay(10, 0)]);
    atomicDb
      .query(
        `INSERT INTO observations (id,source,content_type,occurred_at,timestamp_kind,precision,title,artist,album,uri,ms_played,track_duration_ms,skipped,reason_end,match_key,identity_key,occurrence,raw_json)
         VALUES ('bad-obs','extended','music',1767268800000,'played_at','second','Bad','Artist','Album','spotify:track:bad-id',1000,1000,0,NULL,'m','i',1,'{}')`,
      )
      .run();
    const atomicMetadata = createMetadata(atomicDb, connectedSpotify(atomicDb));
    expect(() => atomicMetadata.startBacklog(10)).toThrow(
      'Invalid metadata entity or provider.',
    );
    expect(
      atomicDb
        .query<{ n: number }, []>('SELECT COUNT(*) AS n FROM metadata_jobs')
        .get(),
    ).toEqual({ n: 0 });
    expect(readState(atomicDb, 'metadata_enabled')).toBeNull();
  });

  test('startBacklog CTE query preserves exact priority ordering, completeness filters, reconciled exclusion, and job retry rules', () => {
    const db = memory();
    const nowMs = Date.UTC(2026, 0, 2, 0, 0, 0);

    // Track 1: 3 plays, no catalog row (missing image -> highest priority group, n=3)
    // Track 2: 5 plays, has image & album_id, missing release_date (has image -> second group, n=5)
    // Track 3: 4 plays, complete catalog row (image, album_id, release_date) -> skipped
    // Track 4: 2 plays, no catalog row, due failed job -> included (missing image, n=2)
    // Track 5: 2 plays, no catalog row, no job -> included (missing image, n=2, tie-break by URI after Track 4)
    // Track 6: 3 plays, has image & release_date, missing album_id -> included (has image, n=3)
    // Track 7: 3 plays, 2 reconciled -> effective n=1, due unavailable job -> included (missing image, n=1)
    // Track 8: 2 plays, running job -> skipped
    // Track 9: 2 plays, review job -> skipped
    // Track 10: 2 plays, future failed job -> skipped
    importHistory(db, 'equiv.json', [
      makePlay(1, 0),
      makePlay(1, 10),
      makePlay(1, 20),
      makePlay(2, 30),
      makePlay(2, 40),
      makePlay(2, 50),
      makePlay(2, 60),
      makePlay(2, 70),
      makePlay(3, 80),
      makePlay(3, 90),
      makePlay(3, 100),
      makePlay(3, 110),
      makePlay(4, 120),
      makePlay(4, 130),
      makePlay(5, 140),
      makePlay(5, 150),
      makePlay(6, 160),
      makePlay(6, 170),
      makePlay(6, 180),
      makePlay(7, 190),
      makePlay(7, 200),
      makePlay(7, 210),
      makePlay(8, 220),
      makePlay(8, 230),
      makePlay(9, 240),
      makePlay(9, 250),
      makePlay(10, 260),
      makePlay(10, 270),
    ]);

    // Non-music and non-track URI observations must be ignored
    db.query(
      `INSERT INTO observations (id,source,content_type,occurred_at,timestamp_kind,precision,title,artist,album,uri,ms_played,track_duration_ms,skipped,reason_end,match_key,identity_key,occurrence,raw_json)
       VALUES
       ('pod-1','extended','podcast',1767269900000,'played_at','second','Ep','Show',NULL,'spotify:episode:1234567890123456789012',1000,1000,0,NULL,'mp','ip',1,'{}'),
       ('pod-2','extended','podcast',1767269901000,'played_at','second','Ep2','Show',NULL,'spotify:track:${trackId(99)}',1000,1000,0,NULL,'mp2','ip2',1,'{}'),
       ('null-uri','extended','music',1767269902000,'played_at','second','Local','Artist','Album',NULL,1000,1000,0,NULL,'ml','il',1,'{}'),
       ('other-uri','extended','music',1767269903000,'played_at','second','Other','Artist','Album','spotify:local:Artist:Album:Song:180',1000,1000,0,NULL,'mo','io',1,'{}')`,
    ).run();

    // Mark 2 of Track 7's 3 observations as reconciled so effective count is 1
    const track7Obs = db
      .query<{ id: string }, [string]>(
        'SELECT id FROM observations WHERE uri=? ORDER BY occurred_at LIMIT 2',
      )
      .all(`spotify:track:${trackId(7)}`);
    for (const obs of track7Obs) {
      db.query(
        "INSERT INTO reconciliation (observation_id, status, preferred_id, reason) VALUES (?, 'covered', NULL, 'test')",
      ).run(obs.id);
    }

    // Catalog entries
    db.query(
      'INSERT INTO catalog (kind, id, data_json, has_image, has_album_id, has_release_date) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      'track',
      trackId(2),
      JSON.stringify({
        id: trackId(2),
        name: 'Song 2',
        image,
        album_id: 'alb2',
      }),
      1,
      1,
      0,
    );
    db.query(
      'INSERT INTO catalog (kind, id, data_json, has_image, has_album_id, has_release_date) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      'track',
      trackId(3),
      JSON.stringify({
        id: trackId(3),
        name: 'Song 3',
        image,
        album_id: 'alb3',
        release_date: '2020-01-01',
      }),
      1,
      1,
      1,
    );
    db.query(
      'INSERT INTO catalog (kind, id, data_json, has_image, has_album_id, has_release_date) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      'track',
      trackId(6),
      JSON.stringify({
        id: trackId(6),
        name: 'Song 6',
        image,
        release_date: '2020-01-01',
      }),
      1,
      0,
      1,
    );

    const insertJob = db.query(
      `INSERT INTO metadata_jobs (job_key,kind,entity_id,provider,status,priority,attempts,next_attempt,lease_until,error,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    );
    insertJob.run(
      `spotify-api:track:${trackId(4)}`,
      'track',
      trackId(4),
      'spotify-api',
      'failed',
      1,
      3,
      nowMs - 1000,
      0,
      'err',
      '2026-01-01T00:00:00.000Z',
    );
    insertJob.run(
      `spotify-api:track:${trackId(7)}`,
      'track',
      trackId(7),
      'spotify-api',
      'unavailable',
      1,
      1,
      nowMs,
      0,
      '404',
      '2026-01-01T00:00:00.000Z',
    );
    insertJob.run(
      `spotify-api:track:${trackId(8)}`,
      'track',
      trackId(8),
      'spotify-api',
      'running',
      1,
      1,
      0,
      nowMs + 60000,
      null,
      '2026-01-01T00:00:00.000Z',
    );
    insertJob.run(
      `spotify-api:track:${trackId(9)}`,
      'track',
      trackId(9),
      'spotify-api',
      'review',
      1,
      1,
      0,
      0,
      'mismatch',
      '2026-01-01T00:00:00.000Z',
    );
    insertJob.run(
      `spotify-api:track:${trackId(10)}`,
      'track',
      trackId(10),
      'spotify-api',
      'failed',
      1,
      3,
      nowMs + 60000,
      0,
      'err',
      '2026-01-01T00:00:00.000Z',
    );

    // Compare against the legacy pre-GROUP BY query for exact equivalence
    const legacyRows = db
      .query<{ id: string; n: number }, [number, number]>(
        `SELECT substr(o.uri,15) id,COUNT(*) n FROM effective_events o
        LEFT JOIN catalog c ON c.kind='track' AND c.id=substr(o.uri,15)
        LEFT JOIN metadata_jobs j ON j.job_key='spotify-api:track:'||substr(o.uri,15)
        WHERE o.content_type='music' AND o.uri LIKE 'spotify:track:%' AND
        (j.job_key IS NULL OR (j.status IN ('done','failed','unavailable') AND j.next_attempt<=?)) AND
        (c.id IS NULL OR json_extract(c.data_json,'$.image') IS NULL OR json_extract(c.data_json,'$.album_id') IS NULL OR json_extract(c.data_json,'$.release_date') IS NULL)
        GROUP BY o.uri ORDER BY (json_extract(c.data_json,'$.image') IS NULL) DESC,n DESC,o.uri LIMIT ?`,
      )
      .all(nowMs, 10);

    expect(legacyRows).toEqual([
      { id: trackId(1), n: 3 },
      { id: trackId(4), n: 2 },
      { id: trackId(5), n: 2 },
      { id: trackId(7), n: 1 },
      { id: trackId(2), n: 5 },
      { id: trackId(6), n: 3 },
    ]);

    const metadata = createMetadata(db, connectedSpotify(db), {
      now: () => nowMs,
    });
    // Limit=5 should pick the first 5 in exact priority order (excluding Track 6)
    expect(metadata.startBacklog(5)).toEqual({ selected: 5 });

    const queued = db
      .query<{ entity_id: string; priority: number }, []>(
        "SELECT entity_id, priority FROM metadata_jobs WHERE status='queued' ORDER BY entity_id",
      )
      .all();
    expect(queued).toEqual([
      { entity_id: trackId(1), priority: 3 },
      { entity_id: trackId(2), priority: 5 },
      { entity_id: trackId(4), priority: 2 },
      { entity_id: trackId(5), priority: 2 },
      { entity_id: trackId(7), priority: 1 },
    ]);

    // A second call picks up the remaining Track 6
    expect(metadata.startBacklog(5)).toEqual({ selected: 1 });
    expect(
      db
        .query<{ entity_id: string; priority: number }, [string]>(
          "SELECT entity_id, priority FROM metadata_jobs WHERE status='queued' AND entity_id=?",
        )
        .get(trackId(6)),
    ).toEqual({ entity_id: trackId(6), priority: 3 });
  });
});

describe('reconciliation status index, deduplicated coverage, and archive stats caches', () => {
  const trackId = (index: number) => String(index).padStart(22, 'c');
  const image = 'https://image-cdn-fa.spotifycdn.com/image/ab67616d00001e02def';

  function insertObservation(
    db: Database,
    id: string,
    source: 'extended' | 'standard' | 'recent',
    occurredAt: number,
  ) {
    db.query(
      `INSERT INTO observations (
        id, source, content_type, occurred_at, timestamp_kind, precision,
        title, artist, album, uri, ms_played, track_duration_ms,
        skipped, reason_end, match_key, identity_key, occurrence, raw_json
      ) VALUES (?, ?, 'music', ?, 'end', 'second', ?, 'Artist', 'Album', NULL, 180000, 180000, 0, 'trackdone', ?, ?, 0, '{}')`,
    ).run(id, source, occurredAt, `Song ${id}`, `mk-${id}`, `ik-${id}`);
  }

  function uncachedCoverage(db: Database) {
    const counts = db
      .query<
        {
          observations: number;
          effective: number;
          first: number | null;
          last: number | null;
          reconciled: number;
          review: number;
          rejected: number;
        },
        []
      >(
        `SELECT (SELECT COUNT(*) FROM observations) AS observations,
          COUNT(*) AS effective, MIN(occurred_at) AS first, MAX(occurred_at) AS last,
          (SELECT COUNT(*) FROM reconciliation WHERE status!='review') AS reconciled,
          (SELECT COUNT(*) FROM reconciliation WHERE status='review') AS review,
          (SELECT COUNT(*) FROM rejected_records) AS rejected
        FROM effective_events`,
      )
      .get()!;
    const sources = db
      .query<
        { source: string; count: number; first: number; last: number },
        []
      >(
        'SELECT source, COUNT(*) AS count, MIN(occurred_at) AS first, MAX(occurred_at) AS last FROM effective_events GROUP BY source',
      )
      .all();
    return {
      ...counts,
      first:
        counts.first === null ? null : new Date(counts.first).toISOString(),
      last: counts.last === null ? null : new Date(counts.last).toISOString(),
      sources: sources.map((s) => ({
        ...s,
        first: new Date(s.first).toISOString(),
        last: new Date(s.last).toISOString(),
      })),
      revision: Number(readState(db, 'revision')),
    };
  }

  function uncachedCatalogStats(db: Database) {
    return {
      entities: db
        .query<{ kind: string; count: number; images: number }, []>(
          `SELECT kind, COUNT(*) AS count, SUM(json_extract(data_json,'$.image') IS NOT NULL) AS images FROM catalog GROUP BY kind ORDER BY kind`,
        )
        .all(),
    };
  }

  test('openDatabase creates reconciliation_status on new and upgraded v2 databases and EXPLAIN QUERY PLAN uses it', () => {
    const dir = createTempDir('spoty-reconciliation-index-');
    const dbPath = join(dir, 'archive.db');

    const first = openDatabase(dbPath);
    first.run('DROP INDEX reconciliation_status');
    first.close();

    const db = trackDatabase(openDatabase(dbPath));

    const indexes = db
      .query<{ name: string }, []>(
        "SELECT name FROM sqlite_master WHERE type='index' AND name='reconciliation_status'",
      )
      .all();
    expect(indexes).toEqual([{ name: 'reconciliation_status' }]);
    expect(
      db
        .query<{ version: number }, []>('SELECT version FROM schema_info')
        .all(),
    ).toEqual([{ version: 2 }]);

    const groupPlan = planDetails(
      db,
      'SELECT status, COUNT(*) AS count FROM reconciliation GROUP BY status',
    );
    expect(
      groupPlan.some((d) =>
        d.includes('USING COVERING INDEX reconciliation_status'),
      ),
    ).toBe(true);

    const reviewRoutePlan = planDetails(
      db,
      `SELECT o.title,o.artist,o.occurred_at,o.ms_played,r.reason
       FROM reconciliation r JOIN observations o ON r.observation_id=o.id
       WHERE r.status='review' ORDER BY o.occurred_at DESC LIMIT 100`,
    );
    expect(
      reviewRoutePlan.some((d) =>
        d.includes('SEARCH r USING INDEX reconciliation_status'),
      ),
    ).toBe(true);
    expect(
      reviewRoutePlan.some(
        (d) =>
          /\bSCAN\s+(?:reconciliation|r)\b/.test(d) &&
          !d.includes('USING INDEX') &&
          !d.includes('USING COVERING INDEX'),
      ),
    ).toBe(false);
  });

  test('getCoverage and catalogStats match uncached SQL outputs across empty, all-reconciled, and populated archives', () => {
    const db = memory();

    // Empty archive
    expect(getCoverage(db)).toEqual({
      observations: 0,
      effective: 0,
      first: null,
      last: null,
      reconciled: 0,
      review: 0,
      rejected: 0,
      sources: [],
      revision: 0,
    });
    expect(getCoverage(db)).toEqual(uncachedCoverage(db));
    expect(catalogStats(db)).toEqual({ entities: [] });
    expect(catalogStats(db)).toEqual(uncachedCatalogStats(db));

    // All observations reconciled -> effective_events is empty
    insertObservation(db, 'obs-only-rec', 'standard', 1_700_000_000_000);
    db.query(
      "INSERT INTO reconciliation (observation_id, status, preferred_id, reason) VALUES (?, 'review', NULL, 'ambiguous')",
    ).run('obs-only-rec');
    bumpRevision(db);

    expect(getCoverage(db)).toEqual({
      observations: 1,
      effective: 0,
      first: null,
      last: null,
      reconciled: 0,
      review: 1,
      rejected: 0,
      sources: [],
      revision: 1,
    });
    expect(getCoverage(db)).toEqual(uncachedCoverage(db));

    // Populated archive with multiple sources, reconciliation statuses, rejected records, and catalog rows
    insertObservation(db, 'obs-ext-1', 'extended', 1_700_000_100_000);
    insertObservation(db, 'obs-ext-2', 'extended', 1_700_000_500_000);
    insertObservation(db, 'obs-std-1', 'standard', 1_700_000_200_000);
    insertObservation(db, 'obs-std-matched', 'standard', 1_700_000_100_000);
    insertObservation(db, 'obs-rec-1', 'recent', 1_700_000_900_000);
    insertObservation(db, 'obs-rec-covered', 'recent', 1_700_000_300_000);
    db.query(
      "INSERT INTO reconciliation (observation_id, status, preferred_id, reason) VALUES (?, 'matched', ?, 'exact')",
    ).run('obs-std-matched', 'obs-ext-1');
    db.query(
      "INSERT INTO reconciliation (observation_id, status, preferred_id, reason) VALUES (?, 'covered', NULL, 'covered')",
    ).run('obs-rec-covered');
    db.query(
      "INSERT INTO imports (id, name, source, imported_at, records, rejected) VALUES ('imp-1', 'bad.json', 'extended', '2026-01-01T00:00:00Z', 1, 1)",
    ).run();
    db.query(
      "INSERT INTO rejected_records (import_id, row_number, reason, raw_json) VALUES ('imp-1', 1, 'bad row', '{}')",
    ).run();
    bumpRevision(db);

    expect(getCoverage(db)).toEqual(uncachedCoverage(db));
    expect(getCoverage(db)).toEqual({
      observations: 7,
      effective: 4,
      first: new Date(1_700_000_100_000).toISOString(),
      last: new Date(1_700_000_900_000).toISOString(),
      reconciled: 2,
      review: 1,
      rejected: 1,
      sources: [
        {
          source: 'extended',
          count: 2,
          first: new Date(1_700_000_100_000).toISOString(),
          last: new Date(1_700_000_500_000).toISOString(),
        },
        {
          source: 'recent',
          count: 1,
          first: new Date(1_700_000_900_000).toISOString(),
          last: new Date(1_700_000_900_000).toISOString(),
        },
        {
          source: 'standard',
          count: 1,
          first: new Date(1_700_000_200_000).toISOString(),
          last: new Date(1_700_000_200_000).toISOString(),
        },
      ],
      revision: 2,
    });

    mergeCatalog(db, 'track', trackId(1), { name: 'T1', image }, 'spotify-api');
    mergeCatalog(
      db,
      'track',
      trackId(2),
      { name: 'T2', image: null },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      trackId(3),
      { name: 'A1', image },
      'spotify-api',
    );
    expect(catalogStats(db)).toEqual(uncachedCatalogStats(db));
    expect(catalogStats(db)).toEqual({
      entities: [
        { kind: 'artist', count: 1, images: 1 },
        { kind: 'track', count: 2, images: 1 },
      ],
    });
  });

  test('getCoverage and catalogStats invalidate on revision/lineage changes, resist caller mutation, and isolate databases', async () => {
    const db = memory();
    insertObservation(db, 'obs-1', 'extended', 1_700_000_000_000);
    bumpRevision(db);

    const cov1 = getCoverage(db);
    expect(cov1.effective).toBe(1);
    expect(cov1.sources).toHaveLength(1);

    // Mutating returned coverage object, sources array, and source item must not corrupt cache.
    cov1.effective = 999;
    cov1.sources[0].count = 999;
    cov1.sources.push({
      source: 'recent',
      count: 42,
      first: '2026-01-01T00:00:00.000Z',
      last: '2026-01-01T00:00:00.000Z',
    });
    expect(getCoverage(db).effective).toBe(1);
    expect(getCoverage(db).sources).toEqual([
      {
        source: 'extended',
        count: 1,
        first: new Date(1_700_000_000_000).toISOString(),
        last: new Date(1_700_000_000_000).toISOString(),
      },
    ]);

    // Direct insert without bumping revision/lineage proves cache reuse.
    insertObservation(db, 'obs-2', 'extended', 1_700_000_100_000);
    expect(getCoverage(db).effective).toBe(1);

    // Changing revision_lineage alone invalidates the cache.
    writeState(db, 'revision_lineage', 'rotated-coverage-lineage');
    expect(getCoverage(db).effective).toBe(2);

    // Direct insert followed by bumpRevision invalidates the cache.
    insertObservation(db, 'obs-3', 'recent', 1_700_000_200_000);
    expect(getCoverage(db).effective).toBe(2);
    bumpRevision(db);
    expect(getCoverage(db).effective).toBe(3);

    // Catalog stats caching, mutation isolation, and invalidation
    mergeCatalog(db, 'track', trackId(1), { name: 'T1', image }, 'spotify-api');
    const cat1 = catalogStats(db);
    expect(cat1).toEqual({
      entities: [{ kind: 'track', count: 1, images: 1 }],
    });

    cat1.entities[0].count = 999;
    cat1.entities.push({ kind: 'album', count: 5, images: 5 });
    expect(catalogStats(db)).toEqual({
      entities: [{ kind: 'track', count: 1, images: 1 }],
    });

    // Direct catalog insert without bumping catalog_revision/lineage proves cache reuse.
    db.query(
      'INSERT INTO catalog (kind, id, data_json, has_image) VALUES (?, ?, ?, ?)',
    ).run(
      'artist',
      trackId(2),
      JSON.stringify({ kind: 'artist', id: trackId(2), name: 'A1', image }),
      1,
    );
    expect(catalogStats(db)).toEqual({
      entities: [{ kind: 'track', count: 1, images: 1 }],
    });

    // Changing catalog_lineage alone invalidates the cache.
    writeState(db, 'catalog_lineage', 'rotated-catalog-lineage');
    expect(catalogStats(db)).toEqual({
      entities: [
        { kind: 'artist', count: 1, images: 1 },
        { kind: 'track', count: 1, images: 1 },
      ],
    });

    // Updating catalog_revision via restoreCatalog invalidates the cache.
    restoreCatalog(db, [
      {
        kind: 'album',
        id: trackId(3),
        name: 'Album 1',
        artist: 'Artist 1',
        album: null,
        album_id: null,
        image: null,
        genres: [],
        release_date: null,
        source: 'spotify-api',
        recovered_at: '2026-01-01T00:00:00.000Z',
      },
    ]);
    expect(catalogStats(db)).toEqual({
      entities: [
        { kind: 'album', count: 1, images: 0 },
        { kind: 'artist', count: 1, images: 1 },
        { kind: 'track', count: 1, images: 1 },
      ],
    });

    // GET /api/archive keeps dynamic fields live while coverage and catalog are cached.
    const spotify = createSpotify(db, {
      clientId: 'test',
      redirectUri: 'http://127.0.0.1:3005/api/spotify/callback',
    });
    const req = new Request('http://localhost/api/archive');
    const url = new URL(req.url);
    const res1 = await routeArchive(req, url, db, spotify);
    const body1 = (await res1!.json()) as {
      coverage: { effective: number };
      catalog: { entities: unknown[] };
      spotify_attempts: unknown[];
      spotify: { connected: boolean };
    };
    expect(body1.coverage.effective).toBe(3);
    expect(body1.catalog.entities).toHaveLength(3);
    expect(body1.spotify_attempts).toEqual([]);
    expect(body1.spotify.connected).toBe(false);

    db.query(
      "INSERT INTO spotify_sync_attempts (started_at, completed_at, outcome, received, inserted) VALUES ('2026-01-01T00:00:00Z', '2026-01-01T00:00:01Z', 'success', 5, 2)",
    ).run();
    writeState(
      db,
      'spotify_tokens',
      JSON.stringify({
        access_token: 'tok',
        refresh_token: 'ref',
        expires_at: Date.now() + 3600000,
      }),
    );

    const res2 = await routeArchive(req, url, db, spotify);
    const body2 = (await res2!.json()) as {
      coverage: { effective: number };
      catalog: { entities: unknown[] };
      spotify_attempts: unknown[];
      spotify: { connected: boolean };
    };
    expect(body2.coverage.effective).toBe(3);
    expect(body2.catalog.entities).toHaveLength(3);
    expect(body2.spotify_attempts).toHaveLength(1);
    expect(body2.spotify.connected).toBe(true);

    // Cross-database isolation when two databases share identical revision and lineage values.
    const d1 = memory();
    const d2 = memory();
    insertObservation(d1, 'd1-obs-1', 'extended', 1_700_000_000_000);
    insertObservation(d2, 'd2-obs-1', 'extended', 1_700_000_000_000);
    insertObservation(d2, 'd2-obs-2', 'extended', 1_700_000_100_000);
    mergeCatalog(
      d1,
      'track',
      trackId(10),
      { name: 'D1', image },
      'spotify-api',
    );
    mergeCatalog(
      d2,
      'track',
      trackId(10),
      { name: 'D2', image },
      'spotify-api',
    );
    mergeCatalog(
      d2,
      'track',
      trackId(11),
      { name: 'D2b', image },
      'spotify-api',
    );

    for (const target of [d1, d2]) {
      writeState(target, 'revision', '5');
      writeState(target, 'revision_lineage', 'shared-rev-lineage');
      writeState(target, 'catalog_revision', '5');
      writeState(target, 'catalog_lineage', 'shared-cat-lineage');
    }

    expect(getCoverage(d1).effective).toBe(1);
    expect(getCoverage(d2).effective).toBe(2);
    expect(getCoverage(d1).effective).toBe(1);
    expect(catalogStats(d1).entities).toEqual([
      { kind: 'track', count: 1, images: 1 },
    ]);
    expect(catalogStats(d2).entities).toEqual([
      { kind: 'track', count: 2, images: 2 },
    ]);
    expect(catalogStats(d1).entities).toEqual([
      { kind: 'track', count: 1, images: 1 },
    ]);
  });
});

describe('exclusion lookup indexes and query plans', () => {
  test('openDatabase preserves schema version 2 and ensures observations_music_artist exists on new and existing archives', () => {
    const dir = createTempDir('spoty-exclusion-index-');
    const dbPath = join(dir, 'archive.db');

    const first = openDatabase(dbPath);
    expect(
      first
        .query<{ version: number }, []>('SELECT version FROM schema_info')
        .all(),
    ).toEqual([{ version: 2 }]);
    first.run('DROP INDEX observations_music_artist');
    first.close();

    const reopened = trackDatabase(openDatabase(dbPath));
    const index = reopened
      .query<{ name: string; sql: string | null }, []>(
        "SELECT name, sql FROM sqlite_master WHERE type='index' AND name='observations_music_artist'",
      )
      .get();
    expect(index?.name).toBe('observations_music_artist');
    expect(index?.sql).toContain("WHERE content_type = 'music'");
    expect(
      reopened
        .query<{ version: number }, []>('SELECT version FROM schema_info')
        .all(),
    ).toEqual([{ version: 2 }]);
  });

  test('EXPLAIN QUERY PLAN uses indexed lookups for addExclusion track, artist, and duplicate rule queries', () => {
    const db = memory();
    const hasFullTableScan = (details: string[], table: string) =>
      details.some(
        (detail) =>
          new RegExp(`\\bSCAN ${table}\\b`).test(detail) &&
          !detail.includes('USING INDEX') &&
          !detail.includes('USING COVERING INDEX'),
      );

    // Either URI index serves the lookup (observations_content_uri_id may sit
    // next to observations_uri); what matters is an index search, not a scan.
    const uriIndexSearch =
      /\bSEARCH observations USING (COVERING )?INDEX observations_(content_uri_id|uri)\b/;
    const trackUriPlan = planDetails(
      db,
      "SELECT content_type,uri,title,artist FROM observations WHERE content_type='music' AND uri IS NOT NULL AND uri IN (?) ORDER BY artist,title,uri LIMIT 1",
      ['spotify:track:' + 'a'.repeat(22)],
    );
    expect(hasFullTableScan(trackUriPlan, 'observations')).toBe(false);
    expect(trackUriPlan.some((d) => uriIndexSearch.test(d))).toBe(true);

    const groupedTrackPlan = planDetails(
      db,
      "SELECT content_type,uri,title,artist FROM observations WHERE content_type='music' AND uri IS NOT NULL AND uri IN (?,?) ORDER BY artist,title,uri LIMIT 1",
      ['spotify:track:' + 'a'.repeat(22), 'spotify:track:' + 'b'.repeat(22)],
    );
    expect(hasFullTableScan(groupedTrackPlan, 'observations')).toBe(false);
    expect(groupedTrackPlan.some((d) => uriIndexSearch.test(d))).toBe(true);

    const artistFallbackPlan = planDetails(
      db,
      "SELECT DISTINCT artist FROM observations WHERE content_type='music' ORDER BY artist",
    );
    expect(hasFullTableScan(artistFallbackPlan, 'observations')).toBe(false);
    expect(
      artistFallbackPlan.some((d) =>
        d.includes(
          'SCAN observations USING COVERING INDEX observations_music_artist',
        ),
      ),
    ).toBe(true);
    expect(artistFallbackPlan.some((d) => d.includes('TEMP B-TREE'))).toBe(
      false,
    );

    const duplicateRulePlan = planDetails(
      db,
      'SELECT data_json FROM listening_exclusions WHERE id=?',
      ['a'.repeat(64)],
    );
    expect(hasFullTableScan(duplicateRulePlan, 'listening_exclusions')).toBe(
      false,
    );
    expect(
      duplicateRulePlan.some((d) =>
        d.includes(
          'SEARCH listening_exclusions USING INDEX sqlite_autoindex_listening_exclusions_1',
        ),
      ),
    ).toBe(true);
  });
});

describe('indexed catalog metadata columns and covering index', () => {
  const trackId = (index: number) => String(index).padStart(22, 'e');
  const albumId = (index: number) => String(index).padStart(22, 'a');
  const artistId = (index: number) => String(index).padStart(22, 'b');
  const image = 'https://i.scdn.co/image/ab67616d00001e02abc123';
  const customImage = 'https://i.scdn.co/image/ab67616d00001e02custom';

  function makePlay(trackIndex: number, offsetSec: number) {
    return {
      ts: new Date(Date.UTC(2026, 0, 1, 12, 0, offsetSec)).toISOString(),
      ms_played: 180000,
      master_metadata_track_name: `Track ${trackIndex}`,
      master_metadata_album_artist_name: `Artist ${trackIndex}`,
      master_metadata_album_album_name: `Album ${trackIndex}`,
      spotify_track_uri: `spotify:track:${trackId(trackIndex)}`,
    };
  }

  function connectedSpotify(db: Database) {
    const spotify = createSpotify(db, {
      clientId: 'client',
      redirectUri: 'http://127.0.0.1:3005/api/spotify/callback',
    });
    writeState(
      db,
      'spotify_tokens',
      JSON.stringify({
        access_token: 'tok',
        refresh_token: 'ref',
        expires_at: Date.now() + 3600000,
      }),
    );
    return spotify;
  }

  test('migrates existing v2 database without catalog metadata columns, backfills accurately, and creates covering index', () => {
    const dir = createTempDir('spoty-catalog-meta-cols-');
    const dbPath = join(dir, 'archive.db');

    // Create a legacy v2 database with the 3-column catalog table (no has_* columns, no catalog_kind_image_id index).
    const initial = openDatabase(dbPath);
    initial.run('DROP INDEX IF EXISTS catalog_kind_image_id');
    initial.run('DROP TABLE catalog');
    initial.run(`
      CREATE TABLE catalog (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        data_json TEXT NOT NULL,
        PRIMARY KEY(kind, id)
      )
    `);
    const insertLegacy = initial.query(
      'INSERT INTO catalog (kind, id, data_json) VALUES (?, ?, ?)',
    );
    // 1. Populated fields
    insertLegacy.run(
      'track',
      trackId(1),
      JSON.stringify({
        kind: 'track',
        id: trackId(1),
        name: 'Populated',
        artist: 'A',
        album: 'Al',
        album_id: albumId(1),
        image,
        genres: [],
        release_date: '2024-05-01',
        source: 'spotify-api',
        recovered_at: '2026-01-01T00:00:00.000Z',
      }),
    );
    // 2. All null fields
    insertLegacy.run(
      'track',
      trackId(2),
      JSON.stringify({
        kind: 'track',
        id: trackId(2),
        name: 'Nulls',
        artist: 'A',
        album: null,
        album_id: null,
        image: null,
        genres: [],
        release_date: null,
        source: 'spotify-api',
        recovered_at: '2026-01-01T00:00:00.000Z',
      }),
    );
    // 3. Hidden-image override on populated top-level image (has_image MUST remain 1)
    insertLegacy.run(
      'track',
      trackId(3),
      JSON.stringify({
        kind: 'track',
        id: trackId(3),
        name: 'Hidden Override',
        artist: 'A',
        album: 'Al',
        album_id: albumId(3),
        image,
        genres: [],
        release_date: null,
        source: 'spotify-api',
        recovered_at: '2026-01-01T00:00:00.000Z',
        overrides: { image: null },
      }),
    );
    // 4. Custom-image override on null top-level image (has_image MUST remain 0)
    insertLegacy.run(
      'track',
      trackId(4),
      JSON.stringify({
        kind: 'track',
        id: trackId(4),
        name: 'Custom Override',
        artist: 'A',
        album: null,
        album_id: null,
        image: null,
        genres: [],
        release_date: '2020-01-01',
        source: 'spotify-api',
        recovered_at: '2026-01-01T00:00:00.000Z',
        overrides: { image: customImage },
      }),
    );
    // 5. Artist with image
    insertLegacy.run(
      'artist',
      artistId(1),
      JSON.stringify({
        kind: 'artist',
        id: artistId(1),
        name: 'Artist 1',
        artist: '',
        album: null,
        album_id: null,
        image,
        genres: [],
        release_date: null,
        source: 'spotify-api',
        recovered_at: '2026-01-01T00:00:00.000Z',
      }),
    );
    initial.close();

    // Reopen via openDatabase to trigger in-place v2 migration.
    const migrated = trackDatabase(openDatabase(dbPath));
    expect(
      migrated
        .query<{ version: number }, []>('SELECT version FROM schema_info')
        .all(),
    ).toEqual([{ version: 2 }]);

    const cols = migrated
      .query<{ name: string }, []>('PRAGMA table_info(catalog)')
      .all()
      .map((c) => c.name);
    expect(cols).toContain('has_image');
    expect(cols).toContain('has_album_id');
    expect(cols).toContain('has_release_date');

    expect(
      migrated
        .query<{ name: string }, []>(
          "SELECT name FROM sqlite_master WHERE type='index' AND name='catalog_kind_image_id'",
        )
        .all(),
    ).toEqual([{ name: 'catalog_kind_image_id' }]);

    const rows = migrated
      .query<
        {
          kind: string;
          id: string;
          has_image: number;
          has_album_id: number;
          has_release_date: number;
        },
        []
      >(
        'SELECT kind, id, has_image, has_album_id, has_release_date FROM catalog ORDER BY kind, id',
      )
      .all();
    expect(rows).toEqual([
      {
        kind: 'artist',
        id: artistId(1),
        has_image: 1,
        has_album_id: 0,
        has_release_date: 0,
      },
      {
        kind: 'track',
        id: trackId(1),
        has_image: 1,
        has_album_id: 1,
        has_release_date: 1,
      },
      {
        kind: 'track',
        id: trackId(2),
        has_image: 0,
        has_album_id: 0,
        has_release_date: 0,
      },
      {
        kind: 'track',
        id: trackId(3),
        has_image: 1,
        has_album_id: 1,
        has_release_date: 0,
      },
      {
        kind: 'track',
        id: trackId(4),
        has_image: 0,
        has_album_id: 0,
        has_release_date: 1,
      },
    ]);

    // Re-opening a second time is idempotent.
    migrated.close();
    const reopened = trackDatabase(openDatabase(dbPath));
    expect(
      reopened
        .query<
          {
            kind: string;
            id: string;
            has_image: number;
            has_album_id: number;
            has_release_date: number;
          },
          []
        >(
          'SELECT kind, id, has_image, has_album_id, has_release_date FROM catalog ORDER BY kind, id',
        )
        .all(),
    ).toEqual(rows);
  });

  test('EXPLAIN QUERY PLAN uses COVERING INDEX catalog_kind_image_id for catalogStats() and coverage()', () => {
    const db = memory();

    const statsPlan = planDetails(
      db,
      'SELECT kind, COUNT(*) AS count, SUM(has_image) AS images FROM catalog GROUP BY kind ORDER BY kind',
    );
    expect(
      statsPlan.some((d) =>
        d.includes('USING COVERING INDEX catalog_kind_image_id'),
      ),
    ).toBe(true);
    expect(
      statsPlan.some((d) => d.includes('sqlite_autoindex_catalog_1')),
    ).toBe(false);

    const coveragePlan = planDetails(
      db,
      "SELECT id FROM catalog WHERE kind='track' AND has_image=1",
    );
    expect(
      coveragePlan.some((d) =>
        d.includes('SEARCH catalog USING COVERING INDEX catalog_kind_image_id'),
      ),
    ).toBe(true);
    expect(
      coveragePlan.some((d) => d.includes('sqlite_autoindex_catalog_1')),
    ).toBe(false);
  });

  test('catalogStats, metadata.coverage, and startBacklog match json_extract SQL across missing rows, nulls, populated fields, and overrides', () => {
    const db = memory();
    const nowMs = Date.UTC(2026, 0, 2, 0, 0, 0);

    // 6 tracks in listening history:
    // Track 1: missing catalog row (1 play)
    // Track 2: null fields via mergeCatalog (2 plays)
    // Track 3: populated fields via mergeCatalog (6 plays) -> complete, excluded from backlog
    // Track 4: populated top-level image + hidden-image override { image: null }, missing release_date (4 plays)
    // Track 5: null top-level image + custom-image override { image: customImage }, has album_id & release_date (3 plays)
    // Track 6: restored via restoreCatalog with populated fields (5 plays) -> complete, excluded from backlog
    importHistory(db, 'overrides.json', [
      makePlay(1, 0),
      makePlay(2, 10),
      makePlay(2, 20),
      makePlay(3, 30),
      makePlay(3, 40),
      makePlay(3, 50),
      makePlay(3, 60),
      makePlay(3, 70),
      makePlay(3, 80),
      makePlay(4, 90),
      makePlay(4, 100),
      makePlay(4, 110),
      makePlay(4, 120),
      makePlay(5, 130),
      makePlay(5, 140),
      makePlay(5, 150),
      makePlay(6, 160),
      makePlay(6, 170),
      makePlay(6, 180),
      makePlay(6, 190),
      makePlay(6, 200),
    ]);

    mergeCatalog(
      db,
      'track',
      trackId(2),
      { name: 'Track 2', image: null, album_id: null, release_date: null },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      trackId(3),
      {
        name: 'Track 3',
        image,
        album_id: albumId(3),
        release_date: '2023-01-01',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      trackId(4),
      {
        name: 'Track 4',
        image,
        album_id: albumId(4),
        release_date: null,
      },
      'spotify-api',
    );
    setImageOverride(db, 'track', trackId(4), null);

    mergeCatalog(
      db,
      'track',
      trackId(5),
      {
        name: 'Track 5',
        image: null,
        album_id: albumId(5),
        release_date: '2022-06-15',
      },
      'spotify-api',
    );
    setImageOverride(db, 'track', trackId(5), customImage);

    restoreCatalog(db, [
      {
        kind: 'track',
        id: trackId(6),
        name: 'Track 6',
        artist: 'Artist 6',
        album: 'Album 6',
        album_id: albumId(6),
        image,
        genres: [],
        release_date: '2021-03-10',
        source: 'spotify-api',
        recovered_at: '2026-01-01T00:00:00.000Z',
      },
      {
        kind: 'artist',
        id: artistId(1),
        name: 'Artist 1',
        artist: '',
        album: null,
        album_id: null,
        image: null,
        genres: [],
        release_date: null,
        source: 'spotify-api',
        recovered_at: '2026-01-01T00:00:00.000Z',
        overrides: { image: customImage },
      },
      {
        kind: 'artist',
        id: artistId(2),
        name: 'Artist 2',
        artist: '',
        album: null,
        album_id: null,
        image,
        genres: [],
        release_date: null,
        source: 'spotify-api',
        recovered_at: '2026-01-01T00:00:00.000Z',
        overrides: { image: null },
      },
    ]);

    // 1. catalogStats() matches json_extract reference SQL
    const refCatalogStats = {
      entities: db
        .query<{ kind: string; count: number; images: number }, []>(
          `SELECT kind, COUNT(*) AS count, SUM(json_extract(data_json,'$.image') IS NOT NULL) AS images FROM catalog GROUP BY kind ORDER BY kind`,
        )
        .all(),
    };
    expect(catalogStats(db)).toEqual(refCatalogStats);
    expect(catalogStats(db)).toEqual({
      entities: [
        { kind: 'artist', count: 2, images: 1 },
        { kind: 'track', count: 5, images: 3 },
      ],
    });

    // 2. metadata.status().coverage matches json_extract reference SQL
    const refCoverage = db
      .query<
        {
          tracks: number;
          events: number | null;
          tracks_with_artwork: number | null;
          events_with_artwork: number | null;
        },
        []
      >(
        `WITH h AS (SELECT substr(uri,15) id, COUNT(*) n FROM effective_events WHERE content_type='music' AND uri>='spotify:track:' AND uri<'spotify:track;' GROUP BY uri)
         SELECT COUNT(*) AS tracks, SUM(h.n) AS events,
           SUM(json_extract(c.data_json,'$.image') IS NOT NULL) AS tracks_with_artwork,
           SUM(CASE WHEN json_extract(c.data_json,'$.image') IS NOT NULL THEN h.n ELSE 0 END) AS events_with_artwork
         FROM h LEFT JOIN catalog c ON c.kind='track' AND c.id=h.id`,
      )
      .get()!;
    const metadata = createMetadata(db, connectedSpotify(db), {
      now: () => nowMs,
    });
    expect(metadata.status().coverage).toEqual(refCoverage);
    // Tracks 3 (6 plays), 4 (4 plays, hidden override still has top-level image), 6 (5 plays) -> 3 tracks, 15 events
    expect(metadata.status().coverage).toEqual({
      tracks: 6,
      events: 21,
      tracks_with_artwork: 3,
      events_with_artwork: 15,
    });

    // 3. startBacklog() matches json_extract reference SQL in selection and exact priority order
    const refBacklog = db
      .query<{ id: string; n: number }, [number, number]>(
        `WITH h AS (
          SELECT uri, substr(uri,15) AS id, COUNT(*) AS n FROM effective_events
          WHERE content_type='music' AND uri>='spotify:track:' AND uri<'spotify:track;'
          GROUP BY uri
        )
        SELECT h.id, h.n FROM h
        LEFT JOIN catalog c ON c.kind='track' AND c.id=h.id
        LEFT JOIN metadata_jobs j ON j.job_key='spotify-api:track:'||h.id
        WHERE (j.job_key IS NULL OR (j.status IN ('done','failed','unavailable') AND j.next_attempt<=?)) AND
        (c.id IS NULL OR json_extract(c.data_json,'$.image') IS NULL OR json_extract(c.data_json,'$.album_id') IS NULL OR json_extract(c.data_json,'$.release_date') IS NULL)
        ORDER BY (json_extract(c.data_json,'$.image') IS NULL) DESC, h.n DESC, h.uri LIMIT ?`,
      )
      .all(nowMs, 10);
    // Expected order: missing top-level image first (Track 5 n=3, Track 2 n=2, Track 1 n=1), then has top-level image missing release_date (Track 4 n=4).
    expect(refBacklog).toEqual([
      { id: trackId(5), n: 3 },
      { id: trackId(2), n: 2 },
      { id: trackId(1), n: 1 },
      { id: trackId(4), n: 4 },
    ]);

    // Pick limit=3 first to verify Track 4 (has top-level image despite hidden override) sorts after missing-image tracks.
    expect(metadata.startBacklog(3)).toEqual({ selected: 3 });
    const firstBatch = db
      .query<{ entity_id: string; priority: number }, []>(
        "SELECT entity_id, priority FROM metadata_jobs WHERE status='queued' ORDER BY entity_id",
      )
      .all();
    expect(firstBatch).toEqual([
      { entity_id: trackId(1), priority: 1 },
      { entity_id: trackId(2), priority: 2 },
      { entity_id: trackId(5), priority: 3 },
    ]);

    // Pick remaining backlog item (Track 4); Tracks 3 and 6 must not be selected.
    expect(metadata.startBacklog(10)).toEqual({ selected: 1 });
    expect(
      db
        .query<{ entity_id: string; priority: number }, [string]>(
          "SELECT entity_id, priority FROM metadata_jobs WHERE status='queued' AND entity_id=?",
        )
        .get(trackId(4)),
    ).toEqual({ entity_id: trackId(4), priority: 4 });
  });
});
