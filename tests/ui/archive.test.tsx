import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { list, parse } from 'postcss';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import App from '../../src/App';
import { AccessSection } from '../../src/components/archive/AccessSection';
import { ArchiveCoverage } from '../../src/components/archive/ArchiveCoverage';
import { ConnectionsSection } from '../../src/components/archive/ConnectionsSection';
import { ImportSection } from '../../src/components/archive/ImportSection';
import { LibrarySection } from '../../src/components/archive/LibrarySection';
import { emptyTimeline } from './fixtures/home-timeline';
import { renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.useRealTimers();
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
  return renderWithQuery(element).client;
}
function expectFullWidthLoadingPanel(status: Element | null) {
  expect(status).not.toBeNull();
  expect(status).toHaveClass('ui-panel');
  const group = status?.parentElement;
  expect(group).toHaveClass('archive-group');
  const layout = group?.parentElement;
  expect(layout).toHaveClass('archive-layout');
  for (const el of [status, group, layout]) {
    const style = (el as HTMLElement).style;
    expect(style.width).toBe('');
    expect(style.maxWidth).toBe('');
    expect(style.gridColumn).toBe('');
    expect(style.justifySelf).toBe('');
  }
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
    mount(<ImportSection />);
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
        <ConnectionsSection />
        <ImportSection />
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
      screen.getByRole('link', { name: /Connections & artwork/ }),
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
    const client = mount(<ImportSection />);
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
      await screen.findByText('history.json: 1 observation added'),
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
    mount(<ImportSection />);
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

  it.each(['import', 'library', 'connections'] as const)(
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
      const Section = {
        import: ImportSection,
        library: LibrarySection,
        connections: ConnectionsSection,
      }[section];
      mount(<Section />);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent("Couldn't load archive details.");
      expect(alert).toHaveTextContent('Archive database unavailable.');
      expect(
        screen.queryByRole('heading', { name: 'Add your listening history' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/No catalog cache imported yet/),
      ).not.toBeInTheDocument();
      expect(screen.queryByText('Not connected')).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Connect Spotify' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(
          /Spotify connection has not been configured by this server/,
        ),
      ).not.toBeInTheDocument();
      if (section === 'import') {
        expect(
          screen.getByRole('heading', { name: 'Scheduled backups' }),
        ).toBeInTheDocument();
        expect(
          screen.getByRole('heading', { name: 'Import history' }),
        ).toBeInTheDocument();
        expect(
          await screen.findByText(/Scheduled backups are off/),
        ).toBeInTheDocument();
      } else if (section === 'library') {
        expect(
          screen.getByRole('heading', { name: 'Exclusions' }),
        ).toBeInTheDocument();
        expect(
          screen.getByRole('heading', { name: 'Duplicate songs' }),
        ).toBeInTheDocument();
        expect(
          screen.getByRole('button', { name: 'Review duplicate songs' }),
        ).toBeEnabled();
        expect(
          await screen.findByText('No songs or artists excluded.'),
        ).toBeInTheDocument();
      } else {
        expect(
          screen.getByRole('heading', { name: 'Complete missing metadata' }),
        ).toBeInTheDocument();
        expect(
          await screen.findByText('Spotify track IDs with a saved artwork URL'),
        ).toBeInTheDocument();
      }
      failArchive = false;
      await user.click(
        within(alert).getByRole('button', { name: 'Try again' }),
      );
      await waitFor(() =>
        expect(
          screen.queryByText('Archive database unavailable.'),
        ).not.toBeInTheDocument(),
      );
      const expectedHeading = {
        import: 'Add your listening history',
        library: 'Saved artist and album data',
        connections: 'Spotify connection',
      }[section];
      expect(
        await screen.findByRole('heading', { name: expectedHeading }),
      ).toBeInTheDocument();
    },
  );

  it('gates ImportSection archive slot behind a loading panel while /api/archive is pending and loads independent panels in parallel', async () => {
    let resolveArchive!: (response: Response) => void;
    const pendingArchive = new Promise<Response>((resolve) => {
      resolveArchive = resolve;
    });
    const fetcher = vi.fn((input: string) => {
      if (input === '/api/archive') return pendingArchive;
      const value =
        input === '/api/import-jobs'
          ? { jobs: [] }
          : input.startsWith('/api/imports')
            ? { imports: [], total: 0 }
            : input.startsWith('/api/backups')
              ? { enabled: false, backups: [] }
              : archive;
      return Promise.resolve(
        new Response(JSON.stringify(value), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetcher);
    mount(<ImportSection />);

    const status = screen
      .getByText('Loading archive details…')
      .closest('[role="status"]');
    expectFullWidthLoadingPanel(status);
    expect(
      screen.queryByRole('heading', { name: 'Add your listening history' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Export a selection')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Export archive data' }),
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole('heading', { name: 'Scheduled backups' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Import history' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(fetcher.mock.calls.some(([url]) => url === '/api/backups')).toBe(
        true,
      );
      expect(
        fetcher.mock.calls.some(([url]) => url.startsWith('/api/imports')),
      ).toBe(true);
    });
    expect(
      await screen.findByText(/Scheduled backups are off/),
    ).toBeInTheDocument();
    expect(screen.getByText('Loading archive details…')).toBeInTheDocument();

    resolveArchive(
      new Response(JSON.stringify(archive), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Add your listening history',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Export a selection')).toBeInTheDocument();
    expect(
      screen.queryByText('Loading archive details…'),
    ).not.toBeInTheDocument();
  });

  it('gates ConnectionsSection archive slot behind a loading panel while /api/archive is pending and loads MetadataPanel in parallel', async () => {
    let resolveArchive!: (response: Response) => void;
    const pendingArchive = new Promise<Response>((resolve) => {
      resolveArchive = resolve;
    });
    const connectedArchive = {
      ...archive,
      spotify: {
        ...archive.spotify,
        configured: true,
        connected: true,
        enabled: true,
      },
    };
    const fetcher = vi.fn((input: string) => {
      if (input === '/api/archive') return pendingArchive;
      if (input === '/api/metadata') {
        return Promise.resolve(
          new Response(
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
          ),
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify(connectedArchive), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetcher);
    mount(<ConnectionsSection />);

    const status = screen
      .getByText('Loading archive details…')
      .closest('[role="status"]');
    expectFullWidthLoadingPanel(status);
    expect(screen.queryByText('Not connected')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Connect Spotify' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(
        /Spotify connection has not been configured by this server/,
      ),
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole('heading', { name: 'Complete missing metadata' }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(fetcher.mock.calls.some(([url]) => url === '/api/metadata')).toBe(
        true,
      ),
    );
    expect(
      await screen.findByText('Spotify track IDs with a saved artwork URL'),
    ).toBeInTheDocument();
    expect(screen.getByText('Loading archive details…')).toBeInTheDocument();

    resolveArchive(
      new Response(JSON.stringify(connectedArchive), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Spotify connection' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Connected')).toBeInTheDocument();
    expect(
      screen.queryByText('Loading archive details…'),
    ).not.toBeInTheDocument();
  });

  it('gates LibrarySection archive slot behind a loading panel while /api/archive is pending, loads independent panels in parallel, and keeps panels mounted on background refetch', async () => {
    let resolveFirst!: (response: Response) => void;
    let resolveRefetch!: (response: Response) => void;
    let archiveCalls = 0;
    const populatedArchive = {
      ...archive,
      catalog: {
        entities: [{ kind: 'artist', count: 12, images: 10 }],
      },
    };
    const fetcher = vi.fn((input: string) => {
      if (input === '/api/archive') {
        archiveCalls += 1;
        if (archiveCalls === 1) {
          return new Promise<Response>((resolve) => {
            resolveFirst = resolve;
          });
        }
        return new Promise<Response>((resolve) => {
          resolveRefetch = resolve;
        });
      }
      const value = input.startsWith('/api/exclusions')
        ? { exclusions: [] }
        : input.startsWith('/api/track-groups')
          ? { groups: [] }
          : {};
      return Promise.resolve(
        new Response(JSON.stringify(value), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetcher);
    const client = mount(<LibrarySection />);

    const status = screen
      .getByText('Loading archive details…')
      .closest('[role="status"]');
    expectFullWidthLoadingPanel(status);
    expect(
      screen.queryByText(/No catalog cache imported yet/),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Saved artist and album data' }),
    ).not.toBeInTheDocument();

    expect(
      screen.getByRole('heading', { name: 'Exclusions' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Duplicate songs' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Review duplicate songs' }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        fetcher.mock.calls.some(([url]) => url === '/api/exclusions'),
      ).toBe(true),
    );
    expect(
      await screen.findByText('No songs or artists excluded.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Loading archive details…')).toBeInTheDocument();

    resolveFirst(
      new Response(JSON.stringify(populatedArchive), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    expect(
      await screen.findByText(/12 artist records · 10 saved artwork URLs/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Loading archive details…'),
    ).not.toBeInTheDocument();

    const refetchPromise = client.refetchQueries({
      queryKey: ['archive'],
      exact: true,
    });
    await waitFor(() => expect(archiveCalls).toBe(2));
    expect(
      screen.getByText(/12 artist records · 10 saved artwork URLs/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Loading archive details…'),
    ).not.toBeInTheDocument();

    resolveRefetch(
      new Response(JSON.stringify(populatedArchive), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    await refetchPromise;
  });

  it('aborts an in-flight /api/archive request when the section unmounts', async () => {
    let archiveSignal: AbortSignal | null | undefined;
    const fetcher = vi.fn((input: string, init?: RequestInit) => {
      if (input === '/api/archive') {
        archiveSignal = init?.signal;
        return new Promise<Response>(() => {});
      }
      const value = input.startsWith('/api/imports')
        ? { imports: [], total: 0 }
        : input.startsWith('/api/backups')
          ? { enabled: false, backups: [] }
          : {};
      return Promise.resolve(
        new Response(JSON.stringify(value), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
    vi.stubGlobal('fetch', fetcher);
    const { unmount } = renderWithQuery(<ImportSection />);
    await waitFor(() => expect(archiveSignal).toBeDefined());
    expect(archiveSignal?.aborted).toBe(false);
    unmount();
    expect(archiveSignal?.aborted).toBe(true);
  });

  it('keeps archive details on screen without a banner when a background refetch fails', async () => {
    let failArchive = false;
    const fetcher = vi.fn(async (input: string) => {
      if (input === '/api/archive' && failArchive) {
        return new Response(
          JSON.stringify({ error: 'Archive database unavailable.' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } },
        );
      }
      const value = input.startsWith('/api/exclusions')
        ? { exclusions: [] }
        : input.startsWith('/api/groups')
          ? { groups: [] }
          : archive;
      return new Response(JSON.stringify(value), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetcher);
    const client = mount(<ConnectionsSection />);
    expect(
      await screen.findByRole('button', { name: 'Connect Spotify' }),
    ).toBeInTheDocument();
    failArchive = true;
    await client.refetchQueries({ queryKey: ['archive'], exact: true });
    await waitFor(() =>
      expect(client.getQueryState(['archive'])?.status).toBe('error'),
    );
    expect(
      screen.queryByText('Archive database unavailable.'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Couldn't load archive details."),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Connect Spotify' }),
    ).toBeInTheDocument();
  });

  it('shows inline busy status while Spotify actions are pending and shows failures with Try again on Connections', async () => {
    const user = userEvent.setup();
    let failSync = true;
    let resolveSync: (() => void) | null = null;
    let resolvePolling: (() => void) | null = null;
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
        if (resolvePolling === null) {
          await new Promise<void>((resolve) => {
            resolvePolling = resolve;
          });
        }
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
    mount(<ConnectionsSection />);
    const syncBtn = await screen.findByRole('button', {
      name: 'Sync recent activity',
    });
    const clickPromise = user.click(syncBtn);
    // While pending, the buttons keep their labels, disable, and show inline status.
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Sync recent activity' }),
      ).toBeDisabled(),
    );
    expect(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Pause history polling' }),
    ).toBeDisabled();
    const syncStatus = screen.getByText('Updating Spotify connection…');
    expect(syncStatus).toHaveAttribute('role', 'status');
    resolveSync!();
    await clickPromise;
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Spotify sync timed out.');
    expect(alert.closest('#archive-connections')).toBeInTheDocument();
    expect(
      screen.queryByText('Updating Spotify connection…'),
    ).not.toBeInTheDocument();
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

    // Polling update shows inline status while pending, clears on finish, and supports Try again.
    const pollingClick = user.click(
      screen.getByRole('button', { name: 'Pause history polling' }),
    );
    await waitFor(() =>
      expect(screen.getByText('Updating polling…')).toHaveAttribute(
        'role',
        'status',
      ),
    );
    expect(
      screen.getByRole('button', { name: 'Pause history polling' }),
    ).toBeDisabled();
    resolvePolling!();
    await pollingClick;
    const pollingAlert = await screen.findByRole('alert');
    expect(pollingAlert).toHaveTextContent('Could not update polling.');
    expect(screen.queryByText('Updating polling…')).not.toBeInTheDocument();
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

  it('requires inline confirmation before disconnecting Spotify and surfaces disconnect errors', async () => {
    const user = userEvent.setup();
    let failDisconnect = true;
    let resolveDisconnect: (() => void) | null = null;
    let resolveSync: (() => void) | null = null;
    const connectedArchive = {
      ...archive,
      spotify: {
        ...archive.spotify,
        configured: true,
        connected: true,
        enabled: true,
      },
    };
    const fetcher = vi.fn(async (input: string) => {
      if (input === '/api/spotify/sync')
        await new Promise<void>((resolve) => {
          resolveSync = resolve;
        });
      if (input === '/api/spotify/disconnect') {
        if (!failDisconnect && resolveDisconnect === null) {
          await new Promise<void>((resolve) => {
            resolveDisconnect = resolve;
          });
        }
        if (failDisconnect) {
          return new Response(
            JSON.stringify({ error: 'Could not disconnect Spotify.' }),
            { status: 500, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (input === '/api/metadata/status') {
        return new Response(
          JSON.stringify({
            enabled: false,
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
    mount(<ConnectionsSection />);
    const trigger = await screen.findByRole('button', {
      name: 'Disconnect Spotify',
    });
    expect(trigger).toHaveClass('is-destructive');

    // First click opens inline confirmation without sending disconnect.
    await user.click(trigger);
    expect(
      fetcher.mock.calls.some(([url]) => url === '/api/spotify/disconnect'),
    ).toBe(false);
    expect(
      screen.getByText(/Automatic recent-activity polling will stop/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();

    // Cancel returns focus to the trigger.
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(
      screen.queryByText(/Automatic recent-activity polling will stop/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    ).toHaveFocus();

    // Escape dismisses confirmation and returns focus.
    await user.click(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    );
    await user.keyboard('{Escape}');
    expect(
      screen.queryByText(/Automatic recent-activity polling will stop/i),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    ).toHaveFocus();

    // Confirming sends disconnect, surfaces errors via role="alert", and resets confirmation.
    await user.click(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not disconnect Spotify.',
    );
    expect(
      screen.queryByText(/Automatic recent-activity polling will stop/i),
    ).not.toBeInTheDocument();
    // Focus returns to the trigger rather than dropping to <body>.
    expect(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    ).toHaveFocus();

    // A sync in flight disables the open confirmation, but it does not claim
    // to be disconnecting.
    await user.click(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    );
    const syncing = user.click(
      screen.getByRole('button', { name: 'Sync recent activity' }),
    );
    await waitFor(() => expect(resolveSync).not.toBeNull());
    expect(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    ).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Disconnecting…' }),
    ).not.toBeInTheDocument();
    resolveSync!();
    await syncing;
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Disconnect Spotify' }),
      ).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Pending state disables confirm and cancel while request is in-flight.
    failDisconnect = false;
    await user.click(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    );
    const confirmClick = user.click(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Disconnecting…' }),
      ).toBeDisabled(),
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    resolveDisconnect!();
    await confirmClick;
    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/spotify/disconnect')
        .length,
    ).toBe(2);
  });

  it('keeps the import history table while loading and empty, and retries a failed load', async () => {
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
    mount(<ImportSection />);
    const history = (
      await screen.findByRole('heading', { name: 'Import history' })
    ).closest('section')!;
    // Loading: the empty table with its header row, as before.
    await waitFor(() => expect(resolveImports).not.toBeNull());
    for (const name of ['File', 'Source', 'Records', 'Imported'])
      expect(
        within(history).getByRole('columnheader', { name }),
      ).toBeInTheDocument();
    expect(within(history).queryByRole('status')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Loading import history/),
    ).not.toBeInTheDocument();
    resolveImports!();
    const importAlert = await within(history).findByRole('alert');
    expect(importAlert).toHaveTextContent('Failed to load imports.');
    failImports = false;
    await user.click(
      within(importAlert).getByRole('button', { name: 'Try again' }),
    );
    await waitFor(() =>
      expect(within(history).queryByRole('alert')).not.toBeInTheDocument(),
    );
    // Empty: still just the table with its header row.
    expect(
      within(history).getByRole('columnheader', { name: 'File' }),
    ).toBeInTheDocument();
    expect(within(history).getAllByRole('row')).toHaveLength(1);
    expect(
      screen.queryByText('No imports recorded yet.'),
    ).not.toBeInTheDocument();
  });

  it('labels each source and keeps its timestamps marked as UTC', () => {
    mount(
      <ArchiveCoverage
        coverage={{
          ...coverage,
          sources: [
            {
              source: 'extended',
              count: 2,
              first: '2024-01-01T10:00:00.000Z',
              last: '2024-02-01T11:30:00.000Z',
            },
          ],
        }}
      />,
    );
    expect(
      screen.getByRole('columnheader', { name: 'First timestamp (UTC)' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'Last timestamp (UTC)' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('row')[1]).toHaveTextContent(
      'Extended history22024-01-01 10:00:002024-02-01 11:30:00',
    );
  });

  it('retries a failed review load in ArchiveCoverage', async () => {
    const user = userEvent.setup();
    let failReview = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        failReview
          ? new Response(
              JSON.stringify({ error: 'Review endpoint unavailable.' }),
              { status: 500, headers: { 'Content-Type': 'application/json' } },
            )
          : new Response(JSON.stringify({ ambiguous: [], rejected: [] }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
      ),
    );
    mount(<ArchiveCoverage coverage={{ ...coverage, review: 1 }} />);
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

  it('hides Inspect review records when review and rejected counts are zero', async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify({ ambiguous: [], rejected: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetcher);
    mount(
      <ArchiveCoverage coverage={{ ...coverage, review: 0, rejected: 0 }} />,
    );
    expect(
      screen.queryByRole('button', { name: /review records/i }),
    ).not.toBeInTheDocument();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('renders an Empty state instead of the Sources table when sources is empty or undefined', () => {
    const { container, rerender } = renderWithQuery(
      <ArchiveCoverage coverage={{ ...coverage, sources: [] }} />,
    );
    expect(
      screen.getByRole('heading', {
        name: 'No listening sources recorded yet.',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Import a Spotify export or connect Spotify to see source coverage here.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(container.querySelector('.ui-table-scroll')).toBeNull();

    rerender(
      <ArchiveCoverage coverage={{ ...coverage, sources: undefined }} />,
    );
    expect(
      screen.getByRole('heading', {
        name: 'No listening sources recorded yet.',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('wires aria-expanded and aria-controls on the review disclosure toggle', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ ambiguous: [], rejected: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
    mount(<ArchiveCoverage coverage={{ ...coverage, review: 1 }} />);

    const toggle = screen.getByRole('button', {
      name: 'Inspect review records',
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const panelId = toggle.getAttribute('aria-controls');
    expect(panelId).toBeTruthy();
    expect(document.getElementById(panelId!)).toBeNull();

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(toggle).toHaveAccessibleName('Hide review records');
    const panel = document.getElementById(panelId!);
    expect(panel).not.toBeNull();
    expect(panel).toHaveClass('review-list');

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAccessibleName('Inspect review records');
    expect(document.getElementById(panelId!)).toBeNull();
  });

  it('shows the 100-entry backup footnote only after review records load', async () => {
    const user = userEvent.setup();
    const footnotePattern = /Up to 100 entries per category\./;
    let resolvePending!: (response: Response) => void;
    let attempt = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        attempt += 1;
        if (attempt === 1) {
          return new Promise<Response>((resolve) => {
            resolvePending = resolve;
          });
        }
        return Promise.resolve(
          new Response(JSON.stringify({ ambiguous: [], rejected: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      }),
    );

    mount(<ArchiveCoverage coverage={{ ...coverage, review: 1 }} />);
    await user.click(
      screen.getByRole('button', { name: 'Inspect review records' }),
    );

    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.queryByText(footnotePattern)).not.toBeInTheDocument();

    resolvePending(
      new Response(JSON.stringify({ error: 'Review endpoint unavailable.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const reviewAlert = await screen.findByRole('alert');
    expect(reviewAlert).toHaveTextContent('Review endpoint unavailable.');
    expect(screen.queryByText(footnotePattern)).not.toBeInTheDocument();

    await user.click(
      within(reviewAlert).getByRole('button', { name: 'Try again' }),
    );
    expect(
      await screen.findByText('No records require review.'),
    ).toBeInTheDocument();
    expect(screen.getByText(footnotePattern)).toBeInTheDocument();
  });

  it('does not fetch or poll /api/archive on the access tab', async () => {
    vi.useFakeTimers({
      shouldAdvanceTime: true,
    });
    const fetcher = vi.fn(async (input: string) => {
      const value =
        input === '/api/passkeys'
          ? { passkeys: [], status: { enabled: false } }
          : input.startsWith('/api/public-page')
            ? {}
            : archive;
      return new Response(JSON.stringify(value), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetcher);

    mount(<AccessSection />);
    expect(
      await screen.findByRole('heading', { name: 'Access & security' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Public page' }),
    ).toBeInTheDocument();

    await waitFor(() =>
      expect(fetcher.mock.calls.some(([url]) => url === '/api/passkeys')).toBe(
        true,
      ),
    );
    expect(
      fetcher.mock.calls.some(([url]) => url.startsWith('/api/public-page')),
    ).toBe(true);
    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/archive'),
    ).toEqual([]);

    await vi.advanceTimersByTimeAsync(30_000);
    await vi.advanceTimersByTimeAsync(30_000);

    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/archive'),
    ).toEqual([]);
  });

  it('defers rendering ExportControls until Export a selection is opened', async () => {
    const user = userEvent.setup();
    mockApi();
    mount(<ImportSection />);
    expect(
      await screen.findByRole('heading', {
        name: 'Add your listening history',
      }),
    ).toBeInTheDocument();
    const summary = screen.getByText('Export a selection');
    expect(summary).toBeInTheDocument();
    expect(screen.queryByLabelText('Export source')).not.toBeInTheDocument();

    await user.click(summary);
    expect(await screen.findByLabelText('Export source')).toBeInTheDocument();
  });

  it('passes archive coverage into ExportControls when Export a selection is opened', async () => {
    const user = userEvent.setup();
    const populatedArchive = {
      ...archive,
      coverage: {
        ...coverage,
        first: '2020-01-01T00:00:00.000Z',
        last: '2025-01-01T00:00:00.000Z',
        observations: 4323,
        effective: 4323,
        sources: [
          {
            source: 'extended' as const,
            count: 4323,
            first: '2020-01-01T00:00:00.000Z',
            last: '2025-01-01T00:00:00.000Z',
          },
        ],
      },
    };
    mockApi((url) => (url === '/api/archive' ? populatedArchive : undefined));
    mount(<ImportSection />);
    await screen.findByRole('heading', {
      name: 'Add your listening history',
    });

    await user.click(screen.getByText('Export a selection'));
    const sourceSelect = await screen.findByLabelText('Export source');
    expect(sourceSelect).toHaveValue('extended');
    expect(
      within(sourceSelect).getByRole('option', {
        name: 'Extended history (4,323)',
      }),
    ).toBeInTheDocument();
  });

  it('refreshes only archive on Spotify polling updates without invalidating cached analytics', async () => {
    const user = userEvent.setup();
    const connectedArchive = {
      ...archive,
      spotify: {
        ...archive.spotify,
        configured: true,
        connected: true,
        enabled: true,
      },
    };
    const fetcher = vi.fn(async (input: string) => {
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
      if (input === '/api/spotify/polling') {
        return new Response(JSON.stringify({ enabled: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify(connectedArchive), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetcher);

    const { client } = renderWithQuery(<ConnectionsSection />);
    client.setQueryData(['report', 'range=all'], { events: 50 });

    await user.click(
      await screen.findByRole('button', { name: 'Pause history polling' }),
    );
    await waitFor(() =>
      expect(
        fetcher.mock.calls.filter(([url]) => url === '/api/archive').length,
      ).toBeGreaterThanOrEqual(2),
    );
    expect(client.getQueryState(['report', 'range=all'])?.isInvalidated).toBe(
      false,
    );
  });

  it('refreshes metadata status and disables queueing after disconnecting Spotify without invalidating cached analytics', async () => {
    const user = userEvent.setup();
    let connected = true;
    const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
      if (input === '/api/spotify/disconnect' && init?.method === 'POST') {
        connected = false;
        return new Response(JSON.stringify({ connected: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (input === '/api/metadata') {
        return new Response(
          JSON.stringify({
            enabled: false,
            connected,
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
      return new Response(
        JSON.stringify({
          ...archive,
          spotify: {
            ...archive.spotify,
            configured: true,
            connected,
            enabled: connected,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetcher);

    const { client } = renderWithQuery(<ConnectionsSection />);
    client.setQueryData(['report', 'range=all'], { events: 50 });

    const queueButton = await screen.findByRole('button', {
      name: 'Queue next 100 tracks',
    });
    expect(queueButton).toBeEnabled();
    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/metadata').length,
    ).toBe(1);

    await user.click(
      await screen.findByRole('button', { name: 'Disconnect Spotify' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Disconnect Spotify' }),
    );

    await waitFor(() =>
      expect(
        fetcher.mock.calls.filter(([url]) => url === '/api/metadata').length,
      ).toBeGreaterThanOrEqual(2),
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Queue next 100 tracks' }),
      ).toBeDisabled(),
    );
    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/archive').length,
    ).toBeGreaterThanOrEqual(2);
    expect(client.getQueryState(['report', 'range=all'])?.isInvalidated).toBe(
      false,
    );
  });

  it('does not poll /api/archive, /api/imports, or /api/backups while idle and refreshes on archive invalidation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetcher = vi.fn(async (input: string) => {
      const value =
        input === '/api/import-jobs'
          ? { jobs: [] }
          : input.startsWith('/api/imports')
            ? { total: 0, imports: [] }
            : input.startsWith('/api/backups')
              ? { enabled: false }
              : input.startsWith('/api/exclusions')
                ? { exclusions: [] }
                : input.startsWith('/api/track-groups')
                  ? { groups: [] }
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
                    : archive;
      return new Response(JSON.stringify(value), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetcher);

    const client = mount(<ImportSection />);
    await screen.findByRole('heading', { name: 'Import history' });
    await waitFor(() => {
      expect(
        fetcher.mock.calls.filter(([url]) => url === '/api/archive'),
      ).toHaveLength(1);
      expect(
        fetcher.mock.calls.filter(([url]) => url.startsWith('/api/imports')),
      ).toHaveLength(1);
      expect(
        fetcher.mock.calls.filter(([url]) => url === '/api/backups'),
      ).toHaveLength(1);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(90_000);
    });
    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/archive'),
    ).toHaveLength(1);
    expect(
      fetcher.mock.calls.filter(([url]) => url.startsWith('/api/imports')),
    ).toHaveLength(1);
    expect(
      fetcher.mock.calls.filter(([url]) => url === '/api/backups'),
    ).toHaveLength(1);

    await act(async () => {
      await client.invalidateQueries({ queryKey: ['archive'] });
    });
    await waitFor(() => {
      expect(
        fetcher.mock.calls.filter(([url]) => url === '/api/archive'),
      ).toHaveLength(2);
      expect(
        fetcher.mock.calls.filter(([url]) => url.startsWith('/api/imports')),
      ).toHaveLength(2);
      expect(
        fetcher.mock.calls.filter(([url]) => url === '/api/backups'),
      ).toHaveLength(2);
    });
  });

  it('polls /api/archive while spotify.syncing is true and stops once syncing finishes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let calls = 0;
    const fetcher = vi.fn(async (input: string) => {
      if (input === '/api/archive') {
        calls += 1;
        return new Response(
          JSON.stringify({
            ...archive,
            spotify: {
              ...archive.spotify,
              configured: true,
              connected: true,
              enabled: true,
              syncing: calls === 1,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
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
    });
    vi.stubGlobal('fetch', fetcher);

    mount(<ConnectionsSection />);
    await waitFor(() => expect(calls).toBe(1));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_100);
    });
    await waitFor(() => expect(calls).toBe(2));

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(calls).toBe(2);
  });

  it('invalidates archive queries when revision, catalog_revision, or instance changes', async () => {
    history.replaceState(null, '', '/?tab=data&section=library');
    let stamp = {
      revision: 1,
      catalog_revision: 0,
      version: 'v1',
      instance: 'server-a',
      day: '2026-09-28',
    };
    const fetcher = mockApi((url) => {
      if (url.startsWith('/api/analytics/revision')) return stamp;
      if (url.startsWith('/api/exclusions')) return { exclusions: [] };
      if (url.startsWith('/api/track-groups')) return { groups: [] };
      return undefined;
    });

    try {
      const client = mount(<App />);
      await screen.findByRole('heading', { name: 'Library management' });
      await waitFor(() =>
        expect(
          fetcher.mock.calls.filter(([url]) => url === '/api/archive'),
        ).toHaveLength(1),
      );
      await waitFor(() =>
        expect(
          fetcher.mock.calls.some(([url]) =>
            url.startsWith('/api/analytics/revision'),
          ),
        ).toBe(true),
      );

      // Day-only change does not invalidate archive.
      stamp = { ...stamp, day: '2026-09-29' };
      await client.refetchQueries({ queryKey: ['analytics-revision'] });
      expect(
        fetcher.mock.calls.filter(([url]) => url === '/api/archive'),
      ).toHaveLength(1);

      // catalog_revision change invalidates archive (keeps CatalogSummary fresh).
      stamp = { ...stamp, catalog_revision: 1 };
      await client.refetchQueries({ queryKey: ['analytics-revision'] });
      await waitFor(() =>
        expect(
          fetcher.mock.calls.filter(([url]) => url === '/api/archive'),
        ).toHaveLength(2),
      );

      // archive revision change invalidates archive.
      stamp = { ...stamp, revision: 2 };
      await client.refetchQueries({ queryKey: ['analytics-revision'] });
      await waitFor(() =>
        expect(
          fetcher.mock.calls.filter(([url]) => url === '/api/archive'),
        ).toHaveLength(3),
      );

      // instance change invalidates archive.
      stamp = { ...stamp, instance: 'server-b' };
      await client.refetchQueries({ queryKey: ['analytics-revision'] });
      await waitFor(() =>
        expect(
          fetcher.mock.calls.filter(([url]) => url === '/api/archive'),
        ).toHaveLength(4),
      );
    } finally {
      history.replaceState(null, '', '/');
    }
  });

  it('awaits findByRole("alert") before synchronous queryBy* absence assertions', () => {
    const isSyncQueryByAbsence = (statement: ts.Statement): boolean => {
      if (!ts.isExpressionStatement(statement)) return false;
      const call = statement.expression;
      if (
        !ts.isCallExpression(call) ||
        !ts.isPropertyAccessExpression(call.expression) ||
        call.expression.name.text !== 'toBeInTheDocument'
      ) {
        return false;
      }
      const notMember = call.expression.expression;
      if (
        !ts.isPropertyAccessExpression(notMember) ||
        notMember.name.text !== 'not'
      ) {
        return false;
      }
      const expectCall = notMember.expression;
      if (
        !ts.isCallExpression(expectCall) ||
        !ts.isIdentifier(expectCall.expression) ||
        expectCall.expression.text !== 'expect' ||
        expectCall.arguments.length === 0
      ) {
        return false;
      }
      const queryCall = expectCall.arguments[0];
      return (
        ts.isCallExpression(queryCall) &&
        ts.isPropertyAccessExpression(queryCall.expression) &&
        queryCall.expression.name.text.startsWith('queryBy')
      );
    };

    const awaitsFindAlert = (root: ts.Node): boolean => {
      let found = false;
      const visit = (node: ts.Node): void => {
        if (found) return;
        if (node !== root && ts.isFunctionLike(node)) return;
        if (ts.isAwaitExpression(node)) {
          const arg = node.expression;
          if (
            ts.isCallExpression(arg) &&
            ts.isPropertyAccessExpression(arg.expression) &&
            arg.expression.name.text === 'findByRole' &&
            arg.arguments.length > 0 &&
            ts.isStringLiteralLike(arg.arguments[0]) &&
            arg.arguments[0].text === 'alert'
          ) {
            found = true;
            return;
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(root);
      return found;
    };

    const findSyncAbsenceBeforeAlert = (source: string): number[] => {
      const sourceFile = ts.createSourceFile(
        'archive.test.tsx',
        source,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      const violations: number[] = [];
      const visit = (node: ts.Node): void => {
        if (ts.isBlock(node)) {
          for (let i = 0; i < node.statements.length - 1; i += 1) {
            if (
              isSyncQueryByAbsence(node.statements[i]) &&
              awaitsFindAlert(node.statements[i + 1])
            ) {
              violations.push(
                sourceFile.getLineAndCharacterOfPosition(
                  node.statements[i].getStart(sourceFile),
                ).line + 1,
              );
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sourceFile);
      return violations;
    };

    expect(
      findSyncAbsenceBeforeAlert(`
        async function badOrder() {
          expect(screen.queryByText('Updating Spotify connection…')).not.toBeInTheDocument();
          const alert = await screen.findByRole('alert');
          expect(screen.queryByText('Updating polling…')).not.toBeInTheDocument();
          const pollingAlert = await screen.findByRole('alert');
          return [alert, pollingAlert];
        }
      `),
    ).toEqual([3, 5]);

    const archiveTestSource = readFileSync(
      join(__dirname, 'archive.test.tsx'),
      'utf8',
    );
    expect(findSyncAbsenceBeforeAlert(archiveTestSource)).toEqual([]);
  });

  it('keeps archive loading panels full-width on both desktop and mobile viewports', () => {
    const normalize = (value: string) => value.trim().replace(/\s+/g, ' ');
    const mediaMatchesViewport = (params: string, viewportPx: number) => {
      for (const match of params.matchAll(/max-width:\s*(\d+)px/g)) {
        if (viewportPx > Number(match[1])) return false;
      }
      for (const match of params.matchAll(/min-width:\s*(\d+)px/g)) {
        if (viewportPx < Number(match[1])) return false;
      }
      return true;
    };
    const isSingleFullWidthTrack = (value: string) =>
      value === 'minmax(0, 1fr)' || value === '1fr';

    const findFullWidthViolations = (cssSources: string[]) => {
      const violations: string[] = [];
      const viewports = [
        { name: 'desktop', width: 1280 },
        { name: 'tablet', width: 750 },
        { name: 'mobile', width: 390 },
      ];
      const targets = [
        '.archive-layout',
        '.archive-group',
        '.archive-group > .ui-panel',
        '.ui-panel',
      ];

      for (const viewport of viewports) {
        const resolved = new Map<string, Record<string, string>>(
          targets.map((selector) => [selector, {}]),
        );

        for (const css of cssSources) {
          const root = parse(css);
          root.walkDecls((decl) => {
            const parent = decl.parent;
            if (!parent || parent.type !== 'rule') return;
            for (
              let ancestor = parent.parent;
              ancestor && ancestor.type !== 'root';
              ancestor = ancestor.parent
            ) {
              if (
                ancestor.type === 'atrule' &&
                ancestor.name === 'media' &&
                !mediaMatchesViewport(ancestor.params, viewport.width)
              ) {
                return;
              }
            }
            const prop = decl.prop;
            const value = normalize(decl.value);
            for (const selector of list.comma(parent.selector).map(normalize)) {
              const bucket = resolved.get(selector);
              if (bucket) {
                bucket[prop] = value;
              }
              if (
                selector.includes("role='status'") ||
                selector.includes('role="status"')
              ) {
                if (
                  prop === 'max-width' ||
                  (prop === 'width' && value !== '100%' && value !== 'auto') ||
                  (prop === 'justify-self' && value !== 'stretch') ||
                  (prop === 'grid-column' &&
                    value !== '1 / -1' &&
                    value !== 'auto')
                ) {
                  violations.push(
                    `${viewport.name}: ${selector} restricts width via ${prop}: ${value}`,
                  );
                }
              }
            }
          });
        }

        const layout = resolved.get('.archive-layout')!;
        if (layout.display !== 'grid') {
          violations.push(
            `${viewport.name}: .archive-layout display must be grid (got ${layout.display ?? 'unset'})`,
          );
        }
        if (
          !layout['grid-template-columns'] ||
          !isSingleFullWidthTrack(layout['grid-template-columns'])
        ) {
          violations.push(
            `${viewport.name}: .archive-layout grid-template-columns must be a single full-width track (got ${layout['grid-template-columns'] ?? 'unset'})`,
          );
        }

        const group = resolved.get('.archive-group')!;
        if (group.display !== 'grid') {
          violations.push(
            `${viewport.name}: .archive-group display must be grid (got ${group.display ?? 'unset'})`,
          );
        }
        if (
          group['grid-template-columns'] &&
          !isSingleFullWidthTrack(group['grid-template-columns'])
        ) {
          violations.push(
            `${viewport.name}: .archive-group grid-template-columns must not split into multiple columns (got ${group['grid-template-columns']})`,
          );
        }

        for (const selector of targets) {
          const decls = resolved.get(selector)!;
          if (decls['max-width']) {
            violations.push(
              `${viewport.name}: ${selector} sets max-width: ${decls['max-width']}`,
            );
          }
          if (decls.width && decls.width !== '100%' && decls.width !== 'auto') {
            violations.push(
              `${viewport.name}: ${selector} sets width: ${decls.width}`,
            );
          }
          if (decls['justify-self'] && decls['justify-self'] !== 'stretch') {
            violations.push(
              `${viewport.name}: ${selector} sets justify-self: ${decls['justify-self']}`,
            );
          }
          if (decls['justify-items'] && decls['justify-items'] !== 'stretch') {
            violations.push(
              `${viewport.name}: ${selector} sets justify-items: ${decls['justify-items']}`,
            );
          }
          if (
            decls['grid-column'] &&
            decls['grid-column'] !== '1 / -1' &&
            decls['grid-column'] !== 'auto'
          ) {
            violations.push(
              `${viewport.name}: ${selector} sets grid-column: ${decls['grid-column']}`,
            );
          }
        }
      }

      return violations;
    };

    // Detects the original desktop 2-column grid without full-width spanning.
    expect(
      findFullWidthViolations([
        `
        .archive-layout {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .archive-group { display: grid; }
        @media (max-width: 1000px) {
          .archive-layout { grid-template-columns: 1fr; }
        }
        `,
      ]),
    ).toEqual([
      'desktop: .archive-layout grid-template-columns must be a single full-width track (got repeat(2, minmax(0, 1fr)))',
    ]);

    // Detects a mobile width restriction on archive panels or groups.
    expect(
      findFullWidthViolations([
        `
        .archive-layout { display: grid; grid-template-columns: minmax(0, 1fr); }
        .archive-group { display: grid; }
        @media (max-width: 750px) {
          .archive-group > .ui-panel { max-width: 320px; }
        }
        `,
      ]),
    ).toEqual([
      'tablet: .archive-group > .ui-panel sets max-width: 320px',
      'mobile: .archive-group > .ui-panel sets max-width: 320px',
    ]);

    const archiveCss = readFileSync(
      join(__dirname, '../../src/components/archive/archive.css'),
      'utf8',
    );
    const panelCss = readFileSync(
      join(__dirname, '../../src/components/ui/panel.css'),
      'utf8',
    );
    expect(findFullWidthViolations([panelCss, archiveCss])).toEqual([]);
  });
});
