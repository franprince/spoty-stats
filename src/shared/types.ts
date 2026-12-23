import type { ArtistConfiguration } from './artists';
export type Source = 'extended' | 'standard' | 'recent';
export type ContentType = 'music' | 'podcast' | 'audiobook' | 'unknown';
export interface Observation {
  id: string;
  source: Source;
  content_type: ContentType;
  occurred_at: number;
  timestamp_kind: 'end' | 'reported';
  precision: 'minute' | 'second' | 'millisecond';
  title: string;
  artist: string;
  album: string | null;
  uri: string | null;
  ms_played: number | null;
  track_duration_ms: number | null;
  skipped: number | null;
  reason_end: string | null;
  match_key: string;
  identity_key: string;
  occurrence: number;
  raw_json: string;
}
export interface ImportResult {
  name: string;
  source: Source | 'backup';
  records: number;
  inserted: number;
  rejected: number;
  already_imported: boolean;
  catalog_inserted?: number;
}
export const rollingRanges = ['28d', '6m', '12m'] as const;
export interface Filters {
  timezone: string;
  range: 'all' | 'custom' | (typeof rollingRanges)[number];
  anchor: 'latest' | 'today';
  from: string;
  to: string;
  content: 'all' | ContentType;
  minimum_ms: number;
}
export interface AlbumArtwork {
  image: string;
  source_track_id: string;
}
export interface EntityDetailItem {
  key: string;
  name: string;
  artist?: string;
  uri?: string | null;
  catalog?: CatalogListItem | null;
  album_artwork?: AlbumArtwork | null;
}
export interface Ranking {
  album_artwork?: AlbumArtwork | null;
  artist_names?: string[];
  music_artist?: boolean;
  key: string;
  name: string;
  artist: string;
  uri: string | null;
  count: number;
  measured_ms: number;
  measured_events: number;
  /**
   * Track length of the counted events that have no measured time but a known
   * length. An estimate: never part of measured_ms. Set on ranked selections.
   */
  estimated_ms?: number;
  estimated_events?: number;
  first_observed: string;
  catalog?: CatalogListItem | null;
}
export type CatalogKind = 'track' | 'artist' | 'album';
export type CatalogSource =
  | 'owner-selection'
  | 'legacy-cache'
  | 'spotify-oembed'
  | 'spotify-api'
  | 'recent-api';
export interface CatalogField {
  source: CatalogSource;
  fetched_at: string | null;
  status: 'supplied' | 'absent' | 'stale';
}
export interface CatalogListItem {
  kind: CatalogKind;
  id: string;
  name: string;
  image: string | null;
  overrides?: { image?: string | null };
  fetched_at?: string;
  recovered_at?: string;
  duration_ms?: number | null;
}
export interface CatalogItem {
  kind: CatalogKind;
  id: string;
  name: string;
  artist: string;
  album: string | null;
  album_id: string | null;
  image: string | null;
  genres: string[];
  release_date: string | null;
  source: CatalogSource;
  recovered_at: string;
  fetched_at?: string;
  artists?: { id: string; name: string }[];
  release_date_precision?: string | null;
  duration_ms?: number | null;
  isrc?: string | null;
  fields?: Record<string, CatalogField>;
  overrides?: { image?: string | null };
}
export type SlimCatalogItem = CatalogListItem;
export type OnRepeatRanking = Ranking & {
  artist_key?: string;
};
export interface OnRepeatResponse {
  filters: Filters;
  period: { from: string | null; to: string | null };
  empty: boolean;
  tracks: OnRepeatRanking[];
  artists: OnRepeatRanking[];
  albums: OnRepeatRanking[];
}
export interface ActivityHistoryItem extends Observation {
  catalog: CatalogListItem | null;
  activity_listen_ms: number | null;
  activity_time_source: 'measured' | 'estimated' | 'track-duration' | 'unknown';
}
export interface EntityDetails {
  music_track?: boolean;
  album_artwork?: AlbumArtwork | null;
  music_artist?: boolean;
  artist_config?: ArtistConfiguration | null;
  grouping?: TrackGroupSet | null;
  candidates?: CatalogItem[];
  association?: { track_id: string; selected_at: string } | null;
  kind: CatalogKind;
  key: string;
  name: string;
  artist: string;
  catalog: CatalogItem | null;
  events: number;
  measured_ms: number;
  measured_events: number;
  first: string;
  last: string;
  tracks: Ranking[];
  albums: Ranking[];
  /** The selection's counted listens: the share's denominator, as on Home. Absent from older cached payloads. */
  selection_events?: number;
  /** Every local month of the selection, oldest first. Absent from older cached payloads. */
  months?: EntityMonth[];
  /** Prior years this artist or song placed in the top three on today's local date; null when it never placed, absent for albums and older cached payloads. */
  on_this_day?: EntityOnThisDay | null;
}
/** One prior year's top-three placement on today's local date for an entity. */
export interface EntityOnThisDayPlace {
  year: number;
  place: number;
  events: number;
  measured_ms: number;
  measured_events: number;
}
/** Prior-year top-three placements on today's local date for one entity. */
export interface EntityOnThisDay {
  day: string; // YYYY-MM-DD, local calendar
  places: EntityOnThisDayPlace[];
}
/** One month of an entity's details: its listens and its place among its kind. */
export interface EntityMonth {
  month: string; // YYYY-MM, local calendar
  events: number;
  measured_ms: number;
  /** 1 + the entries of its kind with more listens that month; null without listens, or for an episode or chapter (songs chart among songs). */
  rank: number | null;
}
export interface TrackGroupMember extends Ranking {
  album: string | null;
}
export interface TrackGroupSet {
  key: string;
  name: string;
  artist: string;
  album: string | null;
  members: TrackGroupMember[];
}
export interface TrackGroupReview {
  revision: number;
  suggestions: TrackGroupSet[];
  groups: TrackGroupSet[];
  suggestions_total?: number;
  groups_total?: number;
  filtered_total?: number;
  page?: number;
  limit?: number;
}
export interface Coverage {
  first: string | null;
  last: string | null;
  observations: number;
  effective: number;
  sources: { source: Source; count: number; first: string; last: string }[];
  reconciled: number;
  review: number;
  rejected: number;
  revision: number;
}
export interface WeeklyFavorite {
  week: string;
  key: string;
  title: string;
  artist: string;
  artist_key: string;
  album: string | null;
  music: boolean;
  count: number;
  tied_tracks: number;
  daily: { date: string; count: number; in_period: boolean }[];
  image?: string | null;
  image_kind?: 'album' | 'artist' | null;
  spotify_url?: string | null;
}
export interface WeeklyFavoritesResponse {
  weekly: WeeklyFavorite[];
}
export interface ChapterSummaryArtist {
  key: string;
  name: string;
  catalog?: CatalogListItem | null;
}
export interface ChapterSummary {
  summary: {
    events: number;
    measured_ms: number;
  };
  artists: ChapterSummaryArtist[];
}
export type DailyPoint = { date: string; count: number; measured_ms: number };
export type HourlyPoint = { hour: number; count: number };
export interface ReportSummary {
  events: number;
  measured_ms: number;
  measured_events: number;
  estimated_ms: number;
  estimated_events: number;
  unique_tracks: number;
  unique_artists: number;
  unique_albums?: number;
  active_days: number;
  longest_observed_streak: number;
  first_observed_artists: number;
}
export interface HabitsReport {
  filters: Filters;
  period: { from: string | null; to: string | null };
  coverage: Coverage;
  summary: ReportSummary;
  hours: HourlyPoint[];
  insights: import('./insights').ListeningInsights;
}
export interface DailyTrend {
  filters: Filters;
  period: { from: string | null; to: string | null };
  daily: DailyPoint[];
}
export interface Report extends DashboardReport {
  daily: DailyPoint[];
  hours: HourlyPoint[];
  weekly: WeeklyFavorite[];
  insights: import('./insights').ListeningInsights;
}
export interface DashboardReport {
  filters: Filters;
  period: { from: string | null; to: string | null };
  coverage: Coverage;
  summary: ReportSummary;
  tracks: Ranking[];
  artists: Ranking[];
  albums: Ranking[];
  daily?: DailyPoint[];
  hours?: HourlyPoint[];
  weekly?: WeeklyFavorite[];
}
