import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';
import { Archive } from '../../src/components/Archive';
import { ArchiveCoverage } from '../../src/components/archive/ArchiveCoverage';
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
          : input.startsWith('/api/imports')
            ? { total: 0, imports: [] }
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
    const user = userEvent.setup();
    const fetcher = mockApi();
    mount(<App />);
    // The period and filters sit behind one control in the top bar.
    await user.click(
      await screen.findByRole('button', { name: /^Period and filters/ }),
    );
    await user.click(screen.getByRole('button', { name: '28 days' }));
    await user.click(screen.getByRole('button', { name: /More filters/ }));
    expect(
      screen.getByRole('combobox', { name: 'Timezone', exact: true }),
    ).toBeInTheDocument();
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Window ends', exact: true }),
      'today',
    );
    await waitFor(() =>
      expect(
        fetcher.mock.calls.some(
          ([url]) => url.includes('range=28d') && url.includes('anchor=today'),
        ),
      ).toBe(true),
    );
  });
  it('pages through import history', async () => {
    const user = userEvent.setup();
    const imports = Array.from({ length: 45 }, (_, i) => ({
      id: `import-${i}`,
      name: `file-${i}.json`,
      source: 'file',
      imported_at: '2026-09-26T12:00:00Z',
      records: 1,
      rejected: 0,
    }));
    const fetcher = mockApi((url) => {
      if (!url.startsWith('/api/imports')) return undefined;
      const params = new URLSearchParams(url.split('?')[1]);
      const offset = Number(params.get('offset')),
        limit = Number(params.get('limit'));
      return { total: 45, imports: imports.slice(offset, offset + limit) };
    });
    mount(<Archive section="import" />);
    expect(await screen.findByText('1–20 of 45')).toBeInTheDocument();
    expect(screen.getByText('file-0.json')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('21–40 of 45')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('41–45 of 45')).toBeInTheDocument();
    expect(await screen.findByText('file-44.json')).toBeInTheDocument();
    expect(screen.queryByText('file-0.json')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(
      fetcher.mock.calls.some(
        ([url]) => url === '/api/imports?offset=40&limit=20',
      ),
    ).toBe(true);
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
    const user = userEvent.setup();
    const fetcher = mockApi();
    mount(<App />);
    expect(
      await screen.findByText('No listening in this selection.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Open your data' }));
    expect(
      await screen.findByRole('heading', {
        name: 'Add your listening history',
      }),
    ).toBeInTheDocument();
    await user.click(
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
    const user = userEvent.setup();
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
    await screen.findByRole('heading', { name: 'Add your listening history' });
    expect(
      screen.queryByRole('heading', { name: 'Archive coverage' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Public page' }),
    ).not.toBeInTheDocument();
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
    await user.upload(screen.getByLabelText('History JSON files'), file);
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
    const user = userEvent.setup();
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
    await user.upload(screen.getByLabelText('History JSON files'), file);
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
    expect(
      screen.getByRole('button', { name: 'Import JSON files' }),
    ).toBeEnabled();
  });

  it.each(['import', 'library', 'connections', 'access'] as const)(
    'shows /api/archive failure with Try again on the %s tab',
    async (section) => {
      const user = userEvent.setup();
      let failArchive = true;
      const fetcher = vi.fn(async (input: string) => {
        if (input === '/api/archive' && failArchive) {
          return new Response(
            JSON.stringify({ error: 'Archive database unavailable.' }),
            { status: 503, headers: { 'Content-Type': 'application/json' } },
          );
        }
        const value =
          input === '/api/import-jobs'
            ? { jobs: [] }
            : input.startsWith('/api/imports')
              ? { total: 0, imports: [] }
              : input === '/api/metadata'
                ? {
                    enabled: false,
                    connected: false,
                    running: false,
                    pause_reason: null,
                    cooldown_until: 0,
                    budget: { used: 0, limit: 50 },
                    jobs: [],
                    recent: [],
                    coverage: {
                      tracks: 0,
                      events: 0,
                      tracks_with_artwork: 0,
                      events_with_artwork: 0,
                    },
                  }
                : input === '/api/passkeys'
                  ? { passkeys: [], status: { enabled: false } }
                  : input.startsWith('/api/backups') ||
                      input.startsWith('/api/public-page') ||
                      input.startsWith('/api/exclusions') ||
                      input.startsWith('/api/groups')
                    ? {}
                    : archive;
        return new Response(JSON.stringify(value), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });
      vi.stubGlobal('fetch', fetcher);
      mount(<Archive section={section} />);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('Archive database unavailable.');
      failArchive = false;
      await user.click(
        within(alert).getByRole('button', { name: 'Try again' }),
      );
      await waitFor(() =>
        expect(
          screen.queryByText('Archive database unavailable.'),
        ).not.toBeInTheDocument(),
      );
    },
  );

  it('shows inline error with Try again and pending labels for Spotify connection actions', async () => {
    const user = userEvent.setup();
    let failSync = true;
    let resolveSync: (() => void) | null = null;
    const connectedArchive = {
      ...archive,
      spotify: {
        configured: true,
        connected: true,
        enabled: true,
        interval_minutes: 15,
        cooldown_until: 0,
      },
    };
    const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
      if (input === '/api/spotify/sync' && init?.method === 'POST') {
        if (failSync) {
          await new Promise<void>((resolve) => {
            resolveSync = resolve;
          });
          return new Response(
            JSON.stringify({ error: 'Spotify sync timed out.' }),
            { status: 502, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (input === '/api/spotify/polling' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({ error: 'Could not update polling.' }),
          { status: 500, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (input === '/api/metadata') {
        return new Response(
          JSON.stringify({
            enabled: false,
            connected: true,
            running: false,
            pause_reason: null,
            cooldown_until: 0,
            budget: { used: 0, limit: 50 },
            jobs: [],
            recent: [],
            coverage: {
              tracks: 0,
              events: 0,
              tracks_with_artwork: 0,
              events_with_artwork: 0,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify(connectedArchive), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetcher);
    mount(<Archive section="connections" />);
    const syncBtn = await screen.findByRole('button', {
      name: 'Sync recent activity',
    });
    const clickPromise = user.click(syncBtn);
    expect(
      await screen.findByRole('button', { name: 'Syncing recent activity…' }),
    ).toBeDisabled();
    resolveSync!();
    await clickPromise;
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Spotify sync timed out.');
    failSync = false;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(
        screen.queryByText('Spotify sync timed out.'),
      ).not.toBeInTheDocument(),
    );
    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/spotify/sync').length,
    ).toBe(2);

    // Polling failure clears prior errors and supports Try again.
    await user.click(
      screen.getByRole('button', { name: 'Pause history polling' }),
    );
    const pollingAlert = await screen.findByRole('alert');
    expect(pollingAlert).toHaveTextContent('Could not update polling.');
    await user.click(
      within(pollingAlert).getByRole('button', { name: 'Try again' }),
    );
    await waitFor(() =>
      expect(
        fetcher.mock.calls.filter(([url]) => url === '/api/spotify/polling')
          .length,
      ).toBe(2),
    );
  });

  it('shows loading, empty, and retryable error states in ImportHistory', async () => {
    const user = userEvent.setup();
    let failImports = true;
    let resolveImports: (() => void) | null = null;
    const fetcher = vi.fn(async (input: string) => {
      if (input.startsWith('/api/imports')) {
        if (resolveImports === null && failImports) {
          await new Promise<void>((resolve) => {
            resolveImports = resolve;
          });
        }
        if (failImports) {
          return new Response(
            JSON.stringify({ error: 'Failed to load imports.' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ total: 0, imports: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      const value =
        input === '/api/import-jobs'
          ? { jobs: [] }
          : input.startsWith('/api/backups') ||
              input.startsWith('/api/public-page')
            ? {}
            : archive;
      return new Response(JSON.stringify(value), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetcher);
    mount(<Archive section="import" />);
    expect(
      await screen.findByText('Loading import history…'),
    ).toBeInTheDocument();
    resolveImports!();
    const importAlert = await screen.findByRole('alert');
    expect(importAlert).toHaveTextContent('Failed to load imports.');
    failImports = false;
    await user.click(
      within(importAlert).getByRole('button', { name: 'Try again' }),
    );
    expect(
      await screen.findByText('No imports recorded yet.'),
    ).toBeInTheDocument();
  });

  it('shows retryable error state for review records in ArchiveCoverage', async () => {
    const user = userEvent.setup();
    let failReview = true;
    const fetcher = vi.fn(async (input: string) => {
      if (input === '/api/review') {
        if (failReview) {
          return new Response(
            JSON.stringify({ error: 'Review endpoint unavailable.' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ ambiguous: [], rejected: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetcher);
    mount(<ArchiveCoverage coverage={coverage} />);
    await user.click(
      screen.getByRole('button', { name: 'Inspect review records' }),
    );
    const reviewAlert = await screen.findByRole('alert');
    expect(reviewAlert).toHaveTextContent('Review endpoint unavailable.');
    failReview = false;
    await user.click(
      within(reviewAlert).getByRole('button', { name: 'Try again' }),
    );
    expect(
      await screen.findByText('No records require review.'),
    ).toBeInTheDocument();
  });
});
