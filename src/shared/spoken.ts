export type SpokenKind = 'podcast' | 'audiobook';
export const spokenKinds = ['podcast', 'audiobook'] as const;

/** Counts of recorded events; measured time is null-free only where `measured_events` > 0. */
export interface SpokenTally {
  events: number;
  measured_ms: number;
  measured_events: number;
  days: number; // distinct local days with a record
  first_day: string; // YYYY-MM-DD, local calendar
  last_day: string;
}
export interface SpokenShow extends SpokenTally {
  key: string;
  name: string;
  episodes: number; // distinct episodes or chapters
}
export interface SpokenEpisode extends SpokenTally {
  key: string;
  title: string;
}
export interface SpokenMonth {
  month: string; // YYYY-MM, local calendar
  events: number;
  measured_ms: number;
  measured_events: number;
  shows: number;
  /** Most measured time in the month, then recorded events, then key. */
  leader: {
    key: string;
    name: string;
    events: number;
    measured_ms: number;
    measured_events: number;
  } | null;
}
export interface SpokenRecent {
  id: string;
  day: string; // local day of the record
  show: string;
  title: string;
  ms_played: number | null;
}
export interface SpokenSide extends Omit<
  SpokenTally,
  'first_day' | 'last_day'
> {
  kind: SpokenKind;
  first_day: string | null;
  last_day: string | null;
  episodes: number;
  shows_total: number;
  shows: SpokenShow[]; // at most SPOKEN_SHOW_LIMIT, most measured time first
  months: SpokenMonth[]; // every local month from first to last record
  recent: SpokenRecent[]; // latest first
}
export interface SpokenReport {
  /** Period window; rolling windows end on the latest record of any content type. */
  period: { from: string | null; to: string | null };
  minimum_ms: number;
  podcast: SpokenSide;
  audiobook: SpokenSide;
}
export interface SpokenEpisodes {
  kind: SpokenKind;
  show: string;
  total: number;
  offset: number;
  limit: number;
  items: SpokenEpisode[];
}
