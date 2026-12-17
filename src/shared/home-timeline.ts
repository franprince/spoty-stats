import type { StoryAlbum, StoryMedia, StoryValue } from './listening-stories';
/**
 * Home's `?month=` as both the client and the server read it: a `YYYY-MM`
 * month, or '' (the summary) for anything else.
 */
export const homeMonthParam = (value: string | null | undefined) =>
  value && /^\d{4}-\d{2}$/.test(value) ? value : '';
export interface HomeSong {
  key: string;
  name: string;
  artist: string;
  events: number;
  measured_ms: number;
}
export interface HomeMonth {
  month: string; // YYYY-MM, local calendar
  events: number;
  measured_ms: number;
  measured_events: number;
  active_days: number;
  partial: boolean;
  supported: boolean;
  leaders: StoryValue[]; // top 6 plus ties at 6th, capped at 10
  songs: HomeSong[]; // top 5, music only
  albums: StoryAlbum[]; // top 6, as in Listening stories
}
export interface HomeSummary {
  events: number;
  measured_ms: number;
  measured_events: number; // zero means measured time is unknown
  active_days: number;
  months: number; // local calendar months with at least one counted listen
  leaders: StoryValue[]; // top 6 plus ties at 6th, capped at 10
  songs: HomeSong[]; // top 5, music only
  albums: StoryAlbum[]; // top 6
}
export interface HomeTimeline {
  revision: string;
  period: { from: string | null; to: string | null }; // selection window
  from: string | null; // first counted local day
  to: string | null; // last counted local day
  truncated: boolean;
  months: HomeMonth[];
  summary: HomeSummary;
  media: Record<string, StoryMedia>; // 'artist:'|'album:'|'track:' + key
}
