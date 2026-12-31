import type { StoryAlbum, StoryMedia, StoryValue } from './listening-stories';
/**
 * Home's `?month=` as both the client and the server read it: a `YYYY-MM`
 * month, or '' (the summary) for anything else.
 */
export const homeMonthParam = (value: string | null | undefined) =>
  value && /^\d{4}-\d{2}$/.test(value) ? value : '';
export const homeTimelineViews = ['full', 'overview', 'wall', 'month'] as const;
export type HomeTimelineView = (typeof homeTimelineViews)[number];
export interface HomeTimelineSelection {
  view: HomeTimelineView;
  month: string;
}
/** Parses `view` and `month` for `/api/home-timeline`; omitted `view` defaults to `full`. */
export function homeTimelineSelection(
  params: URLSearchParams,
): HomeTimelineSelection {
  const rawView = params.get('view') || 'full';
  if (!(homeTimelineViews as readonly string[]).includes(rawView))
    throw new Error('Invalid home timeline view.');
  const view = rawView as HomeTimelineView;
  if (view === 'month') {
    const month = homeMonthParam(params.get('month'));
    if (!month) throw new Error('Choose a valid month.');
    return { view, month };
  }
  if (view === 'overview') {
    return { view, month: homeMonthParam(params.get('month')) };
  }
  return { view, month: '' };
}
/** Appends `view` (when not `full`) and `month` to an existing filter query string. */
export function homeTimelineQuery(
  query: string,
  options: { view?: HomeTimelineView; month?: string } = {},
): string {
  const params = new URLSearchParams(query);
  if (options.view && options.view !== 'full') params.set('view', options.view);
  else params.delete('view');
  const month = homeMonthParam(options.month);
  if (month && (options.view === 'overview' || options.view === 'month'))
    params.set('month', month);
  else params.delete('month');
  return params.toString();
}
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
export interface HomeTimelineWall {
  view?: HomeTimelineView;
  revision: string;
  period: { from: string | null; to: string | null }; // selection window
  from: string | null; // first counted local day
  to: string | null; // last counted local day
  truncated: boolean;
  months: HomeMonth[];
  media: Record<string, StoryMedia>; // 'artist:'|'album:'|'track:' + key
}
export interface HomeTimeline extends HomeTimelineWall {
  detail_month?: string;
  summary: HomeSummary;
}
export interface HomeTimelineMonth {
  view: 'month';
  revision: string;
  period: { from: string | null; to: string | null }; // selection window
  from: string | null; // first counted local day
  to: string | null; // last counted local day
  month: HomeMonth | null;
  media: Record<string, StoryMedia>; // 'artist:'|'album:'|'track:' + key
}
/** Whether `timeline` already carries full detail (leaders, songs, albums, media) for `month`. */
export function monthHasDetail(timeline: HomeTimeline, month: string): boolean {
  if (timeline.view !== 'overview') return true;
  return timeline.detail_month === month;
}
