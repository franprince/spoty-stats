import type { Database } from 'bun:sqlite';
import type { Coverage, Source } from '../../shared/types';
import { readRevisionState } from '../database';

const coverageCache = new WeakMap<Database, { key: string; value: Coverage }>();

function cloneCoverage(coverage: Coverage): Coverage {
  return {
    ...coverage,
    sources: coverage.sources.map((s) => ({ ...s })),
  };
}

export function getCoverage(db: Database): Coverage {
  const state = readRevisionState(db);
  const revisionText = state.revision ?? '';
  const key = `${revisionText}\0${state.revision_lineage ?? ''}`;
  const revision = Number(revisionText);
  const cached = coverageCache.get(db);
  if (cached && cached.key === key) return cloneCoverage(cached.value);

  const totals = db
    .query<{ observations: number; rejected: number }, []>(
      `
    SELECT (SELECT COUNT(*) FROM observations) AS observations,
      (SELECT COUNT(*) FROM rejected_records) AS rejected
  `,
    )
    .get()!;
  const reconciliationRows = db
    .query<{ status: string; count: number }, []>(
      'SELECT status, COUNT(*) AS count FROM reconciliation GROUP BY status',
    )
    .all();
  let reconciled = 0;
  let review = 0;
  for (const row of reconciliationRows) {
    if (row.status === 'review') review += row.count;
    else reconciled += row.count;
  }

  const sourceRows = db
    .query<{ source: Source; count: number; first: number; last: number }, []>(
      `
    SELECT source,COUNT(*) AS count,MIN(occurred_at) AS first,MAX(occurred_at) AS last FROM effective_events GROUP BY source
  `,
    )
    .all();
  let effective = 0;
  let firstMs: number | null = null;
  let lastMs: number | null = null;
  for (const s of sourceRows) {
    effective += s.count;
    if (firstMs === null || s.first < firstMs) firstMs = s.first;
    if (lastMs === null || s.last > lastMs) lastMs = s.last;
  }

  const value: Coverage = {
    observations: totals.observations,
    effective,
    first: firstMs === null ? null : new Date(firstMs).toISOString(),
    last: lastMs === null ? null : new Date(lastMs).toISOString(),
    reconciled,
    review,
    rejected: totals.rejected,
    sources: sourceRows.map((s) => ({
      ...s,
      first: new Date(s.first).toISOString(),
      last: new Date(s.last).toISOString(),
    })),
    revision,
  };
  coverageCache.set(db, { key, value });
  return cloneCoverage(value);
}
