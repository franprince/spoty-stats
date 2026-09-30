import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';
import { Overview } from '../../src/components/Overview';
import { Explore } from '../../src/components/Explore';
import type { DashboardReport, Ranking } from '../../src/shared/types';

const artist: Ranking = {
  key: 'artist',
  name: 'A familiar artist',
  count: 12,
  measured_ms: 0,
  measured_events: 0,
  first_observed: '2026-09-01',
};
const report: DashboardReport = {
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
const clients: QueryClient[] = [];
function mount(element = <App />) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>{element}</QueryClientProvider>,
  );
}
function mockArchive() {
  const fetcher = vi.fn(
    async (url: string) =>
      new Response(
        JSON.stringify(
          url === '/api/session'
            ? { authenticated: true }
            : url.includes('/analytics/revision')
              ? { revision: 1 }
              : report,
        ),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
afterEach(() => {
  cleanup();
  clients.forEach((client) => client.clear());
  clients.length = 0;
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

it('shows unknown duration honestly and lets hourly inspection work without playback', () => {
  mount(<Overview report={report} />);
  const metrics = screen.getByLabelText('Selected listening summary');
  expect(within(metrics).getByText('Unknown')).toBeInTheDocument();
  expect(screen.getByText(/Album names aren’t available/)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Play', exact: true }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Replay', exact: true }),
  ).not.toBeInTheDocument();
  const peak = screen.getByRole('button', {
    name: '21:00 · 9 recorded events',
  });
  expect(peak).toHaveAttribute('aria-pressed', 'true');
  const morning = screen.getByRole('button', {
    name: '08:00 · 3 recorded events',
  });
  fireEvent.click(morning);
  expect(morning).toHaveAttribute('aria-pressed', 'true');
  expect(peak).toHaveAttribute('aria-pressed', 'false');
});

it('opens the artist rankings from Overview and restores sections through browser history', async () => {
  mockArchive();
  mount();
  fireEvent.click(
    await screen.findByRole(
      'button',
      { name: 'All artists' },
      { timeout: 4000 },
    ),
  );
  expect(
    await screen.findByRole('heading', { name: 'Your most recorded artists' }),
  ).toBeInTheDocument();
  expect(window.location.search).toBe('?tab=rankings&kind=artists');
  await act(async () => {
    history.back();
  });
  await waitFor(() =>
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Overview',
    ),
  );
  await act(async () => {
    history.forward();
  });
  await screen.findByRole('heading', { name: 'Your most recorded artists' });
  expect(
    screen.getByRole('button', { name: 'artists', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

it('falls back from an unknown old tab and keeps the More menu dismissible', async () => {
  history.replaceState(null, '', '/?tab=missing');
  mockArchive();
  mount();
  expect(
    await screen.findByRole('heading', { name: 'Overview', level: 1 }),
  ).toBeInTheDocument();
  expect(document.title).toBe('Music Stats — Overview');
  const more = screen.getByRole('button', { name: 'More sections' });
  fireEvent.click(more);
  expect(more).toHaveAttribute('aria-expanded', 'true');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(more).toHaveAttribute('aria-expanded', 'false');
  expect(more).toHaveFocus();
  fireEvent.click(more);
  fireEvent.click(
    screen.getByRole('button', { name: 'On repeat', exact: true }),
  );
  await screen.findByRole('heading', { level: 1, name: 'On repeat' });
  expect(more).toHaveAttribute('aria-expanded', 'false');
});

it('loads Explore tools only when selected and preserves a chapter draft across switches', async () => {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(
        JSON.stringify(
          url === '/api/chapters'
            ? { chapters: [] }
            : { earlier: {}, later: {}, leaders: [] },
        ),
      );
    }),
  );
  mount(<Explore report={report} query="timezone=UTC" />);
  await screen.findByText('Artists that changed most');
  expect(calls.some((url) => url.includes('listening-stories'))).toBe(false);
  expect(calls.some((url) => url.includes('chapters'))).toBe(false);
  expect(
    screen.queryByRole('button', { name: 'Listening stories' }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Life chapters' }));
  await screen.findByText(/No chapters yet/);
  fireEvent.change(screen.getByLabelText('Chapter name'), {
    target: { value: 'A new city' },
  });
  fireEvent.change(screen.getByLabelText('Private note'), {
    target: { value: 'Keep this draft' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Compare eras' }));
  fireEvent.click(screen.getByRole('button', { name: 'Life chapters' }));
  expect(screen.getByLabelText('Chapter name')).toHaveValue('A new city');
  expect(screen.getByLabelText('Private note')).toHaveValue('Keep this draft');
});
