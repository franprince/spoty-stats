import type { Database } from 'bun:sqlite';
import type { Coverage, Observation, Source } from '../../shared/types';

export type CoverageOptions = {
  effectiveEvents?: readonly Pick<Observation, 'source' | 'occurred_at'>[];
  reconciliation?: { reconciled: number; review: number };
};

const coverageCache = new WeakMap<Database, { key: string; value: Coverage }>();

function readRevisionStamp(db: Database): { key: string; revision: number } {
  const rows = db
    .query<{ key: string; value: string }, []>(
      "SELECT key,value FROM state WHERE key IN ('revision','revision_lineage')",
    )
    .all();
  let revision = '';
  let lineage = '';
  for (const row of rows) {
    if (row.key === 'revision') revision = row.value;
    else if (row.key === 'revision_lineage') lineage = row.value;
  }
  return { key: `${revision}\0${lineage}`, revision: Number(revision) };
}

function cloneCoverage(coverage: Coverage): Coverage {
  return {
    ...coverage,
    sources: coverage.sources.map((s) => ({ ...s })),
  };
}

export function readReconciliationCounts(db: Database): {
  reconciled: number;
  review: number;
} {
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
  return { reconciled, review };
}

function summarizeEffectiveEvents(
  events: readonly Pick<Observation, 'source' | 'occurred_at'>[],
) {
  const bySource = new Map<
    Source,
    { source: Source; count: number; first: number; last: number }
  >();
  for (let i = 0; i < events.length; i++) {
    const row = events[i];
    const ts = row.occurred_at;
    let entry = bySource.get(row.source);
    if (!entry) {
      entry = { source: row.source, count: 1, first: ts, last: ts };
      bySource.set(row.source, entry);
    } else {
      entry.count++;
      if (ts < entry.first) entry.first = ts;
      if (ts > entry.last) entry.last = ts;
    }
  }
  return [...bySource.values()].sort((a, b) =>
    a.source < b.source ? -1 : a.source > b.source ? 1 : 0,
  );
}

export function getCoverage(db: Database, options?: CoverageOptions): Coverage {
  const { key, revision } = readRevisionStamp(db);
  const cached = coverageCache.get(db);
  if (cached && cached.key === key) return cloneCoverage(cached.value);

  const { reconciled, review } =
    options?.reconciliation ?? readReconciliationCounts(db);

  let observations: number;
  let rejected: number;
  let sourceRows: {
    source: Source;
    count: number;
    first: number;
    last: number;
  }[];

  if (options?.effectiveEvents) {
    rejected = db
      .query<{ rejected: number }, []>(
        'SELECT COUNT(*) AS rejected FROM rejected_records',
      )
      .get()!.rejected;
    sourceRows = summarizeEffectiveEvents(options.effectiveEvents);
    observations = options.effectiveEvents.length + reconciled + review;
  } else {
    const totals = db
      .query<{ observations: number; rejected: number }, []>(
        `
    SELECT (SELECT COUNT(*) FROM observations) AS observations,
      (SELECT COUNT(*) FROM rejected_records) AS rejected
  `,
      )
      .get()!;
    observations = totals.observations;
    rejected = totals.rejected;
    sourceRows = db
      .query<
        { source: Source; count: number; first: number; last: number },
        []
      >(
        `
    SELECT source,COUNT(*) AS count,MIN(occurred_at) AS first,MAX(occurred_at) AS last FROM effective_events GROUP BY source
  `,
      )
      .all();
  }

  let effective = 0;
  let firstMs: number | null = null;
  let lastMs: number | null = null;
  for (const s of sourceRows) {
    effective += s.count;
    if (firstMs === null || s.first < firstMs) firstMs = s.first;
    if (lastMs === null || s.last > lastMs) lastMs = s.last;
  }

  const value: Coverage = {
    observations,
    effective,
    first: firstMs === null ? null : new Date(firstMs).toISOString(),
    last: lastMs === null ? null : new Date(lastMs).toISOString(),
    reconciled,
    review,
    rejected,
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
