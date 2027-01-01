import { afterEach, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { Rankings } from '../../src/components/Rankings';
import type { Ranking } from '../../src/shared/types';
import type { EntityRankingKind, RankingKind } from '../../src/shared/rankings';
import { stubResizeObserver } from './fixtures/observer';
import { renderWithQuery } from './fixtures/query-harness';

vi.mock('../../src/lib/gateway-retry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/gateway-retry')>()),
  GATEWAY_RETRY_DELAY: 10,
}));

vi.mock('../../src/components/EntityDetails', () => ({
  EntityDetails: ({
    kind,
    item,
    query,
  }: {
    kind: string;
    item: Ranking;
    query: string;
  }) => (
    <div role="dialog" aria-label={item.name}>
      {kind} · {query}
    </div>
  ),
}));
afterEach(() => {
  vi.unstubAllGlobals();
});

const track: Ranking = {
  key: 'track-a',
  name: 'Favorite song',
  artist: 'Artist A',
  uri: null,
  count: 12,
  measured_ms: 120000,
  measured_events: 1,
  first_observed: '2026-01-01',
};
const merged = {
  key: 'artist-group:test',
  name: '植田真梨恵',
  artist: '植田真梨恵',
  artist_names: ['UEDA MARIE', '植田真梨恵'],
  uri: null,
  count: 18283,
  measured_ms: 4046400000,
  measured_events: 18241,
  first_observed: '2015-01-01',
  catalog: { kind: 'artist', id: 'a'.repeat(22), name: '植田真梨恵' },
} as Ranking;
/** 130 ranked songs; served in 50-item pages from /api/rankings. */
const songs: Ranking[] = Array.from({ length: 130 }, (_, index) => ({
  ...track,
  key: 'song-' + (index + 1),
  name: 'Song ' + (index + 1),
  count: 200 - index,
}));
const archive: Record<EntityRankingKind, Ranking[]> = {
  tracks: [track],
  artists: [{ ...track, key: 'artist-a', name: 'Artist A' }],
  albums: [],
};

/** Answers /api/rankings the way the server does: search, then page, true ranks. */
function serve(
  lists: Partial<Record<RankingKind, Ranking[]>>,
  respond?: (url: URL) => Response | Promise<Response> | undefined,
) {
  const events = (lists.tracks ?? lists.artists ?? []).reduce(
    (n, i) => n + i.count,
    0,
  );
  const mock = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://local');
    const custom = await respond?.(url);
    if (custom) return custom;
    const kind = url.searchParams.get('kind') as RankingKind;
    const offset = Number(url.searchParams.get('offset'));
    const limit = Number(url.searchParams.get('limit'));
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();
    const matches = (lists[kind] ?? [])
      .map((item, index) => ({ ...item, rank: index + 1 }))
      .filter((item) =>
        `${item.name} ${item.artist} ${(item.artist_names ?? []).join(' ')}`
          .toLowerCase()
          .includes(search),
      );
    return Response.json({
      kind,
      total: matches.length,
      offset,
      limit,
      period: { from: null, to: null },
      selection: { events, measured_ms: 0 },
      items: matches.slice(offset, offset + limit),
    });
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}
const requests = (mock: ReturnType<typeof serve>) =>
  mock.mock.calls.map(([input]) => new URL(input, 'http://local').searchParams);
function mount(
  _lists?: Partial<Record<RankingKind, Ranking[]>>,
  props: Partial<Parameters<typeof Rankings>[0]> = {},
) {
  return renderWithQuery(<Rankings query="timezone=UTC" {...props} />);
}
// Role queries walk the whole accessibility tree; on 50-row pages these
// helpers read the same elements directly so the suite stays fast under load.
const rows = () =>
  [...document.querySelectorAll('tbody td.ui-table-rank')].map(
    (cell) => cell.textContent,
  );
const button = (name: string) =>
  screen.getByText(name, { selector: 'button' }) as HTMLButtonElement;
const search = () => screen.getByLabelText('Search these rankings');

it('finds merged artist rankings by either original name and keeps the group explanation separate from Spotify attribution', async () => {
  const user = userEvent.setup();
  const fetcher = serve({ ...archive, artists: [archive.artists[0], merged] });
  mount({ ...archive, artists: [archive.artists[0], merged] });
  await user.click(
    screen.getByRole('button', { name: 'artists', exact: true }),
  );
  await user.type(search(), 'UEDA MARIE');
  expect(
    await screen.findByText('1 result for “UEDA MARIE”'),
  ).toBeInTheDocument();
  expect(requests(fetcher).at(-1)?.get('kind')).toBe('artists');
  expect(requests(fetcher).at(-1)?.get('search')).toBe('UEDA MARIE');
  const row = within(screen.getByRole('table'))
    .getByText('植田真梨恵')
    .closest('tr')!;
  // The search keeps the entry's position in the whole ranking.
  expect(within(row).getAllByRole('cell')[0]).toHaveTextContent('02');
  expect(within(row).getByText('Merged 2 artist names')).toHaveAttribute(
    'title',
    'UEDA MARIE · 植田真梨恵',
  );
  expect(within(row).getByText('18,283')).toBeInTheDocument();
  // The artwork and the text link share a destination but not a name, and
  // the text link's name starts with what it shows.
  const href = 'https://open.spotify.com/artist/' + 'a'.repeat(22);
  const links = within(row).getAllByRole('link');
  expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
    'Open 植田真梨恵 on Spotify',
    'Open on Spotify: 植田真梨恵',
  ]);
  for (const link of links) expect(link).toHaveAttribute('href', href);
  expect(
    within(row).getByRole('link', { name: 'Open on Spotify: 植田真梨恵' }),
  ).toHaveTextContent(/^Open on Spotify/);
  await user.click(within(row).getByRole('button', { name: '植田真梨恵' }));
  expect(
    await screen.findByRole('dialog', { name: '植田真梨恵' }),
  ).toBeInTheDocument();
});

it('opens highlighted entities with the selected kind and current filters', async () => {
  const user = userEvent.setup();
  serve(archive);
  mount(archive, { query: 'range=28d&timezone=UTC' });
  await screen.findByRole('table');
  await user.click(
    screen.getAllByRole('button', { name: 'Favorite song', exact: true })[0],
  );
  expect(
    await screen.findByRole('dialog', { name: 'Favorite song' }),
  ).toHaveTextContent('track · range=28d&timezone=UTC');
});

it('searches the list, hides the empty table with recovery actions, and updates highlights when changing ranking kind', async () => {
  const user = userEvent.setup();
  const onKindChange = vi.fn();
  serve(archive);
  mount(archive, { onKindChange });
  await screen.findByRole('table');
  await user.type(search(), 'missing');
  expect(
    await screen.findByRole('heading', { name: 'No rankings match “missing”' }),
  ).toBeInTheDocument();
  expect(screen.getByText('0 results for “missing”')).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(
    screen.queryByText(/Open a name for listening details/),
  ).not.toBeInTheDocument();
  // Clicking the empty-state Clear search button restores the list at once.
  const emptySection = screen
    .getByRole('heading', { name: 'No rankings match “missing”' })
    .closest('section')!;
  await user.click(
    within(emptySection).getByRole('button', { name: 'Clear search' }),
  );
  expect(
    within(screen.getByRole('table')).getByText('Favorite song'),
  ).toBeInTheDocument();
  // The inline clear button clears the input, restores results, and returns focus.
  await user.type(search(), 'missing');
  expect(
    await screen.findByRole('heading', { name: 'No rankings match “missing”' }),
  ).toBeInTheDocument();
  const inlineClear = search().parentElement!.querySelector<HTMLButtonElement>(
    'button.ui-search-clear',
  )!;
  await user.click(inlineClear);
  expect(search()).toHaveValue('');
  expect(search()).toHaveFocus();
  expect(
    within(screen.getByRole('table')).getByText('Favorite song'),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'artists', exact: true }),
  );
  expect(onKindChange).toHaveBeenCalledWith('artists');
  expect(
    screen.getByRole('button', { name: 'artists', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await screen.findAllByRole('button', { name: 'Artist A', exact: true });
  expect(
    screen.queryByRole('button', { name: 'Favorite song', exact: true }),
  ).not.toBeInTheDocument();
  await user.click(
    screen.getAllByRole('button', { name: 'Artist A', exact: true })[0],
  );
  expect(
    await screen.findByRole('dialog', { name: 'Artist A' }),
  ).toHaveTextContent('artist · timezone=UTC');
  await user.click(screen.getByRole('button', { name: 'albums', exact: true }));
  expect(
    await screen.findByText('No rankings for this selection.'),
  ).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(screen.getByText(/Standard exports do not include/)).toBeVisible();
});

it('offers filter-broadening recovery actions on zero-match search and empty narrowed selections', async () => {
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  const onResetFilters = vi.fn();
  const narrowedFilters = {
    timezone: 'UTC',
    range: '28d' as const,
    anchor: 'latest' as const,
    from: '',
    to: '',
    content: 'music' as const,
    minimum_ms: 0,
  };
  serve(archive);
  mount(archive, {
    query: 'range=28d&timezone=UTC&content=music',
    filters: narrowedFilters,
    archive: { first_day: '2024-01-01', last_day: '2026-11-25' },
    recovery: { onAllHistory, onResetFilters },
  });
  await user.type(search(), 'missing');
  expect(
    await screen.findByRole('heading', { name: 'No rankings match “missing”' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(
    screen.getByText(
      'No rankings match your search in the current filter selection. Clear the search or broaden your filters.',
    ),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onAllHistory).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(onResetFilters).toHaveBeenCalledTimes(1);

  // Clearing the search and switching to an empty category under narrowed filters renders EmptySelectionState.
  await user.click(screen.getAllByRole('button', { name: 'Clear search' })[0]);
  await user.click(screen.getByRole('button', { name: 'albums', exact: true }));
  expect(
    await screen.findByRole('heading', {
      name: 'No rankings for this selection',
    }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onAllHistory).toHaveBeenCalledTimes(2);
});

it('fetches 50-item pages directly from /api/rankings and keeps the page-1 spotlight aligned on later pages', async () => {
  const user = userEvent.setup();
  const fetcher = serve({ ...archive, tracks: songs });
  mount(
    { ...archive, tracks: songs },
    { query: 'range=28d&timezone=UTC', initialKind: 'tracks' },
  );
  // Page 1 fetches one deduplicated 50-item page from /api/rankings.
  await screen.findByText('130 results');
  expect(rows()).toHaveLength(50);
  expect(rows()[0]).toBe('01');
  expect(screen.getByText('130 results')).toBeInTheDocument();
  expect(screen.getByText('1–50 of 130')).toBeInTheDocument();
  expect(button('Previous')).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(1);

  // Page 2 (offset=50) keeps the No. 1 spotlight from cached page 1.
  await user.click(button('Next'));
  await waitFor(() => expect(rows()[0]).toBe('51'));
  expect(screen.getByText('51–100 of 130')).toBeInTheDocument();
  expect(rows()).toHaveLength(50);
  expect(
    screen.getByRole('region', { name: 'Number one spotlight' }),
  ).toHaveTextContent('Song 1');
  expect(fetcher).toHaveBeenCalledTimes(2);

  // Page 3 (offset=100) fetches the final 30 items.
  await user.click(button('Next'));
  await waitFor(() => expect(rows()[0]).toBe('101'));
  expect(rows()).toHaveLength(30);
  expect(screen.getByText('101–130 of 130')).toBeInTheDocument();
  expect(button('Next')).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(fetcher.mock.calls[2][0]).toMatch(
    /^\/api\/rankings\?range=28d&timezone=UTC&kind=tracks&offset=100&limit=50&search=$/,
  );
  // An entry the report never carried opens under the current filters.
  await user.click(button('Song 130'));
  expect(await screen.findByLabelText('Song 130')).toHaveTextContent(
    'track · range=28d&timezone=UTC',
  );
  await user.click(button('Previous'));
  await waitFor(() => expect(rows()[0]).toBe('51'));
  expect(screen.getByText('51–100 of 130')).toBeInTheDocument();
});

it('sends one settled search to the server and shows true ranks beyond the top 100', async () => {
  const user = userEvent.setup();
  const fetcher = serve({ ...archive, tracks: songs });
  mount({ ...archive, tracks: songs });
  await screen.findByText('1–50 of 130');
  await user.click(button('Next'));
  await waitFor(() => expect(rows()[0]).toBe('51'));
  await user.type(search(), 'Song 129');
  expect(
    await screen.findByText('1 result for “Song 129”'),
  ).toBeInTheDocument();
  expect(rows()).toEqual(['129']);
  // Highlights and paging step aside for a search; the search starts at page one.
  expect(screen.queryByText('No. 1')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('navigation', { name: 'Ranking pages' }),
  ).not.toBeInTheDocument();
  const searched = requests(fetcher).filter((params) => params.get('search'));
  expect(searched.map((params) => params.get('search'))).toEqual(['Song 129']);
  expect(searched[0].get('offset')).toBe('0');
  expect(search()).toHaveAttribute('maxlength', '100');
});

it('offers a retry when a page cannot be loaded', async () => {
  const user = userEvent.setup();
  let failing = true;
  const albums = songs.map((item) => ({ ...item, key: 'album-' + item.key }));
  const fetcher = serve({ ...archive, albums }, () =>
    failing
      ? Response.json({ error: 'Analytics are busy.' }, { status: 503 })
      : undefined,
  );
  mount({ ...archive, albums }, { initialKind: 'albums' });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't load these results.Analytics are busy.",
  );
  expect(fetcher).toHaveBeenCalledTimes(6);
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Search these rankings')).toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Rank by' })).toBeInTheDocument();
  expect(screen.queryByText('Counting results…')).not.toBeInTheDocument();
  expect(document.querySelector('.ranking-count')).toBeNull();
  expect(
    screen.queryByText(/Open a name for listening details/),
  ).not.toBeInTheDocument();
  failing = false;
  await user.click(button('Try again'));
  await waitFor(() => expect(rows()[0]).toBe('01'));
  expect(rows()).toHaveLength(50);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Search these rankings')).toBeInTheDocument();
  expect(screen.getByText('130 results')).toBeInTheDocument();
  expect(
    screen.getByText(/Open a name for listening details/),
  ).toBeInTheDocument();
});

it('steps back to the last page when the ranking shrinks underneath it', async () => {
  const user = userEvent.setup();
  let lists = { ...archive, tracks: songs };
  const fetcher = vi.fn();
  serve(lists, (url) => {
    fetcher(url.searchParams.get('offset'));
    return undefined;
  });
  const { client, rerender } = renderWithQuery(
    <Rankings query="timezone=UTC" />,
  );
  await screen.findByText('1–50 of 130');
  await user.click(button('Next'));
  await waitFor(() => expect(rows()[0]).toBe('51'));
  await user.click(button('Next'));
  await waitFor(() => expect(rows()[0]).toBe('101'));
  lists = { ...archive, tracks: songs.slice(0, 60) };
  serve(lists);
  rerender(<Rankings query="timezone=UTC" />);
  await client.invalidateQueries({ queryKey: ['rankings'] });
  await waitFor(() => expect(rows()[0]).toBe('51'));
  expect(rows()).toHaveLength(10);
  expect(screen.getByText('51–60 of 60')).toBeInTheDocument();
});

it('opens a deep-linked ranking kind directly from /api/rankings', async () => {
  const albums = songs.map((item) => ({ ...item, key: 'album-' + item.key }));
  const fetcher = serve({ ...archive, albums });
  mount({ ...archive, albums }, { initialKind: 'albums' });
  expect(
    screen.getByRole('button', { name: 'albums', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(await screen.findByText('130 results')).toBeInTheDocument();
  expect(screen.getByText('1–50 of 130')).toBeInTheDocument();
  expect(rows()).toHaveLength(50);
  expect(requests(fetcher)[0].get('kind')).toBe('albums');
});

it('labels track-length estimates apart from measured time, and keeps Unknown when there is neither', async () => {
  const cases: Ranking[] = [
    // Measured only.
    { ...track, key: 'a', name: 'All measured', count: 2, measured_events: 2 },
    // Partly measured, the rest known only by track length.
    {
      ...track,
      key: 'b',
      name: 'Partly measured',
      count: 5,
      measured_ms: 7200000,
      measured_events: 2,
      estimated_ms: 5400000,
      estimated_events: 2,
    },
    // Never measured; track length known for some events.
    {
      ...track,
      key: 'c',
      name: 'Track length only',
      count: 3,
      measured_ms: 0,
      measured_events: 0,
      estimated_ms: 9000000,
      estimated_events: 2,
    },
    {
      ...track,
      key: 'd',
      name: 'Every length known',
      count: 2,
      measured_ms: 0,
      measured_events: 0,
      estimated_ms: 3600000,
      estimated_events: 2,
    },
    // Neither measured nor a known track length.
    {
      ...track,
      key: 'e',
      name: 'Nothing known',
      count: 4,
      measured_ms: 0,
      measured_events: 0,
      estimated_ms: 0,
      estimated_events: 0,
    },
  ];
  const fetcher = serve({ ...archive, tracks: cases });
  mount({ ...archive, tracks: cases });
  await screen.findByRole('table');
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole('columnheader', { name: 'Time listened' }),
  ).toBeInTheDocument();
  const time = (name: string) =>
    within(
      within(screen.getByRole('table')).getByText(name).closest('tr')!,
    ).getAllByRole('cell')[3];
  expect(time('All measured').textContent).toBe('0 hrs');
  expect(time('Partly measured').textContent).toBe(
    '2 hrs2 measured events+ about 1.5 hrs track length for 2 unmeasured',
  );
  const estimated = time('Track length only');
  expect(estimated.textContent).toBe(
    '≈ 2.5 hrsTrack length, not measuredKnown for 2 of 3 events',
  );
  // The glyph is decoration; the visible label carries the meaning.
  expect(within(estimated).getByText('≈')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(
    within(estimated).getByText('Track length, not measured'),
  ).toBeVisible();
  expect(time('Every length known').textContent).toBe(
    '≈ 1 hrsTrack length, not measured',
  );
  expect(time('Nothing known').textContent).toBe('Unknown0 measured events');
});

it('opens the countdown modal from the compact number-one spotlight and hides it for metadata categories', async () => {
  const user = userEvent.setup();
  serve({ ...archive, tracks: songs });
  mount({ ...archive, tracks: songs });

  // Only the compact #1 spotlight renders above the search field (no 3-card podium).
  const spotlight = await screen.findByRole('region', {
    name: 'Number one spotlight',
  });
  expect(within(spotlight).getByText('No. 1')).toBeInTheDocument();
  expect(screen.queryByText('No. 2')).not.toBeInTheDocument();
  expect(screen.queryByText('No. 3')).not.toBeInTheDocument();

  // Clicking Play countdown opens the modal without auto-playing on initial load.
  const playButton = within(spotlight).getByRole('button', {
    name: 'Play countdown',
  });
  await user.click(playButton);
  const dialog = await screen.findByRole('dialog');
  expect(
    within(dialog).getByRole('heading', { name: 'The all-time countdown' }),
  ).toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(playButton).toHaveFocus();

  // Metadata categories hide the spotlight and Play countdown button.
  await user.click(screen.getByRole('button', { name: 'genres', exact: true }));
  expect(
    screen.queryByRole('button', { name: 'Play countdown' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('region', { name: 'Number one spotlight' }),
  ).not.toBeInTheDocument();
});

it('fetches one 50-item /api/rankings page per kind switch across tracks, artists, albums, and genres', async () => {
  const user = userEvent.setup();
  const artists = songs.map((item, index) => ({
    ...item,
    key: 'artist-' + (index + 1),
    name: 'Artist ' + (index + 1),
    artist: 'Artist ' + (index + 1),
  }));
  const albums = songs.map((item, index) => ({
    ...item,
    key: 'album-' + (index + 1),
    name: 'Album ' + (index + 1),
  }));
  const fullLists = { tracks: songs, artists, albums };
  const fetcher = serve(fullLists, (url) => {
    const kind = url.searchParams.get('kind');
    if (kind === 'genres' || kind === 'decades') {
      return Response.json({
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
      });
    }
    return undefined;
  });
  mount(fullLists);

  // Tracks, artists, and albums each fetch one 50-item page from /api/rankings.
  expect(await screen.findByText('1–50 of 130')).toBeInTheDocument();
  expect(rows()[0]).toBe('01');
  expect(requests(fetcher)).toHaveLength(1);
  expect(requests(fetcher)[0].get('kind')).toBe('tracks');
  expect(requests(fetcher)[0].get('limit')).toBe('50');

  for (const kind of ['artists', 'albums'] as const) {
    await user.click(screen.getByRole('button', { name: kind, exact: true }));
    await waitFor(() =>
      expect(requests(fetcher).at(-1)?.get('kind')).toBe(kind),
    );
    expect(await screen.findByText('1–50 of 130')).toBeInTheDocument();
    expect(rows()[0]).toBe('01');
  }

  // Searching fetches /api/rankings.
  await user.type(search(), 'Album 125');
  expect(
    await screen.findByText('1 result for “Album 125”'),
  ).toBeInTheDocument();
  expect(requests(fetcher).at(-1)?.get('kind')).toBe('albums');
  expect(requests(fetcher).at(-1)?.get('search')).toBe('Album 125');

  // Selecting genres fetches /api/rankings.
  await user.click(screen.getByRole('button', { name: 'genres', exact: true }));
  await waitFor(() =>
    expect(requests(fetcher).at(-1)?.get('kind')).toBe('genres'),
  );
});

it('tracks horizontal overflow attributes on the Top lists category switcher across resize, scroll, and category switches', async () => {
  const user = userEvent.setup();
  const ro = stubResizeObserver();
  serve(archive);
  mount(archive);

  const measure = (
    scroller: HTMLElement,
    scrollLeft: number,
    clientWidth: number,
    scrollWidth: number,
  ) => {
    Object.defineProperties(scroller, {
      scrollLeft: { configurable: true, value: scrollLeft },
      clientWidth: { configurable: true, value: clientWidth },
      scrollWidth: { configurable: true, value: scrollWidth },
    });
    ro.trigger();
  };

  const frame = document.querySelector<HTMLDivElement>(
    '.ranking-category-frame',
  )!;
  const scroller = frame.querySelector<HTMLDivElement>(
    '.ui-chips.is-segmented',
  )!;
  expect(frame).toBeInTheDocument();
  expect(scroller).toBeInTheDocument();

  // Fits without horizontal overflow: neither edge cue is set.
  measure(scroller, 0, 420, 420);
  expect(frame).not.toHaveAttribute('data-more-start');
  expect(frame).not.toHaveAttribute('data-more-end');

  // Overflows past the trailing edge: only data-more-end is set.
  measure(scroller, 0, 320, 440);
  expect(frame).not.toHaveAttribute('data-more-start');
  expect(frame).toHaveAttribute('data-more-end');

  // Scrolled mid-way: both start and end cues are set.
  Object.defineProperty(scroller, 'scrollLeft', {
    configurable: true,
    value: 60,
  });
  fireEvent.scroll(scroller);
  expect(frame).toHaveAttribute('data-more-start');
  expect(frame).toHaveAttribute('data-more-end');

  // Scrolled to the trailing edge: only data-more-start is set.
  measure(scroller, 120, 320, 440);
  expect(frame).toHaveAttribute('data-more-start');
  expect(frame).not.toHaveAttribute('data-more-end');

  // Switching to a metadata ranking kind remounts the heading; observer re-attaches.
  await user.click(screen.getByRole('button', { name: 'genres', exact: true }));
  const nextFrame = document.querySelector<HTMLDivElement>(
    '.ranking-category-frame',
  )!;
  const nextScroller = nextFrame.querySelector<HTMLDivElement>(
    '.ui-chips.is-segmented',
  )!;
  measure(nextScroller, 0, 320, 440);
  expect(nextFrame).not.toHaveAttribute('data-more-start');
  expect(nextFrame).toHaveAttribute('data-more-end');
});

it('degrades safely when ResizeObserver is unavailable for the category switcher', () => {
  vi.stubGlobal('ResizeObserver', undefined);
  serve(archive);
  mount(archive);
  const frame = document.querySelector<HTMLDivElement>(
    '.ranking-category-frame',
  )!;
  expect(frame).toBeInTheDocument();
  expect(frame).not.toHaveAttribute('data-more-start');
  expect(frame).not.toHaveAttribute('data-more-end');
});

const setTopUrl = (kind = 'tracks') =>
  window.history.replaceState(
    null,
    '',
    `/?tab=favorites&section=top&kind=${kind}`,
  );
const heading = (name: string) => screen.getByRole('heading', { name });
const measureBtn = (name: string) =>
  within(screen.getByRole('group', { name: 'Rank by' })).getByRole('button', {
    name,
  });

function measureSwitchLists(): Record<RankingKind, Ranking[]> {
  const row = (
    key: string,
    name: string,
    artist: string,
    count: number,
    hours: number,
  ): Ranking => ({
    ...track,
    key,
    name,
    artist,
    count,
    measured_ms: hours * 3600000,
    measured_events: count,
  });
  const shortTrack = row('track-short', 'Short Hit', 'Artist Short', 298, 18.6);
  const longTrack = row('track-long', 'Jóga', 'Björk', 280, 23.7);
  return {
    tracks: [shortTrack, longTrack],
    artists: [
      { ...shortTrack, key: 'artist-short', name: 'Artist Short' },
      { ...longTrack, key: 'artist-long', name: 'Björk' },
    ],
    albums: [],
    genres: [],
    decades: [],
  };
}

function serveSortable(
  lists: Record<RankingKind, Ranking[]>,
  holdMeasured?: Promise<void>,
) {
  return serve(lists, async (url) => {
    const kind = url.searchParams.get('kind') as RankingKind;
    const sort = url.searchParams.get('sort') || 'events';
    const q = (url.searchParams.get('search') || '').trim().toLowerCase();
    const base = [...(lists[kind] ?? [])];
    if (sort === 'measured_time') {
      if (holdMeasured) await holdMeasured;
      base.sort((a, b) => b.measured_ms - a.measured_ms || b.count - a.count);
    }
    const items = base
      .map((item, i) => ({ ...item, rank: i + 1 }))
      .filter((i) => `${i.name} ${i.artist ?? ''}`.toLowerCase().includes(q));
    return Response.json({
      kind,
      total: items.length,
      offset: 0,
      limit: 50,
      items,
    });
  });
}

it('switches between Listens and Measured time across heading, spotlight, countdown, table, and URL', async () => {
  setTopUrl('tracks');
  const user = userEvent.setup();
  const lists = measureSwitchLists();
  const mock = serveSortable(lists);
  const col = (name: string) => screen.getByRole('columnheader', { name });
  const spot = () =>
    screen.getByRole('region', { name: 'Number one spotlight' });

  try {
    mount(lists);
    expect(heading('Your most recorded tracks')).toBeInTheDocument();
    await waitFor(() =>
      expect(within(spot()).getByText('Short Hit')).toBeInTheDocument(),
    );
    expect(col('Events')).toHaveAttribute('aria-sort', 'descending');
    expect(col('Time listened')).not.toHaveAttribute('aria-sort');

    await user.click(measureBtn('Measured time'));

    expect(heading('Your most listened tracks')).toBeInTheDocument();
    expect(window.location.search).toContain('sort=measured_time');
    await waitFor(() =>
      expect(within(spot()).getByText('Jóga')).toBeInTheDocument(),
    );
    expect(col('Time listened')).toHaveAttribute('aria-sort', 'descending');
    expect(col('Events')).not.toHaveAttribute('aria-sort');
    expect(spot()).toHaveTextContent('Measured time');
    expect(spot()).toHaveTextContent('23.7 h measured · 280 listens');
    const rows = screen.getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Jóga');
    expect(rows[2]).toHaveTextContent('Short Hit');
    expect(
      requests(mock).some(
        (p) => p.get('kind') === 'tracks' && p.get('sort') === 'measured_time',
      ),
    ).toBe(true);

    // Countdown modal uses measured-time leaders and copy.
    await user.click(
      within(spot()).getByRole('button', { name: 'Play countdown' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('most-listened songs by measured time');
    await user.click(
      within(dialog).getByRole('button', { name: 'Close countdown' }),
    );

    // Switching category preserves Measured time; popstate restores Listens.
    await user.click(
      screen.getByRole('button', { name: 'artists', exact: true }),
    );
    expect(heading('Your most listened artists')).toBeInTheDocument();
    await waitFor(() =>
      expect(within(spot()).getByText('Björk')).toBeInTheDocument(),
    );

    setTopUrl('artists');
    fireEvent(window, new PopStateEvent('popstate'));
    await waitFor(() =>
      expect(heading('Your most recorded artists')).toBeInTheDocument(),
    );
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

it('does not display rows from the previous measure under the new heading while a measure switch is loading', async () => {
  setTopUrl('tracks');
  const user = userEvent.setup();
  const lists = measureSwitchLists();
  let releaseMeasured = () => {};
  const holdMeasured = new Promise<void>((r) => (releaseMeasured = r));
  const fetcher = serveSortable(lists, holdMeasured);

  try {
    mount(lists);
    // Search forces an /api/rankings fetch under the default events measure so the query has cached previous data.
    await user.type(search(), 'Short');
    expect(await screen.findByText('1 result for “Short”')).toBeInTheDocument();
    expect(requests(fetcher).length).toBeGreaterThan(0);

    await user.click(measureBtn('Measured time'));

    // Heading immediately announces the new measure, so rows from the previous measure must not remain visible.
    expect(heading('Your most listened tracks')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('Short Hit')).not.toBeInTheDocument();
    expect(screen.getByText('Loading rankings…')).toBeInTheDocument();

    releaseMeasured();
    const table = await screen.findByRole('table');
    expect(
      within(table).getByRole('columnheader', { name: 'Time listened' }),
    ).toHaveAttribute('aria-sort', 'descending');
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Short Hit');
  } finally {
    releaseMeasured();
    window.history.replaceState(null, '', '/');
  }
});

it('recovers automatically from a gateway timeout while preserving the selected measure', async () => {
  setTopUrl('tracks');
  const user = userEvent.setup();
  const lists = measureSwitchLists();
  let tries = 0;
  let release = () => {};
  const fetcher = serveSortable(lists, new Promise<void>((r) => (release = r)));
  const base = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url: string) =>
    url.includes('sort=measured_time') && ++tries === 1
      ? Response.json({ error: 'Gateway timeout' }, { status: 504 })
      : base(url),
  );
  const spot = () => screen.getByRole('region', { name: /Number one/ });
  const measured = () => measureBtn('Measured time');
  try {
    mount(lists);
    await waitFor(() => expect(spot()).toHaveTextContent('Short Hit'));
    await user.click(measured());
    await screen.findByText(/taking longer than expected/);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(measured()).toHaveAttribute('aria-pressed', 'true');
    expect(heading('Your most listened tracks')).toBeInTheDocument();
    await waitFor(() => expect(tries).toBe(2));
    release();
    await waitFor(() => expect(spot()).toHaveTextContent('Jóga'));
    expect(measured()).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('columnheader', { name: 'Time listened' }),
    ).toHaveAttribute('aria-sort', 'descending');
    expect([
      screen.queryByRole('alert'),
      screen.queryByText(/taking longer/),
    ]).toEqual([null, null]);
    expect(
      requests(fetcher).filter((p) => p.get('sort') === 'measured_time'),
    ).toHaveLength(2);
  } finally {
    release();
    window.history.replaceState(null, '', '/');
  }
});

it('omits counting placeholder and table footer while keeping controls mounted when paused offline without data', async () => {
  const user = userEvent.setup();
  serve(archive);
  mount(archive);
  await screen.findByRole('table');
  expect(
    screen.getByText(/Open a name for listening details/),
  ).toBeInTheDocument();

  onlineManager.setOnline(false);
  try {
    // Switching kind discards placeholderData so shown becomes undefined while paused offline.
    await user.click(
      screen.getByRole('button', { name: 'artists', exact: true }),
    );
    expect(
      await screen.findByText('Waiting for a connection.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Search these rankings')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Rank by' })).toBeInTheDocument();
    expect(screen.queryByText('Counting results…')).not.toBeInTheDocument();
    expect(document.querySelector('.ranking-count')).toBeNull();
    expect(
      screen.queryByText(/Open a name for listening details/),
    ).not.toBeInTheDocument();
  } finally {
    onlineManager.setOnline(true);
  }
});

it('keeps the measure control mounted and focused on measure-switch errors so users can return to the previous measure', async () => {
  setTopUrl('tracks');
  const user = userEvent.setup();
  const lists = measureSwitchLists();
  const fetcher = serveSortable(lists);
  const base = fetcher.getMockImplementation()!;
  fetcher.mockImplementation(async (url: string) =>
    url.includes('sort=measured_time')
      ? Response.json({ error: 'Measure unavailable.' }, { status: 500 })
      : base(url),
  );

  try {
    mount(lists);
    const table = await screen.findByRole('table');
    expect(within(table).getByText('Short Hit')).toBeInTheDocument();

    const measured = measureBtn('Measured time');
    await user.click(measured);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't load these results.Measure unavailable.",
    );
    expect(measureBtn('Measured time')).toBe(measured);
    expect(measured).toHaveAttribute('aria-pressed', 'true');
    expect(measured).toHaveFocus();
    expect(screen.queryByText('Counting results…')).not.toBeInTheDocument();
    expect(document.querySelector('.ranking-count')).toBeNull();
    expect(
      screen.queryByText(/Open a name for listening details/),
    ).not.toBeInTheDocument();

    const listensBtn = measureBtn('Listens');
    await user.click(listensBtn);
    const recoveredTable = await screen.findByRole('table');
    expect(within(recoveredTable).getByText('Short Hit')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(listensBtn).toHaveAttribute('aria-pressed', 'true');
    expect(listensBtn).toHaveFocus();
    expect(screen.getByText('2 results')).toBeInTheDocument();
    expect(
      screen.getByText(/Open a name for listening details/),
    ).toBeInTheDocument();
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

it('keeps the search input mounted and focused on search errors so users can clear the term and recover the list', async () => {
  const user = userEvent.setup();
  serve(archive, (url) =>
    url.searchParams.get('search') === 'broken'
      ? Response.json({ error: 'Search failed.' }, { status: 500 })
      : undefined,
  );
  mount(archive);
  await screen.findByRole('table');

  const input = search();
  await user.type(input, 'broken');

  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't load these results.Search failed.",
  );
  expect(search()).toBe(input);
  expect(input).toHaveValue('broken');
  expect(input).toHaveFocus();
  expect(screen.queryByText('Counting results…')).not.toBeInTheDocument();
  expect(document.querySelector('.ranking-count')).toBeNull();
  expect(
    screen.queryByText(/Open a name for listening details/),
  ).not.toBeInTheDocument();

  await user.clear(input);
  const recoveredTable = await screen.findByRole('table');
  expect(within(recoveredTable).getByText('Favorite song')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(search()).toBe(input);
  expect(input).toHaveFocus();
  expect(screen.getByText('1 result')).toBeInTheDocument();
  expect(
    screen.getByText(/Open a name for listening details/),
  ).toBeInTheDocument();
});
