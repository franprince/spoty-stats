import { basename } from 'node:path';
import type { Database } from 'bun:sqlite';
import { isRecord } from '../../shared/guards';
import type { ImportProgress } from '../../shared/import-jobs';
import type { ImportResult, Observation, Source } from '../../shared/types';
import { ingestSpotifyCatalog } from '../catalog';
import { allowedLabelsFromObject, type ContextLabels } from '../context-fields';
import {
  backfillImportCoverage,
  backfillObservationArrivals,
  createArchiveTriggers,
  dropArchiveTriggers,
} from '../database';
import { restoreBackup } from './backup';
import { createBatchInserter } from './batch';
import {
  OBSERVATION_BATCH_SIZE,
  detectSource,
  insertObservations,
  parseObservation,
} from './observations';
import { reconcile, reconcileRecent } from './reconciliation';
import { fingerprintImport } from './values';

export function importHistory(
  db: Database,
  name: string,
  input: unknown,
  forcedSource?: Source,
  onProgress?: (progress: ImportProgress) => void,
): ImportResult {
  if (isRecord(input) && input.format === 'spoty-stats-archive')
    return restoreBackup(db, name, input, onProgress);
  if (!Array.isArray(input))
    throw new Error('Expected an array of Spotify history records.');
  if (input.length === 0) throw new Error('The history file is empty.');
  const source = forcedSource || detectSource(input);
  onProgress?.({ stage: 'validating', processed: 0, total: input.length });
  // Sorting canonical records makes whitespace, key ordering and row ordering immaterial.
  const id = fingerprintImport(source, input);
  const previous = db
    .query<{ rejected: number }, [string]>(
      'SELECT rejected FROM imports WHERE id=?',
    )
    .get(id);
  const archivedRows = db
    .query<{ n: number }, [string]>(
      'SELECT COUNT(*) AS n FROM source_records WHERE import_id=?',
    )
    .get(id)!.n;
  if (previous && archivedRows === input.length)
    return {
      name,
      source,
      records: input.length,
      inserted: 0,
      rejected: previous.rejected,
      already_imported: true,
    };
  return db.transaction(() => {
    if (source === 'recent')
      for (const value of input) {
        if (isRecord(value))
          ingestSpotifyCatalog(db, 'track', value.track, 'recent-api');
      }
    db.query('INSERT OR IGNORE INTO imports VALUES (?,?,?,?,?,?)').run(
      id,
      basename(name),
      source,
      new Date().toISOString(),
      input.length,
      0,
    );
    let inserted = 0;
    let linked = 0;
    let rejected = 0;
    const deferTriggers = source !== 'recent';
    const insertedIds = source === 'recent' ? new Set<string>() : undefined;
    const occurrences = new Map<string, number>();
    const observationBatch: Observation[] = [];
    const contextBatch =
      source === 'extended' ? new Map<string, ContextLabels>() : undefined;
    const flushObservations = () => {
      if (observationBatch.length === 0) return;
      inserted += insertObservations(
        db,
        observationBatch,
        insertedIds,
        contextBatch,
      );
      contextBatch?.clear();
      observationBatch.length = 0;
    };
    const linkInserter = createBatchInserter(
      db,
      'import_observations',
      2,
      450,
      flushObservations,
    );
    const sourceRecordInserter = createBatchInserter(
      db,
      'source_records',
      4,
      225,
      flushObservations,
    );
    const rejectInserter = createBatchInserter(db, 'rejected_records', 4, 225);

    const maxRowid = deferTriggers
      ? db
          .query<{ maxRowid: number }, []>(
            'SELECT COALESCE(MAX(rowid), 0) AS maxRowid FROM observations',
          )
          .get()!.maxRowid
      : 0;
    if (deferTriggers) dropArchiveTriggers(db);
    try {
      input.forEach((value, index) => {
        if (index % 250 === 0)
          onProgress?.({
            stage: 'importing',
            processed: index,
            total: input.length,
          });
        try {
          const initial = parseObservation(value, source);
          const occurrence =
            source === 'recent' ? 0 : occurrences.get(initial.id) || 0;
          occurrences.set(initial.id, occurrence + 1);
          const row = occurrence
            ? parseObservation(value, source, occurrence)
            : initial;
          if (contextBatch && isRecord(value) && !contextBatch.has(row.id)) {
            contextBatch.set(row.id, allowedLabelsFromObject(value));
          }
          observationBatch.push(row);
          if (observationBatch.length >= OBSERVATION_BATCH_SIZE)
            flushObservations();
          linked++;
          linkInserter.push(id, row.id);
          sourceRecordInserter.push(id, index, row.id, row.raw_json);
        } catch (error) {
          rejected++;
          const rawJson = JSON.stringify(value);
          rejectInserter.push(
            id,
            index,
            error instanceof Error ? error.message : 'Invalid record',
            rawJson,
          );
          sourceRecordInserter.push(id, index, null, rawJson);
        }
      });
      flushObservations();
      linkInserter.flush();
      sourceRecordInserter.flush();
      rejectInserter.flush();
      if (deferTriggers) {
        if (inserted > 0) backfillObservationArrivals(db, maxRowid);
        if (linked > 0) backfillImportCoverage(db, id);
      }
    } finally {
      if (deferTriggers) createArchiveTriggers(db);
    }
    db.query('UPDATE imports SET rejected=? WHERE id=?').run(rejected, id);
    onProgress?.({
      stage: 'reconciling',
      processed: input.length,
      total: input.length,
    });
    if (source === 'recent') reconcileRecent(db, Array.from(insertedIds!));
    else reconcile(db);
    return {
      name,
      source,
      records: input.length,
      inserted,
      rejected,
      already_imported: false,
    };
  })();
}
