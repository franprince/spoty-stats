import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import type { ReactElement } from 'react';
import App from '../../src/App';
import { Favorites } from '../../src/components/favorites/Favorites';
import { SpokenContent } from '../../src/components/favorites/SpokenContent';
import type {
  SpokenEpisodes,
  SpokenReport,
  SpokenShow,
  SpokenSide,
} from '../../src/shared/spoken';
import {
  createQueryClient,
  emptySpokenSide,
  renderWithQuery,
} from './fixtures/app-harness';
import { report } from './fixtures/report';

const show = (name: string, extra: Partial<SpokenShow> = {}): SpokenShow => ({
  key: name.toLowerCase(),
  name,
  events: 4,
  measured_ms: 5400000,
  measured_events: 4,
  episodes: 3,
  days: 2,
  first_day: '2025-01-03',
  last_day: '2025-02-10',
  ...extra,
});
const podcasts: SpokenSide = {
  kind: 'podcast',
  events: 7,
  measured_ms: 9000000,
  measured_events: 5,
  days: 4,
  first_day: '2025-01-03',
  last_day: '2025-03-10',
  episodes: 5,
  shows_total: 2,
  shows: [
    show('Deep Talks'),
    show('Quiet Hour', {
      events: 3,
      measured_ms: 0,
      measured_events: 0,
      episodes: 2,
    }),
  ],
  months: [
    {
      month: '2025-01',
      events: 4,
      measured_ms: 5400000,
      measured_events: 4,
      shows: 1,
      leader: {
        key: 'deep talks',
        name: 'Deep Talks',
        events: 4,
        measured_ms: 5400000,
        measured_events: 4,
      },
    },
    {
      month: '2025-02',
      events: 0,
      measured_ms: 0,
      measured_events: 0,
      shows: 0,
      leader: null,
    },
    {
      month: '2025-03',
      events: 3,
      measured_ms: 0,
      measured_events: 0,
      shows: 1,
      leader: {
        key: 'quiet hour',
        name: 'Quiet Hour',
        events: 3,
        measured_ms: 0,
        measured_events: 0,
      },
    },
  ],
  recent: [
    {
      id: 'r2',
      day: '2025-03-10',
      show: 'Quiet Hour',
      title: 'Late night',
      ms_played: null,
    },
    {
      id: 'r1',
      day: '2025-01-03',
      show: 'Deep Talks',
      title: 'Opening',
      ms_played: 1800000,
    },
  ],
};
const audiobooks: SpokenSide = {
  ...emptySpokenSide('audiobook'),
  events: 2,
  measured_ms: 2400000,
  measured_events: 2,
  days: 2,
  first_day: '2025-02-01',
  last_day: '2025-02-02',
  episodes: 2,
  shows_total: 1,
  shows: [
    show('A Long Novel', {
      events: 2,
      measured_ms: 2400000,
      measured_events: 2,
      episodes: 2,
    }),
  ],
  recent: [
    {
      id: 'c1',
      day: '2025-02-02',
      show: 'A Long Novel',
      title: 'Chapter 2',
      ms_played: 1200000,
    },
  ],
};
const both: SpokenReport = {
  period: { from: null, to: null },
  minimum_ms: 0,
  podcast: podcasts,
  audiobook: audiobooks,
};
const page = (extra: Partial<SpokenEpisodes> = {}): SpokenEpisodes => ({
  kind: 'podcast',
  show: 'deep talks',
  total: 2,
  offset: 0,
  limit: 25,
  items: [
    {
      key: 'spotify:episode:1',
      title: 'Opening',
      events: 3,
      measured_ms: 3600000,
      measured_events: 3,
      days: 2,
      first_day: '2025-01-03',
      last_day: '2025-01-05',
    },
    {
      key: 'spotify:episode:2',
      title: 'Second',
      events: 1,
      measured_ms: 1800000,
      measured_events: 1,
      days: 1,
      first_day: '2025-02-10',
      last_day: '2025-02-10',
    },
  ],
  ...extra,
});

function serve(
  spoken: SpokenReport,
  episodes: (url: string) => SpokenEpisodes = () => page(),
  rest: (url: string) => unknown = () => report,
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(
        JSON.stringify(
          url.startsWith('/api/spoken/episodes')
            ? episodes(url)
            : url.startsWith('/api/spoken')
              ? spoken
              : rest(url),
        ),
      );
    }),
  );
  return calls;
}
function mount(element: ReactElement) {
  return renderWithQuery(element);
}
const query = 'timezone=UTC&range=all&content=music&minimum_ms=0';
/** The rack of shows or books, named by its heading. */
const rack = () =>
  screen.getByRole('list', { name: /by measured listening time/ });
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

it('ranks shows by measured time, keeps unknown time unknown and never sends the Content filter', async () => {
  const calls = serve(both);
  mount(<SpokenContent query={query} />);
  expect(
    await screen.findByRole('heading', {
      name: 'Shows by measured listening time',
    }),
  ).toBeInTheDocument();
  expect(calls).toEqual(['/api/spoken?timezone=UTC&range=all&minimum_ms=0']);
  const shows = within(rack()).getAllByRole('listitem');
  expect(shows).toHaveLength(2);
  expect(within(shows[0]).getByText('Deep Talks')).toBeInTheDocument();
  expect(within(shows[0]).getByText(/1 h 30 min/)).toBeInTheDocument();
  expect(
    within(shows[0]).getByText(
      /4 recorded events · 3 episodes · 2 recorded days/,
    ),
  ).toBeInTheDocument();
  expect(
    within(shows[0]).getByText(/First recorded .*2025.* last recorded .*2025/),
  ).toBeInTheDocument();
  expect(within(shows[1]).getByText(/^Unknown/)).toBeInTheDocument();
  // The summary states its denominator.
  expect(
    screen.getByText('Measured for 5 of 7 recorded events'),
  ).toBeInTheDocument();
  // Listening over time: newest month first, an empty month is "No record".
  const months = screen
    .getByRole('heading', { name: 'Listening over time' })
    .closest('section')!;
  const rows = within(months).getAllByRole('listitem');
  expect(rows).toHaveLength(3);
  expect(rows[0]).toHaveTextContent(/Most recorded events: Quiet Hour/);
  expect(rows[0]).toHaveTextContent('Unknown');
  expect(rows[1]).toHaveTextContent('No record');
  expect(rows[2]).toHaveTextContent(/Most time: Deep Talks \(1 h 30 min\)/);
  // Recently recorded episodes, with unmeasured time left unknown.
  const recent = screen
    .getByRole('heading', { name: 'Recently recorded episodes' })
    .closest('section')!;
  const latest = within(recent).getAllByRole('listitem');
  expect(latest[0]).toHaveTextContent('Late night');
  expect(latest[0]).toHaveTextContent('Unknown');
  expect(latest[1]).toHaveTextContent('30 min');
  // The applied rules are stated, without claiming completion or plays.
  const rules = screen.getByRole('complementary', { name: 'What is counted' });
  expect(
    within(rules).getByText(
      /The skip rule applies to music only and does not drop short podcast or audiobook events\./,
    ),
  ).toBeInTheDocument();
  expect(
    within(rules).getByText(
      /The Count filter is set to “Every event”, so every recorded spoken event counts\. Choosing “Measured listens ≥30s” in More filters leaves out spoken events shorter than 30 seconds, or without a measured time\./,
    ),
  ).toBeInTheDocument();
  expect(screen.queryByText(/\bplays\b/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/completed/i)).not.toBeInTheDocument();
  // Show names are plain text: nothing opens the music artist tools.
  expect(
    screen.queryByRole('button', { name: 'Deep Talks' }),
  ).not.toBeInTheDocument();
});

it('switches between podcasts and audiobooks', async () => {
  const user = userEvent.setup();
  serve(both);
  mount(<SpokenContent query={query} />);
  const group = await screen.findByRole('group', {
    name: 'Spoken content type',
  });
  expect(
    within(group).getByRole('button', { name: 'Podcasts' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await user.click(within(group).getByRole('button', { name: 'Audiobooks' }));
  expect(
    screen.getByRole('heading', { name: 'Books by measured listening time' }),
  ).toBeInTheDocument();
  expect(within(rack()).getByText('A Long Novel')).toBeInTheDocument();
  expect(within(rack()).queryByText('Deep Talks')).not.toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Recently recorded chapters' }),
  ).toBeInTheDocument();
  expect(
    within(group).getByRole('button', { name: 'Audiobooks' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await user.click(within(group).getByRole('button', { name: 'Podcasts' }));
  expect(within(rack()).getByText('Deep Talks')).toBeInTheDocument();
});

it('expands a show into its episodes and pages them', async () => {
  const user = userEvent.setup();
  const calls = serve(both, (url) =>
    url.includes('offset=25')
      ? page({
          total: 26,
          offset: 25,
          items: [{ ...page().items[1], key: 'last', title: 'Last one' }],
        })
      : page({ total: 26 }),
  );
  mount(<SpokenContent query={query} />);
  const toggle = await screen.findByRole('button', {
    name: 'Show episodes of Deep Talks',
  });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await user.click(toggle);
  const region = await screen.findByRole('region', {
    name: 'episodes of Deep Talks',
  });
  expect(await within(region).findByText('Opening')).toBeInTheDocument();
  expect(calls.at(-1)).toBe(
    '/api/spoken/episodes?timezone=UTC&range=all&minimum_ms=0&kind=podcast&show=deep%20talks&offset=0&limit=25',
  );
  expect(within(region).getByText(/Episodes 1–2 of 26/)).toBeInTheDocument();
  expect(
    within(region).getByText(/3 recorded events · first recorded/),
  ).toBeInTheDocument();
  expect(within(region).getByText('1 h')).toBeInTheDocument();
  const nav = within(region).getByRole('navigation', { name: 'Episode pages' });
  expect(within(nav).getByText('1–25 of 26')).toBeInTheDocument();
  expect(within(nav).getByRole('button', { name: 'Previous' })).toBeDisabled();
  const scrollIntoView = vi.fn();
  region.scrollIntoView = scrollIntoView;
  await user.click(within(nav).getByRole('button', { name: 'Next' }));
  expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
  expect(await within(region).findByText('Last one')).toBeInTheDocument();
  expect(within(nav).getByText('26–26 of 26')).toBeInTheDocument();
  expect(within(nav).getByRole('button', { name: 'Next' })).toBeDisabled();
  const hide = screen.getByRole('button', {
    name: 'Hide episodes of Deep Talks',
  });
  expect(hide).toHaveAttribute('aria-expanded', 'true');
  await user.click(hide);
  expect(
    screen.queryByRole('region', { name: 'episodes of Deep Talks' }),
  ).not.toBeInTheDocument();
});

it('pulls the expanded show out of the rack', async () => {
  const user = userEvent.setup();
  serve(both);
  mount(<SpokenContent query={query} />);
  const toggle = await screen.findByRole('button', {
    name: 'Show episodes of Deep Talks',
  });
  const spine = toggle.querySelector('.kit-spine')!;
  expect(within(toggle).getByText('Deep Talks')).toBeInTheDocument();
  expect(spine).not.toHaveAttribute('data-current');
  await user.click(toggle);
  const region = await screen.findByRole('region', {
    name: 'episodes of Deep Talks',
  });
  expect(await within(region).findByText('Opening')).toBeInTheDocument();
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(spine).toHaveAttribute('data-current');
  // Only the expanded tape is pulled out.
  expect(
    screen
      .getByRole('button', { name: 'Show episodes of Quiet Hour' })
      .querySelector('.kit-spine'),
  ).not.toHaveAttribute('data-current');
  await user.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(spine).not.toHaveAttribute('data-current');
});

it('hides a side without records and names the missing one', async () => {
  serve({ ...both, audiobook: emptySpokenSide('audiobook') });
  mount(<SpokenContent query={query} />);
  expect(
    await screen.findByText(/No audiobook records in this selection\./),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('group', { name: 'Spoken content type' }),
  ).not.toBeInTheDocument();
  expect(within(rack()).getByText('Deep Talks')).toBeInTheDocument();
  cleanup();
  serve({ ...both, podcast: emptySpokenSide('podcast') });
  mount(<SpokenContent query={query} />);
  expect(
    await screen.findByText(/No podcast records in this selection\./),
  ).toBeInTheDocument();
  expect(within(rack()).getByText('A Long Novel')).toBeInTheDocument();
});

it('explains an empty selection, its sources and the active Count filter', async () => {
  serve({
    period: { from: '2025-01-01', to: '2025-01-31' },
    minimum_ms: 30000,
    podcast: emptySpokenSide('podcast'),
    audiobook: emptySpokenSide('audiobook'),
  });
  mount(<SpokenContent query="timezone=UTC&range=custom&minimum_ms=30000" />);
  expect(
    await screen.findByRole('heading', {
      name: 'No podcast or audiobook records in this selection',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Recent\s+plays fetched from Spotify carry music only/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/also\s+leaves out spoken events shorter than 30 seconds/),
  ).toBeInTheDocument();
  expect(screen.getByText(/Records from/)).toHaveTextContent(/2025/);
  expect(
    screen.queryByRole('group', { name: 'Spoken content type' }),
  ).not.toBeInTheDocument();
});

it('renders Podcasts & audiobooks as a Favorites section', async () => {
  serve(both);
  mount(
    <Favorites
      query={query}
      section="spoken"
      rankingKind="tracks"
      onSection={vi.fn()}
      onKindChange={vi.fn()}
    />,
  );
  expect(
    await screen.findByRole('heading', { name: 'Podcasts & audiobooks' }),
  ).toBeInTheDocument();
});

it('opens from a deep link even when the Content filter selects no music', async () => {
  history.replaceState(null, '', '/?tab=favorites&section=spoken');
  const calls = serve(both, undefined, (url) =>
    url === '/api/session'
      ? { authenticated: true }
      : url.includes('/analytics/revision')
        ? { revision: 1 }
        : { ...report, summary: { ...report.summary, events: 0 } },
  );
  mount(<App />);
  expect(
    within(
      await screen.findByRole('list', { name: /by measured listening time/ }),
    ).getByText('Deep Talks'),
  ).toBeInTheDocument();
  expect(window.location.search).toBe('?tab=favorites&section=spoken');
  expect(document.title).toBe(
    'Music Stats — Favorites · Podcasts & audiobooks',
  );
  expect(
    screen.queryByText('No listening events in this selection'),
  ).not.toBeInTheDocument();
  await waitFor(() =>
    expect(calls.some((url) => url.startsWith('/api/spoken?'))).toBe(true),
  );
  expect(
    calls.filter((url) => url.startsWith('/api/spoken')).join(),
  ).not.toContain('content=');
});

it('keeps episode rows mounted with aria-busy and inline updating status while paging', async () => {
  const user = userEvent.setup();
  let resolveNextPage!: (res: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url.startsWith('/api/spoken/episodes') && url.includes('offset=25')) {
        return new Promise<Response>((resolve) => {
          resolveNextPage = resolve;
        });
      }
      if (url.startsWith('/api/spoken/episodes')) {
        return Promise.resolve(Response.json(page({ total: 26 })));
      }
      return Promise.resolve(Response.json(both));
    }),
  );

  mount(<SpokenContent query={query} />);
  await user.click(
    await screen.findByRole('button', { name: 'Show episodes of Deep Talks' }),
  );
  const region = await screen.findByRole('region', {
    name: 'episodes of Deep Talks',
  });
  expect(await within(region).findByText('Opening')).toBeInTheDocument();

  await user.click(within(region).getByRole('button', { name: 'Next' }));
  expect(
    await within(region).findByText('Updating your listening data…'),
  ).toBeInTheDocument();
  expect(within(region).getByText('Opening')).toBeInTheDocument();
  expect(region.querySelector('.query-results')).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(region.querySelector('.analytics-skeleton')).not.toBeInTheDocument();

  await act(async () => {
    resolveNextPage(
      Response.json(
        page({
          total: 26,
          offset: 25,
          items: [{ ...page().items[1], key: 'last', title: 'Last one' }],
        }),
      ),
    );
  });
  expect(await within(region).findByText('Last one')).toBeInTheDocument();
  expect(region.querySelector('.query-results')).toHaveAttribute(
    'aria-busy',
    'false',
  );
});

it('resets episode pagination to page 1 without a stale-offset fetch when global query narrows', async () => {
  const user = userEvent.setup();
  const calls = serve(both, (url) => {
    const params = new URLSearchParams(url.split('?')[1]);
    const range = params.get('range');
    const offset = Number(params.get('offset'));
    if (range === '30d') {
      return page({
        total: 10,
        offset,
        items:
          offset === 0
            ? [{ ...page().items[0], key: 'narrow-1', title: 'Recent ep' }]
            : [],
      });
    }
    return offset === 25
      ? page({
          total: 26,
          offset: 25,
          items: [{ ...page().items[1], key: 'last', title: 'Last one' }],
        })
      : page({ total: 26, offset });
  });

  const client = createQueryClient();
  // Pre-seed the narrowed /api/spoken overview so <Side> and <Episodes> stay
  // mounted across the query prop change (as when switching to a cached period).
  client.setQueryData(['spoken', 'timezone=UTC&range=30d&minimum_ms=0'], both);
  const { rerender } = renderWithQuery(<SpokenContent query={query} />, {
    client,
  });

  await user.click(
    await screen.findByRole('button', { name: 'Show episodes of Deep Talks' }),
  );
  const region = await screen.findByRole('region', {
    name: 'episodes of Deep Talks',
  });
  expect(await within(region).findByText('Opening')).toBeInTheDocument();

  await user.click(within(region).getByRole('button', { name: 'Next' }));
  expect(await within(region).findByText('Last one')).toBeInTheDocument();

  rerender(
    <SpokenContent query="timezone=UTC&range=30d&content=music&minimum_ms=0" />,
  );

  expect(await within(region).findByText('Recent ep')).toBeInTheDocument();
  expect(within(region).getByText(/Episodes 1–1 of 10/)).toBeInTheDocument();
  expect(
    within(region).queryByRole('navigation', { name: 'Episode pages' }),
  ).not.toBeInTheDocument();
  const narrowedEpisodeCalls = calls.filter(
    (url) =>
      url.startsWith('/api/spoken/episodes') && url.includes('range=30d'),
  );
  expect(narrowedEpisodeCalls).toEqual([
    '/api/spoken/episodes?timezone=UTC&range=30d&minimum_ms=0&kind=podcast&show=deep%20talks&offset=0&limit=25',
  ]);
});

it('clamps episode offset when total shrinks and never prints an inverted range or hides the pager while offset > 0', async () => {
  const user = userEvent.setup();
  let total = 60;
  let forceMismatchedEmpty = false;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url.startsWith('/api/spoken/episodes')) {
        const params = new URLSearchParams(url.split('?')[1]);
        const offset = Number(params.get('offset'));
        if (forceMismatchedEmpty) {
          return Promise.resolve(
            Response.json(page({ total: 10, offset: 0, items: [] })),
          );
        }
        const items =
          offset < total
            ? [
                {
                  ...page().items[0],
                  key: `ep-${total}-${offset}`,
                  title: `Episode ${total} at ${offset}`,
                },
              ]
            : [];
        return Promise.resolve(Response.json(page({ total, offset, items })));
      }
      return Promise.resolve(Response.json(both));
    }),
  );

  const { client } = renderWithQuery(<SpokenContent query={query} />);

  await user.click(
    await screen.findByRole('button', { name: 'Show episodes of Deep Talks' }),
  );
  const region = await screen.findByRole('region', {
    name: 'episodes of Deep Talks',
  });
  expect(
    await within(region).findByText('Episode 60 at 0'),
  ).toBeInTheDocument();

  await user.click(within(region).getByRole('button', { name: 'Next' }));
  expect(
    await within(region).findByText('Episode 60 at 25'),
  ).toBeInTheDocument();

  await user.click(within(region).getByRole('button', { name: 'Next' }));
  expect(
    await within(region).findByText('Episode 60 at 50'),
  ).toBeInTheDocument();
  expect(within(region).getByText(/Episodes 51–51 of 60/)).toBeInTheDocument();

  // Shrink total to 30: offset=50 clamps to the last valid page (offset=25).
  total = 30;
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['spoken-episodes'] });
  });
  expect(
    await within(region).findByText('Episode 30 at 25'),
  ).toBeInTheDocument();
  expect(within(region).getByText(/Episodes 26–26 of 30/)).toBeInTheDocument();
  expect(within(region).getByRole('button', { name: 'Next' })).toBeDisabled();

  // While on offset=25, an empty response with total <= 25 must never print an
  // inverted range and must keep the pager visible with Previous enabled.
  forceMismatchedEmpty = true;
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['spoken-episodes'] });
  });
  expect(await within(region).findByText(/10 episodes,/)).toBeInTheDocument();
  expect(within(region).queryByText(/1–0 of 10/)).not.toBeInTheDocument();
  expect(
    within(region).getByRole('button', { name: 'Previous' }),
  ).toBeEnabled();
  expect(within(region).getByRole('button', { name: 'Next' })).toBeDisabled();

  // When a settled response matches offset=25 with total=10, offset clamps to 0.
  forceMismatchedEmpty = false;
  total = 10;
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['spoken-episodes'] });
  });
  expect(
    await within(region).findByText('Episode 10 at 0'),
  ).toBeInTheDocument();
  expect(within(region).getByText(/Episodes 1–1 of 10/)).toBeInTheDocument();
});

it('shows visible show count and allows collapsing back to the top 20 shows', async () => {
  const user = userEvent.setup();
  const manyShows = Array.from({ length: 25 }, (_, index) =>
    show(`Show ${index + 1}`),
  );
  serve({
    ...both,
    podcast: {
      ...podcasts,
      shows_total: 25,
      shows: manyShows,
    },
  });

  mount(<SpokenContent query={query} />);
  expect(await screen.findByText('Showing 20 of 25 shows')).toBeInTheDocument();
  expect(within(rack()).getAllByRole('listitem')).toHaveLength(20);
  expect(
    screen.queryByRole('button', { name: 'Show the top 20 shows' }),
  ).not.toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Show 5 more shows' }));
  expect(screen.getByText('Showing 25 of 25 shows')).toBeInTheDocument();
  expect(within(rack()).getAllByRole('listitem')).toHaveLength(25);
  expect(
    screen.queryByRole('button', { name: /Show .* more shows/ }),
  ).not.toBeInTheDocument();

  await user.click(
    screen.getByRole('button', { name: 'Show the top 20 shows' }),
  );
  expect(screen.getByText('Showing 20 of 25 shows')).toBeInTheDocument();
  expect(within(rack()).getAllByRole('listitem')).toHaveLength(20);
});

it('states consistent What is counted rules when Measured listens ≥30s is active and sentence-cases audiobook chapters', async () => {
  const user = userEvent.setup();
  serve({ ...both, minimum_ms: 30000 }, () =>
    page({
      kind: 'audiobook',
      show: 'a long novel',
      total: 2,
      items: [
        {
          ...page().items[0],
          key: 'spotify:episode:ch1',
          title: 'Chapter 1',
        },
      ],
    }),
  );
  mount(<SpokenContent query="timezone=UTC&range=all&minimum_ms=30000" />);

  const rules = await screen.findByRole('complementary', {
    name: 'What is counted',
  });
  expect(
    within(rules).getByText(
      /The skip rule applies to music only and does not drop short podcast or audiobook events\./,
    ),
  ).toBeInTheDocument();
  expect(
    within(rules).getByText(
      /The Count filter is set to “Measured listens ≥30s”, so spoken events shorter than 30 seconds, or without a measured time, are left out\./,
    ),
  ).toBeInTheDocument();
  expect(within(rules).queryByText(/every recorded/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/\bplays\b/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/completed/i)).not.toBeInTheDocument();

  const group = screen.getByRole('group', { name: 'Spoken content type' });
  await user.click(within(group).getByRole('button', { name: 'Audiobooks' }));
  await user.click(
    screen.getByRole('button', { name: 'Show chapters of A Long Novel' }),
  );
  const region = await screen.findByRole('region', {
    name: 'chapters of A Long Novel',
  });
  expect(await within(region).findByText('Chapter 1')).toBeInTheDocument();
  expect(within(region).getByText(/Chapters 1–1 of 2/)).toBeInTheDocument();
});
