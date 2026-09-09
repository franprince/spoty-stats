import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Report } from '../../src/shared/types';
import type {
  InsightEntity,
  ListeningInsights,
} from '../../src/shared/insights';
import { Insights } from '../../src/components/Insights';
import App from '../../src/App';

vi.mock('../../src/components/EntityDetails', () => ({
  EntityDetails: ({
    query,
    item,
    close,
  }: {
    query: string;
    item: InsightEntity;
    close: () => void;
  }) => (
    <div role="dialog" aria-label={item.name}>
      <span>{query}</span>
      <button onClick={close}>Close details</button>
    </div>
  ),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});
const alpha: InsightEntity = {
  key: 'alpha',
  name: 'Alpha',
  artist: 'Alpha',
  uri: null,
  content_type: 'music',
};
const data: ListeningInsights = {
  totals: {
    events: 10,
    unique_tracks: 4,
    repeat_events: 6,
    single_play_tracks: 2,
    known_artist_events: 10,
    top_five_artist_events: 10,
    measured_events: 0,
    average_measured_ms: null,
    events_per_active_day: 5,
    night_events: 0,
    first_observed_tracks: 4,
    busiest_day: { day: '2026-01-05', count: 7 },
  },
  heatmap: Array.from({ length: 168 }, (_, i) => ({
    weekday: Math.floor(i / 24),
    hour: i % 24,
    count: i === 12 ? 7 : i === 13 ? 3 : 0,
    artists: i === 12 ? [{ entity: alpha, count: 7 }] : [],
  })),
  dayparts: [
    { name: 'Afternoon', hours: '12:00–17:59', count: 10, artists: [] },
  ],
  connections: [],
  connected_transitions: 0,
  repeat_runs: [],
  rediscoveries: [],
  artist_depth: [],
  months: [
    {
      month: '2025-12',
      count: 3,
      first_observed_tracks: 2,
      first_observed_artists: 1,
      leader: { entity: alpha, count: 3 },
    },
    {
      month: '2026-01',
      count: 7,
      first_observed_tracks: 2,
      first_observed_artists: 0,
      leader: { entity: alpha, count: 7 },
    },
  ],
};
const report: Report = {
  insights: data,
  filters: {
    timezone: 'UTC',
    range: 'all',
    anchor: 'latest',
    content: 'music',
    minimum_ms: 0,
    from: '',
    to: '',
  },
  coverage: {
    first: '2025-12-01',
    last: '2026-01-05',
    observations: 10,
    effective: 10,
    sources: [],
    reconciled: 0,
    review: 0,
    rejected: 0,
    revision: 1,
  },
  period: { from: null, to: null },
  summary: {
    events: 10,
    measured_ms: 0,
    measured_events: 0,
    estimated_ms: 0,
    estimated_events: 0,
    known_skips: 0,
    skipped: 0,
    unique_tracks: 4,
    unique_artists: 1,
    active_days: 2,
    longest_observed_streak: 1,
    first_observed_artists: 1,
  },
  tracks: [],
  artists: [],
  albums: [],
  daily: [],
  hours: [],
  weekly: [],
};

it('shows clear denominators, unknown measured duration and sparse relationship states', () => {
  render(<Insights report={report} query="content=music" />);
  expect(screen.getByText('60.0%')).toBeInTheDocument();
  expect(screen.getByText('Unknown', { exact: true })).toBeInTheDocument();
  expect(
    screen.getByText(/Mean actual time across 0 measured events/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Pairings need consecutive events/),
  ).toBeInTheDocument();
  expect(
    screen.getByText('No consecutive repeat runs in this selection.'),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/No returns after a gap of 30 days/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Artist depth needs at least five events/),
  ).toBeInTheDocument();
  expect(screen.queryByText(/NaN|Infinity/)).not.toBeInTheDocument();
});

it('makes heatmap cells selectable by keyboard-accessible buttons and explains empty hours', () => {
  render(<Insights report={report} query="content=music" />);
  const peak = screen.getByRole('button', { name: 'Monday 12:00: 7 events' });
  expect(peak).toHaveAttribute('aria-pressed', 'true');
  const empty = screen.getByRole('button', { name: 'Tuesday 04:00: 0 events' });
  fireEvent.click(empty);
  expect(empty).toHaveAttribute('aria-pressed', 'true');
  expect(peak).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByText('Tuesday · 04:00–04:59')).toBeInTheDocument();
  expect(
    screen.getByText('No recorded events in this hour.'),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Monday 13:00: 3 events' }),
  );
  expect(
    screen.getByText('No identified artist credits in this hour.'),
  ).toBeInTheDocument();
});

it('switches monthly years and preserves filters in entity drilldowns', () => {
  render(
    <Insights
      report={report}
      query="range=28d&minimum_ms=30000&timezone=UTC&content=all"
    />,
  );
  expect(screen.getByRole('combobox', { name: 'Insights year' })).toHaveValue(
    '2026',
  );
  expect(
    screen.getByRole('img', {
      name: '2026-01: 2 first appearances, 5 returning events',
    }),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Insights year' }), {
    target: { value: '2025' },
  });
  expect(
    screen.getByRole('img', {
      name: '2025-12: 2 first appearances, 1 returning events',
    }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('2026-01', { exact: true }),
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Alpha', exact: true })[0],
  );
  expect(screen.getByRole('dialog', { name: 'Alpha' })).toHaveTextContent(
    'range=28d&minimum_ms=30000&timezone=UTC&content=music',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Close details' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('opens Insights through app navigation and refreshes when the main filters change', async () => {
  history.replaceState(null, '', '/?tab=rankings');
  const fetcher = vi.fn(
    async (input: string) =>
      new Response(
        JSON.stringify(
          input === '/api/session'
            ? { authenticated: true, password_required: false }
            : report,
        ),
        { headers: { 'Content-Type': 'application/json' } },
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <App />
    </QueryClientProvider>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Insights', exact: true }),
  );
  expect(
    await screen.findByRole('heading', {
      name: 'The patterns behind your plays',
    }),
  ).toBeInTheDocument();
  expect(window.location.search).toBe('?tab=insights');
  fireEvent.change(
    screen.getByRole('combobox', { name: 'Period', exact: true }),
    { target: { value: '28d' } },
  );
  await screen.findByRole('heading', {
    name: 'The patterns behind your plays',
  });
  expect(
    fetcher.mock.calls.some(
      ([url]) => url.startsWith('/api/report?') && url.includes('range=28d'),
    ),
  ).toBe(true);
});

it('renders populated relationships, repeat runs, returns and artist depth with track drilldowns', () => {
  const beta = { ...alpha, key: 'beta', name: 'Beta', artist: 'Beta' };
  const track = {
    ...alpha,
    key: 'spotify:track:A',
    name: 'Favorite',
    uri: 'spotify:track:A',
  };
  render(
    <Insights
      query="content=music&timezone=UTC"
      report={{
        ...report,
        insights: {
          ...data,
          connections: [{ left: alpha, right: beta, count: 4, days: 2 }],
          connected_transitions: 8,
          repeat_runs: [
            {
              entity: track,
              count: 3,
              start: '2026-01-01T12:00:00Z',
              end: '2026-01-01T12:10:00Z',
            },
          ],
          rediscoveries: [
            {
              entity: track,
              gap_days: 365,
              previous: '2025-01-01',
              returned: '2026-01-01',
            },
          ],
          artist_depth: [
            {
              entity: alpha,
              count: 10,
              unique_tracks: 3,
              active_months: 2,
              top_track: track,
              top_track_count: 6,
            },
          ],
        },
      }}
    />,
  );
  expect(screen.getByText('4 transitions')).toBeInTheDocument();
  expect(
    screen.getByText('50.0% of 8 eligible artist transitions'),
  ).toBeInTheDocument();
  expect(screen.getByText('in a row')).toBeInTheDocument();
  expect(screen.getByText('days apart')).toBeInTheDocument();
  expect(
    screen.getByText('60.0% of this artist’s events · 6 events'),
  ).toBeInTheDocument();
  fireEvent.click(
    screen.getAllByRole('button', { name: 'Favorite', exact: true })[0],
  );
  expect(screen.getByRole('dialog', { name: 'Favorite' })).toBeInTheDocument();
});
