import type { HomeTimeline } from '../../../src/shared/home-timeline';

export const emptyTimeline: HomeTimeline = {
  revision: '1',
  period: { from: null, to: null },
  from: null,
  to: null,
  truncated: false,
  months: [],
  media: {},
};
