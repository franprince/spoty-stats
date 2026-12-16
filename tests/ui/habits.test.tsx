import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ListeningInsights } from '../../src/shared/insights';
import { Habits } from '../../src/components/explore/Habits';
import { report } from './fixtures/report';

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

afterEach(cleanup);

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Habits report={{ ...report, insights }} query="timezone=UTC" />
    </QueryClientProvider>,
  );
}

it('lets hourly inspection work without playback', async () => {
  const user = userEvent.setup();
  mount();
  expect(
    screen.queryByRole('button', { name: 'Play', exact: true }),
  ).not.toBeInTheDocument();
  const peak = screen.getByRole('button', {
    name: '21:00 · 9 recorded events',
  });
  expect(peak).toHaveAttribute('aria-pressed', 'true');
  const morning = screen.getByRole('button', {
    name: '08:00 · 3 recorded events',
  });
  await user.click(morning);
  expect(morning).toHaveAttribute('aria-pressed', 'true');
  expect(peak).toHaveAttribute('aria-pressed', 'false');
});

it('labels the trend disclosure with its data notes', () => {
  mount();
  expect(
    screen.getByText('Listening over time & data notes'),
  ).toBeInTheDocument();
  expect(
    screen.getByText('Measured hours · archive context'),
  ).toBeInTheDocument();
});

it('says one of each in the singular', async () => {
  const user = userEvent.setup();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Habits
        report={{
          ...report,
          insights,
          hours: [{ hour: 7, count: 1 }],
          summary: {
            ...report.summary,
            measured_events: 1,
            first_observed_artists: 1,
            longest_observed_streak: 1,
            estimated_events: 1,
          },
        }}
        query="timezone=UTC"
      />
    </QueryClientProvider>,
  );
  expect(
    screen.getByRole('button', { name: '07:00 · 1 recorded event' }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('recorded event at this hour')).toBeInTheDocument();
  await user.click(screen.getByText('Listening over time & data notes'));
  const stats = document.querySelector('.overview-detail-stats')!;
  expect(stats).toHaveTextContent('1event with measured duration');
  expect(stats).toHaveTextContent('1first recorded artist in this period');
  expect(stats).toHaveTextContent('1day in the longest observed streak');
  expect(
    screen.getByText(/^1 provisional event has a track length totaling/),
  ).toBeInTheDocument();
});
