import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import {
  defaultCoverage as coverage,
  emptySpoken,
  mountApp as renderApp,
} from './fixtures/app-harness';
import { threeYearCoverage } from './fixtures/explore';
import { report } from './fixtures/report';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

function respond(url: string): unknown {
  if (url === '/api/archive') return { coverage };
  if (url.startsWith('/api/report')) return report;
  if (url.startsWith('/api/rankings')) {
    const params = new URL(url, 'http://local').searchParams;
    const kind = params.get('kind') ?? 'tracks';
    if (kind === 'genres' || kind === 'decades') {
      return {
        kind,
        total: 0,
        offset: 0,
        limit: 50,
        items: [],
        coverage: {
          music_events: 0,
          known_events: 0,
          unknown_events: 0,
          unknown_measured_ms: 0,
        },
      };
    }
    const baseItem =
      kind === 'artists'
        ? {
            ...report.artists[0],
            name: 'Top Artist',
            artist: 'Top Artist',
            count: 25,
            measured_ms: 900000,
            measured_events: 10,
          }
        : kind === 'albums'
          ? {
              ...(report.albums[0] ?? report.tracks[0]),
              name: 'Top Album',
              artist: 'Top Artist',
              artist_key: report.artists[0].key,
              count: 20,
              measured_ms: 720000,
              measured_events: 8,
            }
          : {
              ...report.tracks[0],
              name: 'Top Track',
              artist: 'Top Artist',
              artist_key: report.artists[0].key,
              count: 15,
              measured_ms: 540000,
              measured_events: 6,
            };
    return {
      kind,
      total: 12,
      offset: Number(params.get('offset') ?? 0),
      limit: Number(params.get('limit') ?? 50),
      period: { from: '2026-01-01', to: '2026-06-15' },
      selection: { events: 100, measured_ms: 3600000 },
      items: [{ ...baseItem, rank: 1 }],
    };
  }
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

  it('serves favorites/top lists, result totals, and selection totals across kinds, sorts, searches, and filters with zero /api/report requests', async () => {
    const user = userEvent.setup();
    const calls = mountApp('/?tab=favorites&section=top');
    await waitFor(() =>
      expect(
        calls.some(
          (url) =>
            url.startsWith('/api/rankings?') && url.includes('kind=tracks'),
        ),
      ).toBe(true),
    );
    // Verifies the ranked list item, total result count, and selection-driven weekly action render directly from /api/rankings.
    expect(
      await screen.findByRole('cell', { name: /Top Track/ }),
    ).toBeInTheDocument();
    expect(screen.getByText('12 results')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'See weekly favorites' }),
    ).toBeInTheDocument();

    // Switch to artists and verify the countdown reads selection totals (25 / 100 = 25.0%) from /api/rankings.
    await user.click(
      screen.getByRole('button', { name: 'artists', exact: true }),
    );
    await waitFor(() =>
      expect(
        calls.some(
          (url) =>
            url.startsWith('/api/rankings?') && url.includes('kind=artists'),
        ),
      ).toBe(true),
    );
    expect(
      await screen.findByRole('cell', { name: /Top Artist/ }),
    ).toBeInTheDocument();
    await user.click(
      await screen.findByRole('button', { name: 'Play countdown' }),
    );
    const dialog = await screen.findByRole('dialog');
    await user.click(
      screen.getByRole('button', { name: 'Skip to number one' }),
    );
    expect(dialog).toHaveTextContent('25.0% of everything in this selection');
    await user.click(screen.getByRole('button', { name: 'Close countdown' }));

    // Remaining kind switches: albums, genres, decades.
    for (const kind of ['albums', 'genres', 'decades']) {
      await user.click(screen.getByRole('button', { name: kind, exact: true }));
      await waitFor(() =>
        expect(
          calls.some(
            (url) =>
              url.startsWith('/api/rankings?') && url.includes(`kind=${kind}`),
          ),
        ).toBe(true),
      );
    }

    // Back to tracks, toggle Measured time sort, search, and change header period filter.
    await user.click(
      screen.getByRole('button', { name: 'tracks', exact: true }),
    );
    await user.click(screen.getByRole('button', { name: 'Measured time' }));
    await waitFor(() =>
      expect(
        calls.some(
          (url) =>
            url.startsWith('/api/rankings?') &&
            url.includes('sort=measured_time'),
        ),
      ).toBe(true),
    );

    await user.type(screen.getByLabelText('Search these rankings'), 'radio');
    await waitFor(() =>
      expect(
        calls.some(
          (url) =>
            url.startsWith('/api/rankings?') && url.includes('search=radio'),
        ),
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
            url.startsWith('/api/rankings?') && url.includes('range=28d'),
        ),
      ).toBe(true),
    );

    expect(calls.filter((url) => url.startsWith('/api/report'))).toEqual([]);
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
});
