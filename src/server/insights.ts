import type { Observation } from '../shared/types';
import type {
  ArtistCount,
  InsightEntity,
  ListeningInsights,
} from '../shared/insights';
import { normalize } from './importer';
import { createPatternCollector } from './patterns';

const DAY = 86400000;
const NEARBY = 30 * 60000;
export const trackKey = (row: Observation, normalizeName = normalize) =>
  row.uri ||
  `local:${row.content_type}:${normalizeName(row.artist)}:${normalizeName(row.title)}`;
const entityOrder = (a: InsightEntity, b: InsightEntity) =>
  a.name.localeCompare(b.name) ||
  a.content_type.localeCompare(b.content_type) ||
  a.key.localeCompare(b.key);
function topArtists(map: Map<string, ArtistCount>, limit = 3) {
  return [...map.values()]
    .sort((a, b) => b.count - a.count || entityOrder(a.entity, b.entity))
    .slice(0, limit);
}

/** Rows and archive must be in source timestamp/id order. This never changes observations. */
export function buildInsights(
  archive: Observation[],
  rows: Observation[],
  local: (timestamp: number) => { day: string; hour: number },
  resolveTrack?: (row: Observation) => string,
  resolveArtist?: (row: Observation) => { key: string; name: string },
  excludedIds?: ReadonlySet<string>,
): ListeningInsights {
  // Credited names repeat heavily in a personal archive. Normalize each distinct
  // string once per calculation, keeping the exact existing identity semantics.
  const names = new Map<string, string>();
  const norm = (value: string) => {
    let normalized = names.get(value);
    if (normalized === undefined) {
      normalized = normalize(value);
      names.set(value, normalized);
    }
    return normalized;
  };
  const keyForTrack =
    resolveTrack ?? ((row: Observation) => trackKey(row, norm));
  const trackIdentity = (row: Observation) =>
    JSON.stringify([row.content_type, keyForTrack(row)]);
  const artistFor =
    resolveArtist ??
    ((row: Observation) => ({ key: norm(row.artist), name: row.artist }));
  const artistIdentity = (row: Observation) =>
    JSON.stringify([row.content_type, artistFor(row).key]);
  const knownArtist = (row: Observation) =>
    !!norm(row.artist) && norm(row.artist) !== 'unidentified artist';
  const entity = (row: Observation, artist = false): InsightEntity => ({
    key: artist ? artistFor(row).key : keyForTrack(row),
    name: artist ? artistFor(row).name : row.title,
    artist: artist ? artistFor(row).name : row.artist,
    uri: artist || !row.uri ? null : keyForTrack(row),
    content_type: row.content_type,
  });
  const addArtist = (map: Map<string, ArtistCount>, row: Observation) => {
    if (!knownArtist(row)) return;
    const key = artistIdentity(row);
    const item = map.get(key) || { entity: entity(row, true), count: 0 };
    item.count++;
    map.set(key, item);
  };
  const selected = new Set(rows.map((row) => row.id));
  const heatmap = Array.from({ length: 168 }, (_, i) => ({
    weekday: Math.floor(i / 24),
    hour: i % 24,
    count: 0,
    artists: new Map<string, ArtistCount>(),
  }));
  const dayparts = [
    { name: 'After midnight', hours: '00:00–05:59' },
    { name: 'Morning', hours: '06:00–11:59' },
    { name: 'Afternoon', hours: '12:00–17:59' },
    { name: 'Evening', hours: '18:00–23:59' },
  ].map((part) => ({
    ...part,
    count: 0,
    artists: new Map<string, ArtistCount>(),
  }));
  const artists = new Map<string, ArtistCount>();
  const tracks = new Map<string, number>();
  const days = new Map<string, number>();
  const months = new Map<
    string,
    {
      month: string;
      count: number;
      first_observed_tracks: number;
      first_observed_artists: number;
      artists: Map<string, ArtistCount>;
    }
  >();
  const depth = new Map<
    string,
    {
      entity: InsightEntity;
      count: number;
      tracks: Map<string, { entity: InsightEntity; count: number }>;
      months: Set<string>;
    }
  >();
  let measuredEvents = 0;
  let measuredMs = 0;
  const patterns = createPatternCollector();
  for (const row of rows) {
    const { day, hour } = local(row.occurred_at);
    patterns.observe(
      row.content_type,
      knownArtist(row) ? entity(row, true) : null,
      day,
      hour,
    );
    const weekday = (new Date(day + 'T12:00:00Z').getUTCDay() + 6) % 7;
    const cell = heatmap[weekday * 24 + hour];
    cell.count++;
    addArtist(cell.artists, row);
    const part = dayparts[Math.floor(hour / 6)];
    part.count++;
    addArtist(part.artists, row);
    addArtist(artists, row);
    const key = trackIdentity(row);
    tracks.set(key, (tracks.get(key) || 0) + 1);
    days.set(day, (days.get(day) || 0) + 1);
    const monthKey = day.slice(0, 7);
    const month = months.get(monthKey) || {
      month: monthKey,
      count: 0,
      first_observed_tracks: 0,
      first_observed_artists: 0,
      artists: new Map<string, ArtistCount>(),
    };
    month.count++;
    addArtist(month.artists, row);
    months.set(monthKey, month);
    if (row.ms_played !== null) {
      measuredEvents++;
      measuredMs += row.ms_played;
    }
    if (knownArtist(row)) {
      const artistKey = artistIdentity(row);
      const item = depth.get(artistKey) || {
        entity: entity(row, true),
        count: 0,
        tracks: new Map<string, { entity: InsightEntity; count: number }>(),
        months: new Set<string>(),
      };
      item.count++;
      item.months.add(monthKey);
      const track = item.tracks.get(key) || { entity: entity(row), count: 0 };
      track.count++;
      item.tracks.set(key, track);
      depth.set(artistKey, item);
    }
  }

  const seenArtists = new Set<string>();
  const lastTrack = new Map<string, Observation>();
  const connections = new Map<
    string,
    {
      left: InsightEntity;
      right: InsightEntity;
      count: number;
      days: Set<string>;
    }
  >();
  const rediscoveries: ListeningInsights['rediscoveries'] = [];
  const runs: ListeningInsights['repeat_runs'] = [];
  let run: ListeningInsights['repeat_runs'][number] | null = null;
  let connectedTransitions = 0;
  let firstObservedTracks = 0;
  const flushRun = () => {
    if (run && run.count >= 2) runs.push(run);
    run = null;
  };
  for (let i = 0; i < archive.length; i++) {
    const row = archive[i];
    if (excludedIds?.has(row.id)) {
      flushRun();
      patterns.edge(null, null, '');
      continue;
    }
    const key = trackIdentity(row);
    const artistKey = artistIdentity(row);
    const previousTrack = lastTrack.get(key);
    if (selected.has(row.id)) {
      const { day } = local(row.occurred_at);
      const month = months.get(day.slice(0, 7))!;
      if (!previousTrack) {
        month.first_observed_tracks++;
        firstObservedTracks++;
      } else if (row.occurred_at - previousTrack.occurred_at >= 30 * DAY) {
        rediscoveries.push({
          entity: entity(row),
          gap_days: Math.floor(
            (row.occurred_at - previousTrack.occurred_at) / DAY,
          ),
          previous: local(previousTrack.occurred_at).day,
          returned: day,
        });
      }
      if (knownArtist(row) && !seenArtists.has(artistKey))
        month.first_observed_artists++;

      const previous = archive[i - 1];
      // Equal timestamps cannot establish order. Exclude edges touching either
      // member of a tied timestamp group, including its first/last boundary.
      const ordered =
        previous &&
        previous.occurred_at < row.occurred_at &&
        archive[i - 2]?.occurred_at !== previous.occurred_at &&
        archive[i + 1]?.occurred_at !== row.occurred_at;
      const adjacent =
        ordered &&
        selected.has(previous.id) &&
        row.content_type === previous.content_type &&
        row.timestamp_kind === previous.timestamp_kind &&
        row.occurred_at - previous.occurred_at <= NEARBY;
      patterns.edge(
        adjacent && knownArtist(previous) ? entity(previous, true) : null,
        adjacent && knownArtist(row) ? entity(row, true) : null,
        day,
      );
      if (
        adjacent &&
        knownArtist(row) &&
        knownArtist(previous) &&
        artistIdentity(previous) !== artistKey
      ) {
        const orderedPair = [entity(previous, true), entity(row, true)].sort(
          (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
        );
        const pairKey = JSON.stringify([
          row.content_type,
          ...orderedPair.map((e) => e.key),
        ]);
        const pair = connections.get(pairKey) || {
          left: orderedPair[0],
          right: orderedPair[1],
          count: 0,
          days: new Set<string>(),
        };
        pair.count++;
        pair.days.add(day);
        connections.set(pairKey, pair);
        connectedTransitions++;
      }
      if (adjacent && trackIdentity(previous) === key) {
        if (!run)
          run = {
            entity: entity(row),
            count: 1,
            start: new Date(previous.occurred_at).toISOString(),
            end: new Date(previous.occurred_at).toISOString(),
          };
        run.count++;
        run.end = new Date(row.occurred_at).toISOString();
      } else {
        flushRun();
      }
    } else {
      flushRun();
      patterns.edge(null, null, '');
    }
    lastTrack.set(key, row);
    seenArtists.add(artistKey);
  }
  flushRun();
  const busiest = [...days.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )[0];
  return {
    patterns: patterns.finish(),
    totals: {
      events: rows.length,
      unique_tracks: tracks.size,
      repeat_events: rows.length - tracks.size,
      single_play_tracks: [...tracks.values()].filter((count) => count === 1)
        .length,
      known_artist_events: [...artists.values()].reduce(
        (sum, a) => sum + a.count,
        0,
      ),
      top_five_artist_events: topArtists(artists, 5).reduce(
        (sum, a) => sum + a.count,
        0,
      ),
      measured_events: measuredEvents,
      average_measured_ms: measuredEvents ? measuredMs / measuredEvents : null,
      events_per_active_day: days.size ? rows.length / days.size : null,
      night_events: dayparts[0].count,
      first_observed_tracks: firstObservedTracks,
      busiest_day: busiest ? { day: busiest[0], count: busiest[1] } : null,
    },
    heatmap: heatmap.map((cell) => ({
      ...cell,
      artists: topArtists(cell.artists),
    })),
    dayparts: dayparts.map((part) => ({
      ...part,
      artists: topArtists(part.artists),
    })),
    connections: [...connections.values()]
      .sort(
        (a, b) =>
          b.count - a.count ||
          b.days.size - a.days.size ||
          entityOrder(a.left, b.left) ||
          entityOrder(a.right, b.right),
      )
      .slice(0, 12)
      .map((pair) => ({ ...pair, days: pair.days.size })),
    connected_transitions: connectedTransitions,
    repeat_runs: runs
      .sort(
        (a, b) =>
          b.count - a.count ||
          b.start.localeCompare(a.start) ||
          entityOrder(a.entity, b.entity),
      )
      .slice(0, 8),
    rediscoveries: rediscoveries
      .sort(
        (a, b) =>
          b.gap_days - a.gap_days ||
          b.returned.localeCompare(a.returned) ||
          entityOrder(a.entity, b.entity),
      )
      .slice(0, 8),
    months: [...months.values()]
      .map(({ artists: monthArtists, ...month }) => ({
        ...month,
        leader: topArtists(monthArtists, 1)[0] || null,
      }))
      .sort((a, b) => a.month.localeCompare(b.month)),
    artist_depth: [...depth.values()]
      .filter((artist) => artist.count >= 5)
      .map((artist) => {
        const top = [...artist.tracks.values()].sort(
          (a, b) => b.count - a.count || entityOrder(a.entity, b.entity),
        )[0];
        return {
          entity: artist.entity,
          count: artist.count,
          unique_tracks: artist.tracks.size,
          active_months: artist.months.size,
          top_track: top.entity,
          top_track_count: top.count,
        };
      })
      .sort(
        (a, b) =>
          b.unique_tracks - a.unique_tracks ||
          b.count - a.count ||
          entityOrder(a.entity, b.entity),
      )
      .slice(0, 12),
  };
}
