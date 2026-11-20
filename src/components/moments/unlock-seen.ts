import type { Milestone } from '../../shared/milestones';
import { tierOf } from '../motion/certification';

/** At most this many unlocks are celebrated on one visit. */
export const QUEUE_MAX = 3;

/** The storage key of the milestones already seen for one kind of content. */
export const seenKey = (content: string) =>
  `spotystats-milestones-seen:${content}`;

// Ids that storage refused to keep (a private window, a full quota), so a
// later read in the same page load still knows them and never celebrates
// them twice. Only failures land here, never a successful write.
const seenInMemory = new Map<string, Set<string>>();

/** The stored ids: null when absent or not an array of strings. Throws when
 * storage does. */
function stored(content: string): string[] | null {
  const raw = localStorage.getItem(seenKey(content));
  if (raw === null) return null;
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) &&
      value.every((id): id is string => typeof id === 'string')
      ? value
      : null;
  } catch {
    return null;
  }
}

/**
 * The milestones seen before, or null for a first run: no key yet, a value
 * that is not an array of strings, or storage that cannot be read. Ids kept
 * in memory after a failed write are added in. Never throws.
 */
export function readSeen(content: string): Set<string> | null {
  const remembered = seenInMemory.get(content);
  let ids: string[] | null = null;
  try {
    ids = stored(content);
  } catch {
    // Blocked storage: answer from memory alone.
  }
  if (ids === null && !remembered) return null;
  return new Set([...(ids ?? []), ...(remembered ?? [])]);
}

/** Add ids to the seen set, keeping every id already there. Never throws. */
export function writeSeen(content: string, ids: Iterable<string>): void {
  const remembered = seenInMemory.get(content) ?? [];
  let before: string[] | null;
  try {
    before = stored(content);
  } catch {
    // Writing now could drop ids that could not be read, so keep to memory.
    seenInMemory.set(content, new Set([...remembered, ...ids]));
    return;
  }
  const next = new Set([...(before ?? []), ...remembered, ...ids]);
  try {
    localStorage.setItem(seenKey(content), JSON.stringify([...next]));
  } catch {
    seenInMemory.set(content, next);
  }
}

// This session's new milestones, kept for the visit: they keep their New
// pill in Milestones, and its arrival stays still, across tabs and periods.
const freshKey = (content: string) => `spotystats-milestones-fresh:${content}`;

/** This session's newly celebrated milestones. Never throws. */
export function readFresh(content: string): string[] {
  try {
    const value: unknown = JSON.parse(
      sessionStorage.getItem(freshKey(content)) ?? '[]',
    );
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === 'string')
      : [];
  } catch {
    return [];
  }
}

/** Add ids to this session's new milestones. Never throws. */
export function writeFresh(content: string, ids: string[]) {
  try {
    sessionStorage.setItem(
      freshKey(content),
      JSON.stringify([...new Set([...readFresh(content), ...ids])]),
    );
  } catch {
    /* The pills last for this mount only. */
  }
}

/** How strongly an unlock leads: gold, the Nth listen, silver, hours, bronze. */
export function unlockRank(item: Milestone): number {
  const tier = tierOf(item);
  if (tier === 'gold') return 5;
  if (item.kind === 'listens') return 4;
  if (tier === 'silver') return 3;
  if (item.kind === 'hours') return 2;
  return 1;
}

/**
 * What to celebrate on this visit. A first run (`seen` null) celebrates
 * nothing and seeds every reached id. Later, of the milestones not seen yet,
 * the `QUEUE_MAX` newest are queued, strongest first and then newest, and
 * the rest are seeded silently, as after a big import.
 */
export function planUnlocks(
  reached: Milestone[],
  seen: Set<string> | null,
): { queue: Milestone[]; seed: string[] } {
  if (seen === null) return { queue: [], seed: reached.map((item) => item.id) };
  const fresh = reached.filter((item) => !seen.has(item.id));
  const newest = [...fresh]
    .sort((a, b) => b.day.localeCompare(a.day))
    .slice(0, QUEUE_MAX);
  const queued = new Set(newest);
  return {
    queue: newest.sort(
      (a, b) => unlockRank(b) - unlockRank(a) || b.day.localeCompare(a.day),
    ),
    seed: fresh.filter((item) => !queued.has(item)).map((item) => item.id),
  };
}

/** Gold, silver and archive marks play the whole moment; bronze and songs
 * open as the still card. */
export function fullShow(item: Milestone): boolean {
  return item.kind !== 'song' && tierOf(item) !== 'bronze';
}
