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
