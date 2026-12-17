import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ListeningInsights } from '../../src/shared/insights';
import { report } from './fixtures/report';

const trend = vi.hoisted(() => ({ fail: true, loads: 0 }));
vi.mock('../../src/components/ListeningTrend', async () => {
  trend.loads += 1;
  if (trend.fail) {
    throw new TypeError(
      'Failed to fetch dynamically imported module: /assets/ListeningTrend.js',
    );
  }
  return { default: () => <p>Listening trend chart</p> };
});

const insights: ListeningInsights = {
  patterns: { clocks: [], shared_days: [], taste_shifts: [], boomerangs: [] },
  totals: {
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
  },
  heatmap: Array.from({ length: 168 }, (_, i) => ({
    weekday: Math.floor(i / 24),
    hour: i % 24,
    count: 0,
    artists: [],
  })),
  dayparts: [],
  connections: [],
  connected_transitions: 0,
  repeat_runs: [],
  rediscoveries: [],
  artist_depth: [],
  months: [],
};

const { Habits } = await import('../../src/components/explore/Habits');

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('loads the listening trend again on Try again after its chunk failed', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (input: string) =>
        new Response(
          JSON.stringify(
            input.startsWith('/api/explore/daily-trend')
              ? {
                  filters: report.filters,
                  period: report.period,
                  daily: report.daily,
                }
              : { ...report, insights },
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    ),
  );
  // This session's one automatic reload is already spent.
  sessionStorage.setItem('spotystats-chunk-reload:habits-trend', '1');
  const user = userEvent.setup();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Habits query="timezone=UTC" />
    </QueryClientProvider>,
  );

  await user.click(await screen.findByText('Listening over time & data notes'));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Listening trend couldn’t load.');
  // The rest of Habits stays on screen.
  expect(screen.getByText(/longest observed streak/)).toBeInTheDocument();

  trend.fail = false;
  const before = trend.loads;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Listening trend chart')).toBeInTheDocument();
  expect(trend.loads).toBe(before + 1);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  client.clear();
});
