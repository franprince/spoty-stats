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

/** Same hop limit as the Insights pairings, repeat runs and boomerangs. */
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
 * Group counted events into estimated sessions, in archive order.
 *
 * The edge rules are the Insights adjacency rules: both events are counted and
 * consecutive in the archive (owner-excluded and filtered-out events end a
 * session and never bridge one; rule-skipped music is absent from the archive),
 * share a content type and timestamp convention, and neither belongs to a tied
 * timestamp group. Only the gap differs: it runs from the earlier event's
 * timestamp to the later event's derived start, or to its timestamp when no
 * start can be derived.
 */
export function estimatedSessions(data: ExploreData) {
  const archive = data.insightArchive;
  const counted = new Set<string>();
  for (const row of data.rows) counted.add(row.id);
  const sessions: Observation[][] = [];
  let current: Observation[] | null = null;
  let tied = 0;
  for (let i = 0; i < archive.length; i++) {
    const row = archive[i];
    if (!counted.has(row.id)) {
      current = null;
      continue;
    }
    const previous = archive[i - 1];
    // Equal timestamps cannot establish order, so such events stand alone.
    const rowTied =
      previous?.occurred_at === row.occurred_at ||
      archive[i + 1]?.occurred_at === row.occurred_at;
    if (rowTied) tied++;
    if (
      current &&
      !rowTied &&
      archive[i - 2]?.occurred_at !== previous.occurred_at &&
      row.content_type === previous.content_type &&
      row.timestamp_kind === previous.timestamp_kind &&
      startOf(row) - previous.occurred_at <= SESSION_GAP_MS
    )
      current.push(row);
    else {
      current = [row];
      sessions.push(current);
    }
  }
  return { sessions, tied };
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
  tied: number,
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
    startHours[data.local(startOf(rows[0])).hour]++;
    if (rows.length >= OPENER_MINIMUM_EVENTS) {
      eligible++;
      if (knownArtist(rows[0])) add(openingArtists, artistEntity(rows[0]));
      add(openingTracks, trackEntity(rows[0]));
    }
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
        startOf(a.rows[0]) - startOf(b.rows[0]),
    )
    .slice(0, 8)
    .map(({ rows, ms, events }): EstimatedSession => {
      const artists = new Map<string, SessionOpener>();
      for (const row of rows)
        if (knownArtist(row)) add(artists, artistEntity(row));
      const start = startOf(rows[0]);
      return {
        start: new Date(start).toISOString(),
        start_derived: startDerived(rows[0]),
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
    tied_events: tied,
    lengths: buckets,
    start_hours: startHours,
    longest,
    openers: {
      minimum_events: OPENER_MINIMUM_EVENTS,
      minimum_sessions: OPENER_MINIMUM_SESSIONS,
      eligible_sessions: eligible,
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
  const { sessions: groups, tied } = estimatedSessions(data);
  return {
    sessions: summarizeSessions(data, groups, tied),
    album_runs: summarizeAlbumRuns(data, groups),
  };
}
