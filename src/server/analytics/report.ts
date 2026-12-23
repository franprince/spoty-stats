import type {
  Coverage,
  DailyPoint,
  DailyTrend,
  Filters,
  HourlyPoint,
  Observation,
  DashboardReport,
  ReportSummary,
  WeeklyFavorite,
} from '../../shared/types';
import { reportRankingLimit } from '../../shared/rankings';
import { createAlbumKeyMemoizer } from '../importer';
import type { artistResolver } from '../artists';
import { calendar, shiftDay } from './calendar';
import type { RankedSelection } from './rankings';
import { buildWeeklyFavorites } from './weekly';

function longestObservedStreak(observedDays: string[]): number {
  let streak = 0;
  let longest = 0;
  observedDays.forEach((day, i) => {
    streak = i > 0 && shiftDay(observedDays[i - 1], 1) === day ? streak + 1 : 1;
    longest = Math.max(longest, streak);
  });
  return longest;
}

function summarizeFromRankings(
  summary: ReportSummary,
  rankings: RankedSelection,
  from: string | null,
  to: string | null,
) {
  summary.unique_tracks = rankings.tracks.length;
  summary.unique_artists = rankings.artists.length;
  summary.unique_albums = rankings.albums.length;
  summary.first_observed_artists = rankings.artists.filter(
    (a) =>
      (!from || a.first_observed >= from) && (!to || a.first_observed <= to),
  ).length;
}

function summarizeEvents(
  rows: Observation[],
  local: ReturnType<typeof calendar>,
  collectHours: boolean,
): { summary: ReportSummary; hours: HourlyPoint[] } {
  const days = new Set<string>();
  const hours = collectHours
    ? Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }))
    : [];
  const summary: ReportSummary = {
    events: rows.length,
    measured_ms: 0,
    measured_events: 0,
    estimated_ms: 0,
    estimated_events: 0,
    unique_tracks: 0,
    unique_artists: 0,
    unique_albums: 0,
    active_days: 0,
    longest_observed_streak: 0,
    first_observed_artists: 0,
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
    days.add(day);
    if (collectHours) hours[hour].count++;
  }
  const observedDays = [...days].sort();
  summary.active_days = days.size;
  summary.longest_observed_streak = longestObservedStreak(observedDays);
  return { summary, hours };
}

export function buildDailySeries({
  rows,
  local,
  from,
  to,
}: {
  rows: Observation[];
  local: ReturnType<typeof calendar>;
  from: string | null;
  to: string | null;
}): DailyPoint[] {
  const days = new Map<string, DailyPoint>();
  for (const row of rows) {
    const { day } = local(row.occurred_at);
    const daily = days.get(day) || { date: day, count: 0, measured_ms: 0 };
    daily.count++;
    daily.measured_ms += row.ms_played ?? 0;
    days.set(day, daily);
  }
  const observedDays = [...days.keys()].sort();
  // Include zero-event days in charts; absence means no records, not proven silence.
  if (!observedDays.length) return [];
  const daily: DailyPoint[] = [];
  for (
    let day = from || observedDays[0];
    day <= (to || observedDays.at(-1)!);
    day = shiftDay(day, 1)
  )
    daily.push(days.get(day) || { date: day, count: 0, measured_ms: 0 });
  return daily;
}

export function buildDailyTrend({
  filters,
  rows,
  local,
  from,
  to,
}: {
  filters: Filters;
  rows: Observation[];
  local: ReturnType<typeof calendar>;
  from: string | null;
  to: string | null;
}): DailyTrend {
  return {
    filters,
    period: { from, to },
    daily: buildDailySeries({ rows, local, from, to }),
  };
}

export function buildHabitsSummary({
  rows,
  contentRows,
  local,
  from,
  to,
  keyForTrack,
  resolveArtist,
  rankings,
  firstArtistTimestamps,
}: {
  rows: Observation[];
  contentRows: Observation[];
  local: ReturnType<typeof calendar>;
  from: string | null;
  to: string | null;
  keyForTrack: (row: Observation) => string;
  resolveArtist: ReturnType<typeof artistResolver>;
  rankings?: RankedSelection;
  firstArtistTimestamps?: ReadonlyMap<string, number>;
}): { summary: ReportSummary; hours: HourlyPoint[] } {
  const { summary, hours } = summarizeEvents(rows, local, true);
  if (rankings) {
    summarizeFromRankings(summary, rankings, from, to);
    return { summary, hours };
  }
  const uniqueTracks = new Set<string>();
  const uniqueArtists = new Set<string>();
  const uniqueAlbums = new Set<string>();
  const albumKey = createAlbumKeyMemoizer();
  for (const row of rows) {
    uniqueTracks.add(keyForTrack(row));
    uniqueArtists.add(resolveArtist(row).key);
    if (row.album) uniqueAlbums.add(albumKey(row.artist, row.album));
  }
  summary.unique_tracks = uniqueTracks.size;
  summary.unique_artists = uniqueArtists.size;
  summary.unique_albums = uniqueAlbums.size;
  if (!uniqueArtists.size) {
    summary.first_observed_artists = 0;
  } else if (!from && !to) {
    summary.first_observed_artists = uniqueArtists.size;
  } else if (firstArtistTimestamps) {
    let firstObserved = 0;
    for (const artist of uniqueArtists) {
      const firstTs = firstArtistTimestamps.get(artist);
      if (firstTs === undefined) continue;
      const first = local(firstTs).day;
      if ((!from || first >= from) && (!to || first <= to)) firstObserved++;
    }
    summary.first_observed_artists = firstObserved;
  } else {
    const firstArtist = new Map<string, string>();
    for (const row of contentRows) {
      const artist = resolveArtist(row).key;
      if (uniqueArtists.has(artist) && !firstArtist.has(artist)) {
        firstArtist.set(artist, local(row.occurred_at).day);
        if (firstArtist.size === uniqueArtists.size) break;
      }
    }
    let firstObserved = 0;
    for (const first of firstArtist.values()) {
      if ((!from || first >= from) && (!to || first <= to)) firstObserved++;
    }
    summary.first_observed_artists = firstObserved;
  }
  return { summary, hours };
}

type ReportInput = {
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
};

function assembleDashboardReport(
  { filters, coverage, rankings, rows, local, from, to }: ReportInput,
  includeHours: boolean,
): { report: DashboardReport; hours: HourlyPoint[] } {
  const { summary, hours } = summarizeEvents(rows, local, includeHours);
  summarizeFromRankings(summary, rankings, from, to);
  return {
    report: {
      filters,
      period: { from, to },
      coverage,
      summary,
      tracks: rankings.tracks.slice(0, reportRankingLimit),
      artists: rankings.artists.slice(0, reportRankingLimit),
      albums: rankings.albums.slice(0, reportRankingLimit),
    },
    hours,
  };
}

export function buildDashboardReport(input: ReportInput): DashboardReport {
  return assembleDashboardReport(input, false).report;
}

export function buildReport(input: ReportInput): DashboardReport & {
  daily: DailyPoint[];
  hours: HourlyPoint[];
  weekly: WeeklyFavorite[];
} {
  const { report, hours } = assembleDashboardReport(input, true);
  // Keep main's key order (daily, hours, then weekly) so the JSON is unchanged.
  return {
    ...report,
    daily: buildDailySeries({
      rows: input.rows,
      local: input.local,
      from: input.from,
      to: input.to,
    }),
    hours,
    weekly: buildWeeklyFavorites({
      rows: input.rows,
      local: input.local,
      from: input.from,
      to: input.to,
      keyForTrack: input.keyForTrack,
      resolveArtist: input.resolveArtist,
    }),
  };
}
