import type { Database } from 'bun:sqlite';
import type { Analytics } from './explore/shared';
import { createOnThisDay } from './on-this-day';

/** Home's secondary panels. Each is its own cached calculation. */
export function createHomePanels(
  db: Database,
  analytics: Analytics,
  clock: () => number = Date.now,
) {
  return { onThisDay: createOnThisDay(db, analytics, clock) };
}
/** Paths whose answer follows today's local date whenever the request says so. */
export const homePanelPaths: readonly string[] = ['/api/on-this-day'];
