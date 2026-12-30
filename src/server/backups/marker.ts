import type { Database } from 'bun:sqlite';
import { readRevisionState } from '../database';

/**
 * What "unchanged since the last backup" means. The archive revision covers
 * listening records and owner decisions that affect statistics; saved catalog
 * data and manual display editions move the catalog revision, era names and
 * artist origins move the stories revision, and life chapters move none of
 * them, so all four take part in the comparison.
 */
export function readBackupMarker(db: Database) {
  const state = readRevisionState(db);
  const chapters = db
    .query<{ n: number; latest: string }, []>(
      "SELECT COUNT(*) AS n, COALESCE(MAX(updated_at),'') AS latest FROM life_chapters",
    )
    .get()!;
  const revision = Number(state.revision);
  if (!Number.isSafeInteger(revision) || revision < 0)
    throw new Error('The archive revision is unreadable.');
  return {
    revision,
    marker: JSON.stringify([
      revision,
      state.revision_lineage ?? null,
      Number(state.catalog_revision),
      state.catalog_lineage ?? null,
      Number(state.stories_revision ?? 0),
      state.stories_lineage ?? null,
      chapters.n,
      chapters.latest,
    ]),
  };
}
