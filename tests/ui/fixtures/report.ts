import type { DashboardReport, Ranking } from '../../../src/shared/types';

export const artist: Ranking = {
  key: 'artist',
  name: 'A familiar artist',
  artist: '',
  uri: null,
  count: 12,
  measured_ms: 0,
  measured_events: 0,
  first_observed: '2026-09-01',
};
export const report: DashboardReport = {
  filters: {
    timezone: 'UTC',
    range: 'all',
    anchor: 'latest',
    from: '',
    to: '',
    content: 'music',
    minimum_ms: 0,
  },
  coverage: {
    first: '2026-09-01',
    last: '2026-09-28',
    revision: 1,
  } as DashboardReport['coverage'],
  period: { from: null, to: null },
  summary: {
    events: 12,
    measured_ms: 0,
    measured_events: 0,
    estimated_ms: 100000,
    estimated_events: 12,
    unique_artists: 1,
    unique_tracks: 1,
    active_days: 2,
    longest_observed_streak: 2,
    first_observed_artists: 1,
  },
  artists: [artist],
  tracks: [
    { ...artist, key: 'song', name: 'A favorite song', artist: artist.name },
  ],
  albums: [],
  daily: [],
  weekly: [],
  hours: [
    { hour: 8, count: 3 },
    { hour: 21, count: 9 },
  ],
};
