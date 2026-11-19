import type { HomeTimeline } from '../../../src/shared/home-timeline';

export const emptyTimeline: HomeTimeline = {
  revision: '1',
  period: { from: null, to: null },
  from: null,
  to: null,
  truncated: false,
  summary: {
    events: 0,
    measured_ms: 0,
    measured_events: 0,
    active_days: 0,
    months: 0,
    leaders: [],
    songs: [],
    albums: [],
  },
  months: [],
  media: {},
};
