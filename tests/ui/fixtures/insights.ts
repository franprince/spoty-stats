import type {
  ListeningInsights,
  ListeningPatterns,
} from '../../../src/shared/insights';

export const emptyHeatmap = (): ListeningInsights['heatmap'] =>
  Array.from({ length: 168 }, (_, i) => ({
    weekday: Math.floor(i / 24),
    hour: i % 24,
    count: 0,
    artists: [],
  }));

export interface ListeningInsightsOverrides extends Omit<
  Partial<ListeningInsights>,
  'patterns' | 'totals'
> {
  patterns?: Partial<ListeningPatterns>;
  totals?: Partial<ListeningInsights['totals']>;
}

export const defaultListeningInsightsTotals: ListeningInsights['totals'] = {
  events: 12,
  unique_tracks: 4,
  repeat_events: 8,
  single_play_tracks: 2,
  known_artist_events: 12,
  top_five_artist_events: 12,
  measured_events: 0,
  average_measured_ms: null,
  events_per_active_day: 6,
  night_events: 0,
  first_observed_tracks: 4,
  busiest_day: { day: '2026-01-05', count: 9 },
};

export const listeningInsights = (
  extra: ListeningInsightsOverrides = {},
): ListeningInsights => {
  const { patterns, totals, ...rest } = extra;
  return {
    patterns: {
      clocks: [],
      shared_days: [],
      taste_shifts: [],
      boomerangs: [],
      ...patterns,
    },
    totals: {
      ...defaultListeningInsightsTotals,
      ...totals,
    },
    heatmap: emptyHeatmap(),
    dayparts: [],
    connections: [],
    connected_transitions: 0,
    repeat_runs: [],
    rediscoveries: [],
    artist_depth: [],
    months: [],
    ...rest,
  };
};

export const defaultListeningInsights: ListeningInsights = listeningInsights();
