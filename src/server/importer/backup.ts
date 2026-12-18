import {
  backfillImportCoverage,
  backfillObservationArrivals,
  createArchiveTriggers,
  dropArchiveTriggers,
} from '../database';
import { exportExclusions, restoreExclusions } from '../exclusions';
import { listEraNames, restoreEraNames } from '../listening-stories-eras';
import type { Database } from 'bun:sqlite';
import type { ImportProgress } from '../../shared/import-jobs';
import type { ImportResult, Observation, Source } from '../../shared/types';
import { exportTrackGroups, restoreTrackGroups } from '../track-groups';
import { exportArtistSettings, restoreArtistSettings } from '../artists';
import {
  listArtistOrigins,
  restoreArtistOrigins,
} from '../listening-stories-origins';
import { listChapters, restoreChapters } from '../chapters';
import {
  exportCatalog,
  restoreCatalog,
  exportAssociations,
  restoreAssociations,
} from '../catalog';
import {
  OBSERVATION_BATCH_SIZE,
  insertObservations,
  parseObservation,
} from './observations';
import { allowedLabelsFromObject, type ContextLabels } from '../context-fields';
import { reconcile } from './reconciliation';
import { object, type Row } from './values';

type SqlValue = string | number | null;

function createBatchInserter(
  db: Database,
  table: string,
  columnCount: number,
  batchSize: number,
) {
  const rowPlaceholders = `(${Array.from({ length: columnCount }, () => '?').join(',')})`;
  const buildSql = (count: number) =>
    `INSERT OR IGNORE INTO ${table} VALUES ${Array.from(
      { length: count },
      () => rowPlaceholders,
    ).join(',')}`;
  let fullBatchStmt: ReturnType<typeof db.query> | null = null;
  const maxParams = batchSize * columnCount;
  const params: SqlValue[] = [];
  const flush = () => {
    if (params.length === 0) return;
    const count = params.length / columnCount;
    const stmt =
      count === batchSize
        ? (fullBatchStmt ??= db.query(buildSql(batchSize)))
        : db.query(buildSql(count));
    stmt.run(...params);
    params.length = 0;
  };
  return {
    push(...values: SqlValue[]) {
      for (let i = 0; i < values.length; i++) params.push(values[i]);
      if (params.length >= maxParams) flush();
    },
    flush,
  };
}

export function exportBackup(db: Database) {
  // A background importer can commit between SELECTs; pin one read snapshot.
  return db.transaction(() => ({
    format: 'spoty-stats-archive',
    version: 9,
    exclusions: exportExclusions(db),
    ...exportArtistSettings(db),
    chapters: listChapters(db),
    artist_origins: listArtistOrigins(db),
    era_names: listEraNames(db),
    track_groups: exportTrackGroups(db),
    exported_at: new Date().toISOString(),
    catalog: exportCatalog(db),
    associations: exportAssociations(db),
    imports: db.query('SELECT * FROM imports ORDER BY id').all(),
    observations: db.query('SELECT * FROM observations ORDER BY id').all(),
    import_observations: db
      .query(
        'SELECT * FROM import_observations ORDER BY import_id,observation_id',
      )
      .all(),
    rejected_records: db
      .query('SELECT * FROM rejected_records ORDER BY import_id,row_number')
      .all(),
    // Omit repeated raw JSON in backups; a null references the identical observation raw JSON.
    source_records: db
      .query(
        `SELECT s.import_id,s.row_number,s.observation_id,
      CASE WHEN s.raw_json=o.raw_json THEN NULL ELSE s.raw_json END AS raw_json
      FROM source_records s LEFT JOIN observations o ON s.observation_id=o.id
      ORDER BY s.import_id,s.row_number`,
      )
      .all(),
  }))();
}

export function restoreBackup(
  db: Database,
  name: string,
  input: Row,
  onProgress?: (progress: ImportProgress) => void,
): ImportResult {
  if (
    ![2, 3, 4, 5, 6, 7, 8, 9].includes(Number(input.version)) ||
    (Number(input.version) >= 9 && !Array.isArray(input.exclusions)) ||
    (Number(input.version) >= 5 && !Array.isArray(input.track_groups)) ||
    (Number(input.version) >= 6 &&
      (!Array.isArray(input.artist_groups) ||
        !Array.isArray(input.artist_profiles))) ||
    (Number(input.version) >= 7 && !Array.isArray(input.chapters)) ||
    (Number(input.version) >= 8 &&
      (!Array.isArray(input.artist_origins) ||
        !Array.isArray(input.era_names))) ||
    !Array.isArray(input.observations) ||
    !Array.isArray(input.imports) ||
    !Array.isArray(input.import_observations) ||
    !Array.isArray(input.rejected_records) ||
    !Array.isArray(input.source_records)
  ) {
    throw new Error('Unsupported or incomplete archive backup.');
  }
  const observations = input.observations;
  const manifests = input.imports;
  const links = input.import_observations;
  const rejects = input.rejected_records;
  const sourceRecords = input.source_records;
  const total =
    observations.length +
    manifests.length +
    links.length +
    rejects.length +
    sourceRecords.length;
  let processed = 0;
  const progress = () => {
    if (processed++ % 250 === 0)
      onProgress?.({ stage: 'importing', processed: processed - 1, total });
  };
  onProgress?.({ stage: 'validating', processed: 0, total });
  return db.transaction(() => {
    dropArchiveTriggers(db);
    const insertImport = db.query(
      'INSERT OR IGNORE INTO imports VALUES (?,?,?,?,?,?)',
    );
    for (const row of manifests) {
      progress();
      if (
        !object(row) ||
        typeof row.id !== 'string' ||
        typeof row.name !== 'string' ||
        typeof row.source !== 'string' ||
        typeof row.imported_at !== 'string' ||
        !Number.isSafeInteger(row.records) ||
        !Number.isSafeInteger(row.rejected)
      )
        throw new Error('Invalid import manifest.');
      insertImport.run(
        row.id,
        row.name,
        row.source,
        row.imported_at,
        row.records as number,
        row.rejected as number,
      );
    }
    let inserted = 0;
    // Raw JSON of the rows this restore actually stored. INSERT OR IGNORE keeps
    // the first copy of a duplicated id and any row already in the archive, so
    // only remember the first batch row whose id the insert returned; anything
    // else falls back to reading the stored row, as before.
    const observationRawJson = new Map<string, string>();
    const observationBatch: Observation[] = [];
    const batchInsertedIds = new Set<string>();
    const contextBatch = new Map<string, ContextLabels>();
    const flushObservations = () => {
      if (observationBatch.length === 0) return;
      inserted += insertObservations(
        db,
        observationBatch,
        batchInsertedIds,
        contextBatch,
      );
      for (const row of observationBatch)
        if (batchInsertedIds.has(row.id) && !observationRawJson.has(row.id))
          observationRawJson.set(row.id, row.raw_json);
      batchInsertedIds.clear();
      contextBatch.clear();
      observationBatch.length = 0;
    };
    for (const value of observations) {
      progress();
      if (
        !object(value) ||
        !['extended', 'standard', 'recent'].includes(String(value.source)) ||
        typeof value.raw_json !== 'string' ||
        !Number.isSafeInteger(value.occurrence) ||
        Number(value.occurrence) < 0
      )
        throw new Error('Invalid backup observation.');
      const rawRecord = JSON.parse(value.raw_json);
      const parsed = parseObservation(
        rawRecord,
        value.source as Source,
        value.occurrence as number,
      );
      if (parsed.id !== value.id)
        throw new Error(
          'Backup observation identity does not match its raw record.',
        );
      if (
        value.source === 'extended' &&
        object(rawRecord) &&
        !contextBatch.has(parsed.id)
      ) {
        contextBatch.set(parsed.id, allowedLabelsFromObject(rawRecord));
      }
      observationBatch.push(parsed);
      if (observationBatch.length >= OBSERVATION_BATCH_SIZE)
        flushObservations();
    }
    flushObservations();
    const linkInserter = createBatchInserter(db, 'import_observations', 2, 450);
    for (const row of links) {
      progress();
      if (
        !object(row) ||
        typeof row.import_id !== 'string' ||
        typeof row.observation_id !== 'string'
      )
        throw new Error('Invalid source link.');
      linkInserter.push(row.import_id, row.observation_id);
    }
    linkInserter.flush();
    const rejectInserter = createBatchInserter(db, 'rejected_records', 4, 225);
    for (const row of rejects) {
      progress();
      if (
        !object(row) ||
        typeof row.import_id !== 'string' ||
        typeof row.raw_json !== 'string' ||
        typeof row.reason !== 'string' ||
        !Number.isSafeInteger(row.row_number)
      )
        throw new Error('Invalid rejected record.');
      rejectInserter.push(
        row.import_id,
        row.row_number as number,
        row.reason,
        row.raw_json,
      );
    }
    rejectInserter.flush();
    let selectObservationRaw: ReturnType<
      typeof db.query<{ raw_json: string }, [string]>
    > | null = null;
    const sourceRecordInserter = createBatchInserter(
      db,
      'source_records',
      4,
      225,
    );
    for (const row of sourceRecords) {
      progress();
      if (
        !object(row) ||
        typeof row.import_id !== 'string' ||
        (row.raw_json !== null && typeof row.raw_json !== 'string') ||
        !Number.isSafeInteger(row.row_number) ||
        (row.observation_id !== null && typeof row.observation_id !== 'string')
      )
        throw new Error('Invalid raw source record.');
      const raw =
        row.raw_json ??
        (row.observation_id !== null
          ? (observationRawJson.get(row.observation_id) ??
            (selectObservationRaw ??= db.query<{ raw_json: string }, [string]>(
              'SELECT raw_json FROM observations WHERE id=?',
            )).get(row.observation_id)?.raw_json)
          : undefined);
      if (typeof raw !== 'string')
        throw new Error('Missing raw source record reference.');
      sourceRecordInserter.push(
        row.import_id,
        row.row_number as number,
        row.observation_id as string | null,
        raw,
      );
    }
    sourceRecordInserter.flush();
    if (inserted > 0) backfillObservationArrivals(db);
    if (links.length > 0) backfillImportCoverage(db);
    createArchiveTriggers(db);
    const catalogInserted =
      input.catalog !== undefined ? restoreCatalog(db, input.catalog) : 0;
    const associationsInserted =
      input.associations !== undefined
        ? restoreAssociations(db, input.associations)
        : 0;
    const groupsInserted =
      input.track_groups !== undefined
        ? restoreTrackGroups(db, input.track_groups)
        : 0;
    const artistSettingsInserted = restoreArtistSettings(
      db,
      input.artist_groups ?? [],
      input.artist_profiles ?? [],
    );
    const eraNamesInserted = restoreEraNames(db, input.era_names ?? []);
    const originsInserted = restoreArtistOrigins(
      db,
      input.artist_origins ?? [],
    );
    const chaptersInserted = restoreChapters(
      db,
      Number(input.version) >= 7 ? input.chapters : [],
    );
    const exclusionsInserted = restoreExclusions(db, input.exclusions ?? []);
    onProgress?.({ stage: 'reconciling', processed: total, total });
    reconcile(db);
    return {
      name,
      source: 'backup' as const,
      records: observations.length,
      inserted,
      catalog_inserted: catalogInserted,
      rejected: rejects.length,
      already_imported:
        inserted === 0 &&
        catalogInserted === 0 &&
        associationsInserted === 0 &&
        groupsInserted === 0 &&
        artistSettingsInserted === 0 &&
        chaptersInserted === 0 &&
        originsInserted === 0 &&
        eraNamesInserted === 0 &&
        exclusionsInserted === 0,
    };
  })();
}
