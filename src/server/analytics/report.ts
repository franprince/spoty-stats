import type {
  Coverage,
  Filters,
  Observation,
  Ranking,
  Report,
  WeeklyFavorite,
} from '../../shared/types';
import { normalize } from '../importer';
import { buildInsights } from '../insights';
import type { artistResolver } from '../artists';
import { calendar, shiftDay } from './calendar';

export function buildReport({
  filters,
  coverage,
  statisticalAll,
  insightArchive,
  excludedIds,
  contentRows,
  rows,
  local,
  from,
  to,
  keyForTrack,
  resolveArtist,
}: {
  filters: Filters;
  coverage: Coverage;
  statisticalAll: Observation[];
  insightArchive?: Observation[];
  excludedIds?: ReadonlySet<string>;
  contentRows: Observation[];
  rows: Observation[];
  local: ReturnType<typeof calendar>;
  from: string | null;
  to: string | null;
  keyForTrack: (row: Observation) => string;
  resolveArtist: ReturnType<typeof artistResolver>;
}): Report {
  const tracks = new Map<string, Ranking>();
  const artists = new Map<string, Ranking>();
  const albums = new Map<string, Ranking>();
  const firstArtist = new Map<string, string>();
  for (const row of contentRows) {
    const artist = resolveArtist(row).key;
    if (!firstArtist.has(artist))
      firstArtist.set(artist, local(row.occurred_at).day);
  }
  const days = new Map<
    string,
    { date: string; count: number; measured_ms: number }
  >();
  const weeks = new Map<
    string,
    Map<
      string,
      Omit<WeeklyFavorite, 'week' | 'daily' | 'tied_tracks'> & {
        days: Map<string, number>;
      }
    >
  >();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  const summary: Report['summary'] = {
    events: rows.length,
    measured_ms: 0,
    measured_events: 0,
    estimated_ms: 0,
    estimated_events: 0,
    unique_tracks: 0,
    unique_artists: 0,
    active_days: 0,
    longest_observed_streak: 0,
    first_observed_artists: 0,
  };
  const rank = (
    map: Map<string, Ranking>,
    key: string,
    name: string,
    row: Observation,
    day: string,
  ) => {
    const item = map.get(key) || {
      key,
      name,
      artist: row.artist,
      uri: key.startsWith('spotify:track:') ? key : row.uri,
      count: 0,
      measured_ms: 0,
      measured_events: 0,
      first_observed: day,
    };
    item.count++;
    item.measured_ms += row.ms_played ?? 0;
    item.measured_events += Number(row.ms_played !== null);
    map.set(key, item);
  };
  for (const row of rows) {
    const { day, hour } = local(row.occurred_at);
    if (row.ms_played !== null) {
      summary.measured_ms += row.ms_played;
      summary.measured_events++;
    } else if (row.track_duration_ms !== null) {
      summary.estimated_ms += row.track_duration_ms;
      summary.estimated_events++;
    }
    rank(tracks, keyForTrack(row), row.title, row, day);
    const artist = resolveArtist(row);
    rank(
      artists,
      artist.key,
      artist.name,
      row,
      firstArtist.get(artist.key) || day,
    );
    const artistRank = artists.get(artist.key)!;
    artistRank.artist = artist.name;
    artistRank.music_artist =
      (artistRank.music_artist ?? true) && row.content_type === 'music';
    if (row.album)
      rank(
        albums,
        `${normalize(row.artist)}:${normalize(row.album)}`,
        row.album,
        row,
        day,
      );
    const daily = days.get(day) || { date: day, count: 0, measured_ms: 0 };
    daily.count++;
    daily.measured_ms += row.ms_played ?? 0;
    days.set(day, daily);
    hours[hour].count++;
    const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
    const week = shiftDay(day, -((weekday + 6) % 7));
    const items = weeks.get(week) || new Map();
    const item = items.get(keyForTrack(row)) || {
      key: keyForTrack(row),
      title: row.title,
      artist: row.artist,
      artist_key: artist.key,
      album: row.album,
      music: row.content_type === 'music',
      count: 0,
      days: new Map<string, number>(),
    };
    item.count++;
    item.days.set(day, (item.days.get(day) || 0) + 1);
    items.set(keyForTrack(row), item);
    weeks.set(week, items);
  }
  const observedDays = [...days.keys()].sort();
  let streak = 0;
  observedDays.forEach((day, i) => {
    streak = i > 0 && shiftDay(observedDays[i - 1], 1) === day ? streak + 1 : 1;
    summary.longest_observed_streak = Math.max(
      summary.longest_observed_streak,
      streak,
    );
  });
  summary.active_days = days.size;
  summary.unique_tracks = tracks.size;
  summary.unique_artists = artists.size;
  summary.first_observed_artists = [...artists.values()].filter(
    (a) =>
      (!from || a.first_observed >= from) && (!to || a.first_observed <= to),
  ).length;
  const sorted = (map: Map<string, Ranking>) =>
    [...map.values()]
      .sort(
        (a, b) =>
          b.count - a.count ||
          b.measured_ms - a.measured_ms ||
          a.key.localeCompare(b.key),
      )
      .slice(0, 100);
  const daily = [...days.values()];
  // Include zero-event days in charts; absence means no records, not proven silence.
  if (observedDays.length) {
    daily.length = 0;
    for (
      let day = from || observedDays[0];
      day <= (to || observedDays.at(-1)!);
      day = shiftDay(day, 1)
    )
      daily.push(days.get(day) || { date: day, count: 0, measured_ms: 0 });
  }
  const report: Report = {
    insights: buildInsights(
      insightArchive ?? statisticalAll,
      rows,
      local,
      keyForTrack,
      resolveArtist,
      excludedIds,
    ),
    filters,
    period: { from, to },
    coverage,
    summary,
    tracks: sorted(tracks),
    artists: sorted(artists),
    albums: sorted(albums),
    daily,
    hours,
    weekly: [...weeks.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 12)
      .map(([week, items]) => {
        const ordered = [...items.values()].sort(
          (a, b) =>
            b.count - a.count ||
            a.title.localeCompare(b.title) ||
            a.key.localeCompare(b.key),
        );
        const { days: trackDays, ...winner } = ordered[0];
        return {
          week,
          ...winner,
          tied_tracks: ordered.filter((item) => item.count === winner.count)
            .length,
          daily: Array.from({ length: 7 }, (_, i) => {
            const date = shiftDay(week, i);
            return {
              date,
              count: trackDays.get(date) || 0,
              in_period:
                date >= (from || observedDays[0]) &&
                date <= (to || observedDays.at(-1)!),
            };
          }),
        };
      }),
  };
  return report;
}
