import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function createFetchMock() {
  const requests: string[] = [];
  const mock = vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input.toString();
    requests.push(url);
    const parsed = new URL(url, 'http://local');
    if (parsed.pathname === '/api/session') {
      return Response.json({
        authenticated: true,
        password_required: false,
        passkey_count: 0,
      });
    }
    if (parsed.pathname === '/api/preferences') {
      return Response.json({ values: { timezone: 'UTC' } });
    }
    if (
      parsed.pathname === '/api/analytics/freshness' ||
      parsed.pathname === '/api/analytics/revision'
    ) {
      return Response.json({
        revision: 1,
        catalog_revision: 0,
        version: 'test',
        instance: 'test',
        day: '2026-06-01',
        first_day: '2022-01-01',
        last_day: '2026-06-01',
        first: '2022-01-01T00:00:00.000Z',
        last: '2026-06-01T00:00:00.000Z',
        review: 0,
        rejected: 0,
      });
    }
    if (parsed.pathname === '/api/archive') {
      return Response.json({
        coverage: {
          first: '2022-01-01T00:00:00.000Z',
          last: '2026-06-01T00:00:00.000Z',
          revision: 1,
          review: 0,
        },
      });
    }
    if (parsed.pathname === '/api/report') {
      return Response.json({
        coverage: {
          first: '2022-01-01T00:00:00.000Z',
          last: '2026-06-01T00:00:00.000Z',
          revision: 1,
          review: 0,
        },
        filters: {
          timezone: 'UTC',
          range: parsed.searchParams.get('range') || 'all',
          anchor: 'latest',
          from: '',
          to: '',
          content: parsed.searchParams.get('content') || 'music',
          minimum_ms: Number(parsed.searchParams.get('minimum_ms') || 0),
        },
        summary: {
          events: 50,
          unique_tracks: 10,
          unique_artists: 10,
          unique_albums: 10,
        },
        tracks: [
          {
            key: 'track-radiohead',
            name: 'Paranoid Android',
            artist: 'Radiohead',
            uri: null,
            count: 25,
            measured_ms: 300000,
            measured_events: 25,
            first_observed: '2022-01-01',
          },
        ],
        artists: [
          {
            key: 'artist-radiohead',
            name: 'Radiohead',
            artist: 'Radiohead',
            uri: null,
            count: 25,
            measured_ms: 300000,
            measured_events: 25,
            first_observed: '2022-01-01',
          },
        ],
        albums: [],
      });
    }
    if (parsed.pathname === '/api/rankings') {
      const kind = parsed.searchParams.get('kind') || 'tracks';
      const search = parsed.searchParams.get('search') || '';
      if (kind === 'genres' || kind === 'decades') {
        return Response.json({
          kind,
          total: 1,
          offset: 0,
          limit: 50,
          coverage: {
            music_events: 50,
            known_events: 50,
            unknown_events: 0,
            measured_ms: 300000,
            unknown_measured_ms: 0,
          },
          items: [
            {
              rank: 1,
              key: `${kind}:match`,
              name: search || 'art rock',
              count: 25,
              measured_ms: 300000,
              measured_events: 25,
              estimated_ms: 0,
              estimated_events: 0,
              share: 0.5,
              artist_count: 1,
              artists: [],
              album_count: 1,
              album_events: 25,
              albums: [],
              years: [],
            },
          ],
        });
      }
      return Response.json({
        kind,
        total: 1,
        offset: 0,
        limit: 50,
        items: [
          {
            rank: 1,
            key: kind === 'artists' ? 'artist-radiohead' : `${kind}-match`,
            name: search ? `Matched ${search}` : 'Radiohead',
            artist: 'Radiohead',
            uri: null,
            count: 25,
            measured_ms: 300000,
            measured_events: 25,
            first_observed: '2022-01-01',
          },
        ],
      });
    }
    if (parsed.pathname === '/api/entity') {
      return Response.json({
        kind: 'artist',
        key: 'artist-radiohead',
        name: 'Radiohead',
        artist: 'Radiohead',
        music_artist: true,
        events: 25,
        measured_ms: 300000,
        measured_events: 25,
        first: '2022-01-01T00:00:00Z',
        last: '2026-06-01T00:00:00Z',
        tracks: [],
        albums: [],
      });
    }
    if (parsed.pathname === '/api/explore/journeys') {
      const key = parsed.searchParams.get('key') || 'artist-default';
      const choices = [
        {
          key: 'artist-default',
          name: 'Default Artist',
          events: 40,
          music_artist: true,
        },
        {
          key: 'artist-radiohead',
          name: 'Radiohead',
          events: 25,
          music_artist: true,
        },
        { key: 'artist-bjork', name: 'Bjork', events: 18, music_artist: true },
      ];
      const chosen = choices.find((item) => item.key === key) ?? choices[0];
      return Response.json({
        choices,
        journey: {
          key: chosen.key,
          name: chosen.name,
          first_day: '2022-01-01',
          last_day: '2026-06-01',
          events: chosen.events,
          measured_ms: 300000,
          months: [{ month: '2022-01', events: chosen.events }],
          returns: [],
          music_artist: true,
        },
      });
    }
    if (parsed.pathname === '/api/explore/compare') {
      const earlier_from =
        parsed.searchParams.get('earlier_from') || '2025-01-01';
      const earlier_to = parsed.searchParams.get('earlier_to') || '2025-12-31';
      const later_from = parsed.searchParams.get('later_from') || '2026-01-01';
      const later_to = parsed.searchParams.get('later_to') || '2026-06-01';
      return Response.json({
        earlier: {
          from: earlier_from,
          to: earlier_to,
          events: 10,
          measured_ms: 120000,
          measured_events: 10,
          active_days: 5,
        },
        later: {
          from: later_from,
          to: later_to,
          events: 15,
          measured_ms: 180000,
          measured_events: 15,
          active_days: 6,
        },
        relationship: {
          shared_artists: 1,
          new_artists: 0,
          past_artists: 0,
          overlap_percent: 100,
        },
        leaders: [
          {
            key: 'artist-radiohead',
            name: 'Radiohead',
            earlier: 10,
            later: 15,
            change: 5,
            earlier_rank: 1,
            later_rank: 1,
            music_artist: true,
          },
        ],
      });
    }
    if (parsed.pathname === '/api/explore/context') {
      const view = parsed.searchParams.get('view');
      if (view === 'starts') {
        return Response.json({
          selection: 50,
          eligible: 40,
          supplied: 30,
          split: { chosen: 10, continued: 15, skipped: 3, other: 2 },
          reasons: [{ name: 'clickrow', kind: 'chosen', count: 10 }],
          reasons_more: { values: 0, events: 0 },
          minimum: { songs: 5, artists: 20 },
          songs: { tracked: 5, qualifying: 0, chosen: [], continued: [] },
          artists: { tracked: 3, qualifying: 0, chosen: [], continued: [] },
        });
      }
      if (view === 'places') {
        return Response.json({
          selection: 50,
          eligible: 40,
          countries: { supplied: 40, values: [{ name: 'US', count: 40 }] },
          platforms: { supplied: 40, values: [{ name: 'Linux', count: 40 }] },
          devices: { supplied: 40, values: [{ name: 'Desktop', count: 40 }] },
          offline: { supplied: 40, offline: 0, online: 40 },
          incognito: { supplied: 40, incognito: 0, normal: 40 },
          shuffle: { supplied: 40, shuffle: 10, ordered: 30 },
          skipped: { supplied: 40, skipped: 5, completed: 35 },
          minimum: { country: 5, platform: 5 },
          by_country: [],
          by_platform: [],
        });
      }
      return Response.json({
        eligible: 40,
        fields: {
          platform: { supplied: 40, values: [{ name: 'Linux', count: 40 }] },
        },
      });
    }
    if (parsed.pathname === '/api/on-this-day') {
      const day = parsed.searchParams.get('day') || '2026-11-18';
      const range = parsed.searchParams.get('range') || 'all';
      return Response.json({
        day,
        today: !parsed.searchParams.get('day'),
        first_day: '2022-01-01',
        content: parsed.searchParams.get('content') || 'music',
        media: {},
        years: [
          {
            year: 2024,
            day: `2024-${day.slice(5)}`,
            events: range === 'all' ? 8 : 3,
            measured_ms: 120000,
            measured_events: 3,
            artists: [],
            songs: [],
          },
        ],
      });
    }
    if (parsed.pathname === '/api/milestones') {
      return Response.json({
        first_day: '2022-01-01',
        last_day: '2026-06-01',
        content: parsed.searchParams.get('content') || 'music',
        media: {},
        milestones: [],
      });
    }
    if (parsed.pathname === '/api/spoken') {
      return Response.json({
        period: { from: '2022-01-01', to: '2026-06-01' },
        minimum_ms: 0,
        podcast: {
          kind: 'podcast',
          events: 12,
          measured_ms: 3600000,
          measured_events: 12,
          days: 4,
          first_day: '2024-01-05',
          last_day: '2024-02-10',
          episodes: 3,
          shows_total: 1,
          shows: [
            {
              key: 'show-1',
              name: 'Song Exploder',
              events: 12,
              measured_ms: 3600000,
              measured_events: 12,
              days: 4,
              first_day: '2024-01-05',
              last_day: '2024-02-10',
              episodes: 3,
            },
          ],
          months: [],
          recent: [],
        },
        audiobook: {
          kind: 'audiobook',
          events: 6,
          measured_ms: 7200000,
          measured_events: 6,
          days: 2,
          first_day: '2024-03-01',
          last_day: '2024-03-02',
          episodes: 2,
          shows_total: 1,
          shows: [
            {
              key: 'book-1',
              name: 'Dune',
              events: 6,
              measured_ms: 7200000,
              measured_events: 6,
              days: 2,
              first_day: '2024-03-01',
              last_day: '2024-03-02',
              episodes: 2,
            },
          ],
          months: [],
          recent: [],
        },
      });
    }
    if (parsed.pathname === '/api/explore/sessions') {
      return Response.json({
        period: { from: '2022-01-01', to: '2026-06-01' },
        sessions: {
          gap_minutes: 30,
          events: 40,
          sessions: 10,
          measured_sessions: 10,
          median_measured_ms: 2520000,
          average_measured_ms: 4500000,
          median_events: 4,
          average_events: 4,
          lengths: [{ label: '30–60 min', count: 10 }],
          start_hours: Array<number>(24).fill(0),
          longest: [
            {
              start: '2024-03-14T21:15:00.000Z',
              start_derived: true,
              day: '2024-03-14',
              events: 12,
              measured_ms: 8280000,
              measured_events: 12,
              artists: [
                {
                  entity: {
                    key: 'artist-radiohead',
                    name: 'Radiohead',
                    artist: 'Radiohead',
                    uri: null,
                    content_type: 'music',
                  },
                  count: 12,
                },
              ],
            },
          ],
          openers: {
            minimum_events: 3,
            minimum_sessions: 2,
            eligible_sessions: 6,
            undetermined_sessions: 0,
            artists: [],
            tracks: [],
          },
        },
        album_runs: {
          minimum_tracks: 5,
          music_events: 40,
          album_events: 30,
          runs: 3,
          albums: 1,
          top: [
            {
              key: 'radiohead:in rainbows',
              name: 'In Rainbows',
              artist: 'Radiohead',
              artist_name: 'Radiohead',
              artist_key: 'artist-radiohead',
              runs: 3,
              longest_run_tracks: 9,
              last_day: '2024-02-19',
              catalog: null,
              album_artwork: null,
            },
          ],
          years: [{ year: '2024', runs: 3, album_events: 30 }],
        },
      });
    }
    if (parsed.pathname === '/api/explore/coverage') {
      const makeSummary = (yr: number) => ({
        year: yr,
        onTape: 365,
        recorded: yr === 2024 ? 12 : 8,
        records: yr === 2024 ? 40 : 20,
        monthOnTape: Array(12).fill(30),
        monthRecorded: Array(12).fill(1),
        gapCount: 0,
        longestGap: null,
      });
      const daysForYear = (yr: number) => [
        {
          day: `${yr}-03-15`,
          total: yr === 2024 ? 14 : 6,
          sources: { extended: yr === 2024 ? 14 : 6, standard: 0, recent: 0 },
        },
        {
          day: `${yr}-04-20`,
          total: 5,
          sources: { extended: 5, standard: 0, recent: 0 },
        },
      ];
      if (parsed.searchParams.get('compact') === '1') {
        return Response.json({
          first: '2024-01-01',
          last: '2026-06-01',
          year: 2026,
          days: daysForYear(2026),
          yearSummaries: [
            makeSummary(2026),
            makeSummary(2025),
            makeSummary(2024),
          ],
        });
      }
      const reqYear = Number(parsed.searchParams.get('year') || 2026);
      return Response.json({
        first: '2024-01-01',
        last: '2026-06-01',
        year: reqYear,
        days: daysForYear(reqYear),
      });
    }
    if (
      parsed.pathname === '/api/listening-stories' ||
      parsed.pathname === '/api/listening-stories/eras'
    ) {
      const makeMonth = (m: string, artist: string) => ({
        month: m,
        events: 20,
        measured_ms: 3600000,
        measured_events: 20,
        active_days: 10,
        partial: false,
        genre_coverage: 1,
        leaders: [
          {
            key: `artist-${artist.toLowerCase()}`,
            name: artist,
            events: 20,
            measured_ms: 3600000,
            share: 1,
          },
        ],
        artists: [
          {
            key: `artist-${artist.toLowerCase()}`,
            name: artist,
            events: 20,
            measured_ms: 3600000,
            share: 1,
          },
        ],
        genres: [
          {
            key: 'rock',
            name: 'Rock',
            events: 20,
            measured_ms: 3600000,
            share: 1,
          },
        ],
        albums: [],
        songs: [],
        genre_artists: {},
      });
      return Response.json({
        revision: 'rev-1',
        mapping_revision: 'map-1',
        from: '2024-01-01',
        to: '2024-03-31',
        truncated: false,
        rules: [],
        media: {},
        era_names: [],
        turning_points: [],
        genre_categories: [{ key: 'rock', name: 'Rock', total: 60 }],
        artist_categories: [
          { key: 'artist-radiohead', name: 'Radiohead', total: 60 },
        ],
        months: [
          makeMonth('2024-01', 'Radiohead'),
          makeMonth('2024-02', 'Bjork'),
          makeMonth('2024-03', 'Portishead'),
        ],
      });
    }
    if (parsed.pathname === '/api/listening-stories/favorites') {
      return Response.json({
        kind: parsed.searchParams.get('kind') || 'artists',
        metric: parsed.searchParams.get('metric') || 'events',
        entities: [],
        windows: [],
        moments: [],
        media: {},
      });
    }
    if (parsed.pathname === '/api/chapters') {
      return Response.json({
        chapters: [
          {
            id: 'chap-alpha',
            title: 'Winter in Berlin',
            note: 'Cold mornings.',
            from_day: '2024-01-01',
            to_day: '2024-01-31',
          },
          {
            id: 'chap-beta',
            title: 'Spring in Lisbon',
            note: 'Sunny afternoons.',
            from_day: '2024-02-01',
            to_day: '2024-03-31',
          },
        ],
      });
    }
    if (parsed.pathname === '/api/chapter-summary') {
      return Response.json({
        summary: {
          events: 20,
          measured_ms: 3600000,
          measured_events: 20,
          active_days: 10,
          unique_tracks: 5,
          unique_artists: 2,
          unique_albums: 2,
        },
        artists: [],
      });
    }
    if (parsed.pathname === '/api/home-timeline') {
      return Response.json({ months: [] });
    }
    return Response.json({});
  });
  vi.stubGlobal('fetch', mock);
  return { mock, requests };
}

function mountApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

it('preserves Top lists search on initial load, kind switches, and global filter changes', async () => {
  const user = userEvent.setup();
  const { requests } = createFetchMock();
  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&kind=tracks&search=radiohead',
  );

  mountApp();

  const searchInput = await screen.findByLabelText('Search these rankings');
  expect(searchInput).toHaveValue('radiohead');
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&kind=tracks&search=radiohead',
  );
  await waitFor(() =>
    expect(
      requests.some(
        (url) =>
          url.includes('/api/rankings?') &&
          url.includes('kind=tracks') &&
          url.includes('search=radiohead'),
      ),
    ).toBe(true),
  );

  // Switching ranking kind to genres preserves ?search=radiohead in URL and input.
  await user.click(screen.getByRole('button', { name: 'genres', exact: true }));
  const genreSearch = await screen.findByLabelText('Search genres');
  expect(genreSearch).toHaveValue('radiohead');
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&kind=genres&search=radiohead',
  );
  await waitFor(() =>
    expect(
      requests.some(
        (url) =>
          url.includes('/api/rankings?') &&
          url.includes('kind=genres') &&
          url.includes('search=radiohead'),
      ),
    ).toBe(true),
  );
});

it('persists artist journey deep links, in-tool selection, and popstate navigation', async () => {
  const user = userEvent.setup();
  const { requests } = createFetchMock();
  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=journeys&artist=artist-radiohead',
  );

  mountApp();

  await screen.findByRole('heading', { name: 'Radiohead' });
  expect(window.location.search).toBe(
    '?tab=explore&section=journeys&artist=artist-radiohead',
  );
  expect(
    requests.some(
      (url) =>
        url.includes('/api/explore/journeys?') &&
        url.includes('key=artist-radiohead'),
    ),
  ).toBe(true);

  // Selecting another artist in-tool updates URL via replaceState.
  const replaceSpy = vi.spyOn(window.history, 'replaceState');
  await user.selectOptions(screen.getByLabelText('Artist'), 'artist-bjork');
  await screen.findByRole('heading', { name: 'Bjork' });
  expect(window.location.search).toBe(
    '?tab=explore&section=journeys&artist=artist-bjork',
  );
  expect(replaceSpy).toHaveBeenCalled();
  replaceSpy.mockRestore();

  // Simulating popstate back to Radiohead restores Radiohead.
  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=journeys&artist=artist-radiohead',
  );
  await act(async () => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await screen.findByRole('heading', { name: 'Radiohead' });
});

it('persists validated Compare eras periods, ignores inverted drafts, and falls back on malformed deep links', async () => {
  const { requests } = createFetchMock();
  // Start with malformed/inverted deep-linked compare params -> should fall back to defaults and strip bad params.
  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=compare&earlier_from=2025-12-31&earlier_to=2025-01-01&later_from=2026-01-01&later_to=2026-06-01',
  );

  mountApp();

  await screen.findByText('Artists that changed most');
  expect(window.location.search).toBe('?tab=explore&section=compare');
  expect(
    requests.some(
      (url) =>
        url.includes('/api/explore/compare?') &&
        url.includes('earlier_from=2025-01-01') &&
        url.includes('earlier_to=2025-12-31'),
    ),
  ).toBe(true);

  // Entering an inverted draft does NOT persist to the URL.
  const fromInputs = screen.getAllByLabelText('From');
  fireEvent.change(fromInputs[0], { target: { value: '2026-01-01' } });
  expect(
    screen.getByText(/Earlier era start date must be on or before/),
  ).toBeInTheDocument();
  expect(window.location.search).toBe('?tab=explore&section=compare');

  // Fixing to a valid date commits and writes all four params to the URL.
  fireEvent.change(fromInputs[0], { target: { value: '2024-03-01' } });
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=compare&earlier_from=2024-03-01&earlier_to=2025-12-31&later_from=2026-01-01&later_to=2026-06-01',
    ),
  );

  // Popstate restores another valid period from history.
  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=compare&earlier_from=2022-01-01&earlier_to=2022-12-31&later_from=2023-01-01&later_to=2023-12-31',
  );
  await act(async () => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await waitFor(() =>
    expect(screen.getAllByLabelText('From')[0]).toHaveValue('2022-01-01'),
  );
  expect(screen.getAllByLabelText('From')[1]).toHaveValue('2023-01-01');
});

it('pushes artist journey URL on cross-view drill-down and preserves search across global filter changes', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&kind=tracks&search=radiohead',
  );

  mountApp();

  await screen.findByLabelText('Search these rankings');
  // Open period popover and switch global range to 12m -> search stays in URL and input.
  await user.click(document.querySelector('.period-toggle') as HTMLElement);
  await user.click(screen.getByRole('button', { name: 'Last 12 months' }));
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=favorites&section=top&kind=tracks&search=radiohead&range=12m',
    ),
  );
  expect(screen.getByLabelText('Search these rankings')).toHaveValue(
    'radiohead',
  );

  // Drill down from Compare eras into Discovery journeys pushes ?artist= via pushState.
  window.history.replaceState(null, '', '/?tab=explore&section=compare');
  await act(async () => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const pushSpy = vi.spyOn(window.history, 'pushState');
  await user.click(
    await screen.findByRole('button', {
      name: 'Discovery journey for Radiohead',
    }),
  );
  await screen.findByRole('heading', { name: 'Radiohead' });
  expect(window.location.search).toBe(
    '?tab=explore&section=journeys&artist=artist-radiohead',
  );
  expect(pushSpy).toHaveBeenCalled();
  pushSpy.mockRestore();
});

it('preserves edited Compare eras dates and active Discovery journeys artist across Explore section tabs and Back to Compare eras', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(null, '', '/?tab=explore&section=compare');

  mountApp();

  await screen.findByText('Artists that changed most');
  const fromInputs = screen.getAllByLabelText('From');
  fireEvent.change(fromInputs[0], { target: { value: '2024-03-01' } });
  fireEvent.change(fromInputs[1], { target: { value: '2026-02-01' } });

  const expectedCompareSearch =
    '?tab=explore&section=compare&earlier_from=2024-03-01&earlier_to=2025-12-31&later_from=2026-02-01&later_to=2026-06-01';
  await waitFor(() =>
    expect(window.location.search).toBe(expectedCompareSearch),
  );

  // Leave Compare eras via Explore section tab (Life chapters) and return via Compare eras tab.
  const exploreNav = screen.getByRole('navigation', {
    name: 'Explore sections',
  });
  await user.click(
    within(exploreNav).getByRole('link', { name: 'Life chapters' }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=explore&section=chapters'),
  );

  await user.click(
    within(exploreNav).getByRole('link', { name: 'Compare eras' }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe(expectedCompareSearch),
  );
  expect(screen.getAllByLabelText('From')[0]).toHaveValue('2024-03-01');
  expect(screen.getAllByLabelText('From')[1]).toHaveValue('2026-02-01');

  // Drill down to Discovery journeys, switch artist to Bjork, and return via Back to Compare eras.
  await user.click(
    await screen.findByRole('button', {
      name: 'Discovery journey for Radiohead',
    }),
  );
  await screen.findByRole('heading', { name: 'Radiohead' });
  expect(window.location.search).toBe(
    '?tab=explore&section=journeys&artist=artist-radiohead',
  );

  await user.selectOptions(screen.getByLabelText('Artist'), 'artist-bjork');
  await screen.findByRole('heading', { name: 'Bjork' });
  expect(window.location.search).toBe(
    '?tab=explore&section=journeys&artist=artist-bjork',
  );

  await user.click(
    screen.getByRole('button', { name: 'Back to Compare eras' }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe(expectedCompareSearch),
  );
  expect(screen.getAllByLabelText('From')[0]).toHaveValue('2024-03-01');
  expect(screen.getAllByLabelText('From')[1]).toHaveValue('2026-02-01');

  // Returning to Discovery journeys via the Explore section tab preserves Bjork and ?artist= in the URL.
  await user.click(
    within(exploreNav).getByRole('link', { name: 'Discovery journeys' }),
  );
  await screen.findByRole('heading', { name: 'Bjork' });
  expect(window.location.search).toBe(
    '?tab=explore&section=journeys&artist=artist-bjork',
  );

  // Entering an inverted draft in Compare eras keeps only the last valid periods in the URL across tab switches.
  await user.click(
    within(exploreNav).getByRole('link', { name: 'Compare eras' }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe(expectedCompareSearch),
  );
  fireEvent.change(screen.getAllByLabelText('From')[0], {
    target: { value: '2026-01-01' },
  });
  expect(
    screen.getByText(/Earlier era start date must be on or before/),
  ).toBeInTheDocument();
  expect(window.location.search).toBe(expectedCompareSearch);

  await user.click(
    within(exploreNav).getByRole('link', { name: 'Life chapters' }),
  );
  await user.click(
    within(exploreNav).getByRole('link', { name: 'Compare eras' }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe(expectedCompareSearch),
  );
  expect(screen.getAllByLabelText('From')[0]).toHaveValue('2026-01-01');
  expect(
    screen.getByText(/Earlier era start date must be on or before/),
  ).toBeInTheDocument();
});

it('keeps URL-selected artist when remounting Explore via Back after launching a journey from Favorites', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&kind=artists',
  );

  mountApp();

  // Open artist A (Radiohead) from Favorites -> Top lists -> Entity details -> Discovery journey.
  await user.click(
    (await screen.findAllByRole('button', { name: 'Radiohead' }))[0],
  );
  await screen.findByRole('dialog');
  await user.click(
    await screen.findByRole('button', { name: 'Discovery journey' }),
  );
  await screen.findByRole('heading', { name: 'Radiohead' });
  expect(window.location.search).toBe(
    '?tab=explore&section=journeys&artist=artist-radiohead',
  );
  expect(screen.getByLabelText('Artist')).toHaveValue('artist-radiohead');

  // Choose artist B (Bjork) in Discovery journeys.
  await user.selectOptions(screen.getByLabelText('Artist'), 'artist-bjork');
  await screen.findByRole('heading', { name: 'Bjork' });
  expect(window.location.search).toBe(
    '?tab=explore&section=journeys&artist=artist-bjork',
  );
  expect(screen.getByLabelText('Artist')).toHaveValue('artist-bjork');

  // Navigate to Home (unmounts Explore) and return with browser Back.
  const mainNav = screen.getByRole('navigation', { name: 'Main navigation' });
  await user.click(within(mainNav).getByRole('link', { name: 'Home' }));
  await waitFor(() =>
    expect(screen.queryByLabelText('Artist')).not.toBeInTheDocument(),
  );

  window.history.back();

  await screen.findByRole('heading', { name: 'Bjork' });
  expect(window.location.search).toBe(
    '?tab=explore&section=journeys&artist=artist-bjork',
  );
  expect(screen.getByLabelText('Artist')).toHaveValue('artist-bjork');
});

it('preserves active Top lists search when re-clicking Favorites or Top lists, then switching to genres, going Back, and reloading', async () => {
  const user = userEvent.setup();
  const { requests } = createFetchMock();
  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&kind=tracks&search=radiohead',
  );

  const firstMount = mountApp();

  const searchInput = await screen.findByLabelText('Search these rankings');
  expect(searchInput).toHaveValue('radiohead');
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&kind=tracks&search=radiohead',
  );

  const mainNav = screen.getByRole('navigation', { name: 'Main navigation' });
  const sectionNavs = screen.getAllByRole('navigation', {
    name: 'Favorites sections',
  });

  const pushSpy = vi.spyOn(window.history, 'pushState');

  // Re-clicking Favorites in Main navigation preserves search and kind in URL and input.
  await user.click(within(mainNav).getByRole('link', { name: 'Favorites' }));
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&kind=tracks&search=radiohead',
  );
  expect(screen.getByLabelText('Search these rankings')).toHaveValue(
    'radiohead',
  );

  // Re-clicking Top lists in Favorites sections preserves search and kind in URL and input.
  for (const nav of sectionNavs) {
    await user.click(within(nav).getByRole('link', { name: 'Top lists' }));
    expect(window.location.search).toBe(
      '?tab=favorites&section=top&kind=tracks&search=radiohead',
    );
    expect(screen.getByLabelText('Search these rankings')).toHaveValue(
      'radiohead',
    );
  }
  expect(pushSpy).not.toHaveBeenCalled();
  pushSpy.mockRestore();

  // Switching to genres keeps the active search in both the URL and genre search field.
  await user.click(screen.getByRole('button', { name: 'genres', exact: true }));
  const genreSearch = await screen.findByLabelText('Search genres');
  expect(genreSearch).toHaveValue('radiohead');
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&kind=genres&search=radiohead',
  );
  await waitFor(() =>
    expect(
      requests.some(
        (url) =>
          url.includes('/api/rankings?') &&
          url.includes('kind=genres') &&
          url.includes('search=radiohead'),
      ),
    ).toBe(true),
  );

  // Navigate away to Home and return via browser Back.
  await user.click(within(mainNav).getByRole('link', { name: 'Home' }));
  await waitFor(() => expect(window.location.search).toBe('?tab=home'));

  window.history.back();

  const restoredGenreSearch = await screen.findByLabelText('Search genres');
  expect(restoredGenreSearch).toHaveValue('radiohead');
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&kind=genres&search=radiohead',
  );

  // Simulate a full page reload on the current URL.
  firstMount.unmount();
  mountApp();

  const reloadedGenreSearch = await screen.findByLabelText('Search genres');
  expect(reloadedGenreSearch).toHaveValue('radiohead');
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&kind=genres&search=radiohead',
  );
});

it('preserves Compare eras periods when re-clicking Explore or Compare eras, and after Back and reload', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(null, '', '/?tab=explore&section=compare');

  const firstMount = mountApp();

  await screen.findByText('Artists that changed most');
  const fromInputs = screen.getAllByLabelText('From');
  fireEvent.change(fromInputs[0], { target: { value: '2024-03-01' } });
  fireEvent.change(fromInputs[1], { target: { value: '2026-02-01' } });

  const expectedCompareSearch =
    '?tab=explore&section=compare&earlier_from=2024-03-01&earlier_to=2025-12-31&later_from=2026-02-01&later_to=2026-06-01';
  await waitFor(() =>
    expect(window.location.search).toBe(expectedCompareSearch),
  );

  const mainNav = screen.getByRole('navigation', { name: 'Main navigation' });
  const exploreNavs = screen.getAllByRole('navigation', {
    name: 'Explore sections',
  });

  const pushSpy = vi.spyOn(window.history, 'pushState');

  // Re-clicking Explore in Main navigation preserves Compare eras periods in URL and inputs.
  await user.click(within(mainNav).getByRole('link', { name: 'Explore' }));
  expect(window.location.search).toBe(expectedCompareSearch);
  expect(screen.getAllByLabelText('From')[0]).toHaveValue('2024-03-01');
  expect(screen.getAllByLabelText('From')[1]).toHaveValue('2026-02-01');

  // Re-clicking Compare eras in Explore sections preserves periods in URL and inputs.
  for (const nav of exploreNavs) {
    await user.click(within(nav).getByRole('link', { name: 'Compare eras' }));
    expect(window.location.search).toBe(expectedCompareSearch);
    expect(screen.getAllByLabelText('From')[0]).toHaveValue('2024-03-01');
    expect(screen.getAllByLabelText('From')[1]).toHaveValue('2026-02-01');
  }
  expect(pushSpy).not.toHaveBeenCalled();
  pushSpy.mockRestore();

  // Navigate away to Home and return via browser Back.
  await user.click(within(mainNav).getByRole('link', { name: 'Home' }));
  await waitFor(() => expect(window.location.search).toBe('?tab=home'));

  window.history.back();

  await screen.findByText('Artists that changed most');
  await waitFor(() =>
    expect(window.location.search).toBe(expectedCompareSearch),
  );
  expect(screen.getAllByLabelText('From')[0]).toHaveValue('2024-03-01');
  expect(screen.getAllByLabelText('From')[1]).toHaveValue('2026-02-01');

  // Simulate a full page reload on the current URL.
  firstMount.unmount();
  mountApp();

  await screen.findByText('Artists that changed most');
  expect(window.location.search).toBe(expectedCompareSearch);
  expect(screen.getAllByLabelText('From')[0]).toHaveValue('2024-03-01');
  expect(screen.getAllByLabelText('From')[1]).toHaveValue('2026-02-01');
});

it('preserves two custom Compare eras periods when repeatedly clicking Explore in Main navigation', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(null, '', '/?tab=explore&section=compare');

  mountApp();

  await screen.findByText('Artists that changed most');
  const fromInputs = screen.getAllByLabelText('From');
  const throughInputs = screen.getAllByLabelText('Through');
  fireEvent.change(fromInputs[0], { target: { value: '2023-02-01' } });
  fireEvent.change(throughInputs[0], { target: { value: '2023-08-31' } });
  fireEvent.change(fromInputs[1], { target: { value: '2025-03-01' } });
  fireEvent.change(throughInputs[1], { target: { value: '2025-11-30' } });

  const expectedCompareSearch =
    '?tab=explore&section=compare&earlier_from=2023-02-01&earlier_to=2023-08-31&later_from=2025-03-01&later_to=2025-11-30';
  await waitFor(() =>
    expect(window.location.search).toBe(expectedCompareSearch),
  );

  const mainNav = screen.getByRole('navigation', { name: 'Main navigation' });
  const exploreLink = within(mainNav).getByRole('link', { name: 'Explore' });
  expect(exploreLink).toHaveAttribute('href', expectedCompareSearch);

  const pushSpy = vi.spyOn(window.history, 'pushState');

  // Clicking Explore repeatedly while on Compare eras preserves both custom periods without pushing history.
  for (let i = 0; i < 2; i += 1) {
    await user.click(exploreLink);
    expect(window.location.search).toBe(expectedCompareSearch);
    expect(screen.getAllByLabelText('From')[0]).toHaveValue('2023-02-01');
    expect(screen.getAllByLabelText('Through')[0]).toHaveValue('2023-08-31');
    expect(screen.getAllByLabelText('From')[1]).toHaveValue('2025-03-01');
    expect(screen.getAllByLabelText('Through')[1]).toHaveValue('2025-11-30');
  }
  expect(pushSpy).not.toHaveBeenCalled();
  pushSpy.mockRestore();

  // Switching to another Explore section and clicking Explore returns to Compare eras with both custom periods intact.
  const exploreNav = screen.getByRole('navigation', {
    name: 'Explore sections',
  });
  await user.click(
    within(exploreNav).getByRole('link', { name: 'Life chapters' }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=explore&section=chapters'),
  );
  await user.click(exploreLink);
  await waitFor(() =>
    expect(window.location.search).toBe(expectedCompareSearch),
  );
  expect(screen.getAllByLabelText('From')[0]).toHaveValue('2023-02-01');
  expect(screen.getAllByLabelText('Through')[0]).toHaveValue('2023-08-31');
  expect(screen.getAllByLabelText('From')[1]).toHaveValue('2025-03-01');
  expect(screen.getAllByLabelText('Through')[1]).toHaveValue('2025-11-30');
});

it('persists Listening context sub-tab across reloads, push/replace history, popstate, and strips invalid view on mount', async () => {
  const user = userEvent.setup();
  createFetchMock();

  // Deep link to ?view=starts renders "How plays started" and survives reload.
  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=context&view=starts',
  );
  const firstMount = mountApp();
  await screen.findByRole('heading', {
    name: 'Songs you choose vs. songs that just play',
  });
  expect(window.location.search).toBe(
    '?tab=explore&section=context&view=starts',
  );
  expect(
    screen.getByRole('button', { name: 'How plays started' }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Picking Places and devices pushes history; clearing back to Recorded details replaces history.
  const pushSpy = vi.spyOn(window.history, 'pushState');
  const replaceSpy = vi.spyOn(window.history, 'replaceState');

  await user.click(screen.getByRole('button', { name: 'Places and devices' }));
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=context&view=places',
    ),
  );
  expect(pushSpy).toHaveBeenCalledTimes(1);

  // Browser Back restores "How plays started".
  window.history.back();
  await screen.findByRole('heading', {
    name: 'Songs you choose vs. songs that just play',
  });
  expect(window.location.search).toBe(
    '?tab=explore&section=context&view=starts',
  );

  // Clicking Recorded details clears ?view= via pushState so Browser Back restores How plays started.
  pushSpy.mockClear();
  await user.click(screen.getByRole('button', { name: 'Recorded details' }));
  await screen.findByText('40 extended-export events');
  expect(window.location.search).toBe('?tab=explore&section=context');
  expect(pushSpy).toHaveBeenCalledTimes(1);

  window.history.back();
  await screen.findByRole('heading', {
    name: 'Songs you choose vs. songs that just play',
  });
  expect(window.location.search).toBe(
    '?tab=explore&section=context&view=starts',
  );

  pushSpy.mockRestore();
  replaceSpy.mockRestore();
  firstMount.unmount();

  // Invalid view=unknown is stripped cleanly on mount canonicalization.
  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=context&view=unknown',
  );
  mountApp();
  await screen.findByText('40 extended-export events');
  expect(window.location.search).toBe('?tab=explore&section=context');
});

it('preserves chosen Listening context view and URL when switching to Habits and returning via Explore sections', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(null, '', '/?tab=explore&section=context');

  mountApp();

  await screen.findByText('40 extended-export events');
  await user.click(screen.getByRole('button', { name: 'How plays started' }));
  await screen.findByRole('heading', {
    name: 'Songs you choose vs. songs that just play',
  });
  expect(window.location.search).toBe(
    '?tab=explore&section=context&view=starts',
  );

  // Switch to another Explore section (Habits) via the Explore sections menu.
  const exploreNav = screen.getByRole('navigation', {
    name: 'Explore sections',
  });
  await user.click(within(exploreNav).getByRole('link', { name: 'Habits' }));
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=explore&section=habits'),
  );

  // The Listening context menu link preserves the remembered view in its href.
  const contextLink = within(exploreNav).getByRole('link', {
    name: 'Listening context',
  });
  expect(contextLink).toHaveAttribute(
    'href',
    '?tab=explore&section=context&view=starts',
  );

  // Returning to Listening context via the menu restores How plays started and ?view=starts.
  await user.click(contextLink);
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=context&view=starts',
    ),
  );
  await screen.findByRole('heading', {
    name: 'Songs you choose vs. songs that just play',
  });
  expect(
    screen.getByRole('button', { name: 'How plays started' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

it('persists On this day date across All history switches, reloads, Back/Forward, and strips invalid day on mount', async () => {
  const user = userEvent.setup();
  createFetchMock();

  // Deep link to ?day=07-04 with range=12m renders July 4 and preserves it across Switch to All history + reload.
  window.history.replaceState(
    null,
    '',
    '/?tab=moments&section=on-this-day&day=07-04&range=12m',
  );
  const firstMount = mountApp();
  await screen.findByText('July 4');
  expect(window.location.search).toBe(
    '?tab=moments&section=on-this-day&day=07-04&range=12m',
  );

  await user.click(
    await screen.findByRole('button', { name: 'Switch to All history' }),
  );
  await screen.findByText('July 4');
  expect(window.location.search).toBe(
    '?tab=moments&section=on-this-day&day=07-04',
  );

  // Simulate full page reload on ?day=07-04.
  firstMount.unmount();
  const secondMount = mountApp();
  await screen.findByText('July 4');
  expect(window.location.search).toBe(
    '?tab=moments&section=on-this-day&day=07-04',
  );

  // Stepping to Next day pushes history; Back returns to July 4; Today clears via replaceState.
  const pushSpy = vi.spyOn(window.history, 'pushState');
  const replaceSpy = vi.spyOn(window.history, 'replaceState');

  await user.click(screen.getByRole('button', { name: 'Next day' }));
  await screen.findByText('July 5');
  expect(window.location.search).toBe(
    '?tab=moments&section=on-this-day&day=07-05',
  );
  expect(pushSpy).toHaveBeenCalledTimes(1);

  window.history.back();
  await screen.findByText('July 4');
  expect(window.location.search).toBe(
    '?tab=moments&section=on-this-day&day=07-04',
  );

  pushSpy.mockClear();
  await user.click(screen.getByRole('button', { name: 'Today' }));
  await screen.findByText('November 18');
  expect(window.location.search).toBe('?tab=moments&section=on-this-day');
  expect(pushSpy).toHaveBeenCalledTimes(1);

  window.history.back();
  await screen.findByText('July 4');
  expect(window.location.search).toBe(
    '?tab=moments&section=on-this-day&day=07-04',
  );

  pushSpy.mockRestore();
  replaceSpy.mockRestore();
  secondMount.unmount();

  // Invalid day=13-45 is stripped cleanly on mount canonicalization.
  window.history.replaceState(
    null,
    '',
    '/?tab=moments&section=on-this-day&day=13-45',
  );
  mountApp();
  await screen.findByText('November 18');
  expect(window.location.search).toBe('?tab=moments&section=on-this-day');
});

it('preserves picked On this day date across Moments section switches and SectionRail href', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(
    null,
    '',
    '/?tab=moments&section=on-this-day&day=07-04',
  );

  mountApp();
  await screen.findByText('July 4');

  const momentsNav = screen.getByRole('navigation', {
    name: 'Moments sections',
  });
  await user.click(
    within(momentsNav).getByRole('link', { name: 'Milestones' }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=moments&section=milestones'),
  );

  const onThisDayLink = within(momentsNav).getByRole('link', {
    name: 'On this day',
  });
  expect(onThisDayLink).toHaveAttribute(
    'href',
    '?tab=moments&section=on-this-day&day=07-04',
  );

  await user.click(onThisDayLink);
  await screen.findByText('July 4');
  expect(window.location.search).toBe(
    '?tab=moments&section=on-this-day&day=07-04',
  );
});

it('persists Spoken content kind across reloads, Back navigation, and strips invalid kind on mount', async () => {
  const user = userEvent.setup();
  createFetchMock();

  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=spoken&kind=audiobook',
  );
  const firstMount = mountApp();
  await screen.findByText('Dune');
  expect(window.location.search).toBe(
    '?tab=favorites&section=spoken&kind=audiobook',
  );
  expect(screen.getByRole('button', { name: 'Audiobooks' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Simulate reload on ?kind=audiobook.
  firstMount.unmount();
  const secondMount = mountApp();
  await screen.findByText('Dune');
  expect(window.location.search).toBe(
    '?tab=favorites&section=spoken&kind=audiobook',
  );

  // Switching to Podcasts pushes history; Back restores Audiobooks.
  const pushSpy = vi.spyOn(window.history, 'pushState');
  await user.click(screen.getByRole('button', { name: 'Podcasts' }));
  await screen.findByText('Song Exploder');
  expect(window.location.search).toBe('?tab=favorites&section=spoken');
  expect(pushSpy).toHaveBeenCalledTimes(1);

  window.history.back();
  await screen.findByText('Dune');
  expect(window.location.search).toBe(
    '?tab=favorites&section=spoken&kind=audiobook',
  );
  pushSpy.mockRestore();
  secondMount.unmount();

  // Invalid kind is stripped cleanly on mount.
  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=spoken&kind=bogus',
  );
  mountApp();
  await screen.findByText('Song Exploder');
  expect(window.location.search).toBe('?tab=favorites&section=spoken');
});

it('persists Coverage calendar year and day across reloads, Back navigation, and strips invalid params on mount', async () => {
  const user = userEvent.setup();
  createFetchMock();

  window.history.replaceState(
    null,
    '',
    '/?tab=data&section=coverage&year=2024&day=2024-03-15',
  );
  const firstMount = mountApp();
  await screen.findByRole('heading', {
    name: 'In the deck: 2024, month by month',
  });
  expect(
    await screen.findByRole('button', { name: '2024-03-15: 14 records' }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(window.location.search).toBe(
    '?tab=data&section=coverage&year=2024&day=2024-03-15',
  );

  // Simulate reload on ?year=2024&day=2024-03-15.
  firstMount.unmount();
  const secondMount = mountApp();
  await screen.findByRole('heading', {
    name: 'In the deck: 2024, month by month',
  });
  expect(
    await screen.findByRole('button', { name: '2024-03-15: 14 records' }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Selecting another day and switching years pushes history; Back restores prior state.
  const pushSpy = vi.spyOn(window.history, 'pushState');
  await user.click(
    screen.getByRole('button', { name: '2024-04-20: 5 records' }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=data&section=coverage&year=2024&day=2024-04-20',
    ),
  );
  expect(pushSpy).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole('button', { name: /2025/ }));
  await screen.findByRole('heading', {
    name: 'In the deck: 2025, month by month',
  });
  expect(window.location.search).toBe('?tab=data&section=coverage&year=2025');
  expect(pushSpy).toHaveBeenCalledTimes(2);

  window.history.back();
  await screen.findByRole('heading', {
    name: 'In the deck: 2024, month by month',
  });
  expect(window.location.search).toBe(
    '?tab=data&section=coverage&year=2024&day=2024-04-20',
  );
  pushSpy.mockRestore();
  secondMount.unmount();

  // Invalid year and day are stripped cleanly on mount.
  window.history.replaceState(
    null,
    '',
    '/?tab=data&section=coverage&year=nope&day=2024-99-99',
  );
  mountApp();
  await screen.findByRole('heading', {
    name: 'In the deck: 2026, month by month',
  });
  expect(window.location.search).toBe('?tab=data&section=coverage');
});

it('opens Activity filtered to a single day with all content types from Coverage calendar and restores Coverage on Back', async () => {
  const user = userEvent.setup();
  createFetchMock();

  window.history.replaceState(
    null,
    '',
    '/?tab=data&section=coverage&year=2024&day=2024-03-15&range=6m&content=podcast&minimum_ms=30000',
  );
  mountApp();
  await screen.findByRole('heading', {
    name: 'In the deck: 2024, month by month',
  });
  await screen.findByRole('button', { name: '2024-03-15: 14 records' });
  const deckReadout = document.querySelector<HTMLElement>(
    '.cov-deck-col .coverage-selection',
  )!;
  const link = within(deckReadout).getByRole('link', {
    name: 'View in Activity',
  });
  expect(link).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2024-03-15&to=2024-03-15&content=all',
  );

  const pushSpy = vi.spyOn(window.history, 'pushState');
  await user.click(link);
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=data&section=activity&range=custom&from=2024-03-15&to=2024-03-15&content=all',
    ),
  );
  expect(pushSpy).toHaveBeenCalledTimes(1);

  window.history.back();
  await screen.findByRole('heading', {
    name: 'In the deck: 2024, month by month',
  });
  expect(window.location.search).toBe(
    '?tab=data&section=coverage&year=2024&day=2024-03-15&range=6m&content=podcast&minimum_ms=30000',
  );
  expect(
    await screen.findByRole('button', { name: '2024-03-15: 14 records' }),
  ).toHaveAttribute('aria-pressed', 'true');
  pushSpy.mockRestore();
});

it('persists Listening stories month (replaceState) and metric (pushState) across reloads, Back, and strips invalid params', async () => {
  const user = userEvent.setup();
  createFetchMock();

  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=stories&month=2024-02&metric=hours',
  );
  const firstMount = mountApp();
  await screen.findByRole('heading', { name: 'Your soundtrack by month' });
  const slider = screen.getByRole('slider', { name: 'Shared era timeline' });
  await waitFor(() => expect(slider).toHaveValue('1'));
  expect(screen.getByLabelText('Landscape measure')).toHaveValue('hours');
  expect(window.location.search).toBe(
    '?tab=explore&section=stories&month=2024-02&metric=hours',
  );

  // Scrubbing month uses replaceState; changing metric uses pushState.
  const pushSpy = vi.spyOn(window.history, 'pushState');
  const replaceSpy = vi.spyOn(window.history, 'replaceState');

  await user.click(screen.getByRole('button', { name: 'Next step' }));
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=stories&month=2024-03&metric=hours',
    ),
  );
  expect(replaceSpy).toHaveBeenCalled();
  expect(pushSpy).not.toHaveBeenCalled();

  await user.selectOptions(
    screen.getByLabelText('Landscape measure'),
    'events',
  );
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=stories&month=2024-03&metric=events',
    ),
  );
  expect(pushSpy).toHaveBeenCalledTimes(1);

  // Reloading restores both month and metric.
  pushSpy.mockRestore();
  replaceSpy.mockRestore();
  firstMount.unmount();

  const secondMount = mountApp();
  await screen.findByRole('heading', { name: 'Your soundtrack by month' });
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveValue('2'),
  );
  expect(screen.getByLabelText('Landscape measure')).toHaveValue('events');

  // Back restores hours on 2024-03.
  window.history.back();
  await waitFor(() =>
    expect(screen.getByLabelText('Landscape measure')).toHaveValue('hours'),
  );
  expect(window.location.search).toBe(
    '?tab=explore&section=stories&month=2024-03&metric=hours',
  );
  secondMount.unmount();

  // Invalid month and metric are stripped on mount.
  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=stories&month=2024-13&metric=bogus',
  );
  mountApp();
  await screen.findByRole('heading', { name: 'Your soundtrack by month' });
  expect(window.location.search).toBe('?tab=explore&section=stories');
});

it('persists Life chapters selection across reloads, Back navigation, and strips invalid chapter on mount', async () => {
  const user = userEvent.setup();
  createFetchMock();

  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=chapters&chapter=chapter:chap-alpha',
  );
  const firstMount = mountApp();
  await screen.findByRole('heading', { name: 'Winter in Berlin' });
  expect(window.location.search).toBe(
    '?tab=explore&section=chapters&chapter=chapter%3Achap-alpha',
  );

  // Pulling another record pushes history; Back restores Winter in Berlin.
  const pushSpy = vi.spyOn(window.history, 'pushState');
  await user.click(screen.getByRole('button', { name: /Spring in Lisbon/ }));
  await screen.findByRole('heading', { name: 'Spring in Lisbon' });
  expect(window.location.search).toBe(
    '?tab=explore&section=chapters&chapter=chapter%3Achap-beta',
  );
  expect(pushSpy).toHaveBeenCalledTimes(1);

  // Simulate reload on chapter:chap-beta.
  pushSpy.mockRestore();
  firstMount.unmount();
  const secondMount = mountApp();
  await screen.findByRole('heading', { name: 'Spring in Lisbon' });

  window.history.back();
  await screen.findByRole('heading', { name: 'Winter in Berlin' });
  expect(window.location.search).toBe(
    '?tab=explore&section=chapters&chapter=chapter%3Achap-alpha',
  );
  secondMount.unmount();

  // Invalid chapter param is stripped on mount.
  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=chapters&chapter=bogus',
  );
  mountApp();
  await screen.findByRole('heading', { name: 'Spring in Lisbon' });
  expect(window.location.search).toBe('?tab=explore&section=chapters');
});

it('preserves chosen Spoken content kind when switching sections in Favorites and returning via SectionRail', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(null, '', '/?tab=favorites&section=spoken');

  mountApp();
  await screen.findByText('Song Exploder');

  await user.click(screen.getByRole('button', { name: 'Audiobooks' }));
  await screen.findByText('Dune');
  expect(window.location.search).toBe(
    '?tab=favorites&section=spoken&kind=audiobook',
  );

  const favoritesNav = screen.getByRole('navigation', {
    name: 'Favorites sections',
  });
  await user.click(
    within(favoritesNav).getByRole('link', { name: 'Top lists' }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=favorites&section=top'),
  );

  const spokenLink = within(favoritesNav).getByRole('link', {
    name: 'Podcasts & audiobooks',
  });
  expect(spokenLink).toHaveAttribute(
    'href',
    '?tab=favorites&section=spoken&kind=audiobook',
  );

  await user.click(spokenLink);
  await screen.findByText('Dune');
  expect(window.location.search).toBe(
    '?tab=favorites&section=spoken&kind=audiobook',
  );
  expect(screen.getByRole('button', { name: 'Audiobooks' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

it('preserves chosen Life chapter when switching sections in Explore and returning via SectionRail', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(null, '', '/?tab=explore&section=chapters');

  mountApp();
  await screen.findByRole('heading', { name: 'Spring in Lisbon' });

  await user.click(screen.getByRole('button', { name: /Winter in Berlin/ }));
  await screen.findByRole('heading', { name: 'Winter in Berlin' });
  expect(window.location.search).toBe(
    '?tab=explore&section=chapters&chapter=chapter%3Achap-alpha',
  );

  const exploreNav = screen.getByRole('navigation', {
    name: 'Explore sections',
  });
  await user.click(within(exploreNav).getByRole('link', { name: 'Habits' }));
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=explore&section=habits'),
  );

  const chaptersLink = within(exploreNav).getByRole('link', {
    name: 'Life chapters',
  });
  expect(chaptersLink).toHaveAttribute(
    'href',
    '?tab=explore&section=chapters&chapter=chapter%3Achap-alpha',
  );

  await user.click(chaptersLink);
  await screen.findByRole('heading', { name: 'Winter in Berlin' });
  expect(window.location.search).toBe(
    '?tab=explore&section=chapters&chapter=chapter%3Achap-alpha',
  );
});

it('keeps the scrubbed Listening stories month when changing a header filter remounts the view', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=stories&month=2024-01',
  );

  mountApp();
  await screen.findByRole('heading', { name: 'Your soundtrack by month' });
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveValue('0'),
  );

  // Move to 2024-03 via Next step (replaceState updates URL without remounting).
  await user.click(screen.getByRole('button', { name: 'Next step' }));
  await user.click(screen.getByRole('button', { name: 'Next step' }));
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=stories&month=2024-03',
    ),
  );
  expect(
    screen.getByRole('slider', { name: 'Shared era timeline' }),
  ).toHaveValue('2');

  // Change a header filter so StoryWorkspace remounts with the new query.
  await user.click(document.querySelector('.period-toggle') as HTMLElement);
  await user.click(screen.getByRole('button', { name: 'Last 12 months' }));
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=stories&month=2024-03&range=12m',
    ),
  );

  // Remounted StoryWorkspace must stay synced to 2024-03 (index 2), not revert to 2024-01 (index 0).
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveValue('2'),
  );
  expect(screen.getByText('March 2024')).toBeInTheDocument();
});

it('preserves Listening stories entry/scrubbed month and metric across Explore section round-trips', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=stories&month=2024-02&metric=hours',
  );

  mountApp();
  await screen.findByRole('heading', { name: 'Your soundtrack by month' });
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveValue('1'),
  );
  expect(screen.getByLabelText('Landscape measure')).toHaveValue('hours');

  // Leave Stories for another Explore section (Habits) without scrubbing first.
  const exploreNav = screen.getByRole('navigation', {
    name: 'Explore sections',
  });
  await user.click(within(exploreNav).getByRole('link', { name: 'Habits' }));
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=explore&section=habits'),
  );

  const storiesLink = within(exploreNav).getByRole('link', { name: 'Stories' });
  expect(storiesLink).toHaveAttribute(
    'href',
    '?tab=explore&section=stories&month=2024-02&metric=hours',
  );

  // Returning to Stories restores the entry month and metric instead of resetting to the first month.
  await user.click(storiesLink);
  await screen.findByRole('heading', { name: 'Your soundtrack by month' });
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveValue('1'),
  );
  expect(screen.getByText('February 2024')).toBeInTheDocument();
  expect(screen.getByLabelText('Landscape measure')).toHaveValue('hours');
  expect(window.location.search).toBe(
    '?tab=explore&section=stories&month=2024-02&metric=hours',
  );

  // Scrub to 2024-03 and switch metric to events, then leave and return again.
  await user.click(screen.getByRole('button', { name: 'Next step' }));
  await user.selectOptions(
    screen.getByLabelText('Landscape measure'),
    'events',
  );
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=stories&month=2024-03&metric=events',
    ),
  );

  await user.click(within(exploreNav).getByRole('link', { name: 'Habits' }));
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=explore&section=habits'),
  );

  expect(
    within(exploreNav).getByRole('link', { name: 'Stories' }),
  ).toHaveAttribute(
    'href',
    '?tab=explore&section=stories&month=2024-03&metric=events',
  );

  await user.click(within(exploreNav).getByRole('link', { name: 'Stories' }));
  await screen.findByRole('heading', { name: 'Your soundtrack by month' });
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveValue('2'),
  );
  expect(screen.getByText('March 2024')).toBeInTheDocument();
  expect(screen.getByLabelText('Landscape measure')).toHaveValue('events');
  expect(window.location.search).toBe(
    '?tab=explore&section=stories&month=2024-03&metric=events',
  );
});

it('keeps Listening stories playback position and playing state when changing metric or opening the period panel after scrubbing', async () => {
  const user = userEvent.setup();
  createFetchMock();
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrameId = 1;
  let now = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = nextFrameId++;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    frames.delete(id);
  });
  const advanceFrames = (steps: number, stepMs = 100) => {
    for (let i = 0; i < steps; i++) {
      now += stepMs;
      const queued = [...frames.entries()];
      frames.clear();
      for (const [, cb] of queued) cb(now);
    }
  };

  window.history.replaceState(
    null,
    '',
    '/?tab=explore&section=stories&month=2024-03',
  );
  mountApp();
  await screen.findByRole('heading', { name: 'Your soundtrack by month' });
  await waitFor(() =>
    expect(
      screen.getByRole('slider', { name: 'Shared era timeline' }),
    ).toHaveValue('2'),
  );

  // Scrub back to 2024-01 (index 0) via Previous step.
  await user.click(screen.getByRole('button', { name: 'Previous step' }));
  await user.click(screen.getByRole('button', { name: 'Previous step' }));
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=stories&month=2024-01',
    ),
  );
  expect(
    screen.getByRole('slider', { name: 'Shared era timeline' }),
  ).toHaveValue('0');

  // Start playback and advance to 2024-02 (index 1) while still playing.
  await user.click(screen.getByRole('button', { name: 'Play' }));
  expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  await act(async () => {
    advanceFrames(100, 100);
  });
  expect(
    screen.getByRole('slider', { name: 'Shared era timeline' }),
  ).toHaveValue('1');
  expect(screen.getByText('February 2024')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();

  // Changing the metric while playing must NOT jump back to 2024-01 or stop playback.
  await user.selectOptions(screen.getByLabelText('Landscape measure'), 'hours');
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=stories&month=2024-01&metric=hours',
    ),
  );
  expect(
    screen.getByRole('slider', { name: 'Shared era timeline' }),
  ).toHaveValue('1');
  expect(screen.getByText('February 2024')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();

  // Opening the period panel while playing must NOT jump back to 2024-01 or stop playback.
  await user.click(document.querySelector('.period-toggle') as HTMLElement);
  expect(
    screen.getByRole('slider', { name: 'Shared era timeline' }),
  ).toHaveValue('1');
  expect(screen.getByText('February 2024')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
});

it('replaces history when scrubbing the Coverage year slider but pushes history for transport buttons and the year list', async () => {
  const user = userEvent.setup();
  createFetchMock();
  window.history.replaceState(null, '', '/?tab=data&section=activity');

  mountApp();
  const dataNav = await screen.findByRole('navigation', {
    name: 'Your data sections',
  });
  await user.click(
    within(dataNav).getByRole('link', { name: 'Coverage calendar' }),
  );
  await screen.findByRole('heading', {
    name: 'In the deck: 2026, month by month',
  });
  expect(window.location.search).toBe('?tab=data&section=coverage');

  const scrub = screen.getByLabelText('Wind to a year');
  const pushSpy = vi.spyOn(window.history, 'pushState');
  const replaceSpy = vi.spyOn(window.history, 'replaceState');

  // Scrubbing across multiple years replaces the current history entry without pushing new ones.
  fireEvent.change(scrub, { target: { value: '1' } });
  await screen.findByRole('heading', {
    name: 'In the deck: 2025, month by month',
  });
  expect(window.location.search).toBe('?tab=data&section=coverage&year=2025');

  fireEvent.change(scrub, { target: { value: '0' } });
  await screen.findByRole('heading', {
    name: 'In the deck: 2024, month by month',
  });
  expect(window.location.search).toBe('?tab=data&section=coverage&year=2024');
  expect(pushSpy).not.toHaveBeenCalled();
  expect(replaceSpy).toHaveBeenCalledTimes(2);

  // Clicking a transport button pushes a new history entry.
  await user.click(screen.getByRole('button', { name: 'Later' }));
  await screen.findByRole('heading', {
    name: 'In the deck: 2025, month by month',
  });
  expect(window.location.search).toBe('?tab=data&section=coverage&year=2025');
  expect(pushSpy).toHaveBeenCalledTimes(1);

  // Picking a year from the list pushes a new history entry.
  const tower = screen.getByRole('list', { name: 'Every year on the tape' });
  await user.click(within(tower).getByRole('button', { name: /2026/ }));
  await screen.findByRole('heading', {
    name: 'In the deck: 2026, month by month',
  });
  expect(window.location.search).toBe('?tab=data&section=coverage&year=2026');
  expect(pushSpy).toHaveBeenCalledTimes(2);

  // Back walks through the list pick, the transport button, and then straight out of Coverage
  // without stepping through intermediate scrubbed years.
  window.history.back();
  await screen.findByRole('heading', {
    name: 'In the deck: 2025, month by month',
  });
  expect(window.location.search).toBe('?tab=data&section=coverage&year=2025');

  window.history.back();
  await screen.findByRole('heading', {
    name: 'In the deck: 2024, month by month',
  });
  expect(window.location.search).toBe('?tab=data&section=coverage&year=2024');

  window.history.back();
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=data&section=activity'),
  );

  pushSpy.mockRestore();
  replaceSpy.mockRestore();
});

it('opens Activity for a single day from On this day and restores Moments filters on Back', async () => {
  const user = userEvent.setup();
  createFetchMock();

  window.history.replaceState(
    null,
    '',
    '/?tab=moments&section=on-this-day&day=03-14&range=6m&content=podcast&minimum_ms=30000',
  );
  mountApp();
  const loadedCard = await screen.findByRole('region', {
    name: 'In the deck: 2024',
  });
  const link = within(loadedCard).getByRole('link', {
    name: 'View in Activity for 2024-03-14',
  });
  expect(link).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2024-03-14&to=2024-03-14&content=all',
  );

  const pushSpy = vi.spyOn(window.history, 'pushState');
  await user.click(link);
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=data&section=activity&range=custom&from=2024-03-14&to=2024-03-14&content=all',
    ),
  );
  expect(pushSpy).toHaveBeenCalledTimes(1);

  window.history.back();
  await screen.findByRole('region', { name: 'In the deck: 2024' });
  expect(window.location.search).toBe(
    '?tab=moments&section=on-this-day&day=03-14&range=6m&content=podcast&minimum_ms=30000',
  );
  pushSpy.mockRestore();
});

it('opens Activity for a single day from Sessions and Album runs and restores Explore filters on Back', async () => {
  const user = userEvent.setup();
  createFetchMock();

  const initialSearch =
    '?tab=explore&section=sessions&range=12m&content=podcast&minimum_ms=30000';
  window.history.replaceState(null, '', `/${initialSearch}`);
  mountApp();

  // Drill down from Longest estimated sessions.
  const rack = await screen.findByRole('list', {
    name: 'Longest estimated sessions',
  });
  const sessionLink = within(rack).getByRole('link', {
    name: 'View in Activity for 2024-03-14',
  });
  expect(sessionLink).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2024-03-14&to=2024-03-14&content=all',
  );

  const pushSpy = vi.spyOn(window.history, 'pushState');
  await user.click(sessionLink);
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=data&section=activity&range=custom&from=2024-03-14&to=2024-03-14&content=all',
    ),
  );
  expect(pushSpy).toHaveBeenCalledTimes(1);

  window.history.back();
  const albums = await screen.findByRole('list', {
    name: 'Albums by album runs',
  });
  expect(window.location.search).toBe(initialSearch);

  // Drill down from Album runs.
  const albumLink = within(albums).getByRole('link', {
    name: 'View in Activity for 2024-02-19',
  });
  expect(albumLink).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2024-02-19&to=2024-02-19&content=all',
  );
  await user.click(albumLink);
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=data&section=activity&range=custom&from=2024-02-19&to=2024-02-19&content=all',
    ),
  );
  expect(pushSpy).toHaveBeenCalledTimes(2);

  window.history.back();
  await screen.findByRole('list', { name: 'Longest estimated sessions' });
  expect(window.location.search).toBe(initialSearch);
  pushSpy.mockRestore();
});
