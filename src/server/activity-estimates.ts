import type { Database } from 'bun:sqlite';
import type { Observation } from '../shared/types';

import { readReconciliationCounts } from './analytics/coverage';
import { exclusionMatcher, listExclusions } from './exclusions';

type IntervalEvent = Pick<Observation, 'id' | 'timestamp_kind' | 'occurred_at'>;
type StatisticalEvent = Pick<
  Observation,
  | 'id'
  | 'source'
  | 'content_type'
  | 'occurred_at'
  | 'timestamp_kind'
  | 'title'
  | 'artist'
  | 'album'
  | 'uri'
  | 'ms_played'
  | 'track_duration_ms'
  | 'skipped'
>;

type KindState = {
  hasLast: boolean;
  lastTs: number;
  lastDup: boolean;
  pendingId: string | null;
  pendingInterval: number;
};

function buildNeighborIntervalsUnsorted(events: IntervalEvent[]) {
  const intervals = new Map<string, number>();
  const endCounts = new Map<number, number>();
  const reportedCounts = new Map<number, number>();
  for (const row of events) {
    const counts = row.timestamp_kind === 'end' ? endCounts : reportedCounts;
    counts.set(row.occurred_at, (counts.get(row.occurred_at) ?? 0) + 1);
  }
  let prevEnd: IntervalEvent | undefined;
  let prevReported: IntervalEvent | undefined;
  for (const row of events) {
    const isEnd = row.timestamp_kind === 'end';
    const counts = isEnd ? endCounts : reportedCounts;
    const previous = isEnd ? prevEnd : prevReported;
    if (
      previous !== undefined &&
      row.occurred_at > previous.occurred_at &&
      counts.get(row.occurred_at) === 1 &&
      counts.get(previous.occurred_at) === 1
    ) {
      intervals.set(row.id, row.occurred_at - previous.occurred_at);
    }
    if (isEnd) prevEnd = row;
    else prevReported = row;
  }
  return intervals;
}

/** Estimate each event's elapsed time from its previous older same-kind event. */
export function buildNeighborIntervals(events: IntervalEvent[]) {
  const intervals = new Map<string, number>();
  const endState: KindState = {
    hasLast: false,
    lastTs: 0,
    lastDup: false,
    pendingId: null,
    pendingInterval: 0,
  };
  const reportedState: KindState = {
    hasLast: false,
    lastTs: 0,
    lastDup: false,
    pendingId: null,
    pendingInterval: 0,
  };
  for (const row of events) {
    const state = row.timestamp_kind === 'end' ? endState : reportedState;
    const ts = row.occurred_at;
    if (!state.hasLast) {
      state.hasLast = true;
      state.lastTs = ts;
      state.lastDup = false;
      state.pendingId = null;
      continue;
    }
    if (ts < state.lastTs) return buildNeighborIntervalsUnsorted(events);
    if (ts === state.lastTs) {
      state.pendingId = null;
      state.lastDup = true;
      continue;
    }
    if (state.pendingId !== null) {
      intervals.set(state.pendingId, state.pendingInterval);
      state.pendingId = null;
    }
    if (!state.lastDup) {
      state.pendingId = row.id;
      state.pendingInterval = ts - state.lastTs;
    }
    state.lastTs = ts;
    state.lastDup = false;
  }
  if (endState.pendingId !== null)
    intervals.set(endState.pendingId, endState.pendingInterval);
  if (reportedState.pendingId !== null)
    intervals.set(reportedState.pendingId, reportedState.pendingInterval);
  return intervals;
}

export type NeighborIntervalCache = Partial<
  Record<Observation['timestamp_kind'], number[]>
>;

const MIXED_KIND_SCAN_LIMIT = 64;

function lowerBoundEvents(
  events: readonly Pick<Observation, 'occurred_at'>[],
  target: number,
): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (events[mid].occurred_at < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function lowerBoundNumber(values: readonly number[], target: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (values[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function collectKindTimestamps(
  events: readonly Pick<Observation, 'timestamp_kind' | 'occurred_at'>[],
  kind: Observation['timestamp_kind'],
): number[] {
  const timestamps: number[] = [];
  for (let i = 0; i < events.length; i++) {
    if (events[i].timestamp_kind === kind) {
      timestamps.push(events[i].occurred_at);
    }
  }
  return timestamps;
}

function findNeighborIntervalInTimestamps(
  timestamps: readonly number[],
  occurredAt: number,
): number | null {
  if (timestamps.length < 2) return null;
  const lo = lowerBoundNumber(timestamps, occurredAt);
  if (lo >= timestamps.length || timestamps[lo] !== occurredAt) return null;
  if (lo + 1 < timestamps.length && timestamps[lo + 1] === occurredAt) {
    return null;
  }
  if (lo === 0) return null;
  const prevTs = timestamps[lo - 1];
  if (lo >= 2 && timestamps[lo - 2] === prevTs) return null;
  return occurredAt - prevTs;
}

/**
 * Find the neighbor interval for a single event against an occurred_at-sorted
 * archive without building a full-archive interval map. Matches
 * buildNeighborIntervals semantics exactly.
 */
export function findNeighborInterval(
  events: readonly Pick<Observation, 'timestamp_kind' | 'occurred_at'>[],
  row: Pick<Observation, 'timestamp_kind' | 'occurred_at'>,
  cache?: NeighborIntervalCache,
): number | null {
  if (events.length < 2) return null;
  const kind = row.timestamp_kind;
  const cached = cache?.[kind];
  if (cached !== undefined) {
    return findNeighborIntervalInTimestamps(cached, row.occurred_at);
  }
  const ts = row.occurred_at;
  const lo = lowerBoundEvents(events, ts);
  let sameTsCount = 0;
  let otherKindSeen = 0;
  for (let i = lo; i < events.length && events[i].occurred_at === ts; i++) {
    if (events[i].timestamp_kind === kind) {
      sameTsCount++;
      if (sameTsCount > 1) return null;
    } else if (
      cache !== undefined &&
      ++otherKindSeen >= MIXED_KIND_SCAN_LIMIT
    ) {
      const timestamps = collectKindTimestamps(events, kind);
      cache[kind] = timestamps;
      return findNeighborIntervalInTimestamps(timestamps, ts);
    }
  }
  if (sameTsCount !== 1 || lo === 0) return null;
  let prevIndex = -1;
  for (let j = lo - 1; j >= 0; j--) {
    if (events[j].timestamp_kind === kind) {
      prevIndex = j;
      break;
    }
    if (cache !== undefined && ++otherKindSeen >= MIXED_KIND_SCAN_LIMIT) {
      const timestamps = collectKindTimestamps(events, kind);
      cache[kind] = timestamps;
      return findNeighborIntervalInTimestamps(timestamps, ts);
    }
  }
  if (prevIndex === -1) return null;
  const prevTs = events[prevIndex].occurred_at;
  for (let k = prevIndex - 1; k >= 0 && events[k].occurred_at === prevTs; k--) {
    if (events[k].timestamp_kind === kind) return null;
    if (cache !== undefined && ++otherKindSeen >= MIXED_KIND_SCAN_LIMIT) {
      const timestamps = collectKindTimestamps(events, kind);
      cache[kind] = timestamps;
      return findNeighborIntervalInTimestamps(timestamps, ts);
    }
  }
  return ts - prevTs;
}

/** True when skip inference for this event may consult neighbor intervals. */
export function needsNeighborIntervalForSkip(
  row: Pick<
    Observation,
    'content_type' | 'skipped' | 'ms_played' | 'track_duration_ms'
  >,
) {
  return (
    row.content_type === 'music' &&
    row.skipped === null &&
    row.ms_played === null &&
    row.track_duration_ms !== null &&
    row.track_duration_ms > 0
  );
}

/** Explicit source skip flags win; otherwise infer skips only for music with a known duration. */
export function skippedMusicEventIds(
  events: StatisticalEvent[],
  intervals: Map<string, number>,
) {
  const skipped = new Set<string>();
  for (const row of events) {
    if (row.content_type !== 'music') continue;
    if (row.skipped !== null) {
      if (row.skipped === 1) skipped.add(row.id);
      continue;
    }
    const duration = row.track_duration_ms;
    if (duration === null || duration <= 0) continue;
    const listened =
      row.ms_played ??
      intervals.get(row.id) ??
      (row.source === 'recent' ? duration : null);
    if (listened === null) continue;
    if (Math.min(Math.max(0, listened), duration) / duration < 0.65)
      skipped.add(row.id);
  }
  return skipped;
}

export type ReconciliationCounts = ReturnType<typeof readReconciliationCounts>;

export type StatisticalEventsOptions = {
  exclusions?: ReturnType<typeof listExclusions>;
};

const BASE_EVENT_COLUMNS =
  'id,source,content_type,occurred_at,timestamp_kind,title,artist,album,uri,ms_played,track_duration_ms,skipped';
const PRECISION_EVENT_COLUMNS =
  'id,source,content_type,occurred_at,timestamp_kind,precision,title,artist,album,uri,ms_played,track_duration_ms,skipped';

/**
 * Load effective events ordered by occurred_at,id, querying observations directly
 * when the reconciliation table is empty.
 */
export function loadEffectiveEvents(
  db: Database,
  options: { includePrecision: true },
): { events: Observation[]; reconciliation: ReconciliationCounts };
export function loadEffectiveEvents(
  db: Database,
  options?: { includePrecision?: false },
): { events: StatisticalEvent[]; reconciliation: ReconciliationCounts };
export function loadEffectiveEvents(
  db: Database,
  options?: { includePrecision?: boolean },
): {
  events: StatisticalEvent[] | Observation[];
  reconciliation: ReconciliationCounts;
} {
  const reconciliation = readReconciliationCounts(db);
  const hasReconciliation =
    reconciliation.reconciled + reconciliation.review > 0;
  const columns = options?.includePrecision
    ? PRECISION_EVENT_COLUMNS
    : BASE_EVENT_COLUMNS;
  const table = hasReconciliation ? 'effective_events' : 'observations';
  const events = db
    .query<Observation, []>(
      `SELECT ${columns} FROM ${table} ORDER BY occurred_at,id`,
    )
    .all();
  return { events, reconciliation };
}

/** Compute skipped music event IDs, resolving neighbor intervals only when needed. */
export function computeSkippedMusicEventIds(
  events: StatisticalEvent[],
  getIntervals?: () => Map<string, number>,
) {
  const intervals = events.some(needsNeighborIntervalForSkip)
    ? getIntervals
      ? getIntervals()
      : buildNeighborIntervals(events)
    : new Map<string, number>();
  return skippedMusicEventIds(events, intervals);
}

/** Full effective events minus music skips and owner exclusions; timing anchors stay intact. */
export function statisticalEvents(
  db: Database,
  options?: StatisticalEventsOptions,
) {
  const { events } = loadEffectiveEvents(db);
  const skipped = computeSkippedMusicEventIds(events);
  const excluded = exclusionMatcher(options?.exclusions ?? listExclusions(db));
  return events.filter((row) => !skipped.has(row.id) && !excluded(row));
}
