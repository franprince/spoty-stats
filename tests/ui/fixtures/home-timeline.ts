import type {
  HomeMonth,
  HomeSummary,
  HomeTimeline,
} from '../../../src/shared/home-timeline';
import type { StoryValue } from '../../../src/shared/listening-stories';

export const leader = (
  key: string,
  events: number,
  share: number,
  extra: Partial<StoryValue> = {},
): StoryValue => ({
  key,
  name: key.toUpperCase(),
  events,
  measured_ms: 0,
  share,
  time_share: 0,
  ...extra,
});

export const month = (
  m: string,
  extra: Partial<HomeMonth> = {},
): HomeMonth => ({
  month: m,
  events: 50,
  measured_ms: 3600000,
  measured_events: 50,
  active_days: 9,
  partial: false,
  supported: true,
  leaders: [leader('alpha', 20, 0.4), leader('beta', 10, 0.2)],
  songs: [],
  albums: [],
  ...extra,
});

export const silent = (m: string, extra: Partial<HomeMonth> = {}): HomeMonth =>
  month(m, {
    events: 0,
    measured_ms: 0,
    measured_events: 0,
    active_days: 0,
    supported: false,
    leaders: [],
    ...extra,
  });

export const summary = (extra: Partial<HomeSummary> = {}): HomeSummary => ({
  events: 0,
  measured_ms: 0,
  measured_events: 0,
  active_days: 0,
  months: 0,
  leaders: [],
  songs: [],
  albums: [],
  ...extra,
});

export const timeline = (
  months: HomeMonth[] = [],
  extra: Partial<HomeTimeline> = {},
): HomeTimeline => ({
  revision: '1:1',
  period: { from: null, to: null },
  from: null,
  to: null,
  truncated: false,
  summary: summary(),
  months,
  media: {},
  ...extra,
});

export const emptyTimeline: HomeTimeline = timeline([], { revision: '1' });
