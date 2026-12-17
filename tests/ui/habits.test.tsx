import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ListeningInsights } from '../../src/shared/insights';
import type { DailyTrend, HabitsReport } from '../../src/shared/types';
import { Habits } from '../../src/components/explore/Habits';
import { report } from './fixtures/report';

// Gateway retries keep their policy but not the five-second wait.
vi.mock('../../src/lib/gateway-retry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/gateway-retry')>()),
  GATEWAY_RETRY_DELAY: 10,
}));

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

const baseHabits: HabitsReport = {
  filters: report.filters,
  period: report.period,
  coverage: report.coverage,
  summary: report.summary,
  hours: report.hours!,
  insights,
};

const baseDailyTrend: DailyTrend = {
  filters: report.filters,
  period: report.period,
  daily: report.daily!,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(
  habitsPayload: HabitsReport = baseHabits,
  dailyPayload: DailyTrend = baseDailyTrend,
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      calls.push(input);
      const body = input.startsWith('/api/explore/daily-trend')
        ? dailyPayload
        : habitsPayload;
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  render(
    <QueryClientProvider client={client}>
      <Habits query="timezone=UTC" />
    </QueryClientProvider>,
  );
  return calls;
}

it('lets hourly inspection work without playback', async () => {
  const user = userEvent.setup();
  const calls = mount();
  const peak = await screen.findByRole('button', {
    name: '21:00 · 9 recorded events',
  });
  expect(
    screen.queryByRole('button', { name: 'Play', exact: true }),
  ).not.toBeInTheDocument();
  expect(peak).toHaveAttribute('aria-pressed', 'true');
  const morning = screen.getByRole('button', {
    name: '08:00 · 3 recorded events',
  });
  await user.click(morning);
  expect(morning).toHaveAttribute('aria-pressed', 'true');
  expect(peak).toHaveAttribute('aria-pressed', 'false');
  expect(calls.some((url) => url.startsWith('/api/explore/habits'))).toBe(true);
  expect(calls.some((url) => url.startsWith('/api/explore/daily-trend'))).toBe(
    false,
  );
});

it('labels the trend disclosure and lazily fetches daily trend once across toggles', async () => {
  const user = userEvent.setup();
  const calls = mount();
  const summary = await screen.findByText('Listening over time & data notes');
  expect(
    screen.getByText('Measured hours · archive context'),
  ).toBeInTheDocument();
  expect(
    calls.filter((url) => url.startsWith('/api/explore/daily-trend')),
  ).toHaveLength(0);

  await user.click(summary);
  expect(
    await screen.findByRole('heading', { name: 'Your listening over time' }),
  ).toBeInTheDocument();
  expect(
    calls.filter((url) => url.startsWith('/api/explore/daily-trend')),
  ).toHaveLength(1);

  // Closing and reopening reuses the cached daily trend response.
  await user.click(summary);
  await user.click(summary);
  await waitFor(() =>
    expect(
      screen.getByRole('heading', { name: 'Your listening over time' }),
    ).toBeInTheDocument(),
  );
  expect(
    calls.filter((url) => url.startsWith('/api/explore/daily-trend')),
  ).toHaveLength(1);
});

it('says one of each in the singular', async () => {
  const user = userEvent.setup();
  mount({
    ...baseHabits,
    hours: [{ hour: 7, count: 1 }],
    summary: {
      ...report.summary,
      measured_events: 1,
      first_observed_artists: 1,
      longest_observed_streak: 1,
      estimated_events: 1,
    },
  });
  expect(
    await screen.findByRole('button', { name: '07:00 · 1 recorded event' }),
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

it('shows the empty-selection state when habits has zero events', async () => {
  mount({
    ...baseHabits,
    summary: { ...report.summary, events: 0 },
  });
  expect(
    await screen.findByText('No listening events in this selection'),
  ).toBeInTheDocument();
});

it('diagnoses narrowing filters and invokes recovery callbacks when habits has zero events', async () => {
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  const onAnchorLatest = vi.fn();
  const onClearMinimumMs = vi.fn();
  const onShowAllMusic = vi.fn();
  const onResetFilters = vi.fn();
  const onOpenImport = vi.fn();
  const narrowedFilters = {
    ...report.filters,
    range: '28d' as const,
    anchor: 'today' as const,
    minimum_ms: 30000,
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        ...baseHabits,
        filters: narrowedFilters,
        period: { from: '2026-11-20', to: '2026-12-17' },
        summary: { ...report.summary, events: 0 },
      }),
    ),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  render(
    <QueryClientProvider client={client}>
      <Habits
        query="timezone=UTC&range=28d&anchor=today&content=music&minimum_ms=30000"
        filters={narrowedFilters}
        archive={{
          first_day: '2023-01-01',
          last_day: '2026-10-01',
          day: '2026-12-17',
        }}
        onOpenImport={onOpenImport}
        onAllHistory={onAllHistory}
        onAnchorLatest={onAnchorLatest}
        onClearMinimumMs={onClearMinimumMs}
        onShowAllMusic={onShowAllMusic}
        onResetFilters={onResetFilters}
      />
    </QueryClientProvider>,
  );

  expect(
    await screen.findByRole('heading', {
      name: 'No listening events in this selection',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'Your active filters fall outside your recorded listening history.',
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'Selected period: Last 28 days ending today · Nov 20 – Dec 17, 2026',
    ),
  ).toBeInTheDocument();

  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  await user.click(
    screen.getByRole('button', { name: 'End on latest recorded day' }),
  );
  await user.click(screen.getByRole('button', { name: 'Show every event' }));
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));
  await user.click(screen.getByRole('button', { name: 'Open your data' }));

  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(onAnchorLatest).toHaveBeenCalledOnce();
  expect(onClearMinimumMs).toHaveBeenCalledOnce();
  expect(onResetFilters).toHaveBeenCalledOnce();
  expect(onOpenImport).toHaveBeenCalledOnce();
});

it('retries a gateway timeout and says the report is taking longer, as the report did', async () => {
  let resolveRetry!: (response: Response) => void;
  const fetch = vi.fn((input: string) =>
    fetch.mock.calls.length === 1
      ? Promise.resolve(
          Response.json({ error: 'Gateway timeout' }, { status: 504 }),
        )
      : input.startsWith('/api/explore/habits')
        ? new Promise<Response>((done) => {
            resolveRetry = done;
          })
        : Promise.resolve(Response.json(baseDailyTrend)),
  );
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  render(
    <QueryClientProvider client={client}>
      <Habits query="timezone=UTC" />
    </QueryClientProvider>,
  );
  expect(
    await screen.findByText(
      'The report is taking longer than expected. Retrying the same selection…',
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  // The notice shows during the retry wait; answer once the retry is sent.
  await waitFor(() => expect(resolveRetry).toBeTypeOf('function'));
  await act(async () => resolveRetry(Response.json(baseHabits)));
  expect(
    await screen.findByRole('button', { name: '21:00 · 9 recorded events' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText(/taking longer than expected/),
  ).not.toBeInTheDocument();
  expect(
    fetch.mock.calls.filter(([url]) => url.startsWith('/api/explore/habits')),
  ).toHaveLength(2);
  client.clear();
});
