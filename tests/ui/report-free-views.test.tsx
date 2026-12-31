import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import {
  defaultCoverage as coverage,
  defaultRevision,
  emptySpoken,
  json,
  mountApp as renderApp,
} from './fixtures/app-harness';
import { exploreCompare, threeYearCoverage } from './fixtures/explore';
import { report } from './fixtures/report';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

function respond(url: string): unknown {
  if (url === '/api/archive') return { coverage };
  if (url.startsWith('/api/report')) return report;
  if (url.startsWith('/api/rankings'))
    return { kind: 'tracks', total: 0, offset: 0, limit: 50, items: [] };
  if (url.startsWith('/api/soundtrack/jobs')) return { jobs: [] };
  if (url.startsWith('/api/soundtrack'))
    return {
      from: '2024-01-01',
      to: '2026-06-15',
      revision: 3,
      genres: [],
      artists: [],
    };
  if (url.startsWith('/api/spoken')) return emptySpoken;
  if (url.startsWith('/api/on-repeat'))
    return {
      filters: report.filters,
      period: report.period,
      empty: false,
      tracks: report.tracks,
      artists: report.artists,
      albums: report.albums,
    };
  if (url.startsWith('/api/weekly-favorites')) return { weekly: [] };
  if (url.startsWith('/api/chapters')) return { chapters: [] };
  if (url.startsWith('/api/explore/compare')) return exploreCompare();
  if (url.startsWith('/api/explore/rediscovery'))
    return { anchor: '2026-06-15', items: [] };
  if (url.startsWith('/api/explore/journeys'))
    return { choices: [], journey: null };
  if (url.startsWith('/api/explore/context'))
    return { eligible: 0, fields: {} };
  if (url.startsWith('/api/explore/habits'))
    return {
      filters: report.filters,
      period: report.period,
      coverage,
      summary: { ...report.summary, events: 0 },
      hours: [],
      insights: {
        patterns: {
          clocks: [],
          shared_days: [],
          taste_shifts: [],
          boomerangs: [],
        },
        totals: {
          events: 0,
          unique_tracks: 0,
          repeat_events: 0,
          single_play_tracks: 0,
          known_artist_events: 0,
          top_five_artist_events: 0,
          measured_events: 0,
          average_measured_ms: null,
          events_per_active_day: 0,
          night_events: 0,
          first_observed_tracks: 0,
          busiest_day: null,
        },
        heatmap: [],
        dayparts: [],
        connections: [],
        connected_transitions: 0,
        repeat_runs: [],
        rediscoveries: [],
        artist_depth: [],
        months: [],
      },
    };
  if (url.startsWith('/api/explore/sessions'))
    return {
      sessions: {
        gap_minutes: 30,
        events: 0,
        sessions: 0,
        measured_sessions: 0,
        median_measured_ms: null,
        average_measured_ms: null,
        median_events: null,
        average_events: null,
        lengths: [],
        start_hours: Array(24).fill(0),
        longest: [],
        openers: {
          minimum_events: 3,
          minimum_sessions: 2,
          eligible_sessions: 0,
          undetermined_sessions: 0,
          artists: [],
          tracks: [],
        },
      },
      album_runs: {
        minimum_tracks: 3,
        music_events: 0,
        album_events: 0,
        runs: 0,
        albums: 0,
        top: [],
        years: [],
      },
    };
  if (url.startsWith('/api/explore/coverage'))
    return threeYearCoverage({
      days: [],
      latestYear: {
        recorded: 0,
        records: 0,
        monthRecorded: Array(12).fill(0),
      },
    });
  return {};
}

const mountApp = (path: string) =>
  renderApp({ path, responder: respond }).calls;

describe('report-free navigation views', () => {
  it.each([
    ['favorites/top', '/?tab=favorites&section=top', '/api/rankings'],
    [
      'favorites/on-repeat',
      '/?tab=favorites&section=on-repeat',
      '/api/on-repeat',
    ],
    ['favorites/video', '/?tab=favorites&section=video', '/api/soundtrack'],
    [
      'favorites/weekly',
      '/?tab=favorites&section=weekly',
      '/api/weekly-favorites',
    ],
    ['favorites/spoken', '/?tab=favorites&section=spoken', '/api/spoken'],
    ['explore/chapters', '/?tab=explore&section=chapters', '/api/chapters'],
    [
      'explore/compare',
      '/?tab=explore&section=compare',
      '/api/explore/compare',
    ],
    [
      'explore/rediscovery',
      '/?tab=explore&section=rediscovery',
      '/api/explore/rediscovery',
    ],
    [
      'explore/journeys',
      '/?tab=explore&section=journeys',
      '/api/explore/journeys',
    ],
    ['explore/habits', '/?tab=explore&section=habits', '/api/explore/habits'],
    [
      'explore/context',
      '/?tab=explore&section=context',
      '/api/explore/context',
    ],
    [
      'explore/sessions',
      '/?tab=explore&section=sessions',
      '/api/explore/sessions',
    ],
    ['data/coverage', '/?tab=data&section=coverage', '/api/explore/coverage'],
  ])(
    '%s mounts and loads its own endpoint with zero /api/report requests',
    async (_name, path, expectedEndpoint) => {
      const calls = mountApp(path);
      await waitFor(() =>
        expect(calls.some((url) => url.startsWith(expectedEndpoint))).toBe(
          true,
        ),
      );
      expect(calls.filter((url) => url.startsWith('/api/report'))).toEqual([]);
    },
  );

  it('fetches /api/rankings on filter changes in favorites/top with zero /api/report requests', async () => {
    const user = userEvent.setup();
    const calls = mountApp('/?tab=favorites&section=top');
    const saw = (p: string) =>
      waitFor(() =>
        expect(
          calls.some((u) => u.startsWith('/api/rankings?') && u.includes(p)),
        ).toBe(true),
      );
    await saw('kind=tracks');
    await user.click(
      screen.getByRole('button', { name: /^Period and filters/ }),
    );
    await user.click(screen.getByRole('button', { name: '28 days' }));
    await saw('range=28d');
    expect(calls.filter((u) => u.startsWith('/api/report'))).toEqual([]);
  });

  it('fetches /api/on-repeat on filter changes in favorites/on-repeat with zero /api/report requests', async () => {
    const user = userEvent.setup();
    const calls = mountApp('/?tab=favorites&section=on-repeat');
    await waitFor(() =>
      expect(calls.some((url) => url.startsWith('/api/on-repeat?'))).toBe(true),
    );
    await user.click(
      screen.getByRole('button', { name: /^Period and filters/ }),
    );
    await user.click(screen.getByRole('button', { name: '28 days' }));
    await waitFor(() =>
      expect(
        calls.some(
          (url) =>
            url.startsWith('/api/on-repeat?') && url.includes('range=28d'),
        ),
      ).toBe(true),
    );
    expect(calls.filter((url) => url.startsWith('/api/report'))).toEqual([]);
  });

  it('fetches /api/weekly-favorites on filter changes in favorites/weekly with zero /api/report requests', async () => {
    const user = userEvent.setup();
    const calls = mountApp('/?tab=favorites&section=weekly');
    await waitFor(() =>
      expect(
        calls.some((url) => url.startsWith('/api/weekly-favorites?')),
      ).toBe(true),
    );
    await user.click(
      screen.getByRole('button', { name: /^Period and filters/ }),
    );
    await user.click(screen.getByRole('button', { name: '28 days' }));
    await waitFor(() =>
      expect(
        calls.some(
          (url) =>
            url.startsWith('/api/weekly-favorites?') &&
            url.includes('range=28d'),
        ),
      ).toBe(true),
    );
    expect(calls.filter((url) => url.startsWith('/api/report'))).toEqual([]);
  });

  it('renders both CoverageCalendar and ArchiveCoverage on data/coverage without /api/report', async () => {
    const calls = mountApp('/?tab=data&section=coverage');
    expect(
      await screen.findByRole('heading', { name: 'A year, day by day.' }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Archive coverage' }),
    ).toBeInTheDocument();
    expect(calls.filter((url) => url.startsWith('/api/report'))).toEqual([]);
    expect(calls.filter((url) => url === '/api/archive')).toHaveLength(1);
  });

  it.each([
    ['favorites/top', '/?tab=favorites&section=top', '/api/rankings'],
    [
      'favorites/on-repeat',
      '/?tab=favorites&section=on-repeat',
      '/api/on-repeat',
    ],
    ['favorites/video', '/?tab=favorites&section=video', '/api/soundtrack'],
    [
      'favorites/weekly',
      '/?tab=favorites&section=weekly',
      '/api/weekly-favorites',
    ],
    ['favorites/spoken', '/?tab=favorites&section=spoken', '/api/spoken'],
    ['explore/chapters', '/?tab=explore&section=chapters', '/api/chapters'],
    [
      'explore/compare',
      '/?tab=explore&section=compare',
      '/api/explore/compare',
    ],
    ['explore/habits', '/?tab=explore&section=habits', '/api/explore/habits'],
    [
      'explore/sessions',
      '/?tab=explore&section=sessions',
      '/api/explore/sessions',
    ],
    [
      'explore/context',
      '/?tab=explore&section=context',
      '/api/explore/context',
    ],
    [
      'explore/rediscovery',
      '/?tab=explore&section=rediscovery',
      '/api/explore/rediscovery',
    ],
    [
      'explore/journeys',
      '/?tab=explore&section=journeys',
      '/api/explore/journeys',
    ],
  ])(
    '%s renders the coverage banner from /api/analytics/revision with zero /api/archive requests',
    async (_name, path, expectedEndpoint) => {
      const { calls } = renderApp({
        path,
        revision: { ...defaultRevision, review: 2 },
        responder: respond,
      });
      await waitFor(() =>
        expect(calls.some((url) => url.startsWith(expectedEndpoint))).toBe(
          true,
        ),
      );
      expect(await screen.findByText(/Archive records span/)).toHaveTextContent(
        'Archive records span Jan 1, 2024 to Jun 15, 2026 (UTC).',
      );
      expect(
        screen.getByText(
          /2 ambiguous records are excluded pending reconciliation/,
        ),
      ).toBeInTheDocument();
      expect(calls.filter((url) => url === '/api/archive')).toEqual([]);
    },
  );

  it('does not refetch /api/archive when catalog_revision increments on report-free views, but still invalidates on data/library', async () => {
    const user = userEvent.setup();
    let catalogRevision = 1;
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        calls.push(input);
        if (input === '/api/session')
          return json({ authenticated: true, password_required: false });
        if (input.startsWith('/api/analytics/revision'))
          return json({
            ...defaultRevision,
            catalog_revision: catalogRevision,
          });
        if (input === '/api/archive')
          return json({
            coverage,
            spotify: {
              configured: false,
              connected: false,
              syncing: false,
              polling: false,
            },
            spotify_attempts: [],
            catalog: { entities: [] },
          });
        if (input.startsWith('/api/exclusions'))
          return json({ exclusions: [] });
        if (input.startsWith('/api/track-groups')) return json({ groups: [] });
        return json(respond(input));
      }),
    );

    const { client } = renderApp({ path: '/?tab=data&section=coverage' });
    expect(
      await screen.findByRole('heading', { name: 'Archive coverage' }),
    ).toBeInTheDocument();
    expect(calls.filter((url) => url === '/api/archive')).toHaveLength(1);

    // Background catalog enrichment bumps catalog_revision while on data/coverage:
    // must NOT refetch /api/archive.
    catalogRevision = 2;
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['analytics-revision'] });
    });
    await waitFor(() =>
      expect(
        calls.filter((url) => url.startsWith('/api/analytics/revision')).length,
      ).toBeGreaterThanOrEqual(2),
    );
    expect(calls.filter((url) => url === '/api/archive')).toHaveLength(1);

    // Navigate to Your data -> Library (CatalogSummary consumes data.catalog):
    // catches up on the catalog_revision bump and refetches on subsequent bumps.
    await user.click(screen.getByRole('link', { name: 'Library' }));
    expect(
      await screen.findByRole('heading', { name: 'Library management' }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(calls.filter((url) => url === '/api/archive')).toHaveLength(2),
    );

    catalogRevision = 3;
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['analytics-revision'] });
    });
    await waitFor(() =>
      expect(calls.filter((url) => url === '/api/archive')).toHaveLength(3),
    );
  });

  it.each([
    ['review', { review: 2, rejected: 0 }],
    ['rejected', { review: 0, rejected: 1 }],
  ])(
    'keeps Coverage calendar mounted on an empty archive when revision reports %s records',
    async (_kind, counts) => {
      renderApp({
        path: '/?tab=data&section=coverage',
        revision: {
          ...defaultRevision,
          first_day: null,
          last_day: null,
          first: null,
          last: null,
          ...counts,
        },
        responder: (url) => {
          if (url === '/api/archive')
            return {
              coverage: {
                ...coverage,
                observations: 0,
                effective: 0,
                first: null,
                last: null,
                sources: [],
                ...counts,
              },
            };
          return respond(url);
        },
      });
      expect(
        await screen.findByRole('heading', { name: 'Archive coverage' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { name: 'Your archive is empty' }),
      ).toBeNull();
    },
  );
});
