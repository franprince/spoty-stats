import type { Filters } from './types';
import type { StoryMedia } from './listening-stories';

/** One artist entry or song with counted listens on a single local date. */
export interface OnThisDayEntry {
  key: string;
  name: string;
  /** Credited artist text; songs only. */
  artist?: string;
  events: number;
  measured_ms: number;
  /** Listens with a measured duration. Zero means measured time is unknown. */
  measured_events: number;
}
export interface OnThisDayYear {
  year: number;
  day: string; // YYYY-MM-DD, local calendar
  events: number;
  measured_ms: number;
  measured_events: number;
  artists: OnThisDayEntry[]; // top 3, identified credits only
  songs: OnThisDayEntry[]; // top 3, music only
}
/** Nearest earlier-year recorded month-days (`MM-DD`) around an empty date. */
export interface OnThisDayNearest {
  previous: string | null;
  next: string | null;
}
/** Counted listens on one month-and-day in the years before `day`'s year. */
export interface OnThisDay {
  day: string; // the local date described
  today: boolean; // true when `day` came from the clock, not the request
  content: Filters['content'];
  first_day: string | null; // first counted local day in the selection
  years: OnThisDayYear[]; // most recent first; years without records are absent
  media: Record<string, StoryMedia>; // 'artist:'|'track:' + key
  nearest?: OnThisDayNearest;
}
