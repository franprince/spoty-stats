import type { Database } from 'bun:sqlite';

/**
 * First and last effective event times. Each edge walks the date index and
 * stops at the first row, so the revision poll can afford it; MIN/MAX over the
 * view would scan the whole archive.
 */
export function recordedSpan(db: Database) {
  const edge = (order: 'ASC' | 'DESC') =>
    db
      .query<{ occurred_at: number }, []>(
        `SELECT occurred_at FROM effective_events ORDER BY occurred_at ${order} LIMIT 1`,
      )
      .get()?.occurred_at ?? null;
  return { first: edge('ASC'), last: edge('DESC') };
}
