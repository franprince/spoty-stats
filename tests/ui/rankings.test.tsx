import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { Rankings } from '../../src/components/Rankings';
import type { DashboardReport, Ranking } from '../../src/shared/types';
import type { RankingKind } from '../../src/shared/rankings';
import { stubResizeObserver } from './fixtures/observer';
import { renderWithQuery } from './fixtures/query-harness';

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
/** 130 ranked songs; only the first 100 travel with the report. */
const songs: Ranking[] = Array.from({ length: 130 }, (_, index) => ({
  ...track,
  key: 'song-' + (index + 1),
  name: 'Song ' + (index + 1),
  count: 200 - index,
}));
const archive: Record<RankingKind, Ranking[]> = {
  tracks: [track],
  artists: [{ ...track, key: 'artist-a', name: 'Artist A' }],
  albums: [],
};
// The ranking view consumes only the leaders, their totals and the timezone.
const reportOf = (lists: Record<RankingKind, Ranking[]>) =>
  ({
    tracks: lists.tracks.slice(0, 100),
    artists: lists.artists.slice(0, 100),
    albums: lists.albums.slice(0, 100),
    summary: {
      unique_tracks: lists.tracks.length,
      unique_artists: lists.artists.length,
      unique_albums: lists.albums.length,
    },
    filters: { timezone: 'UTC' },
  }) as DashboardReport;

/** Answers /api/rankings the way the server does: search, then page, true ranks. */
function serve(
  lists: Record<RankingKind, Ranking[]>,
  respond?: (url: URL) => Response | Promise<Response> | undefined,
) {
  const mock = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://local');
    const custom = await respond?.(url);
    if (custom) return custom;
    const kind = url.searchParams.get('kind') as RankingKind;
    const offset = Number(url.searchParams.get('offset'));
    const limit = Number(url.searchParams.get('limit'));
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();
    const matches = lists[kind]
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
      items: matches.slice(offset, offset + limit),
    });
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}
const requests = (mock: ReturnType<typeof serve>) =>
  mock.mock.calls.map(([input]) => new URL(input, 'http://local').searchParams);
function mount(
  lists: Record<RankingKind, Ranking[]>,
  props: Partial<Parameters<typeof Rankings>[0]> = {},
) {
  return renderWithQuery(
    <Rankings report={reportOf(lists)} query="timezone=UTC" {...props} />,
  );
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
  await user.type(search(), 'missing');
  expect(
    await screen.findByRole('heading', { name: 'No rankings match “missing”' }),
  ).toBeInTheDocument();
  expect(screen.getByText('0 results for “missing”')).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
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

it('paints pages 1 and 2 from the report without fetching, then fetches page 3 and beyond', async () => {
  const user = userEvent.setup();
  const fetcher = serve({ ...archive, tracks: songs });
  mount(
    { ...archive, tracks: songs },
    { query: 'range=28d&timezone=UTC', initialKind: 'tracks' },
  );
  // Page 1 renders directly from the report with zero /api/rankings requests.
  expect(rows()).toHaveLength(50);
  expect(rows()[0]).toBe('01');
  expect(screen.getByText('130 results')).toBeInTheDocument();
  expect(screen.getByText('1–50 of 130')).toBeInTheDocument();
  expect(document.querySelector('[role="status"]')).toBeNull();
  expect(button('Previous')).toBeDisabled();
  expect(fetcher).not.toHaveBeenCalled();

  // Page 2 (offset=50) is also served from the report with zero requests.
  await user.click(button('Next'));
  expect(screen.getByText('51–100 of 130')).toBeInTheDocument();
  expect(rows()[0]).toBe('51');
  expect(rows()).toHaveLength(50);
  expect(fetcher).not.toHaveBeenCalled();

  // Page 3 (offset=100) exceeds reportRankingLimit and fetches /api/rankings.
  await user.click(button('Next'));
  await waitFor(() => expect(rows()[0]).toBe('101'));
  expect(rows()).toHaveLength(30);
  expect(screen.getByText('101–130 of 130')).toBeInTheDocument();
  expect(button('Next')).toBeDisabled();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toMatch(
    /^\/api\/rankings\?range=28d&timezone=UTC&kind=tracks&offset=100&limit=50&search=$/,
  );
  // An entry the report never carried opens under the current filters.
  await user.click(button('Song 130'));
  expect(await screen.findByLabelText('Song 130')).toHaveTextContent(
    'track · range=28d&timezone=UTC',
  );
  await user.click(button('Previous'));
  await waitFor(() => expect(rows()[0]).toBe('51'));
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('sends one settled search to the server and shows true ranks beyond the top 100', async () => {
  const user = userEvent.setup();
  const fetcher = serve({ ...archive, tracks: songs });
  mount({ ...archive, tracks: songs });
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

it('offers a retry when a page cannot be loaded and keeps the report page usable', async () => {
  const user = userEvent.setup();
  let failing = true;
  const albums = songs.map((item) => ({ ...item, key: 'album-' + item.key }));
  serve({ ...archive, albums }, () =>
    failing
      ? Response.json({ error: 'Analytics are busy.' }, { status: 503 })
      : undefined,
  );
  const legacyReport = reportOf({ ...archive, albums });
  delete legacyReport.summary.unique_albums;
  mount(
    { ...archive, albums },
    { initialKind: 'albums', report: legacyReport },
  );
  expect(
    await screen.findByText("Couldn't update. Showing previous results."),
  ).toBeInTheDocument();
  expect(document.querySelector('[role="alert"]')).toHaveTextContent(
    'Analytics are busy.',
  );
  expect(rows()).toHaveLength(50);
  await user.click(button('Next'));
  await user.click(button('Next'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't load these results.Analytics are busy.",
  );
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  failing = false;
  await user.click(button('Try again'));
  await waitFor(() => expect(rows()[0]).toBe('101'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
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
    <Rankings report={reportOf(lists)} query="timezone=UTC" />,
  );
  await user.click(button('Next'));
  await user.click(button('Next'));
  await waitFor(() => expect(rows()[0]).toBe('101'));
  lists = { ...archive, tracks: songs.slice(0, 60) };
  serve(lists);
  rerender(<Rankings report={reportOf(lists)} query="timezone=UTC" />);
  await client.invalidateQueries({ queryKey: ['rankings'] });
  await waitFor(() => expect(rows()[0]).toBe('51'));
  expect(rows()).toHaveLength(10);
  expect(screen.getByText('51–60 of 60')).toBeInTheDocument();
});

it('opens a deep-linked ranking kind and waits for a total the report cannot know', async () => {
  const albums = songs.map((item) => ({ ...item, key: 'album-' + item.key }));
  const fetcher = serve({ ...archive, albums });
  const legacyReport = reportOf({ ...archive, albums });
  delete legacyReport.summary.unique_albums;
  mount(
    { ...archive, albums },
    { initialKind: 'albums', report: legacyReport },
  );
  expect(
    screen.getByRole('button', { name: 'albums', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  // An older cached report lists 100 albums without unique_albums.
  expect(screen.getByText('Counting results…')).toBeInTheDocument();
  expect(screen.getByText('1–50')).toBeInTheDocument();
  expect(rows()).toHaveLength(50);
  expect(await screen.findByText('130 results')).toBeInTheDocument();
  expect(screen.getByText('1–50 of 130')).toBeInTheDocument();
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
  // All 5 entries come from the report without fetching /api/rankings.
  expect(fetcher).not.toHaveBeenCalled();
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
  const spotlight = screen.getByRole('region', {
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

it('serves unfiltered pages 1 and 2 across tracks, artists, and albums from the report with zero /api/rankings calls', async () => {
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

  // Tracks page 1 and page 2: zero /api/rankings calls.
  expect(screen.getByText('1–50 of 130')).toBeInTheDocument();
  expect(rows()[0]).toBe('01');
  await user.click(button('Next'));
  expect(screen.getByText('51–100 of 130')).toBeInTheDocument();
  expect(rows()[0]).toBe('51');
  expect(fetcher).not.toHaveBeenCalled();

  // Switch to artists: page 1 and page 2 served from report with zero calls.
  await user.click(
    screen.getByRole('button', { name: 'artists', exact: true }),
  );
  expect(screen.getByText('1–50 of 130')).toBeInTheDocument();
  expect(rows()[0]).toBe('01');
  await user.click(button('Next'));
  expect(screen.getByText('51–100 of 130')).toBeInTheDocument();
  expect(rows()[0]).toBe('51');
  expect(fetcher).not.toHaveBeenCalled();

  // Switch to albums: page 1 and page 2 served from report with zero calls.
  await user.click(screen.getByRole('button', { name: 'albums', exact: true }));
  expect(screen.getByText('1–50 of 130')).toBeInTheDocument();
  expect(rows()[0]).toBe('01');
  await user.click(button('Next'));
  expect(screen.getByText('51–100 of 130')).toBeInTheDocument();
  expect(rows()[0]).toBe('51');
  expect(fetcher).not.toHaveBeenCalled();

  // Page 3 (offset=100) fetches /api/rankings.
  await user.click(button('Next'));
  await waitFor(() => expect(rows()[0]).toBe('101'));
  expect(requests(fetcher)).toHaveLength(1);
  expect(requests(fetcher)[0].get('kind')).toBe('albums');
  expect(requests(fetcher)[0].get('offset')).toBe('100');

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

it('switches between Listens and Measured time across heading, spotlight, countdown, table, and URL', async () => {
  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&kind=tracks',
  );
  const user = userEvent.setup();
  const shortTrack: Ranking = {
    ...track,
    key: 'track-short',
    name: 'Short Hit',
    artist: 'Artist Short',
    count: 298,
    measured_ms: 18.6 * 3600000,
    measured_events: 298,
  };
  const longTrack: Ranking = {
    ...track,
    key: 'track-long',
    name: 'Jóga',
    artist: 'Björk',
    count: 280,
    measured_ms: 23.7 * 3600000,
    measured_events: 280,
  };
  const lists: Record<RankingKind, Ranking[]> = {
    tracks: [shortTrack, longTrack],
    artists: [
      { ...shortTrack, key: 'artist-short', name: 'Artist Short' },
      { ...longTrack, key: 'artist-long', name: 'Björk' },
    ],
    albums: [],
    genres: [],
    decades: [],
  };
  const mock = serve(lists, (url) => {
    const kind = url.searchParams.get('kind') as RankingKind;
    const sort = url.searchParams.get('sort') || 'events';
    const base = [...(lists[kind] ?? [])];
    if (sort === 'measured_time') {
      base.sort((a, b) => b.measured_ms - a.measured_ms || b.count - a.count);
    }
    return Response.json({
      kind,
      total: base.length,
      offset: 0,
      limit: 50,
      items: base.map((item, index) => ({ ...item, rank: index + 1 })),
    });
  });

  try {
    mount(lists);
    expect(
      screen.getByRole('heading', { name: 'Your most recorded tracks' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('columnheader', { name: 'Events' }),
    ).toHaveAttribute('aria-sort', 'descending');
    expect(
      screen.getByRole('columnheader', { name: 'Time listened' }),
    ).not.toHaveAttribute('aria-sort');

    const spotlight = screen.getByRole('region', {
      name: 'Number one spotlight',
    });
    expect(within(spotlight).getByText('Short Hit')).toBeInTheDocument();

    const rankBy = screen.getByRole('group', { name: 'Rank by' });
    await user.click(
      within(rankBy).getByRole('button', { name: 'Measured time' }),
    );

    expect(
      screen.getByRole('heading', { name: 'Your most listened tracks' }),
    ).toBeInTheDocument();
    expect(window.location.search).toContain('sort=measured_time');
    expect(
      screen.getByRole('columnheader', { name: 'Time listened' }),
    ).toHaveAttribute('aria-sort', 'descending');
    expect(
      screen.getByRole('columnheader', { name: 'Events' }),
    ).not.toHaveAttribute('aria-sort');

    await waitFor(() => {
      expect(
        within(
          screen.getByRole('region', { name: 'Number one spotlight' }),
        ).getByText('Jóga'),
      ).toBeInTheDocument();
    });
    const measuredSpotlight = screen.getByRole('region', {
      name: 'Number one spotlight',
    });
    expect(measuredSpotlight).toHaveTextContent('Measured time');
    expect(measuredSpotlight).toHaveTextContent(
      '23.7 h measured · 280 listens',
    );

    // Table row 01 matches spotlight.
    const rows = screen.getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Jóga');
    expect(rows[2]).toHaveTextContent('Short Hit');

    // API was requested with sort=measured_time.
    expect(
      requests(mock).some(
        (params) =>
          params.get('kind') === 'tracks' &&
          params.get('sort') === 'measured_time',
      ),
    ).toBe(true);

    // Countdown modal uses measured-time leaders and copy.
    await user.click(
      within(measuredSpotlight).getByRole('button', { name: 'Play countdown' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('most-listened tracks by measured time');
    await user.click(
      within(dialog).getByRole('button', { name: 'Close countdown' }),
    );

    // Switching category preserves Measured time.
    await user.click(
      screen.getByRole('button', { name: 'artists', exact: true }),
    );
    expect(
      screen.getByRole('heading', { name: 'Your most listened artists' }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(
        within(
          screen.getByRole('region', { name: 'Number one spotlight' }),
        ).getByText('Björk'),
      ).toBeInTheDocument();
    });

    // Browser back/popstate restores Listens mode.
    window.history.replaceState(
      null,
      '',
      '/?tab=favorites&section=top&kind=artists',
    );
    fireEvent(window, new PopStateEvent('popstate'));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Your most recorded artists' }),
      ).toBeInTheDocument();
    });
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

it('does not display rows from the previous measure under the new heading while a measure switch is loading', async () => {
  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&kind=tracks',
  );
  const user = userEvent.setup();
  const shortTrack: Ranking = {
    ...track,
    key: 'track-short',
    name: 'Short Hit',
    artist: 'Artist Short',
    count: 298,
    measured_ms: 18.6 * 3600000,
    measured_events: 298,
  };
  const longTrack: Ranking = {
    ...track,
    key: 'track-long',
    name: 'Jóga',
    artist: 'Artist Long',
    count: 280,
    measured_ms: 23.7 * 3600000,
    measured_events: 280,
  };
  const lists: Record<RankingKind, Ranking[]> = {
    tracks: [shortTrack, longTrack],
    artists: [],
    albums: [],
    genres: [],
    decades: [],
  };
  let releaseMeasured = () => {};
  const holdMeasured = new Promise<void>((resolve) => {
    releaseMeasured = resolve;
  });
  const fetcher = serve(lists, async (url) => {
    const kind = url.searchParams.get('kind') as RankingKind;
    const sort = url.searchParams.get('sort') || 'events';
    const querySearch = (url.searchParams.get('search') || '')
      .trim()
      .toLowerCase();
    const base = [...(lists[kind] ?? [])];
    if (sort === 'measured_time') {
      await holdMeasured;
      base.sort((a, b) => b.measured_ms - a.measured_ms || b.count - a.count);
    }
    const ranked = base
      .map((item, index) => ({ ...item, rank: index + 1 }))
      .filter((item) =>
        `${item.name} ${item.artist}`.toLowerCase().includes(querySearch),
      );
    return Response.json({
      kind,
      total: ranked.length,
      offset: 0,
      limit: 50,
      items: ranked,
    });
  });

  try {
    mount(lists);
    // Search forces an /api/rankings fetch under the default events measure so the query has cached previous data.
    await user.type(search(), 'Artist');
    expect(
      await screen.findByText('2 results for “Artist”'),
    ).toBeInTheDocument();
    expect(requests(fetcher).length).toBeGreaterThan(0);

    const rankBy = screen.getByRole('group', { name: 'Rank by' });
    await user.click(
      within(rankBy).getByRole('button', { name: 'Measured time' }),
    );

    // Heading immediately announces the new measure, so rows from the previous measure must not remain visible.
    expect(
      screen.getByRole('heading', { name: 'Your most listened tracks' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('Short Hit')).not.toBeInTheDocument();
    expect(screen.getByText('Loading rankings…')).toBeInTheDocument();

    releaseMeasured();
    const table = await screen.findByRole('table');
    expect(
      within(table).getByRole('columnheader', { name: 'Time listened' }),
    ).toHaveAttribute('aria-sort', 'descending');
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Jóga');
  } finally {
    releaseMeasured();
    window.history.replaceState(null, '', '/');
  }
});
