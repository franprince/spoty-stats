import type { Database } from 'bun:sqlite';
import type { Analytics } from './explore/shared';
import { createOnThisDay } from './on-this-day';
import { createMilestones } from './milestones';

/** The Moments page's two calculations, On this day and Milestones. Each is its own cached calculation. */
export function createHomePanels(
  db: Database,
  analytics: Analytics,
  clock: () => number = Date.now,
) {
  return {
    onThisDay: createOnThisDay(db, analytics, clock),
    milestones: createMilestones(db, analytics, clock),
  };
}
/** Paths whose answer follows today's local date whenever the request says so. */
export const homePanelPaths: readonly string[] = [
  '/api/on-this-day',
  '/api/milestones',
];
