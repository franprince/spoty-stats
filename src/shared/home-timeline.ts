import type { StoryAlbum, StoryMedia, StoryValue } from './listening-stories';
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
export interface HomeTimeline {
  revision: string;
  period: { from: string | null; to: string | null }; // selection window
  from: string | null; // first counted local day
  to: string | null; // last counted local day
  truncated: boolean;
  months: HomeMonth[];
  media: Record<string, StoryMedia>; // 'artist:'|'album:'|'track:' + key
}
