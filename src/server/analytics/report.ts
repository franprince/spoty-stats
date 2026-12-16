import type {
  Coverage,
  Filters,
  Observation,
  DashboardReport,
  WeeklyFavorite,
} from '../../shared/types';
import { reportRankingLimit } from '../../shared/rankings';
import type { artistResolver } from '../artists';
import { calendar, shiftDay } from './calendar';
import type { RankedSelection } from './rankings';

export function buildReport({
  filters,
  coverage,
  rankings,
  rows,
  local,
  from,
  to,
  keyForTrack,
  resolveArtist,
}: {
  filters: Filters;
  coverage: Coverage;
  /** The selection's full rankings; the report lists only their leaders. */
  rankings: RankedSelection;
  rows: Observation[];
  local: ReturnType<typeof calendar>;
  from: string | null;
  to: string | null;
  keyForTrack: (row: Observation) => string;
  resolveArtist: ReturnType<typeof artistResolver>;
}): DashboardReport {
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
  const summary: DashboardReport['summary'] = {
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
  const weekByDay = new Map<string, string>();
  const weekFor = (day: string) => {
    let week = weekByDay.get(day);
    if (week === undefined) {
      const weekday = new Date(day + 'T12:00:00Z').getUTCDay();
      week = shiftDay(day, -((weekday + 6) % 7));
      weekByDay.set(day, week);
    }
    return week;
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
    const artist = resolveArtist(row);
    const daily = days.get(day) || { date: day, count: 0, measured_ms: 0 };
    daily.count++;
    daily.measured_ms += row.ms_played ?? 0;
    days.set(day, daily);
    hours[hour].count++;
    const week = weekFor(day);
    let items = weeks.get(week);
    if (!items) {
      items = new Map();
      weeks.set(week, items);
    }
    const trackKey = keyForTrack(row);
    let item = items.get(trackKey);
    if (!item) {
      item = {
        key: trackKey,
        title: row.title,
        artist: row.artist,
        artist_key: artist.key,
        album: row.album,
        music: row.content_type === 'music',
        count: 0,
        days: new Map<string, number>(),
      };
      items.set(trackKey, item);
    }
    item.count++;
    item.days.set(day, (item.days.get(day) || 0) + 1);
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
  summary.unique_tracks = rankings.tracks.length;
  summary.unique_artists = rankings.artists.length;
  summary.first_observed_artists = rankings.artists.filter(
    (a) =>
      (!from || a.first_observed >= from) && (!to || a.first_observed <= to),
  ).length;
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
  const report: DashboardReport = {
    filters,
    period: { from, to },
    coverage,
    summary,
    tracks: rankings.tracks.slice(0, reportRankingLimit),
    artists: rankings.artists.slice(0, reportRankingLimit),
    albums: rankings.albums.slice(0, reportRankingLimit),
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
