import type { Database } from 'bun:sqlite';
import { bumpRevision } from '../database';

/** Only cross-source matches suppress observations. Repeated listens within a source survive. */
export function reconcile(db: Database) {
  db.exec(`
    DELETE FROM reconciliation;
    INSERT INTO reconciliation
    WITH extended AS (
      SELECT id, match_key, ROW_NUMBER() OVER(PARTITION BY match_key ORDER BY occurred_at,id) AS n
      FROM observations WHERE source='extended'
    ), standard AS (
      SELECT id, match_key, ROW_NUMBER() OVER(PARTITION BY match_key ORDER BY occurred_at,id) AS n
      FROM observations WHERE source='standard'
    )
    SELECT s.id,'matched',e.id,'Same credited names, UTC end minute and measured duration; matched one-to-one.'
    FROM standard s JOIN extended e ON s.match_key=e.match_key AND s.n=e.n;
    INSERT OR IGNORE INTO reconciliation
    SELECT s.id,'review',NULL,'An extended observation has the same names and end minute; duration or multiplicity differs.'
    FROM observations s WHERE s.source='standard' AND EXISTS (
      SELECT 1 FROM observations e WHERE e.source='extended' AND e.identity_key=s.identity_key
    );
    INSERT OR IGNORE INTO reconciliation
    SELECT r.id,'covered',NULL,'Provisional API observation falls within an imported export interval for this content type.'
    FROM observations r WHERE r.source='recent' AND EXISTS (
      SELECT 1 FROM (
        SELECT io.import_id,o.content_type,MIN(o.occurred_at) AS first,MAX(o.occurred_at) AS last
        FROM observations o JOIN import_observations io ON o.id=io.observation_id
        WHERE o.source IN ('extended','standard') GROUP BY io.import_id,o.content_type
      ) coverage WHERE coverage.content_type=r.content_type AND r.occurred_at BETWEEN coverage.first AND coverage.last
    );
  `);
  bumpRevision(db);
}
