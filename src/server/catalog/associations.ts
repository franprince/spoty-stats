import type { Database } from 'bun:sqlite';
import { isRecord } from '../../shared/guards';
import {
  bumpAssociationsRevision,
  bumpCatalogRevision,
  getCatalog,
} from './storage';
import { normalize, validId } from './validation';

export function exportAssociations(db: Database) {
  return db
    .query('SELECT * FROM catalog_associations ORDER BY name,artist')
    .all();
}

export function restoreAssociations(db: Database, input: unknown) {
  if (!Array.isArray(input)) throw new Error('Invalid display associations.');
  let inserted = 0;
  for (const row of input) {
    if (
      !isRecord(row) ||
      typeof row.name !== 'string' ||
      !row.name.trim() ||
      typeof row.artist !== 'string' ||
      !row.artist.trim() ||
      !validId(row.track_id) ||
      !getCatalog(db, 'track', row.track_id) ||
      typeof row.selected_at !== 'string' ||
      !Number.isFinite(Date.parse(row.selected_at))
    )
      throw new Error('Invalid display association.');
    inserted += db
      .query('INSERT OR IGNORE INTO catalog_associations VALUES (?,?,?,?)')
      .run(
        normalize(row.name),
        normalize(row.artist),
        row.track_id,
        row.selected_at,
      ).changes;
  }
  if (inserted) {
    bumpAssociationsRevision(db);
    bumpCatalogRevision(db);
  }
  return inserted;
}
