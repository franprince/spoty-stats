import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import { basename, dirname, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { isRecord } from '../shared/guards';
import { catalogLookupKeys } from './catalog/lookup-keys';
import { allowedLabels, contextFields } from './context-fields';

export const BACKFILL_OBSERVATION_ARRIVALS_SQL = `
  INSERT OR IGNORE INTO observation_arrivals(observation_id)
    SELECT o.id FROM observations o
    WHERE NOT EXISTS (SELECT 1 FROM observation_arrivals a WHERE a.observation_id=o.id)
    ORDER BY +o.rowid;
`;

const CREATE_RECORD_OBSERVATION_ARRIVAL_TRIGGER_SQL = `
  CREATE TRIGGER IF NOT EXISTS record_observation_arrival AFTER INSERT ON observations
    BEGIN
      INSERT OR IGNORE INTO observation_arrivals(observation_id) VALUES (NEW.id);
    END;
`;

function backfillImportCoverageSql(
  onlyWhenEmpty: boolean,
  filterImportId = false,
) {
  return `
    INSERT INTO import_coverage(import_id, content_type, first_occurred_at, last_occurred_at)
      SELECT io.import_id, o.content_type, MIN(o.occurred_at), MAX(o.occurred_at)
      FROM import_observations io
      JOIN observations o ON o.id=io.observation_id
      WHERE o.source IN ('extended','standard')${filterImportId ? '\n        AND io.import_id=?' : ''}${onlyWhenEmpty ? '\n        AND NOT EXISTS (SELECT 1 FROM import_coverage)' : ''}
      GROUP BY io.import_id, o.content_type
      ON CONFLICT(import_id, content_type) DO UPDATE SET
        first_occurred_at=MIN(import_coverage.first_occurred_at, excluded.first_occurred_at),
        last_occurred_at=MAX(import_coverage.last_occurred_at, excluded.last_occurred_at);
  `;
}

const CREATE_RECORD_IMPORT_COVERAGE_TRIGGER_SQL = `
  CREATE TRIGGER IF NOT EXISTS record_import_coverage AFTER INSERT ON import_observations
    BEGIN
      INSERT INTO import_coverage(import_id, content_type, first_occurred_at, last_occurred_at)
        SELECT NEW.import_id, o.content_type, o.occurred_at, o.occurred_at
        FROM observations o
        WHERE o.id=NEW.observation_id AND o.source IN ('extended','standard')
      ON CONFLICT(import_id, content_type) DO UPDATE SET
        first_occurred_at=MIN(import_coverage.first_occurred_at, excluded.first_occurred_at),
        last_occurred_at=MAX(import_coverage.last_occurred_at, excluded.last_occurred_at);
    END;
`;

const CREATE_INVALIDATE_OBSERVATION_CONTEXT_TRIGGER_SQL = `
  CREATE TRIGGER IF NOT EXISTS invalidate_observation_context AFTER UPDATE OF raw_json, source ON observations
    WHEN NEW.raw_json IS NOT OLD.raw_json OR NEW.source IS NOT OLD.source
    BEGIN
      DELETE FROM observation_context WHERE observation_id=OLD.id;
    END;
`;

const CREATE_DELETE_OBSERVATION_CONTEXT_TRIGGER_SQL = `
  CREATE TRIGGER IF NOT EXISTS replace_observation_context AFTER INSERT ON observations
    BEGIN
      DELETE FROM observation_context WHERE observation_id=NEW.id;
    END;
  CREATE TRIGGER IF NOT EXISTS delete_observation_context BEFORE DELETE ON observations
    BEGIN
      DELETE FROM observation_context WHERE observation_id=OLD.id;
    END;
`;

export function dropArchiveTriggers(db: Database) {
  db.run(`
    DROP TRIGGER IF EXISTS record_observation_arrival;
    DROP TRIGGER IF EXISTS record_import_coverage;
    DROP TRIGGER IF EXISTS invalidate_observation_context;
    DROP TRIGGER IF EXISTS delete_observation_context;
    DROP TRIGGER IF EXISTS replace_observation_context;
  `);
}

export function createArchiveTriggers(db: Database) {
  db.run(`
    ${CREATE_RECORD_OBSERVATION_ARRIVAL_TRIGGER_SQL}
    ${CREATE_RECORD_IMPORT_COVERAGE_TRIGGER_SQL}
    ${CREATE_INVALIDATE_OBSERVATION_CONTEXT_TRIGGER_SQL}
    ${CREATE_DELETE_OBSERVATION_CONTEXT_TRIGGER_SQL}
  `);
}

const CONTEXT_BACKFILL_BATCH_SIZE = 100;
const CONTEXT_COLUMNS = ['observation_id', ...contextFields] as const;
const CONTEXT_WIDTH = CONTEXT_COLUMNS.length;
const CONTEXT_ROW_PLACEHOLDERS = `(${CONTEXT_COLUMNS.map(() => '?').join(',')})`;

function observationContextInsertSql(rowCount: number) {
  return `INSERT OR REPLACE INTO observation_context (${CONTEXT_COLUMNS.join(', ')}) VALUES ${Array.from(
    { length: rowCount },
    () => CONTEXT_ROW_PLACEHOLDERS,
  ).join(',')}`;
}

function packContextRow(
  target: string[],
  id: string,
  labels: readonly string[],
) {
  target.push(id);
  for (let i = 0; i < contextFields.length; i++) target.push(labels[i] ?? '');
}

export function createObservationContextWriter(
  db: Database,
  batchSize = CONTEXT_BACKFILL_BATCH_SIZE,
) {
  let fullBatchStmt: ReturnType<typeof db.query> | null = null;
  const params: string[] = [];
  const maxParams = batchSize * CONTEXT_WIDTH;
  let written = 0;
  const flush = () => {
    if (params.length === 0) return written;
    const count = params.length / CONTEXT_WIDTH;
    const stmt =
      count === batchSize
        ? (fullBatchStmt ??= db.query(observationContextInsertSql(batchSize)))
        : db.query(observationContextInsertSql(count));
    stmt.run(...params);
    written += count;
    params.length = 0;
    return written;
  };
  return {
    add(id: string, labels: readonly string[]) {
      packContextRow(params, id, labels);
      if (params.length >= maxParams) flush();
    },
    flush,
  };
}

/**
 * Ensures `observation_context` has an up-to-date normalized row for every
 * extended observation. Fast-paths via a count check when already in sync.
 */
export function syncObservationContext(db: Database): number {
  const counts = db
    .query<{ expected: number; actual: number }, []>(
      `SELECT
        (SELECT COUNT(*) FROM observations WHERE source='extended') AS expected,
        (SELECT COUNT(*) FROM observation_context) AS actual`,
    )
    .get()!;
  if (counts.expected === counts.actual) return 0;

  return db.transaction(() => {
    if (counts.actual > counts.expected) {
      db.run(
        `DELETE FROM observation_context
         WHERE observation_id NOT IN (SELECT id FROM observations WHERE source='extended')`,
      );
    }
    const missing = db
      .query<{ id: string; raw_json: string }, []>(
        `SELECT o.id, o.raw_json
         FROM observations o
         WHERE o.source='extended'
           AND NOT EXISTS (SELECT 1 FROM observation_context c WHERE c.observation_id=o.id)`,
      )
      .iterate();
    const writer = createObservationContextWriter(db);
    for (const row of missing) writer.add(row.id, allowedLabels(row.raw_json));
    return writer.flush();
  })();
}

export function backfillObservationArrivals(db: Database) {
  db.run(BACKFILL_OBSERVATION_ARRIVALS_SQL);
}

export function backfillImportCoverage(db: Database, importId?: string) {
  if (importId !== undefined) {
    db.query<unknown, [string]>(backfillImportCoverageSql(false, true)).run(
      importId,
    );
    return;
  }
  db.run(backfillImportCoverageSql(false));
}

/** The new archive never opens the old application's database. */
export function openDatabase(
  path = process.env.DB_PATH || 'data/listening.db',
): Database {
  if (path !== ':memory:') {
    const absolute = existsSync(path) ? realpathSync(path) : resolve(path);
    if (
      basename(absolute).startsWith('spoty.db') ||
      absolute.endsWith('.bak')
    ) {
      throw new Error(
        'Legacy databases are read-only migration sources. Use data/listening.db or a new path.',
      );
    }
    mkdirSync(dirname(absolute), { recursive: true });
    const parent = realpathSync(dirname(absolute));
    if (
      (process.env.NODE_ENV === 'test' || process.env.VITEST) &&
      (!parent.startsWith(realpathSync(tmpdir()) + sep) ||
        parent.startsWith(
          realpathSync(resolve(import.meta.dir, '../..')) + sep,
        ))
    ) {
      throw new Error(
        'Tests must use an in-memory database or a unique directory under the system temporary directory.',
      );
    }
  }
  const db = new Database(path, { create: true, strict: true });
  const tables = db
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    )
    .all();
  if (tables.length && !tables.some((t) => t.name === 'schema_info')) {
    db.close();
    throw new Error(
      'This is not a v2 listening archive. Choose a new database path; legacy data is never migrated in place.',
    );
  }
  if (tables.some((t) => t.name === 'schema_info')) {
    const versions = db
      .query<{ version: number }, []>('SELECT version FROM schema_info')
      .all();
    if (versions.length !== 1 || versions[0].version !== 2) {
      db.close();
      throw new Error(
        'Unsupported archive schema version. This application will not modify it.',
      );
    }
  }
  db.run(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS schema_info (version INTEGER PRIMARY KEY CHECK(version=2));
    INSERT OR IGNORE INTO schema_info VALUES (2);
    CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT OR IGNORE INTO state VALUES ('revision', '0');
    CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY, rp_id TEXT NOT NULL, user_id TEXT NOT NULL,
      public_key BLOB NOT NULL, counter INTEGER NOT NULL CHECK(counter >= 0),
      transports TEXT NOT NULL, device_type TEXT NOT NULL, backed_up INTEGER NOT NULL,
      name TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT
    );
    CREATE TABLE IF NOT EXISTS imports (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, source TEXT NOT NULL,
      imported_at TEXT NOT NULL, records INTEGER NOT NULL, rejected INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS spotify_sync_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT NOT NULL,
      completed_at TEXT, outcome TEXT NOT NULL CHECK(outcome IN ('running','empty','success','failed')),
      received INTEGER NOT NULL DEFAULT 0, inserted INTEGER NOT NULL DEFAULT 0, error TEXT
    );
    CREATE TABLE IF NOT EXISTS observations (
      id TEXT PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('extended','standard','recent')),
      content_type TEXT NOT NULL, occurred_at INTEGER NOT NULL,
      timestamp_kind TEXT NOT NULL, precision TEXT NOT NULL,
      title TEXT NOT NULL, artist TEXT NOT NULL, album TEXT, uri TEXT,
      ms_played INTEGER CHECK(ms_played >= 0), track_duration_ms INTEGER CHECK(track_duration_ms >= 0),
      skipped INTEGER CHECK(skipped IN (0,1)), reason_end TEXT,
      match_key TEXT NOT NULL, identity_key TEXT NOT NULL,
      occurrence INTEGER NOT NULL, raw_json TEXT NOT NULL
    );
    DROP INDEX IF EXISTS observations_date;
    CREATE INDEX IF NOT EXISTS observations_date_id ON observations(occurred_at, id);
    CREATE INDEX IF NOT EXISTS observations_source_date_id ON observations(source, occurred_at, id);
    DROP INDEX IF EXISTS observations_match;
    CREATE INDEX IF NOT EXISTS observations_source_match ON observations(source, match_key, occurred_at, id);
    CREATE INDEX IF NOT EXISTS observations_identity ON observations(identity_key);
    CREATE INDEX IF NOT EXISTS observations_uri ON observations(uri) WHERE uri IS NOT NULL;
    CREATE INDEX IF NOT EXISTS observations_music_artist ON observations(artist) WHERE content_type = 'music';
    CREATE INDEX IF NOT EXISTS observations_music_local ON observations(artist, title, uri) WHERE content_type = 'music' AND (uri IS NULL OR uri = '');
    DROP INDEX IF EXISTS observations_content_uri;
    CREATE INDEX IF NOT EXISTS observations_content_uri_id ON observations(content_type, uri, id) WHERE uri IS NOT NULL;
    CREATE TABLE IF NOT EXISTS observation_arrivals (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      observation_id TEXT NOT NULL UNIQUE REFERENCES observations(id)
    );
    ${BACKFILL_OBSERVATION_ARRIVALS_SQL}
    ${CREATE_RECORD_OBSERVATION_ARRIVAL_TRIGGER_SQL}
    CREATE TABLE IF NOT EXISTS observation_context (
      observation_id TEXT PRIMARY KEY REFERENCES observations(id),
      platform TEXT NOT NULL DEFAULT '',
      shuffle TEXT NOT NULL DEFAULT '',
      offline TEXT NOT NULL DEFAULT '',
      reason_start TEXT NOT NULL DEFAULT '',
      reason_end TEXT NOT NULL DEFAULT '',
      country TEXT NOT NULL DEFAULT ''
    );
    ${CREATE_INVALIDATE_OBSERVATION_CONTEXT_TRIGGER_SQL}
    ${CREATE_DELETE_OBSERVATION_CONTEXT_TRIGGER_SQL}
    CREATE TABLE IF NOT EXISTS import_observations (
      import_id TEXT NOT NULL REFERENCES imports(id), observation_id TEXT NOT NULL REFERENCES observations(id),
      PRIMARY KEY(import_id, observation_id)
    );
    CREATE INDEX IF NOT EXISTS import_observations_observation ON import_observations(observation_id);
    CREATE TABLE IF NOT EXISTS import_coverage (
      import_id TEXT NOT NULL REFERENCES imports(id),
      content_type TEXT NOT NULL,
      first_occurred_at INTEGER NOT NULL,
      last_occurred_at INTEGER NOT NULL,
      PRIMARY KEY(import_id, content_type)
    );
    ${backfillImportCoverageSql(true)}
    ${CREATE_RECORD_IMPORT_COVERAGE_TRIGGER_SQL}
    CREATE TABLE IF NOT EXISTS rejected_records (
      import_id TEXT NOT NULL REFERENCES imports(id), row_number INTEGER NOT NULL,
      reason TEXT NOT NULL, raw_json TEXT NOT NULL, PRIMARY KEY(import_id, row_number)
    );
    CREATE TABLE IF NOT EXISTS source_records (
      import_id TEXT NOT NULL REFERENCES imports(id), row_number INTEGER NOT NULL,
      observation_id TEXT REFERENCES observations(id), raw_json TEXT NOT NULL,
      PRIMARY KEY(import_id,row_number)
    );
    CREATE INDEX IF NOT EXISTS source_records_observation
      ON source_records(observation_id) WHERE observation_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS reconciliation (
      observation_id TEXT PRIMARY KEY REFERENCES observations(id),
      status TEXT NOT NULL CHECK(status IN ('matched','review','covered')),
      preferred_id TEXT REFERENCES observations(id), reason TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS reconciliation_status ON reconciliation(status);
    CREATE VIEW IF NOT EXISTS effective_events AS
      SELECT o.* FROM observations o LEFT JOIN reconciliation r ON r.observation_id=o.id
      WHERE r.observation_id IS NULL;
    CREATE TABLE IF NOT EXISTS metadata (
      uri TEXT PRIMARY KEY, image TEXT, fetched_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS catalog (
      kind TEXT NOT NULL, id TEXT NOT NULL, data_json TEXT NOT NULL,
      updated_rev INTEGER NOT NULL DEFAULT 0,
      has_image INTEGER NOT NULL DEFAULT 0,
      has_album_id INTEGER NOT NULL DEFAULT 0,
      has_release_date INTEGER NOT NULL DEFAULT 0,
      name_norm TEXT,
      candidate_key TEXT,
      PRIMARY KEY(kind,id)
    );
    INSERT OR IGNORE INTO state VALUES ('catalog_revision', '0');
    INSERT OR IGNORE INTO state VALUES ('stories_revision', '0');
    INSERT OR IGNORE INTO state VALUES ('associations_revision', '0');
    -- Random per-write lineages let persistent analytics caches outlive restarts:
    -- a restored or replaced archive diverges from any cached history on its next write.
    INSERT OR IGNORE INTO state VALUES ('revision_lineage', lower(hex(randomblob(16))));
    INSERT OR IGNORE INTO state VALUES ('catalog_lineage', lower(hex(randomblob(16))));
    INSERT OR IGNORE INTO state VALUES ('stories_lineage', lower(hex(randomblob(16))));
    CREATE TRIGGER IF NOT EXISTS rotate_revision_lineage AFTER UPDATE OF value ON state
      WHEN NEW.key IN ('revision','catalog_revision') AND NEW.value IS NOT OLD.value
      BEGIN
        UPDATE state SET value=lower(hex(randomblob(16)))
          WHERE key=CASE NEW.key WHEN 'revision' THEN 'revision_lineage' ELSE 'catalog_lineage' END;
      END;
    CREATE TRIGGER IF NOT EXISTS rotate_stories_lineage AFTER UPDATE OF value ON state
      WHEN NEW.key = 'stories_revision' AND NEW.value IS NOT OLD.value
      BEGIN
        UPDATE state SET value=lower(hex(randomblob(16)))
          WHERE key='stories_lineage';
      END;
    CREATE TABLE IF NOT EXISTS catalog_associations (
      name TEXT NOT NULL, artist TEXT NOT NULL, track_id TEXT NOT NULL,
      selected_at TEXT NOT NULL, PRIMARY KEY(name, artist)
    );
    CREATE TABLE IF NOT EXISTS track_group_members (
      uri TEXT PRIMARY KEY, group_key TEXT NOT NULL, joined_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS track_group_key ON track_group_members(group_key);
    CREATE TABLE IF NOT EXISTS artist_groups (
      key TEXT PRIMARY KEY, name TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS artist_group_members (
      artist_key TEXT PRIMARY KEY, group_key TEXT NOT NULL REFERENCES artist_groups(key) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS artist_group_key ON artist_group_members(group_key);
    CREATE TABLE IF NOT EXISTS artist_profiles (
      artist_key TEXT PRIMARY KEY, artist_id TEXT NOT NULL, selected_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS listening_era_names (month TEXT PRIMARY KEY,name TEXT NOT NULL,updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS artist_origins (artist_key TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS life_chapters (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, note TEXT NOT NULL,
      from_day TEXT NOT NULL, to_day TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS listening_exclusions (
      id TEXT PRIMARY KEY, data_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS metadata_jobs (
      job_key TEXT PRIMARY KEY, kind TEXT NOT NULL, entity_id TEXT NOT NULL,
      provider TEXT NOT NULL, status TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 0,
      attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER NOT NULL DEFAULT 0,
      lease_until INTEGER NOT NULL DEFAULT 0, error TEXT, updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS metadata_jobs_recent ON metadata_jobs(updated_at DESC, job_key);
    DROP INDEX IF EXISTS metadata_jobs_tick;
    CREATE INDEX IF NOT EXISTS metadata_jobs_tick_priority ON metadata_jobs(provider, status, priority DESC, updated_at, next_attempt);
  `);
  const hasCatalogUpdatedRev = db
    .query<{ name: string }, []>('PRAGMA table_info(catalog)')
    .all()
    .some((col) => col.name === 'updated_rev');
  if (!hasCatalogUpdatedRev) {
    db.run(
      'ALTER TABLE catalog ADD COLUMN updated_rev INTEGER NOT NULL DEFAULT 0',
    );
  }
  db.run(
    'CREATE INDEX IF NOT EXISTS catalog_updated_rev ON catalog(updated_rev)',
  );
  migrateCatalogMetadataColumns(db);
  migrateCatalogLookupColumns(db);
  syncObservationContext(db);
  return db;
}

function migrateCatalogMetadataColumns(db: Database) {
  const columns = new Set(
    db
      .query<{ name: string }, []>('PRAGMA table_info(catalog)')
      .all()
      .map((column) => column.name),
  );
  const missing: string[] = [];
  if (!columns.has('has_image')) missing.push('has_image');
  if (!columns.has('has_album_id')) missing.push('has_album_id');
  if (!columns.has('has_release_date')) missing.push('has_release_date');
  if (missing.length > 0) {
    db.transaction(() => {
      for (const column of missing) {
        db.run(
          `ALTER TABLE catalog ADD COLUMN ${column} INTEGER NOT NULL DEFAULT 0`,
        );
      }
      db.run(`
        UPDATE catalog SET
          has_image = CASE WHEN json_extract(data_json, '$.image') IS NOT NULL THEN 1 ELSE 0 END,
          has_album_id = CASE WHEN json_extract(data_json, '$.album_id') IS NOT NULL THEN 1 ELSE 0 END,
          has_release_date = CASE WHEN json_extract(data_json, '$.release_date') IS NOT NULL THEN 1 ELSE 0 END
      `);
    })();
  }
  db.run(
    'CREATE INDEX IF NOT EXISTS catalog_kind_image_id ON catalog(kind, has_image, id)',
  );
}

function migrateCatalogLookupColumns(db: Database) {
  const columns = new Set(
    db
      .query<{ name: string }, []>('PRAGMA table_info(catalog)')
      .all()
      .map((column) => column.name),
  );
  const missing: string[] = [];
  if (!columns.has('name_norm')) missing.push('name_norm');
  if (!columns.has('candidate_key')) missing.push('candidate_key');
  if (missing.length > 0) {
    db.transaction(() => {
      for (const column of missing) {
        db.run(`ALTER TABLE catalog ADD COLUMN ${column} TEXT`);
      }
      const rows = db
        .query<{ kind: string; id: string; data_json: string }, []>(
          "SELECT kind, id, data_json FROM catalog WHERE kind IN ('artist', 'track')",
        )
        .all();
      const update = db.query(
        'UPDATE catalog SET name_norm = ?, candidate_key = ? WHERE kind = ? AND id = ?',
      );
      for (const row of rows) {
        let parsed: unknown;
        try {
          parsed = JSON.parse(row.data_json);
        } catch {
          continue;
        }
        if (!isRecord(parsed)) continue;
        const { nameNorm, candidateKey } = catalogLookupKeys({
          kind: row.kind as 'artist' | 'track',
          name: typeof parsed.name === 'string' ? parsed.name : '',
          artist: typeof parsed.artist === 'string' ? parsed.artist : '',
        });
        update.run(nameNorm, candidateKey, row.kind, row.id);
      }
    })();
  }
  db.run(
    "CREATE INDEX IF NOT EXISTS catalog_kind_name_norm ON catalog(kind, name_norm) WHERE kind = 'artist'",
  );
  db.run(
    "CREATE INDEX IF NOT EXISTS catalog_kind_candidate_key ON catalog(kind, candidate_key) WHERE kind = 'track'",
  );
}

export interface RevisionState {
  revision?: string;
  catalog_revision?: string;
  stories_revision?: string;
  revision_lineage?: string;
  catalog_lineage?: string;
  stories_lineage?: string;
}

export function readRevisionState(db: Database): RevisionState {
  const rows = db
    .query<{ key: keyof RevisionState; value: string }, []>(
      "SELECT key,value FROM state WHERE key IN ('revision','catalog_revision','stories_revision','revision_lineage','catalog_lineage','stories_lineage')",
    )
    .all();
  const state: RevisionState = {};
  for (const row of rows) state[row.key] = row.value;
  return state;
}

export function readArchiveCatalogStamp(db: Database): string {
  const state = readRevisionState(db);
  return `${state.revision ?? ''}:${state.catalog_revision ?? ''}`;
}

export function readState(db: Database, key: string): string | null {
  return (
    db
      .query<{ value: string }, [string]>('SELECT value FROM state WHERE key=?')
      .get(key)?.value ?? null
  );
}
export function writeState(db: Database, key: string, value: string) {
  db.query(
    'INSERT INTO state VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
  ).run(key, value);
}
export function bumpRevision(db: Database) {
  db.run(
    "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='revision'",
  );
}
export function bumpStoriesRevision(db: Database) {
  db.run(
    "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='stories_revision'",
  );
}
