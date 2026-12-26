import type { Database } from 'bun:sqlite';
import { bumpRevision } from '../database';

const COVERED_REASON =
  'Provisional API observation falls within an imported export interval for this content type.';

export const RECONCILE_MATCHED_SQL = `
  INSERT INTO reconciliation
  WITH standard_keys AS (
    SELECT DISTINCT match_key FROM observations WHERE source='standard'
  ), extended AS (
    SELECT id, match_key, ROW_NUMBER() OVER(PARTITION BY match_key ORDER BY occurred_at,id) AS n
    FROM observations
    WHERE source='extended' AND match_key IN (SELECT match_key FROM standard_keys)
  ), standard AS (
    SELECT id, match_key, ROW_NUMBER() OVER(PARTITION BY match_key ORDER BY occurred_at,id) AS n
    FROM observations WHERE source='standard'
  )
  SELECT s.id,'matched',e.id,'Same credited names, UTC end minute and measured duration; matched one-to-one.'
  FROM standard s JOIN extended e ON s.match_key=e.match_key AND s.n=e.n
`;

export const RECONCILE_REVIEW_SQL = `
  INSERT OR IGNORE INTO reconciliation
  SELECT s.id,'review',NULL,'An extended observation has the same names and end minute; duration or multiplicity differs.'
  FROM observations s
  WHERE s.source='standard'
    AND NOT EXISTS (SELECT 1 FROM reconciliation rec WHERE rec.observation_id=s.id)
    AND EXISTS (
      SELECT 1 FROM observations e WHERE e.source='extended' AND e.identity_key=s.identity_key
    )
`;

export const RECONCILE_COVERED_SQL = `
  INSERT OR IGNORE INTO reconciliation
  SELECT r.id,'covered',NULL,'${COVERED_REASON}'
  FROM observations r WHERE r.source='recent' AND EXISTS (
    SELECT 1 FROM import_coverage coverage
    WHERE coverage.content_type=r.content_type
      AND r.occurred_at BETWEEN coverage.first_occurred_at AND coverage.last_occurred_at
  )
`;

/** Only cross-source matches suppress observations. Repeated listens within a source survive. */
export function reconcile(db: Database) {
  db.run(`
    DELETE FROM reconciliation;
    ${RECONCILE_MATCHED_SQL};
    ${RECONCILE_REVIEW_SQL};
    ${RECONCILE_COVERED_SQL};
  `);
  bumpRevision(db);
}

/** Incrementally mark newly inserted recent observations covered by existing export intervals. */
export function reconcileRecent(
  db: Database,
  observationIds: readonly string[],
) {
  if (observationIds.length > 0) {
    const insertCovered = db.query<unknown, [string]>(`
      INSERT OR IGNORE INTO reconciliation
      SELECT r.id,'covered',NULL,'${COVERED_REASON}'
      FROM observations r
      WHERE r.id=? AND r.source='recent' AND EXISTS (
        SELECT 1 FROM import_coverage coverage
        WHERE coverage.content_type=r.content_type
          AND r.occurred_at BETWEEN coverage.first_occurred_at AND coverage.last_occurred_at
      )
    `);
    for (const id of observationIds) insertCovered.run(id);
  }
  bumpRevision(db);
}
