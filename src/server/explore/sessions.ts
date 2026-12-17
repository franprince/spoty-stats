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

function median(sorted: number[]) {
  if (!sorted.length) return null;
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}
const average = (values: number[]) =>
  values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : null;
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
    const key = identity(entity);
    const item = map.get(key) ?? { entity, count: 0 };
    item.count++;
    map.set(key, item);
  };

  const measured: { rows: Observation[]; ms: number; events: number }[] = [];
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
    if (events) {
      measured.push({ rows, ms, events });
      buckets[lengths.findIndex((bucket) => ms < bucket.below)].count++;
    }
    startHours[data.local(startOf(openingEvent(rows))).hour]++;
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
    [...map.values()]
      .filter((item) => item.count >= OPENER_MINIMUM_SESSIONS)
      .sort(byCount)
      .slice(0, 8);
  const longest = measured
    .slice()
    .sort(
      (a, b) =>
        b.ms - a.ms ||
        b.rows.length - a.rows.length ||
        startOf(openingEvent(a.rows)) - startOf(openingEvent(b.rows)),
    )
    .slice(0, 8)
    .map(({ rows, ms, events }): EstimatedSession => {
      const artists = new Map<string, SessionOpener>();
      for (const row of rows)
        if (knownArtist(row)) add(artists, artistEntity(row));
      const opening = openingEvent(rows);
      const start = startOf(opening);
      return {
        start: new Date(start).toISOString(),
        start_derived: startDerived(opening),
        day: data.local(start).day,
        events: rows.length,
        measured_ms: ms,
        measured_events: events,
        artists: [...artists.values()].sort(byCount).slice(0, 3),
      };
    });
  const sizes = groups.map((rows) => rows.length).sort((a, b) => a - b);
  const times = measured.map((item) => item.ms).sort((a, b) => a - b);
  return {
    gap_minutes: SESSION_GAP_MS / MINUTE,
    events: data.rows.length,
    sessions: groups.length,
    measured_sessions: measured.length,
    median_measured_ms: median(times),
    average_measured_ms: average(times),
    median_events: median(sizes),
    average_events: average(sizes),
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
