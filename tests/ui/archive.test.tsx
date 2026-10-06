import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';
import { Archive } from '../../src/components/Archive';
import { emptyTimeline } from './fixtures/home-timeline';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const coverage = {
  first: null,
  last: null,
  observations: 0,
  effective: 0,
  sources: [],
  reconciled: 0,
  review: 0,
  rejected: 0,
  revision: 0,
};
const archive = {
  coverage,
  imports: [],
  spotify_attempts: [],
  spotify: {
    configured: false,
    connected: false,
    enabled: false,
    interval_minutes: 15,
    cooldown_until: 0,
  },
};
const summary = {
  events: 0,
  measured_ms: 0,
  measured_events: 0,
  estimated_ms: 0,
  estimated_events: 0,
  unique_tracks: 0,
  unique_artists: 0,
  active_days: 0,
  longest_observed_streak: 0,
  first_observed_artists: 0,
};
const report = {
  coverage,
  summary,
  period: { from: null, to: null },
  tracks: [],
  artists: [],
  albums: [],
  daily: [],
  hours: [],
  weekly: [],
};
function mount(element: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
  return client;
}
function mockApi(handler?: (url: string, init?: RequestInit) => unknown) {
  const mock = vi.fn(async (input: string, init?: RequestInit) => {
    const value =
      handler?.(input, init) ??
      (input === '/api/session'
        ? { authenticated: true, password_required: false }
        : input === '/api/import-jobs'
          ? { jobs: [] }
          : input.startsWith('/api/report')
            ? report
            : input.startsWith('/api/home-timeline')
              ? emptyTimeline
              : archive);
    return new Response(JSON.stringify(value), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}
describe('offline app', () => {
  it('exposes concise filter labels and supports latest versus current windows', async () => {
    const fetcher = mockApi();
    mount(<App />);
    fireEvent.click(await screen.findByRole('button', { name: '28 days' }));
    fireEvent.click(screen.getByRole('button', { name: /More filters/ }));
    expect(
      screen.getByRole('combobox', { name: 'Timezone', exact: true }),
    ).toBeInTheDocument();
    fireEvent.change(
      await screen.findByRole('combobox', { name: 'Window ends', exact: true }),
      { target: { value: 'today' } },
    );
    await waitFor(() =>
      expect(
        fetcher.mock.calls.some(
          ([url]) => url.includes('range=28d') && url.includes('anchor=today'),
        ),
      ).toBe(true),
    );
  });
  it('shows empty Spotify polls separately from import history', async () => {
    const withAttempts = {
      ...archive,
      spotify_attempts: [
        {
          id: 1,
          started_at: '2026-09-26T12:00:00Z',
          completed_at: '2026-09-26T12:00:01Z',
          outcome: 'empty',
          received: 0,
          inserted: 0,
          error: null,
        },
      ],
    };
    mockApi((url) => (url === '/api/archive' ? withAttempts : undefined));
    mount(
      <>
        <Archive section="connections" />
        <Archive section="import" />
      </>,
    );
    expect(await screen.findByText('No new activity')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Import history' }),
    ).toBeInTheDocument();
  });
  it('opens without Spotify and guides an empty archive to imports', async () => {
    const fetcher = mockApi();
    mount(<App />);
    expect(
      await screen.findByText('No listening in this selection.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open your data' }));
    expect(
      await screen.findByRole('heading', {
        name: 'Add your listening history',
      }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Connections & artwork/ }),
    );
    expect(
      await screen.findByRole('button', { name: 'Connect Spotify' }),
    ).toBeDisabled();
    expect(fetcher.mock.calls.every(([url]) => url.startsWith('/api/'))).toBe(
      true,
    );
  });
  it('imports JSON, shows the result, and refreshes local reports', async () => {
    const job = {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'history.json',
      stage: 'complete',
      bytes: 2,
      created_at: '2026-09-12T00:00:00Z',
      updated_at: '2026-09-12T00:00:00Z',
      retryable: false,
      result: {
        name: 'history.json',
        source: 'standard',
        records: 1,
        inserted: 1,
        rejected: 0,
        already_imported: false,
      },
    };
    let uploaded = false;
    const fetcher = mockApi((url) => {
      if (url.startsWith('/api/import-jobs?')) {
        uploaded = true;
        return job;
      }
      if (url === '/api/import-jobs') return { jobs: uploaded ? [job] : [] };
      if (url === '/api/import-jobs/' + job.id) return job;
    });
    const client = mount(<Archive section="import" />);
    await screen.findByText('Archive coverage');
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Import JSON files' }),
      ).toBeEnabled(),
    );
    const file = new File(['[]'], 'history.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', {
      value: () => {
        throw new Error('Browser must upload the original file.');
      },
    });
    fireEvent.change(screen.getByLabelText('History JSON files'), {
      target: { files: [file] },
    });
    expect(
      await screen.findByText('history.json: 1 observations added'),
    ).toBeInTheDocument();
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    expect(
      fetcher.mock.calls.some(
        ([url, init]) =>
          url.startsWith('/api/import-jobs?') &&
          init?.method === 'POST' &&
          init.body === file,
      ),
    ).toBe(true);
  });
  it('shows server parse errors without pretending the import succeeded', async () => {
    const job = {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'history.json',
      stage: 'failed',
      error: 'The uploaded file is not valid JSON.',
      retryable: true,
      bytes: 3,
      created_at: '2026-09-12T00:00:00Z',
      updated_at: '2026-09-12T00:00:00Z',
    };
    let uploaded = false;
    mockApi((url) => {
      if (url.startsWith('/api/import-jobs?')) {
        uploaded = true;
        return job;
      }
      if (url === '/api/import-jobs') return { jobs: uploaded ? [job] : [] };
      if (url === '/api/import-jobs/' + job.id) return job;
    });
    mount(<Archive section="import" />);
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Import JSON files' }),
      ).toBeEnabled(),
    );
    const file = new File(['bad'], 'history.json', {
      type: 'application/json',
    });
    Object.defineProperty(file, 'text', { value: async () => 'bad' });
    fireEvent.change(screen.getByLabelText('History JSON files'), {
      target: { files: [file] },
    });
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
    expect(
      screen.getByRole('button', { name: 'Import JSON files' }),
    ).toBeEnabled();
  });
});
