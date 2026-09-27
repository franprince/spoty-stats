import type { Database } from 'bun:sqlite';
import type { Coverage, Source } from '../../shared/types';
import { readState } from '../database';

export function getCoverage(db: Database): Coverage {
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
      `
    SELECT (SELECT COUNT(*) FROM observations) AS observations,
      COUNT(*) AS effective,MIN(occurred_at) AS first,MAX(occurred_at) AS last,
      (SELECT COUNT(*) FROM reconciliation WHERE status!='review') AS reconciled,
      (SELECT COUNT(*) FROM reconciliation WHERE status='review') AS review,
      (SELECT COUNT(*) FROM rejected_records) AS rejected FROM effective_events
  `,
    )
    .get()!;
  const sources = db
    .query<{ source: Source; count: number; first: number; last: number }, []>(
      `
    SELECT source,COUNT(*) AS count,MIN(occurred_at) AS first,MAX(occurred_at) AS last FROM effective_events GROUP BY source
  `,
    )
    .all();
  return {
    ...counts,
    first: counts.first === null ? null : new Date(counts.first).toISOString(),
    last: counts.last === null ? null : new Date(counts.last).toISOString(),
    sources: sources.map((s) => ({
      ...s,
      first: new Date(s.first).toISOString(),
      last: new Date(s.last).toISOString(),
    })),
    revision: Number(readState(db, 'revision')),
  };
}
