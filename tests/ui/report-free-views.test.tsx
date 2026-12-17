import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';
import { report } from './fixtures/report';

const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

const coverage = {
  observations: 10,
  effective: 8,
  reconciled: 2,
  review: 0,
  rejected: 0,
  revision: 3,
  first: '2024-01-01T00:00:00.000Z',
  last: '2026-06-15T00:00:00.000Z',
  sources: [
    {
      source: 'extended',
      count: 8,
      first: '2024-01-01T00:00:00.000Z',
      last: '2026-06-15T00:00:00.000Z',
    },
  ],
};

function respond(url: string): unknown {
  if (url === '/api/session')
    return { authenticated: true, password_required: false };
  if (url.startsWith('/api/analytics/revision'))
    return {
      revision: 3,
      catalog_revision: 1,
      version: 'test',
      instance: 'test',
      day: '2026-06-15',
      first_day: '2024-01-01',
      last_day: '2026-06-15',
    };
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
  if (url.startsWith('/api/spoken'))
    return {
      period: { from: null, to: null },
      minimum_ms: 0,
      podcast: {
        kind: 'podcast',
        events: 0,
        measured_ms: 0,
        measured_events: 0,
        days: 0,
        first_day: null,
        last_day: null,
        episodes: 0,
        shows_total: 0,
        shows: [],
        months: [],
        recent: [],
      },
      audiobook: {
        kind: 'audiobook',
        events: 0,
        measured_ms: 0,
        measured_events: 0,
        days: 0,
        first_day: null,
        last_day: null,
        episodes: 0,
        shows_total: 0,
        shows: [],
        months: [],
        recent: [],
      },
    };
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
    return {
      first: '2024-01-01',
      last: '2026-06-15',
      years: { '2024': [], '2025': [], '2026': [] },
    };
  return {};
}

function mountApp(path: string) {
  history.replaceState(null, '', path);
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      calls.push(input);
      return json(respond(input));
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
  return calls;
}

describe('report-free navigation views', () => {
  it.each([
    ['favorites/video', '/?tab=favorites&section=video', '/api/soundtrack'],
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

  it.each([
    ['favorites/top', '/?tab=favorites&section=top', true],
    ['favorites/on-repeat', '/?tab=favorites&section=on-repeat', true],
    ['favorites/weekly', '/?tab=favorites&section=weekly', true],
  ])(
    '%s still fetches /api/report with expected insights flag',
    async (_name, path, withoutInsights) => {
      const calls = mountApp(path);
      await waitFor(() =>
        expect(calls.some((url) => url.startsWith('/api/report'))).toBe(true),
      );
      const reportUrl = calls.find((url) => url.startsWith('/api/report'))!;
      expect(reportUrl.includes('insights=0')).toBe(withoutInsights);
    },
  );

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
