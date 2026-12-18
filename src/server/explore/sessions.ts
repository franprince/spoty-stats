import type { Filters, Observation } from '../../shared/types';
import type { InsightEntity } from '../../shared/insights';
import type {
  EstimatedSession,
  ExploreSessions,
  SessionOpener,
  SessionSummary,
} from '../../shared/explore';
import { normalize } from '../importer';
import type { Analytics } from './shared';
import { summarizeAlbumRuns } from './album-runs';

export type ExploreData = ReturnType<Analytics['exploreData']>;

/** The same 30 minutes Insights allows between adjacent events. */
export const SESSION_GAP_MS = 30 * 60000;
const OPENER_MINIMUM_EVENTS = 3;
const OPENER_MINIMUM_SESSIONS = 2;
const MINUTE = 60000;
const lengths = [
  { label: 'Under 15 min', below: 15 * MINUTE },
  { label: '15–30 min', below: 30 * MINUTE },
  { label: '30–60 min', below: 60 * MINUTE },
  { label: '1–2 hours', below: 120 * MINUTE },
  { label: '2–4 hours', below: 240 * MINUTE },
  { label: '4 hours or more', below: Infinity },
];

/** Only an end timestamp with measured time yields a start. */
export const startDerived = (row: Observation) =>
  row.timestamp_kind === 'end' && row.ms_played !== null;
export const startOf = (row: Observation) =>
  startDerived(row) ? row.occurred_at - row.ms_played! : row.occurred_at;

/**
 * Group counted events, in timestamp order, into estimated sessions.
 *
 * A session is a claim about continuity in time, not about which event
 * followed which, so only counted events and the time rule decide it: an event
 * joins the previous counted event's session when it starts at most 30 minutes
 * after that event's timestamp, using its derived start or, when none can be
 * derived, its own timestamp. Events left out by exclusions or filters are not
 * seen: they neither end a session nor add to it, and a long left-out stretch
 * splits a session only through the gap it leaves. Tied timestamps stay
 * together (their gap is never positive); only order-dependent claims treat
 * them as unknown. A change of content type or timestamp convention between
 * consecutive counted events still ends the session.
 */
export function estimatedSessions(rows: Observation[]) {
  const sessions: Observation[][] = [];
  let current: Observation[] | null = null;
  let previous: Observation | null = null;
  for (const row of rows) {
    if (
      current &&
      previous &&
      row.content_type === previous.content_type &&
      row.timestamp_kind === previous.timestamp_kind &&
      startOf(row) - previous.occurred_at <= SESSION_GAP_MS
    )
      current.push(row);
    else {
      current = [row];
      sessions.push(current);
    }
    previous = row;
  }
  return sessions;
}

/** Events sharing a session's earliest timestamp have no knowable order. */
export const firstEventKnown = (rows: Observation[]) =>
  rows.length < 2 || rows[1].occurred_at !== rows[0].occurred_at;
/** The earliest start among the events that share the earliest timestamp. */
export function openingEvent(rows: Observation[]) {
  let opening = rows[0];
  for (
    let i = 1;
    i < rows.length && rows[i].occurred_at === rows[0].occurred_at;
    i++
  )
    if (startOf(rows[i]) < startOf(opening)) opening = rows[i];
  return opening;
}

function quickselect(values: number[], k: number): number {
  let left = 0;
  let right = values.length - 1;
  while (left < right) {
    const mid = (left + right) >> 1;
    if (values[mid] < values[left]) {
      const tmp = values[left];
      values[left] = values[mid];
      values[mid] = tmp;
    }
    if (values[right] < values[left]) {
      const tmp = values[left];
      values[left] = values[right];
      values[right] = tmp;
    }
    if (values[right] < values[mid]) {
      const tmp = values[mid];
      values[mid] = values[right];
      values[right] = tmp;
    }
    const pivot = values[mid];
    let i = left - 1;
    let j = right + 1;
    for (;;) {
      do {
        i++;
      } while (values[i] < pivot);
      do {
        j--;
      } while (values[j] > pivot);
      if (i >= j) break;
      const tmp = values[i];
      values[i] = values[j];
      values[j] = tmp;
    }
    if (k <= j) right = j;
    else left = j + 1;
  }
  return values[k];
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const middle = values.length >> 1;
  const upper = quickselect(values, middle);
  if (values.length % 2) return upper;
  let lower = values[0];
  for (let i = 1; i < middle; i++) {
    if (values[i] > lower) lower = values[i];
  }
  return (lower + upper) / 2;
}

function topK<T>(
  items: Iterable<T>,
  k: number,
  compare: (a: T, b: T) => number,
  include?: (item: T) => boolean,
): T[] {
  if (k <= 0) return [];
  const result: T[] = [];
  for (const item of items) {
    if (include && !include(item)) continue;
    if (result.length === k && compare(item, result[k - 1]) >= 0) continue;
    let pos = result.length;
    if (pos < k) result.push(item);
    else pos = k - 1;
    while (pos > 0 && compare(item, result[pos - 1]) < 0) {
      result[pos] = result[pos - 1];
      pos--;
    }
    result[pos] = item;
  }
  return result;
}

const openerKey = (entity: InsightEntity) =>
  `${entity.content_type}\0${entity.key}`;
const identity = (entity: InsightEntity) =>
  JSON.stringify([entity.content_type, entity.key]);
const byCount = (a: SessionOpener, b: SessionOpener) =>
  b.count - a.count ||
  a.entity.name.localeCompare(b.entity.name) ||
  identity(a.entity).localeCompare(identity(b.entity));

export function summarizeSessions(
  data: ExploreData,
  groups: Observation[][],
): SessionSummary {
  const names = new Map<string, boolean>();
  const knownArtist = (row: Observation) => {
    let known = names.get(row.artist);
    if (known === undefined) {
      const name = normalize(row.artist);
      known = !!name && name !== 'unidentified artist';
      names.set(row.artist, known);
    }
    return known;
  };
  const artistEntity = (row: Observation): InsightEntity => {
    const artist = data.resolveArtist(row);
    return {
      key: artist.key,
      name: artist.name,
      artist: artist.name,
      uri: null,
      content_type: row.content_type,
    };
  };
  const trackEntity = (row: Observation): InsightEntity => {
    const key = data.keyForTrack(row);
    return {
      key,
      name: row.title,
      artist: row.artist,
      uri: row.uri ? key : null,
      content_type: row.content_type,
    };
  };
  const add = (map: Map<string, SessionOpener>, entity: InsightEntity) => {
    const key = openerKey(entity);
    const item = map.get(key);
    if (item) {
      item.count++;
    } else {
      map.set(key, { entity, count: 1 });
    }
  };

  const measured: {
    rows: Observation[];
    ms: number;
    events: number;
    start: number;
  }[] = [];
  const sizes: number[] = [];
  const times: number[] = [];
  let totalEvents = 0;
  let totalMeasuredMs = 0;
  const buckets = lengths.map(({ label }) => ({ label, count: 0 }));
  const startHours = Array<number>(24).fill(0);
  const openingArtists = new Map<string, SessionOpener>();
  const openingTracks = new Map<string, SessionOpener>();
  let eligible = 0;
  let undetermined = 0;
  for (const rows of groups) {
    let ms = 0;
    let events = 0;
    for (const row of rows) {
      if (row.ms_played === null) continue;
      ms += row.ms_played;
      events++;
    }
    sizes.push(rows.length);
    totalEvents += rows.length;
    const start = startOf(openingEvent(rows));
    if (events) {
      measured.push({ rows, ms, events, start });
      times.push(ms);
      totalMeasuredMs += ms;
      buckets[lengths.findIndex((bucket) => ms < bucket.below)].count++;
    }
    startHours[data.local(start).hour]++;
    if (rows.length < OPENER_MINIMUM_EVENTS) continue;
    // A shared earliest timestamp leaves the first event unknown: such a
    // session is in neither the opener ranking nor its denominator.
    if (!firstEventKnown(rows)) {
      undetermined++;
      continue;
    }
    eligible++;
    if (knownArtist(rows[0])) add(openingArtists, artistEntity(rows[0]));
    add(openingTracks, trackEntity(rows[0]));
  }
  const openers = (map: Map<string, SessionOpener>) =>
    topK(
      map.values(),
      8,
      byCount,
      (item) => item.count >= OPENER_MINIMUM_SESSIONS,
    );
  const longest = topK(
    measured,
    8,
    (a, b) => b.ms - a.ms || b.rows.length - a.rows.length || a.start - b.start,
  ).map(({ rows, ms, events, start }): EstimatedSession => {
    const artists = new Map<string, SessionOpener>();
    for (const row of rows)
      if (knownArtist(row)) add(artists, artistEntity(row));
    const opening = openingEvent(rows);
    return {
      start: new Date(start).toISOString(),
      start_derived: startDerived(opening),
      day: data.local(start).day,
      events: rows.length,
      measured_ms: ms,
      measured_events: events,
      artists: topK(artists.values(), 3, byCount),
    };
  });
  return {
    gap_minutes: SESSION_GAP_MS / MINUTE,
    events: data.rows.length,
    sessions: groups.length,
    measured_sessions: measured.length,
    median_measured_ms: median(times),
    average_measured_ms: times.length ? totalMeasuredMs / times.length : null,
    median_events: median(sizes),
    average_events: sizes.length ? totalEvents / sizes.length : null,
    lengths: buckets,
    start_hours: startHours,
    longest,
    openers: {
      minimum_events: OPENER_MINIMUM_EVENTS,
      minimum_sessions: OPENER_MINIMUM_SESSIONS,
      eligible_sessions: eligible,
      undetermined_sessions: undetermined,
      artists: openers(openingArtists),
      tracks: openers(openingTracks),
    },
  };
}

export function sessions(
  analytics: Analytics,
  filters: Filters,
): ExploreSessions {
  const data = analytics.exploreData(filters);
  const groups = estimatedSessions(data.rows);
  return {
    period: { from: data.from, to: data.to },
    sessions: summarizeSessions(data, groups),
    album_runs: summarizeAlbumRuns(data, groups),
  };
}
