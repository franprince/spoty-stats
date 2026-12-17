import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render as renderUI, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Report } from '../../src/shared/types';
import type {
  InsightEntity,
  ListeningInsights,
  ListeningPatterns,
} from '../../src/shared/insights';
import { Insights } from '../../src/components/Insights';
import { Explore } from '../../src/components/Explore';
import App from '../../src/App';

function render(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return renderUI(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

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
  patterns: { clocks: [], shared_days: [], taste_shifts: [], boomerangs: [] },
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

it('shows Habits in Explore only once the insights report is available', async () => {
  const props = { query: 'content=music', section: 'habits', month: '' };
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { insights, ...dashboard } = report;
  const { rerender } = render(
    <Explore {...props} report={dashboard} onSection={() => {}} />,
  );
  expect(
    screen.queryByRole('heading', { name: 'Your daily rhythm' }),
  ).not.toBeInTheDocument();
  expect(document.querySelectorAll('.analytics-skeleton')).toHaveLength(0);
  rerender(<Explore {...props} report={report} onSection={() => {}} />);
  expect(
    await screen.findByRole('heading', { name: 'Your daily rhythm' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText('Listening over time & data notes'),
  ).toBeInTheDocument();
  expect(screen.getByText('60.0%')).toBeInTheDocument();
});

it('makes heatmap cells selectable by keyboard-accessible buttons and explains empty hours', async () => {
  const user = userEvent.setup();
  render(<Insights report={report} query="content=music" />);
  const peak = screen.getByRole('button', { name: 'Monday 12:00: 7 events' });
  expect(peak).toHaveAttribute('aria-pressed', 'true');
  const empty = screen.getByRole('button', { name: 'Tuesday 04:00: 0 events' });
  await user.click(empty);
  expect(empty).toHaveAttribute('aria-pressed', 'true');
  expect(peak).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByText('Tuesday · 04:00–04:59')).toBeInTheDocument();
  expect(
    screen.getByText('No recorded events in this hour.'),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Monday 13:00: 3 events' }),
  );
  expect(
    screen.getByText('No identified artist credits in this hour.'),
  ).toBeInTheDocument();
});

it('navigates WeeklyPulse as a single Tab stop with arrow keys, Home, End, and Enter', async () => {
  const user = userEvent.setup();
  render(<Insights report={report} query="content=music" />);

  const cells = [
    ...document.querySelectorAll<HTMLButtonElement>('.heatmap-cell'),
  ];
  expect(cells).toHaveLength(168);
  expect(cells.filter((cell) => cell.tabIndex === 0)).toHaveLength(1);

  const peak = screen.getByRole('button', { name: 'Monday 12:00: 7 events' });
  expect(peak).toHaveAttribute('tabindex', '0');

  peak.focus();
  expect(peak).toHaveFocus();

  await user.keyboard('{ArrowRight}');
  const mon13 = screen.getByRole('button', { name: 'Monday 13:00: 3 events' });
  expect(mon13).toHaveFocus();
  expect(mon13).toHaveAttribute('tabindex', '0');
  expect(peak).toHaveAttribute('tabindex', '-1');

  await user.keyboard('{ArrowDown}');
  const tue13 = screen.getByRole('button', { name: 'Tuesday 13:00: 0 events' });
  expect(tue13).toHaveFocus();

  await user.keyboard('{Enter}');
  expect(tue13).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Tuesday · 13:00–13:59')).toBeInTheDocument();

  await user.keyboard('{Home}');
  expect(
    screen.getByRole('button', { name: 'Monday 00:00: 0 events' }),
  ).toHaveFocus();

  await user.keyboard('{End}');
  const sun23 = screen.getByRole('button', { name: 'Sunday 23:00: 0 events' });
  expect(sun23).toHaveFocus();

  // Tab exits the 168-cell heatmap in a single stop.
  await user.tab();
  expect(document.activeElement).not.toHaveClass('heatmap-cell');
});

it('switches monthly years and preserves filters in entity drilldowns', async () => {
  const user = userEvent.setup();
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
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Insights year' }),
    '2025',
  );
  expect(
    screen.getByRole('img', {
      name: '2025-12: 2 first appearances, 1 returning events',
    }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('2026-01', { exact: true }),
  ).not.toBeInTheDocument();
  await user.click(
    screen.getAllByRole('button', { name: 'Alpha', exact: true })[0],
  );
  expect(screen.getByRole('dialog', { name: 'Alpha' })).toHaveTextContent(
    'range=28d&minimum_ms=30000&timezone=UTC&content=music',
  );
  await user.click(screen.getByRole('button', { name: 'Close details' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('opens Habits through app navigation and refreshes when the main filters change', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '/?tab=favorites');
  const fetcher = vi.fn(async (input: string) =>
    // Explore's default section may load before Habits is chosen; it has no fixture.
    input.startsWith('/api/explore/')
      ? new Response('{}', { status: 404 })
      : new Response(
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
  await user.click(
    await screen.findByRole('button', { name: 'Explore', exact: true }),
  );
  await user.click(await screen.findByRole('button', { name: /^Habits/ }));
  expect(
    await screen.findByRole('heading', {
      name: 'Your changing soundtrack',
    }),
  ).toBeInTheDocument();
  expect(window.location.search).toBe('?tab=explore&section=habits');
  // The period and filters sit behind one control in the top bar.
  await user.click(screen.getByRole('button', { name: /^Period and filters/ }));
  await user.click(screen.getByRole('button', { name: '28 days' }));
  await screen.findByRole('heading', {
    name: 'Your changing soundtrack',
  });
  expect(
    fetcher.mock.calls.some(
      ([url]) => url.startsWith('/api/report?') && url.includes('range=28d'),
    ),
  ).toBe(true);
});

it('renders populated relationships, repeat runs, returns and artist depth with track drilldowns', async () => {
  const user = userEvent.setup();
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
  await user.click(
    screen.getAllByRole('button', { name: 'Favorite', exact: true })[0],
  );
  expect(screen.getByRole('dialog', { name: 'Favorite' })).toBeInTheDocument();
});

const beta: InsightEntity = {
  ...alpha,
  key: 'beta',
  name: 'Beta',
  artist: 'Beta',
};
const hours = (hour: number, count: number) =>
  Array.from({ length: 24 }, (_, h) => (h === hour ? count : 0));
const patterns: ListeningPatterns = {
  clocks: [alpha, beta].map((entity, i) => ({
    entity,
    count: 10,
    hours: hours(i ? 12 : 23, 10),
    baseline_count: 20,
    baseline_hours: hours(12, 10).map((n, h) => n + (h === 23 ? 10 : 0)),
    peak_hour: i ? 12 : 23,
    peak_lift: 2,
  })),
  shared_days: [
    {
      left: alpha,
      right: beta,
      left_days: 5,
      right_days: 5,
      shared_days: 5,
      total_days: 20,
      expected_days: 1.25,
      lift: 4,
    },
  ],
  taste_shifts: [
    {
      content_type: 'music',
      from: '2025-11',
      to: '2025-12',
      previous_events: 20,
      current_events: 20,
      distance: 100,
      rising: { entity: beta, change: 100 },
      fading: { entity: alpha, change: -100 },
    },
    {
      content_type: 'music',
      from: '2025-12',
      to: '2026-01',
      previous_events: 20,
      current_events: 40,
      distance: 50,
      rising: { entity: alpha, change: 50 },
      fading: { entity: beta, change: -50 },
    },
    {
      content_type: 'music',
      from: '2026-01',
      to: '2026-02',
      previous_events: 40,
      current_events: 40,
      distance: 0,
      rising: null,
      fading: null,
    },
    {
      content_type: 'podcast',
      from: '2026-02',
      to: '2026-03',
      previous_events: 20,
      current_events: 20,
      distance: 0,
      rising: null,
      fading: null,
    },
  ],
  boomerangs: [
    { home: alpha, away: beta, count: 3, days: 2 },
    { home: beta, away: alpha, count: 2, days: 1 },
  ],
};

it('renders all four new graphics with evidence and supports keyboard artist selection', async () => {
  const user = userEvent.setup();
  render(
    <Insights
      report={{ ...report, insights: { ...data, patterns } }}
      query="range=28d&minimum_ms=30000&content=all&timezone=UTC"
    />,
  );
  expect(
    screen.getByRole('img', {
      name: /Alpha hourly listening clock. Peak 23:00, 2.0 times/,
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('img', {
      name: /Alpha and Beta: 5 shared days, 1.3 expected, 4.0 times/,
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('img', {
      name: /Alpha to Beta and back: 3 boomerangs across 2 return days/,
    }),
  ).toBeInTheDocument();
  const select = screen.getByRole('combobox', { name: 'Explore an artist' });
  select.focus();
  expect(select).toHaveFocus();
  await user.selectOptions(select, 'music:beta');
  expect(
    screen.getByRole('img', {
      name: /Beta hourly listening clock. Peak 12:00/,
    }),
  ).toBeInTheDocument();
  await user.click(screen.getByText('See all 24 hours'));
  expect(
    screen.getByRole('columnheader', { name: 'Usual share' }),
  ).toBeVisible();
  await user.click(
    screen.getAllByRole('button', { name: 'Beta', exact: true })[0],
  );
  expect(screen.getByRole('dialog', { name: 'Beta' })).toHaveTextContent(
    'range=28d&minimum_ms=30000&content=music&timezone=UTC',
  );
});

it('explores taste-shift years, zero shifts, separate content, and directional boomerangs', async () => {
  const user = userEvent.setup();
  render(
    <Insights
      report={{ ...report, insights: { ...data, patterns } }}
      query=""
    />,
  );
  const january = screen.getByRole('button', {
    name: '2026-01: 50.0% taste shift',
  });
  expect(january).toHaveAttribute('aria-pressed', 'true');
  const february = screen.getByRole('button', {
    name: '2026-02: 0.0% taste shift',
  });
  await user.click(february);
  expect(february).toHaveAttribute('aria-pressed', 'true');
  expect(january).toHaveAttribute('aria-pressed', 'false');
  expect(
    screen.getByText(
      'The artist proportions are identical in these two months.',
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /2026-04: .*taste shift/ }),
  ).not.toBeInTheDocument();
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Taste shift year' }),
    '2025',
  );
  expect(
    screen.getByRole('button', { name: '2025-12: 100.0% taste shift' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Taste shift content' }),
    'podcast',
  );
  expect(
    screen.getByRole('button', { name: '2026-03: 0.0% taste shift' }),
  ).toBeInTheDocument();
  const loop = screen.getByRole('combobox', { name: 'Explore a boomerang' });
  await user.selectOptions(loop, JSON.stringify(['music:beta', 'music:alpha']));
  expect(
    screen.getByRole('img', {
      name: /Beta to Alpha and back: 2 boomerangs across 1 return days/,
    }),
  ).toBeInTheDocument();
});

it('resolves stale chart selections after filtering and shows finite empty states', async () => {
  const user = userEvent.setup();
  const { rerender } = render(
    <Insights
      report={{ ...report, insights: { ...data, patterns } }}
      query=""
    />,
  );
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Explore an artist' }),
    'music:beta',
  );
  rerender(
    <Insights
      report={{
        ...report,
        insights: {
          ...data,
          patterns: { ...patterns, clocks: [patterns.clocks[0]] },
        },
      }}
      query=""
    />,
  );
  expect(
    screen.getByRole('combobox', { name: 'Explore an artist' }),
  ).toHaveValue('music:alpha');
  rerender(<Insights report={report} query="" />);
  expect(
    screen.getByText(/An artist needs at least 10 events/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/No above-baseline pairings yet/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Taste shifts need two consecutive calendar months/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/No boomerangs in this selection/),
  ).toBeInTheDocument();
  expect(screen.queryByText(/NaN|Infinity/)).not.toBeInTheDocument();
});
