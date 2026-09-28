import type { Database } from 'bun:sqlite';
import type { Observation } from '../shared/types';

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

/** Estimate each event's elapsed time from its previous older same-kind event. */
export function buildNeighborIntervals(events: IntervalEvent[]) {
  const intervals = new Map<string, number>();
  const timestampCounts = new Map<string, number>();
  const timestampKey = (row: IntervalEvent) =>
    `${row.timestamp_kind}:${row.occurred_at}`;
  for (const row of events) {
    const key = timestampKey(row);
    timestampCounts.set(key, (timestampCounts.get(key) ?? 0) + 1);
  }
  const previousByKind = new Map<
    IntervalEvent['timestamp_kind'],
    IntervalEvent
  >();
  for (const row of events) {
    const previous = previousByKind.get(row.timestamp_kind);
    if (
      previous !== undefined &&
      row.occurred_at > previous.occurred_at &&
      timestampCounts.get(timestampKey(row)) === 1 &&
      timestampCounts.get(timestampKey(previous)) === 1
    )
      intervals.set(row.id, row.occurred_at - previous.occurred_at);
    previousByKind.set(row.timestamp_kind, row);
  }
  return intervals;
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

/** Full effective events minus music skips and owner exclusions; timing anchors stay intact. */
export function statisticalEvents(db: Database) {
  const events = db
    .query<StatisticalEvent, []>(
      'SELECT id,source,content_type,occurred_at,timestamp_kind,title,artist,album,uri,ms_played,track_duration_ms,skipped FROM effective_events ORDER BY occurred_at,id',
    )
    .all();
  const skipped = skippedMusicEventIds(events, buildNeighborIntervals(events));
  const excluded = exclusionMatcher(listExclusions(db));
  return events.filter((row) => !skipped.has(row.id) && !excluded(row));
}
