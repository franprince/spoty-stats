import { basename } from 'node:path';
import type { Database } from 'bun:sqlite';
import type { ImportProgress } from '../../shared/import-jobs';
import type { ImportResult, Source } from '../../shared/types';
import { ingestSpotifyCatalog } from '../catalog';
import { allowedLabelsFromObject } from '../context-fields';
import { restoreBackup } from './backup';
import {
  detectSource,
  insertObservation,
  parseObservation,
} from './observations';
import { reconcile, reconcileRecent } from './reconciliation';
import { hash, object, stable } from './values';

export function importHistory(
  db: Database,
  name: string,
  input: unknown,
  forcedSource?: Source,
  onProgress?: (progress: ImportProgress) => void,
): ImportResult {
  if (object(input) && input.format === 'spoty-stats-archive')
    return restoreBackup(db, name, input, onProgress);
  if (!Array.isArray(input))
    throw new Error('Expected an array of Spotify history records.');
  if (input.length === 0) throw new Error('The history file is empty.');
  const source = forcedSource || detectSource(input);
  onProgress?.({ stage: 'validating', processed: 0, total: input.length });
  // Sorting canonical records makes whitespace, key ordering and row ordering immaterial.
  const id = hash(source + '\n' + input.map(stable).sort().join('\n'));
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
        if (object(value))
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
    let rejected = 0;
    const insertedIds: string[] = [];
    const occurrences = new Map<string, number>();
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
        const context =
          source === 'extended' && object(value)
            ? allowedLabelsFromObject(value)
            : undefined;
        const added = insertObservation(db, row, context);
        inserted += added;
        if (added && source === 'recent') insertedIds.push(row.id);
        db.query('INSERT OR IGNORE INTO import_observations VALUES (?,?)').run(
          id,
          row.id,
        );
        db.query('INSERT OR IGNORE INTO source_records VALUES (?,?,?,?)').run(
          id,
          index,
          row.id,
          JSON.stringify(value),
        );
      } catch (error) {
        rejected++;
        db.query('INSERT OR IGNORE INTO rejected_records VALUES (?,?,?,?)').run(
          id,
          index,
          error instanceof Error ? error.message : 'Invalid record',
          JSON.stringify(value),
        );
        db.query('INSERT OR IGNORE INTO source_records VALUES (?,?,?,?)').run(
          id,
          index,
          null,
          JSON.stringify(value),
        );
      }
    });
    db.query('UPDATE imports SET rejected=? WHERE id=?').run(rejected, id);
    onProgress?.({
      stage: 'reconciling',
      processed: input.length,
      total: input.length,
    });
    if (source === 'recent') reconcileRecent(db, insertedIds);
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
