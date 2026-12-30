import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { Favorites } from '../../src/components/favorites/Favorites';
import { WeekFavorite } from '../../src/components/home/WeekFavorite';
import type { DashboardReport, WeeklyFavorite } from '../../src/shared/types';
import { renderWithQuery } from './fixtures/query-harness';
import { report } from './fixtures/report';

const withWeek: DashboardReport = {
  ...report,
  weekly: [
    {
      week: '2026-09-21',
      key: 'weekly',
      title: 'Weekly favorite',
      artist: 'A familiar artist',
      artist_key: 'artist',
      album: null,
      music: true,
      count: 2,
      tied_tracks: 1,
      daily: Array.from({ length: 7 }, (_, i) => ({
        date: `2026-09-${21 + i}`,
        count: i === 0 ? 2 : 0,
        in_period: i < 5,
      })),
    },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

function mount(section: string, rankingKind: 'tracks' | 'artists' = 'tracks') {
  const onSection = vi.fn();
  const onKindChange = vi.fn();
  const view = (currentSection: string) => (
    <Favorites
      report={withWeek}
      query="timezone=UTC"
      section={currentSection}
      rankingKind={rankingKind}
      onSection={onSection}
      onKindChange={onKindChange}
    />
  );
  const { rerender } = renderWithQuery(view(section));
  return {
    onSection,
    onKindChange,
    select: (next: string) => rerender(view(next)),
  };
}

it('Top lists renders one unified rankings view with a compact spotlight and on-demand countdown', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/rankings')) {
        return Response.json({
          kind: 'tracks',
          total: withWeek.tracks.length,
          offset: 0,
          limit: 50,
          period: withWeek.period,
          selection: {
            events: withWeek.summary.events,
            measured_ms: withWeek.summary.measured_ms,
          },
          items: withWeek.tracks.map((item, index) => ({
            ...item,
            rank: index + 1,
          })),
        });
      }
      return Response.json({});
    }),
  );
  mount('top');
  // One unified category switcher and heading, no stacked countdown or full chart.
  expect(
    screen.getByRole('heading', { name: 'Your most recorded tracks' }),
  ).toBeInTheDocument();
  expect(
    screen.getAllByRole('group', { name: 'Ranking category' }),
  ).toHaveLength(1);
  expect(
    screen.queryByRole('heading', { name: 'The all-time countdown' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'The full chart' }),
  ).not.toBeInTheDocument();

  const spotlight = await screen.findByRole('region', {
    name: 'Number one spotlight',
  });
  expect(within(spotlight).getByText('No. 1')).toBeInTheDocument();
  expect(
    within(spotlight).getByRole('button', { name: 'Play countdown' }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Search these rankings')).toBeInTheDocument();
  expect(screen.getByRole('table')).toBeInTheDocument();

  // Clicking Play countdown opens the countdown modal on demand.
  await user.click(
    within(spotlight).getByRole('button', { name: 'Play countdown' }),
  );
  const dialog = await screen.findByRole('dialog');
  expect(
    within(dialog).getByRole('heading', { name: 'The all-time countdown' }),
  ).toBeInTheDocument();
  await user.click(
    within(dialog).getByRole('button', { name: 'Close countdown' }),
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('the soundtrack video and weekly favorites each have their own tab', async () => {
  const calls: string[] = [];
  const fetcher = vi.fn(async (input: string) => {
    calls.push(input);
    if (input.startsWith('/api/on-repeat')) {
      return Response.json({
        filters: withWeek.filters,
        period: withWeek.period,
        empty: false,
        tracks: withWeek.tracks,
        artists: withWeek.artists,
        albums: withWeek.albums,
      });
    }
    return new Response('{}');
  });
  vi.stubGlobal('fetch', fetcher);
  const { select } = mount('on-repeat');
  expect(
    await screen.findByRole('heading', { name: 'On repeat.' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Weeks at number one' }),
  ).not.toBeInTheDocument();
  // On repeat fetches /api/on-repeat, not /api/report or /api/soundtrack.
  expect(calls).toContain('/api/on-repeat?timezone=UTC');
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
  expect(calls.some((url) => url.startsWith('/api/soundtrack'))).toBe(false);
  select('video');
  expect(
    await screen.findByRole('heading', { name: 'Soundtrack video' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'On repeat.' }),
  ).not.toBeInTheDocument();
  await waitFor(() =>
    expect(calls.some((url) => url.startsWith('/api/soundtrack'))).toBe(true),
  );
});

it('shows QueryFeedback retry on error and EmptySelectionState with server-resolved period when on-repeat is empty', async () => {
  const user = userEvent.setup();
  let attempt = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/on-repeat')) {
        attempt += 1;
        if (attempt === 1)
          return new Response(JSON.stringify({ error: 'Database busy' }), {
            status: 503,
          });
        return Response.json({
          filters: {
            range: '28d',
            anchor: 'latest',
            from: '',
            to: '',
            content: 'music',
            minimum_ms: 0,
            timezone: 'UTC',
          },
          period: { from: '2026-05-19', to: '2026-06-15' },
          empty: true,
          tracks: [],
          artists: [],
          albums: [],
        });
      }
      return Response.json({});
    }),
  );
  const onAllHistory = vi.fn();
  renderWithQuery(
    <Favorites
      query="range=28d&timezone=UTC"
      filters={{
        range: '28d',
        anchor: 'latest',
        from: '',
        to: '',
        content: 'music',
        minimum_ms: 0,
        timezone: 'UTC',
      }}
      archive={{ first_day: '2024-01-01', last_day: '2026-06-15' }}
      timezone="UTC"
      section="on-repeat"
      rankingKind="tracks"
      recovery={{ onAllHistory }}
      onSection={vi.fn()}
      onKindChange={vi.fn()}
    />,
  );

  expect(
    await screen.findByText("Couldn't load these results."),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(
    await screen.findByRole('heading', {
      name: 'No listening events in this selection',
    }),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onAllHistory).toHaveBeenCalledOnce();
});

it('opens and focuses the weekly board without the video studio from Top lists', async () => {
  const user = userEvent.setup();
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      calls.push(input);
      if (input.startsWith('/api/weekly-favorites'))
        return Response.json({ weekly: withWeek.weekly });
      if (input.startsWith('/api/rankings'))
        return Response.json({
          kind: 'tracks',
          total: withWeek.tracks.length,
          offset: 0,
          limit: 50,
          period: withWeek.period,
          selection: {
            events: withWeek.summary.events,
            measured_ms: withWeek.summary.measured_ms,
          },
          items: withWeek.tracks.map((item, index) => ({
            ...item,
            rank: index + 1,
          })),
        });
      return Response.json({});
    }),
  );
  const { onSection, select } = mount('top');
  await user.click(
    await screen.findByRole('button', { name: 'See weekly favorites' }),
  );
  expect(onSection).toHaveBeenCalledWith('weekly');
  select('weekly');
  expect(
    await screen.findByRole('heading', { name: 'Weeks at number one' }),
  ).toHaveFocus();
  expect(
    screen.getByRole('img', { name: /Weekly favorite.*weekly favorite/ }),
  ).toHaveAccessibleDescription(/Partial week/);
  expect(
    screen.queryByRole('heading', { name: 'Soundtrack video' }),
  ).not.toBeInTheDocument();
  expect(calls).toContain('/api/weekly-favorites?timezone=UTC');
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
});

it('shows QueryFeedback retry on error and EmptySelectionState with recovery when weekly favorites are empty', async () => {
  const user = userEvent.setup();
  let attempt = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/weekly-favorites')) {
        attempt += 1;
        if (attempt === 1)
          return new Response(JSON.stringify({ error: 'Database busy' }), {
            status: 503,
          });
        return Response.json({ weekly: [] });
      }
      return Response.json({});
    }),
  );
  const onAllHistory = vi.fn();
  renderWithQuery(
    <Favorites
      query="range=28d&timezone=UTC"
      filters={{
        range: '28d',
        anchor: 'latest',
        from: '',
        to: '',
        content: 'music',
        minimum_ms: 0,
        timezone: 'UTC',
      }}
      archive={{ first_day: '2024-01-01', last_day: '2026-06-15' }}
      timezone="UTC"
      section="weekly"
      rankingKind="tracks"
      recovery={{ onAllHistory }}
      onSection={vi.fn()}
      onKindChange={vi.fn()}
    />,
  );

  expect(
    await screen.findByText("Couldn't load these results."),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(
    await screen.findByRole('heading', {
      name: 'No listening events in this selection',
    }),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onAllHistory).toHaveBeenCalledOnce();
});

it('keeps Home WeekFavorite (3 weeks) and Favorites weekly (12 weeks) cache entries isolated for identical filters', async () => {
  const makeWeek = (i: number): WeeklyFavorite => ({
    week: new Date(Date.UTC(2026, 8, 21 - i * 7)).toISOString().slice(0, 10),
    key: `track-${i}`,
    title: `Song ${i + 1}`,
    artist: `Artist ${i + 1}`,
    artist_key: `artist-${i}`,
    album: null,
    music: true,
    count: 10 - (i % 5),
    tied_tracks: 1,
    daily: Array.from({ length: 7 }, (_, d) => ({
      date: `2026-09-${1 + d}`,
      count: d === 0 ? 5 : 0,
      in_period: true,
    })),
  });
  const twelveWeeks = Array.from({ length: 12 }, (_, i) => makeWeek(i));
  const threeWeeks = twelveWeeks.slice(0, 3);
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      calls.push(input);
      if (input.includes('limit=3&full_first=1'))
        return Response.json({ weekly: threeWeeks });
      if (input.startsWith('/api/weekly-favorites'))
        return Response.json({ weekly: twelveWeeks });
      return Response.json({});
    }),
  );

  const query = 'range=all&timezone=UTC';
  const { rerender, client } = renderWithQuery(
    <WeekFavorite query={query} timezone="UTC" />,
    { defaultOptions: { queries: { staleTime: Infinity } } },
  );

  const homeCards = await screen.findByRole('list', {
    name: 'Latest weekly favorites',
  });
  expect(within(homeCards).getAllByRole('article')).toHaveLength(3);

  rerender(
    <Favorites
      query={query}
      timezone="UTC"
      section="weekly"
      rankingKind="tracks"
      onSection={vi.fn()}
      onKindChange={vi.fn()}
    />,
  );

  expect(
    await screen.findByText(
      'Your most-played song in each Monday to Sunday week, for the latest 12 weeks in this selection.',
    ),
  ).toBeInTheDocument();
  expect(calls).toEqual([
    '/api/weekly-favorites?range=all&timezone=UTC&limit=3&full_first=1',
    '/api/weekly-favorites?range=all&timezone=UTC',
  ]);
  expect(client.getQueryData(['weekly-favorites', query])).toEqual({
    weekly: threeWeeks,
  });
  expect(client.getQueryData(['weekly-favorites', 'section', query])).toEqual({
    weekly: twelveWeeks,
  });
});

it('keeps Rankings mounted and preserves the search input when rankingKind changes', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://local');
      return Response.json({
        kind: url.searchParams.get('kind') ?? 'tracks',
        total: 0,
        offset: 0,
        limit: 50,
        items: [],
      });
    }),
  );
  const onKindChange = vi.fn();
  const renderFavorites = (rankingKind: 'tracks' | 'artists') => (
    <Favorites
      report={withWeek}
      query="timezone=UTC"
      section="top"
      rankingKind={rankingKind}
      onSection={vi.fn()}
      onKindChange={onKindChange}
    />
  );
  const { rerender } = renderWithQuery(renderFavorites('tracks'));
  const searchInput = screen.getByLabelText('Search these rankings');
  await user.type(searchInput, 'radiohead');
  expect(searchInput).toHaveValue('radiohead');

  await user.click(
    screen.getByRole('button', { name: 'artists', exact: true }),
  );
  expect(onKindChange).toHaveBeenCalledWith('artists');
  rerender(renderFavorites('artists'));

  expect(
    screen.getByRole('heading', { name: 'Your most recorded artists' }),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Search these rankings')).toBe(searchInput);
  expect(searchInput).toHaveValue('radiohead');
});

it('renders the weekly favorites link from ranking selection totals without a report', async () => {
  let events = report.summary.events;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/rankings')) {
        return Response.json({
          kind: 'tracks',
          total: events > 0 ? report.tracks.length : 0,
          offset: 0,
          limit: 50,
          period: report.period,
          selection: { events, measured_ms: events > 0 ? 120000 : 0 },
          items:
            events > 0
              ? report.tracks.map((item, index) => ({
                  ...item,
                  rank: index + 1,
                }))
              : [],
        });
      }
      return Response.json({});
    }),
  );
  const { rerender } = renderWithQuery(
    <Favorites
      query="timezone=UTC"
      section="top"
      rankingKind="tracks"
      onSection={vi.fn()}
      onKindChange={vi.fn()}
    />,
  );
  expect(
    await screen.findByRole('button', { name: 'See weekly favorites' }),
  ).toBeInTheDocument();

  events = 0;
  rerender(
    <Favorites
      query="range=28d&timezone=UTC"
      section="top"
      rankingKind="tracks"
      onSection={vi.fn()}
      onKindChange={vi.fn()}
    />,
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'See weekly favorites' }),
    ).not.toBeInTheDocument(),
  );
});
