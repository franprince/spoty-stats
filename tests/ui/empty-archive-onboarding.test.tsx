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
import App from '../../src/App';
import { EmptyArchiveState } from '../../src/components/ui';
import { ReadOnlyContext } from '../../src/read-only';
import {
  createQueryClient,
  mountApp as renderApp,
  renderWithQuery,
} from './fixtures/app-harness';
import { emptyTimeline } from './fixtures/home-timeline';

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const emptyCoverage = {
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

const populatedCoverage = {
  ...emptyCoverage,
  first: '2024-01-01T00:00:00Z',
  last: '2024-06-01T00:00:00Z',
  observations: 120,
  effective: 120,
  revision: 1,
};

const emptySummary = {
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

function mockApi(
  options: {
    populated?: boolean;
    spotifyConfigured?: boolean;
    omitSpotify?: boolean;
    coverage?: Partial<typeof emptyCoverage>;
  } = {},
) {
  const populated = !!options.populated;
  const spotifyConfigured = !!options.spotifyConfigured;
  const omitSpotify = !!options.omitSpotify;
  const coverage = {
    ...(populated ? populatedCoverage : emptyCoverage),
    ...options.coverage,
  };
  const mock = vi.fn(async (input: string) => {
    let body: unknown;
    if (input === '/api/session') {
      body = { authenticated: true, password_required: false };
    } else if (input.startsWith('/api/analytics/revision')) {
      body = {
        revision: populated ? 1 : 0,
        catalog_revision: 0,
        version: 'analytics-load-v7',
        instance: 'test',
        day: '2026-12-15',
        first_day: populated ? '2024-01-01' : null,
        last_day: populated ? '2024-06-01' : null,
        first: coverage.first,
        last: coverage.last,
        review: coverage.review,
        rejected: coverage.rejected,
      };
    } else if (input.startsWith('/api/home-timeline')) {
      body = emptyTimeline;
    } else if (input.startsWith('/api/on-repeat')) {
      body = {
        filters: {
          timezone: 'UTC',
          range: 'all',
          anchor: 'latest',
          from: '',
          to: '',
          content: 'music',
          minimum_ms: 0,
        },
        period: { from: null, to: null },
        empty: true,
        tracks: [],
        artists: [],
        albums: [],
      };
    } else if (input.startsWith('/api/rankings')) {
      body = {
        kind: 'tracks',
        total: 0,
        offset: 0,
        limit: 50,
        items: [],
        selection: { events: 0, measured_ms: 0 },
      };
    } else if (input.startsWith('/api/report')) {
      body = {
        coverage,
        summary: emptySummary,
        period: { from: null, to: null },
        tracks: [],
        artists: [],
        albums: [],
        daily: [],
        hours: [],
        weekly: [],
      };
    } else if (input.startsWith('/api/on-this-day')) {
      body = {
        day: '2026-12-15',
        first_day: populated ? '2024-01-01' : null,
        years: [],
        media: {},
      };
    } else if (input.startsWith('/api/milestones')) {
      body = {
        events: 0,
        measured_ms: 0,
        measured_events: 0,
        first_day: null,
        total: 0,
        reached: [],
        upcoming: [],
        next: null,
        media: {},
      };
    } else if (input.startsWith('/api/listening-stories')) {
      body = {
        revision: '0',
        mapping_revision: '0',
        truncated: false,
        months: [],
        genre_categories: [],
        artist_categories: [],
        turning_points: [],
        era_names: [],
        rules: [],
        media: {},
      };
    } else if (input.startsWith('/api/history')) {
      body = { total: 0, items: [] };
    } else if (input === '/api/import-jobs') {
      body = { jobs: [] };
    } else if (input.startsWith('/api/imports')) {
      body = { total: 0, imports: [] };
    } else {
      body = {
        coverage,
        spotify_attempts: [],
        ...(omitSpotify
          ? {}
          : {
              spotify: {
                configured: spotifyConfigured,
                connected: false,
                enabled: false,
                interval_minutes: 15,
                cooldown_until: 0,
              },
            }),
      };
    }
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

function mountApp(search = '/') {
  return renderApp({ path: search });
}

describe('empty-archive onboarding and import routing', () => {
  it('shows the onboarding hero on Home, hides Connect Spotify when unconfigured, and routes Import listening history', async () => {
    const user = userEvent.setup();
    const fetcher = mockApi();
    const { client } = mountApp('/');

    expect(
      await screen.findByRole('heading', {
        name: 'Bring in your listening history',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Streaming_History_Audio…/)).toBeInTheDocument();
    expect(screen.getByText(/StreamingHistory_music…/)).toBeInTheDocument();
    expect(screen.queryByText('No listening in this selection.')).toBeNull();
    await waitFor(() =>
      expect(fetcher.mock.calls.some(([url]) => url === '/api/archive')).toBe(
        true,
      ),
    );
    await waitFor(() =>
      expect(client.getQueryState(['archive'])?.status).toBe('success'),
    );
    expect(
      screen.queryByRole('button', { name: 'Connect Spotify' }),
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Import listening history' }),
    );
    await waitFor(() =>
      expect(window.location.search).toBe('?tab=data&section=import'),
    );
    expect(
      await screen.findByRole('heading', {
        name: 'Add your listening history',
      }),
    ).toBeInTheDocument();
  });

  it('shows Connect Spotify on Home onboarding when Spotify is configured and routes to connections', async () => {
    const user = userEvent.setup();
    mockApi({ spotifyConfigured: true });
    mountApp('/');

    expect(
      await screen.findByRole('heading', {
        name: 'Bring in your listening history',
      }),
    ).toBeInTheDocument();
    await user.click(
      await screen.findByRole('button', { name: 'Connect Spotify' }),
    );
    await waitFor(() =>
      expect(window.location.search).toBe('?tab=data&section=connections'),
    );
  });

  it('tolerates /api/archive responses that omit the spotify object on Home', async () => {
    const fetcher = mockApi({ omitSpotify: true });
    const client = createQueryClient();
    client.setQueryData(['archive'], {
      coverage: emptyCoverage,
      spotify_attempts: [],
    });
    window.history.replaceState(null, '', '/');
    renderWithQuery(<App />, { client });

    expect(
      await screen.findByRole('heading', {
        name: 'Bring in your listening history',
      }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(fetcher.mock.calls.some(([url]) => url === '/api/archive')).toBe(
        true,
      ),
    );
    await waitFor(() =>
      expect(client.getQueryState(['archive'])?.fetchStatus).toBe('idle'),
    );
    expect(client.getQueryState(['archive'])?.status).toBe('success');
    expect(
      screen.getByRole('button', { name: 'Import listening history' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Connect Spotify' }),
    ).toBeNull();
  });

  it('routes top-bar Your data clicks directly to Import & backup', async () => {
    const user = userEvent.setup();
    mockApi();
    mountApp('/');

    await screen.findByRole('heading', {
      name: 'Bring in your listening history',
    });
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    await user.click(within(nav).getByRole('link', { name: 'Your data' }));

    await waitFor(() =>
      expect(window.location.search).toBe('?tab=data&section=import'),
    );
    const rail = screen.getByRole('navigation', { name: 'Your data sections' });
    expect(
      within(rail).getByRole('link', { name: /Import & backup/ }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('shows compact empty-archive onboarding without filter-mismatch copy on secondary tabs', async () => {
    const user = userEvent.setup();
    mockApi();

    const routes: [string, RegExp][] = [
      ['/?tab=moments&section=on-this-day', /Nothing is recorded/],
      ['/?tab=moments&section=milestones', /Nothing is recorded/],
      ['/?tab=favorites&section=top', /No listening events in this selection/],
      ['/?tab=explore&section=stories', /Add listening history to begin/],
      ['/?tab=data&section=activity', /No events match these filters/],
    ];

    for (const [url, forbidden] of routes) {
      cleanup();
      mountApp(url);

      expect(
        await screen.findByRole('heading', { name: 'Your archive is empty' }),
      ).toBeInTheDocument();
      expect(screen.queryByText(forbidden)).toBeNull();

      if (url.includes('tab=favorites')) {
        expect(
          screen.queryByText(
            'Your archive is empty. Import history to get started.',
          ),
        ).toBeNull();
      }

      await user.click(
        screen.getByRole('button', { name: 'Import listening history' }),
      );
      await waitFor(() =>
        expect(window.location.search).toBe('?tab=data&section=import'),
      );
    }
  });

  it('opens the empty-archive onboarding on report-free Favorites on-repeat without /api/report', async () => {
    const user = userEvent.setup();
    const archiveApi = mockApi();
    const fetcher = vi.fn((input: string) =>
      input.startsWith('/api/on-repeat')
        ? new Promise<Response>(() => {})
        : archiveApi(input),
    );
    vi.stubGlobal('fetch', fetcher);
    mountApp('/?tab=favorites&section=on-repeat');

    expect(
      await screen.findByRole('heading', { name: 'Your archive is empty' }),
    ).toBeInTheDocument();
    expect(
      fetcher.mock.calls.some(([url]) => url.startsWith('/api/report')),
    ).toBe(false);
    expect(
      screen.queryByText(
        'Your archive is empty. Import history to get started.',
      ),
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Import listening history' }),
    );
    await waitFor(() =>
      expect(window.location.search).toBe('?tab=data&section=import'),
    );
  });

  it('opens the empty-archive onboarding on report-free Favorites weekly without /api/report', async () => {
    const user = userEvent.setup();
    const archiveApi = mockApi();
    const fetcher = vi.fn((input: string) =>
      input.startsWith('/api/weekly-favorites')
        ? new Promise<Response>(() => {})
        : archiveApi(input),
    );
    vi.stubGlobal('fetch', fetcher);
    mountApp('/?tab=favorites&section=weekly');

    expect(
      await screen.findByRole('heading', { name: 'Your archive is empty' }),
    ).toBeInTheDocument();
    expect(
      fetcher.mock.calls.some(([url]) => url.startsWith('/api/report')),
    ).toBe(false);
    expect(
      screen.queryByText(
        'Your archive is empty. Import history to get started.',
      ),
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Import listening history' }),
    );
    await waitFor(() =>
      expect(window.location.search).toBe('?tab=data&section=import'),
    );
  });

  it.each([
    [
      'Soundtrack video',
      '/?tab=favorites&section=video',
      '/api/soundtrack',
      'Import your Spotify listening history to unlock your top artists, songs, albums, and shareable cards.',
      /Import music history to create your video/,
    ],
    [
      'Podcasts & audiobooks',
      '/?tab=favorites&section=spoken',
      '/api/spoken',
      'Import your Spotify listening history to unlock your top artists, songs, albums, and shareable cards.',
      /No podcast or audiobook records in this selection/,
    ],
    [
      'Coverage calendar',
      '/?tab=data&section=coverage',
      '/api/explore/coverage',
      'Import your Spotify listening history to see your archive coverage calendar and recorded days.',
      /Nothing is on the tape yet/,
    ],
  ])(
    'opens the empty-archive onboarding on report-free %s without /api/report',
    async (_label, url, sectionEndpoint, expectedCopy, forbidden) => {
      const user = userEvent.setup();
      const archiveApi = mockApi();
      const fetcher = vi.fn((input: string) =>
        input.startsWith(sectionEndpoint)
          ? new Promise<Response>(() => {})
          : archiveApi(input),
      );
      vi.stubGlobal('fetch', fetcher);
      mountApp(url);

      expect(
        await screen.findByRole('heading', { name: 'Your archive is empty' }),
      ).toBeInTheDocument();
      expect(screen.getByText(expectedCopy)).toBeInTheDocument();
      expect(screen.queryByText(forbidden)).toBeNull();
      if (url.includes('tab=data')) {
        expect(
          screen.queryByText(
            /compare eras, explore listening habits, and trace discovery journeys/,
          ),
        ).toBeNull();
      }
      expect(
        fetcher.mock.calls.some(([calledUrl]) =>
          calledUrl.startsWith('/api/report'),
        ),
      ).toBe(false);
      expect(
        screen.queryByText(
          'Your archive is empty. Import history to get started.',
        ),
      ).toBeNull();

      await user.click(
        screen.getByRole('button', { name: 'Import listening history' }),
      );
      await waitFor(() =>
        expect(window.location.search).toBe('?tab=data&section=import'),
      );
    },
  );

  it('keeps Archive coverage and Inspect review records visible when an import leaves only rejected records', async () => {
    const user = userEvent.setup();
    const archiveApi = mockApi({ coverage: { rejected: 2 } });
    const fetcher = vi.fn(async (input: string) => {
      if (input.startsWith('/api/explore/coverage')) {
        return new Response(
          JSON.stringify({
            first: null,
            last: null,
            year: null,
            days: [],
            yearSummaries: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (input === '/api/review') {
        return new Response(
          JSON.stringify({
            ambiguous: [],
            rejected: [
              {
                name: 'StreamingHistory_music_0.json',
                row_number: 0,
                reason: 'Missing timestamp',
              },
              {
                name: 'StreamingHistory_music_0.json',
                row_number: 1,
                reason: 'Invalid duration',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return archiveApi(input);
    });
    vi.stubGlobal('fetch', fetcher);
    mountApp('/?tab=data&section=coverage');

    expect(
      await screen.findByRole('heading', { name: 'Archive coverage' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Your archive is empty' }),
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Inspect review records' }),
    );
    expect(await screen.findByText(/Missing timestamp/)).toBeInTheDocument();
    expect(screen.getByText(/Invalid duration/)).toBeInTheDocument();
    expect(
      screen.getByText('StreamingHistory_music_0.json, row 1'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('StreamingHistory_music_0.json, row 2'),
    ).toBeInTheDocument();
  });

  it('keeps Archive coverage visible when an empty archive still has ambiguous review records', async () => {
    const user = userEvent.setup();
    const archiveApi = mockApi({ coverage: { review: 1 } });
    const fetcher = vi.fn(async (input: string) => {
      if (input.startsWith('/api/explore/coverage')) {
        return new Response(
          JSON.stringify({
            first: null,
            last: null,
            year: null,
            days: [],
            yearSummaries: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (input === '/api/review') {
        return new Response(
          JSON.stringify({
            ambiguous: [
              {
                title: 'Track A',
                artist: 'Artist A',
                reason: 'Ambiguous overlap with extended export',
              },
            ],
            rejected: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return archiveApi(input);
    });
    vi.stubGlobal('fetch', fetcher);
    mountApp('/?tab=data&section=coverage');

    expect(
      await screen.findByRole('heading', { name: 'Archive coverage' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Your archive is empty' }),
    ).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Inspect review records' }),
    );
    expect(
      await screen.findByText(/Ambiguous overlap with extended export/),
    ).toBeInTheDocument();
  });

  it('keeps spoken filter-mismatch copy on a populated archive with no spoken events', async () => {
    const archiveApi = mockApi({ populated: true });
    const fetcher = vi.fn(async (input: string) => {
      if (input.startsWith('/api/spoken')) {
        return new Response(
          JSON.stringify({
            timezone: 'UTC',
            period: { from: '2024-01-01', to: '2024-06-01' },
            minimum_ms: 0,
            podcast: {
              shows: [],
              episodes: [],
              total_ms: 0,
              events: 0,
              measured_events: 0,
              estimated_events: 0,
              unique_shows: 0,
              unique_episodes: 0,
            },
            audiobook: {
              books: [],
              chapters: [],
              total_ms: 0,
              events: 0,
              measured_events: 0,
              estimated_events: 0,
              unique_books: 0,
              unique_chapters: 0,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return archiveApi(input);
    });
    vi.stubGlobal('fetch', fetcher);
    mountApp('/?tab=favorites&section=spoken');

    expect(
      await screen.findByRole('heading', {
        name: 'No podcast or audiobook records in this selection',
      }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/Archive records span/)).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Your archive is empty' }),
    ).toBeNull();
    expect(
      fetcher.mock.calls.some(([calledUrl]) =>
        calledUrl.startsWith('/api/report'),
      ),
    ).toBe(false);
  });

  it.each([
    'compare',
    'chapters',
    'rediscovery',
    'journeys',
    'context',
    'sessions',
  ])(
    'opens the empty-archive onboarding on the report-free Explore tool %s',
    async (section) => {
      const user = userEvent.setup();
      const archiveApi = mockApi();
      // The tools' own endpoints never answer: only the archive state decides.
      const fetcher = vi.fn((input: string) =>
        input.startsWith('/api/explore/') || input.startsWith('/api/chapters')
          ? new Promise<Response>(() => {})
          : archiveApi(input),
      );
      vi.stubGlobal('fetch', fetcher);
      mountApp(`/?tab=explore&section=${section}`);

      expect(
        await screen.findByRole('heading', { name: 'Your archive is empty' }),
      ).toBeInTheDocument();
      expect(
        fetcher.mock.calls.some(([url]) => url.startsWith('/api/report')),
      ).toBe(false);
      // One import call to action: the banner's duplicate stays hidden.
      expect(
        screen.queryByText(
          'Your archive is empty. Import history to get started.',
        ),
      ).toBeNull();
      expect(screen.queryByText('No artists in this selection.')).toBeNull();

      await user.click(
        screen.getByRole('button', { name: 'Import listening history' }),
      );
      await waitFor(() =>
        expect(window.location.search).toBe('?tab=data&section=import'),
      );
    },
  );

  it.each(['chapters', 'journeys', 'context', 'sessions'])(
    'keeps the report-free Explore tool %s and its coverage banner on a populated archive',
    async (section) => {
      const archiveApi = mockApi({ populated: true });
      const fetcher = vi.fn((input: string) =>
        input.startsWith('/api/explore/') || input.startsWith('/api/chapters')
          ? new Promise<Response>(() => {})
          : archiveApi(input),
      );
      vi.stubGlobal('fetch', fetcher);
      mountApp(`/?tab=explore&section=${section}`);
      // The banner reads its coverage from /api/analytics/revision, not /api/report or /api/archive.
      expect(
        await screen.findByText(/Archive records span/),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Your archive is empty' }),
      ).toBeNull();
      expect(
        fetcher.mock.calls.some(([url]) => url.startsWith('/api/report')),
      ).toBe(false);
      expect(fetcher.mock.calls.some(([url]) => url === '/api/archive')).toBe(
        false,
      );
    },
  );

  it('preserves filter-mismatch copy when a populated archive has zero events in selection', async () => {
    const homeApi = mockApi({ populated: true });
    mountApp('/');
    expect(
      await screen.findByText('No listening in this selection.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', {
        name: 'Bring in your listening history',
      }),
    ).toBeNull();
    expect(homeApi.mock.calls.some(([url]) => url === '/api/archive')).toBe(
      false,
    );

    cleanup();
    const topApi = mockApi({ populated: true });
    mountApp('/?tab=favorites&section=top');
    expect(
      await screen.findByRole('heading', {
        name: 'No listening events in this selection',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Your archive is empty' }),
    ).toBeNull();
    expect(
      topApi.mock.calls.some(([url]) => url.startsWith('/api/report')),
    ).toBe(false);

    cleanup();
    const onRepeatApi = mockApi({ populated: true });
    mountApp('/?tab=favorites&section=on-repeat');
    expect(
      await screen.findByRole('heading', {
        name: 'No listening events in this selection',
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Your archive is empty' }),
    ).toBeNull();
    expect(
      onRepeatApi.mock.calls.some(([url]) => url.startsWith('/api/report')),
    ).toBe(false);
  });

  it('hides import and connection actions in read-only public views', () => {
    render(
      <ReadOnlyContext value={{}}>
        <EmptyArchiveState
          variant="hero"
          onImport={vi.fn()}
          onConnectSpotify={vi.fn()}
        />
        <EmptyArchiveState
          variant="compact"
          title="Your archive is empty"
          description="Nothing recorded yet."
          onImport={vi.fn()}
        />
      </ReadOnlyContext>,
    );

    expect(
      screen.getByRole('heading', { name: 'Bring in your listening history' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Import listening history' }),
    ).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Connect Spotify' }),
    ).toBeNull();
  });
});
