import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { Rankings } from '../../src/components/Rankings';
import { locationSearch, parseLocation } from '../../src/navigation';
import type { DashboardReport, Ranking } from '../../src/shared/types';
import type {
  DecadeRankedItem,
  GenreRankedItem,
  MetadataCoverage,
} from '../../src/shared/metadata-rankings';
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
      {kind} · {item.key} · {query}
    </div>
  ),
}));
afterEach(() => {
  vi.unstubAllGlobals();
});

const totals = {
  measured_events: 0,
  estimated_ms: 0,
  estimated_events: 0,
};
const leader = (name: string, count: number, detail = true) => ({
  key: name.toLowerCase(),
  name,
  artist: name,
  count,
  measured_ms: count * 180000,
  detail,
});
const genres: GenreRankedItem[] = [
  {
    ...totals,
    rank: 1,
    key: 'genre:rock',
    name: 'rock',
    count: 62.5,
    measured_ms: 9000000,
    measured_events: 62.5,
    share: 0.3125,
    artist_count: 14,
    artists: [leader('Alpha', 40), leader('Beta', 22.5)],
  },
  {
    ...totals,
    rank: 2,
    key: 'genre:dream pop',
    name: 'dream pop',
    count: 37.5,
    measured_ms: 0,
    share: 0.1875,
    artist_count: 1,
    artists: [leader('Gamma', 37.5)],
  },
];
const decades: DecadeRankedItem[] = [
  {
    ...totals,
    rank: 1,
    key: 'decade:1990',
    name: '1990s',
    count: 90,
    measured_ms: 18000000,
    measured_events: 90,
    share: 0.45,
    album_count: 12,
    album_events: 80,
    albums: [
      { ...leader('Loveless', 30), artist: 'My Bloody Valentine' },
      { ...leader('Catalog Only', 12, false), artist: 'Slowdive' },
    ],
    years: [
      { year: 1991, count: 30, measured_ms: 6000000 },
      { year: 1999, count: 60, measured_ms: 12000000 },
    ],
  },
  {
    ...totals,
    rank: 2,
    key: 'decade:2000',
    name: '2000s',
    count: 10,
    measured_ms: 3600000,
    measured_events: 10,
    share: 0.05,
    album_count: 1,
    album_events: 10,
    albums: [leader('Kid A', 10)],
    years: [{ year: 2000, count: 10, measured_ms: 3600000 }],
  },
];
const coverage: MetadataCoverage = {
  music_events: 200,
  known_events: 100,
  unknown_events: 100,
  measured_ms: 36000000,
  unknown_measured_ms: 7200000,
};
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
const report = (content = 'music') =>
  ({
    tracks: [track],
    artists: [],
    albums: [],
    summary: { unique_tracks: 1, unique_artists: 0 },
    filters: { timezone: 'UTC', content },
  }) as unknown as DashboardReport;

/** Answers /api/rankings for the catalog-based kinds like the server does. */
function serve(
  lists: {
    genres?: GenreRankedItem[];
    decades?: DecadeRankedItem[];
    coverage?: MetadataCoverage;
  } = {},
) {
  const mock = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://local');
    const kind = url.searchParams.get('kind') as
      'genres' | 'decades' | 'tracks';
    const offset = Number(url.searchParams.get('offset'));
    const limit = Number(url.searchParams.get('limit'));
    const search = (url.searchParams.get('search') || '').trim().toLowerCase();
    if (kind === 'tracks')
      return Response.json({
        kind,
        total: 1,
        offset,
        limit,
        items: [{ ...track, rank: 1 }],
      });
    const all: { name: string }[] =
      (kind === 'genres' ? lists.genres : lists.decades) ??
      (kind === 'genres' ? genres : decades);
    const matches = all.filter((item) => item.name.includes(search));
    return Response.json({
      kind,
      total: matches.length,
      offset,
      limit,
      coverage: lists.coverage ?? coverage,
      items: matches.slice(offset, offset + limit),
    });
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}
const requests = (mock: ReturnType<typeof serve>) =>
  mock.mock.calls.map(([input]) => new URL(input, 'http://local').searchParams);
function mount(props: Partial<Parameters<typeof Rankings>[0]> = {}) {
  return renderWithQuery(
    <Rankings report={report()} query="timezone=UTC" {...props} />,
  );
}
const cells = (name: string) =>
  within(screen.getByRole('button', { name }).closest('tr')!)
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

it('ranks genres with their coverage, rule and shares, and opens a leading artist', async () => {
  const user = userEvent.setup();
  const fetcher = serve();
  const changes: string[] = [];
  mount({ onKindChange: (kind) => changes.push(kind) });
  await user.click(screen.getByRole('button', { name: 'genres', exact: true }));
  expect(changes).toEqual(['genres']);
  expect(
    screen.getByRole('heading', { name: 'Your most recorded genres' }),
  ).toBeInTheDocument();
  const covered = await screen.findByRole('group', { name: 'Genre coverage' });
  expect(covered).toHaveTextContent(
    '100 of 200 counted music listens have a known genre (50%).',
  );
  // Unknown stays its own figure, and the share names its denominator.
  expect(covered).toHaveTextContent(
    'Unknown: 100 listens (50%), 2 hrs measured. They are not shown as a genre and are never spread over the known ones.',
  );
  expect(covered).toHaveTextContent(
    'Each listen is split equally among its artists’ saved genres — the same rule as Explore → Stories',
  );
  expect(covered).toHaveTextContent(
    'Share is of all 200 counted music listens in this selection, Unknown included.',
  );
  expect(covered).toHaveTextContent('They are never guessed from a name.');
  expect(
    screen.getAllByRole('columnheader').map((header) => header.textContent),
  ).toEqual([
    'Rank',
    'Genre',
    'Listens',
    'Share of music listens',
    'Artists',
    'Time listened',
  ]);
  const table = screen.getByRole('table');
  expect(table.parentElement).toHaveClass(
    'ui-table-scroll',
    'ranking-table',
    'is-stacked',
  );
  expect(table).toHaveClass('ui-table-stacked', 'metadata-table', 'is-stacked');
  const rockCells = within(
    screen.getByRole('button', { name: 'rock' }).closest('tr')!,
  ).getAllByRole('cell');
  expect(rockCells[1]).toHaveClass('metadata-name');
  expect(rockCells[2]).toHaveClass('metadata-metric');
  expect(rockCells[2]).toHaveAttribute('data-label', 'Listens');
  expect(rockCells[3]).toHaveClass('metadata-metric');
  expect(rockCells[3]).toHaveAttribute('data-label', 'Share');
  expect(rockCells[4]).toHaveClass('metadata-metric');
  expect(rockCells[4]).toHaveAttribute('data-label', 'Artists');
  expect(rockCells[5]).toHaveClass('metadata-time');
  expect(cells('rock')).toEqual([
    '01',
    'rock',
    '62.5',
    '31.3%',
    '14',
    '2.5 hrs',
  ]);
  // No measured time is Unknown, never zero hours.
  expect(cells('dream pop').at(-1)).toBe('Unknown0 measured listens');
  expect(screen.getByText('2 genres')).toBeInTheDocument();
  // The podium and report-based first paint belong to the record-based kinds.
  expect(screen.queryByText('No. 1')).not.toBeInTheDocument();
  expect(requests(fetcher).at(-1)!.get('kind')).toBe('genres');

  const rock = screen.getByRole('button', { name: 'rock' });
  expect(rock).toHaveAttribute('aria-expanded', 'false');
  await user.click(rock);
  expect(rock).toHaveAttribute('aria-expanded', 'true');
  expect(
    screen.getByRole('heading', { name: 'Leading artists in rock' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'Up to 10 shown: 2 of 14 artists, by the listens credited to this genre.',
    ),
  ).toBeInTheDocument();
  expect(screen.getByText('22.5 listens')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Beta' }));
  expect(await screen.findByRole('dialog', { name: 'Beta' })).toHaveTextContent(
    'artist · beta · timezone=UTC',
  );
  // Only one entry is open at a time, and it closes again.
  await user.click(screen.getByRole('button', { name: 'dream pop' }));
  expect(rock).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', { name: 'Gamma' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'dream pop' }));
  expect(
    screen.queryByRole('button', { name: 'Gamma' }),
  ).not.toBeInTheDocument();
});

it('ranks decades with release-date coverage, years and leading albums', async () => {
  const user = userEvent.setup();
  const fetcher = serve();
  mount({ initialKind: 'decades' });
  const covered = await screen.findByRole('group', {
    name: 'Decade coverage',
  });
  expect(covered).toHaveTextContent(
    '100 of 200 counted music listens have a known release date (50%).',
  );
  expect(covered).toHaveTextContent(
    'They are not shown as a decade and are never spread over the known ones.',
  );
  expect(covered).toHaveTextContent(
    'Remasters and compilations count under their own saved date; original release years are not guessed.',
  );
  expect(covered).toHaveTextContent(
    'That date wins; the saved album matched by the record’s album name is used only when the track has no date.',
  );
  expect(
    screen.getAllByRole('columnheader').map((header) => header.textContent),
  ).toEqual([
    'Rank',
    'Decade',
    'Listens',
    'Share of music listens',
    'Albums',
    'Time listened',
  ]);
  const table = screen.getByRole('table');
  expect(table.parentElement).toHaveClass(
    'ui-table-scroll',
    'ranking-table',
    'is-stacked',
  );
  expect(table).toHaveClass('ui-table-stacked', 'metadata-table', 'is-stacked');
  const decadeCells = within(
    screen.getByRole('button', { name: '1990s' }).closest('tr')!,
  ).getAllByRole('cell');
  expect(decadeCells[1]).toHaveClass('metadata-name');
  expect(decadeCells[2]).toHaveClass('metadata-metric');
  expect(decadeCells[2]).toHaveAttribute('data-label', 'Listens');
  expect(decadeCells[3]).toHaveClass('metadata-metric');
  expect(decadeCells[3]).toHaveAttribute('data-label', 'Share');
  expect(decadeCells[4]).toHaveClass('metadata-metric');
  expect(decadeCells[4]).toHaveAttribute('data-label', 'Albums');
  expect(decadeCells[5]).toHaveClass('metadata-time');
  expect(cells('1990s')).toEqual(['01', '1990s', '90', '45%', '12', '5 hrs']);
  expect(requests(fetcher)[0].get('kind')).toBe('decades');

  await user.click(screen.getByRole('button', { name: '1990s' }));
  const years = screen.getByRole('heading', {
    name: 'Release years in the 1990s',
  }).nextElementSibling!;
  expect(
    within(years as HTMLElement)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['1991 30 listens', '1999 60 listens']);
  expect(
    screen.getByText(
      'Up to 10 shown: 2 of 12 albums, by listens in this decade · 80 of 90 listens identify an album.',
    ),
  ).toBeInTheDocument();
  // An album known only from the catalog has no listening details to open.
  expect(screen.getByText('Catalog Only')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Catalog Only' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText(
      'Album name from your saved catalog; no record names it, so there are no listening details to open.',
    ),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Loveless' }));
  expect(
    await screen.findByRole('dialog', { name: 'Loveless' }),
  ).toHaveTextContent('album · loveless · timezone=UTC');
});

it('explains an empty catalog and leaves the other rankings as they were', async () => {
  const user = userEvent.setup();
  serve({
    genres: [],
    decades: [],
    coverage: {
      music_events: 200,
      known_events: 0,
      unknown_events: 200,
      measured_ms: 36000000,
      unknown_measured_ms: 36000000,
    },
  });
  mount({ initialKind: 'genres' });
  expect(
    await screen.findByText(
      'No genre to show yet: none of the 200 counted music listens in this selection has a known genre.',
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('group', { name: 'Genre coverage' }),
  ).toHaveTextContent(
    '0 of 200 counted music listens have a known genre (0%).',
  );
  const link = screen.getByRole('link', {
    name: 'Your data → Connections & artwork',
  });
  expect(link).toHaveAttribute('href', '?tab=data&section=connections');
  expect(link.closest('p')).toHaveTextContent(
    'Genres come from the artist genres in your saved catalog, never from guesses.',
  );
  expect(link.closest('p')).toHaveTextContent(
    'Your other rankings and statistics do not need it.',
  );
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Search genres')).not.toBeInTheDocument();

  await user.click(
    screen.getByRole('button', { name: 'decades', exact: true }),
  );
  expect(
    await screen.findByText(
      'No decade to show yet: none of the 200 counted music listens in this selection has a known release date.',
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /Decades come from the release dates in your saved catalog/,
    ),
  ).toBeInTheDocument();
  // Tracks still paint from the report, with their podium and search.
  await user.click(screen.getByRole('button', { name: 'tracks', exact: true }));
  expect(screen.getByText('No. 1')).toBeInTheDocument();
  expect(screen.getByLabelText('Search these rankings')).toBeInTheDocument();
  expect(
    screen.getAllByRole('columnheader').map((header) => header.textContent),
  ).toEqual(['Rank', 'Name', 'Events', 'Time listened']);
  expect(screen.queryByRole('group', { name: /coverage/ })).toBeNull();
});

it('preserves active filters and routes plain left-clicks on the empty-state connections link', async () => {
  const user = userEvent.setup();
  const onOpenConnections = vi.fn();
  serve({
    genres: [],
    decades: [],
    coverage: {
      music_events: 200,
      known_events: 0,
      unknown_events: 200,
      measured_ms: 36000000,
      unknown_measured_ms: 36000000,
    },
  });
  mount({
    initialKind: 'genres',
    report: report('all'),
    query: 'timezone=UTC&range=12m&content=all&minimum_ms=30000',
    onOpenConnections,
  });
  const link = await screen.findByRole('link', {
    name: 'Your data → Connections & artwork',
  });
  expect(link).toHaveAttribute(
    'href',
    '?tab=data&section=connections&range=12m&content=all&minimum_ms=30000',
  );

  // Plain left-click intercepts navigation and invokes the SPA callback.
  const plainNotPrevented = fireEvent.click(link, { button: 0 });
  expect(plainNotPrevented).toBe(false);
  expect(onOpenConnections).toHaveBeenCalledTimes(1);

  // Modifier and non-primary clicks stay with the browser.
  for (const init of [
    { button: 0, ctrlKey: true },
    { button: 0, metaKey: true },
    { button: 0, shiftKey: true },
    { button: 0, altKey: true },
    { button: 1 },
  ]) {
    const notPrevented = fireEvent.click(link, init);
    expect(notPrevented).toBe(true);
  }
  expect(onOpenConnections).toHaveBeenCalledTimes(1);

  // Decades empty state also preserves filters and routes plain left-clicks.
  await user.click(
    screen.getByRole('button', { name: 'decades', exact: true }),
  );
  const decadesLink = await screen.findByRole('link', {
    name: 'Your data → Connections & artwork',
  });
  expect(decadesLink).toHaveAttribute(
    'href',
    '?tab=data&section=connections&range=12m&content=all&minimum_ms=30000',
  );
  expect(fireEvent.click(decadesLink, { button: 0 })).toBe(false);
  expect(onOpenConnections).toHaveBeenCalledTimes(2);
});

it('falls back to native navigation on the empty-state connections link when onOpenConnections is omitted', async () => {
  serve({
    genres: [],
    coverage: {
      music_events: 200,
      known_events: 0,
      unknown_events: 200,
      measured_ms: 36000000,
      unknown_measured_ms: 36000000,
    },
  });
  mount({
    initialKind: 'genres',
    report: report('podcast'),
    query: 'timezone=UTC&range=12m&content=podcast&minimum_ms=30000',
  });
  const link = await screen.findByRole('link', {
    name: 'Your data → Connections & artwork',
  });
  expect(link).toHaveAttribute(
    'href',
    '?tab=data&section=connections&range=12m&content=podcast&minimum_ms=30000',
  );
  const notPrevented = fireEvent.click(link, { button: 0 });
  expect(notPrevented).toBe(true);
});

it('says when a selection has no counted music at all', async () => {
  serve({
    genres: [],
    coverage: {
      music_events: 0,
      known_events: 0,
      unknown_events: 0,
      measured_ms: 0,
      unknown_measured_ms: 0,
    },
  });
  mount({ initialKind: 'genres' });
  expect(
    await screen.findByText('No counted music listens in this selection.'),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('group', { name: 'Genre coverage' }),
  ).toHaveTextContent('0 of 0 counted music listens have a known genre.');
});

it('renders EmptySelectionState with recovery actions for narrowed zero-music selections in Genres and Decades', async () => {
  const user = userEvent.setup();
  const emptyCoverage: MetadataCoverage = {
    music_events: 0,
    known_events: 0,
    unknown_events: 0,
    measured_ms: 0,
    unknown_measured_ms: 0,
  };
  serve({ genres: [], decades: [], coverage: emptyCoverage });

  // Narrowed custom period on Genres under content=all offers full recovery.
  const onAllHistory = vi.fn();
  const onResetFilters = vi.fn();
  const onOpenData = vi.fn();
  mount({
    initialKind: 'genres',
    report: report('all'),
    query:
      'range=custom&from=2026-02-08&to=2026-02-08&timezone=UTC&content=all',
    filters: {
      timezone: 'UTC',
      range: 'custom',
      anchor: 'latest',
      from: '2026-02-08',
      to: '2026-02-08',
      content: 'all',
      minimum_ms: 0,
    },
    archive: { first_day: '2023-01-01', last_day: '2026-12-23' },
    recovery: { onAllHistory, onResetFilters, onOpenData },
  });
  expect(
    await screen.findByRole('heading', {
      name: 'No genres for this selection',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('group', { name: 'Genre coverage' }),
  ).toHaveTextContent('0 of 0 counted music listens have a known genre.');
  expect(
    screen.queryByText('No counted music listens in this selection.'),
  ).not.toBeInTheDocument();
  expect(screen.getByText('Selected period: Feb 8, 2026')).toBeInTheDocument();
  expect(
    screen.getByText('Recorded history: Jan 1, 2023 – Dec 23, 2026'),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onAllHistory).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(onResetFilters).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Open your data' }));
  expect(onOpenData).toHaveBeenCalledTimes(1);

  cleanup();

  // Narrowed custom period on Decades under content=podcast also renders recovery.
  const onDecadeAllHistory = vi.fn();
  const onDecadeReset = vi.fn();
  const onDecadeOpenData = vi.fn();
  mount({
    initialKind: 'decades',
    report: report('podcast'),
    query:
      'range=custom&from=2026-02-08&to=2026-02-08&timezone=UTC&content=podcast',
    filters: {
      timezone: 'UTC',
      range: 'custom',
      anchor: 'latest',
      from: '2026-02-08',
      to: '2026-02-08',
      content: 'podcast',
      minimum_ms: 0,
    },
    archive: { first_day: '2023-01-01', last_day: '2026-12-23' },
    recovery: {
      onAllHistory: onDecadeAllHistory,
      onResetFilters: onDecadeReset,
      onOpenData: onDecadeOpenData,
    },
  });
  expect(
    await screen.findByRole('heading', {
      name: 'No decades for this selection',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('group', { name: 'Decade coverage' }),
  ).toHaveTextContent(
    '0 of 0 counted music listens have a known release date.',
  );
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onDecadeAllHistory).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(onDecadeReset).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Open your data' }));
  expect(onDecadeOpenData).toHaveBeenCalledTimes(1);

  cleanup();

  // Narrowed count filter (minimum_ms > 0) offers Show every event recovery.
  const onClearMinimumMs = vi.fn();
  mount({
    initialKind: 'decades',
    query: 'timezone=UTC&content=music&minimum_ms=30000',
    filters: {
      timezone: 'UTC',
      range: 'all',
      anchor: 'latest',
      from: '',
      to: '',
      content: 'music',
      minimum_ms: 30000,
    },
    archive: { first_day: '2023-01-01', last_day: '2026-12-23' },
    recovery: { onClearMinimumMs, onOpenData },
  });
  expect(
    await screen.findByRole('heading', {
      name: 'No decades for this selection',
    }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Show every event' }));
  expect(onClearMinimumMs).toHaveBeenCalledTimes(1);

  cleanup();

  // Content=podcast alone with range=all and minimum_ms=0 is not narrowed for metadata.
  mount({
    initialKind: 'genres',
    report: report('podcast'),
    query: 'timezone=UTC&content=podcast',
    filters: {
      timezone: 'UTC',
      range: 'all',
      anchor: 'latest',
      from: '',
      to: '',
      content: 'podcast',
      minimum_ms: 0,
    },
    recovery: { onAllHistory, onResetFilters, onOpenData },
  });
  expect(
    await screen.findByText('No counted music listens in this selection.'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'No genres for this selection' }),
  ).not.toBeInTheDocument();

  cleanup();

  // Keeping an active search term when filters narrow to zero counted music
  // still renders EmptySelectionState with recovery actions.
  const onSearchAllHistory = vi.fn();
  const onSearchReset = vi.fn();
  let useEmptySelection = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://local');
      const offset = Number(url.searchParams.get('offset'));
      const limit = Number(url.searchParams.get('limit'));
      if (useEmptySelection) {
        return Response.json({
          kind: 'genres',
          total: 0,
          offset,
          limit,
          coverage: emptyCoverage,
          items: [],
        });
      }
      const search = (url.searchParams.get('search') || '')
        .trim()
        .toLowerCase();
      const matches = genres.filter((item) => item.name.includes(search));
      return Response.json({
        kind: 'genres',
        total: matches.length,
        offset,
        limit,
        coverage,
        items: matches.slice(offset, offset + limit),
      });
    }),
  );
  const { rerender } = mount({
    initialKind: 'genres',
    query: 'timezone=UTC&content=music',
    recovery: {
      onAllHistory: onSearchAllHistory,
      onResetFilters: onSearchReset,
    },
  });
  const searchInput = await screen.findByLabelText('Search genres');
  await user.type(searchInput, 'rock');
  expect(await screen.findByText('1 genre for “rock”')).toBeInTheDocument();

  useEmptySelection = true;
  rerender(
    <Rankings
      report={report('music')}
      initialKind="genres"
      query="range=custom&from=2026-02-08&to=2026-02-08&timezone=UTC&content=music"
      filters={{
        timezone: 'UTC',
        range: 'custom',
        anchor: 'latest',
        from: '2026-02-08',
        to: '2026-02-08',
        content: 'music',
        minimum_ms: 0,
      }}
      archive={{ first_day: '2023-01-01', last_day: '2026-12-23' }}
      recovery={{
        onAllHistory: onSearchAllHistory,
        onResetFilters: onSearchReset,
      }}
    />,
  );
  expect(
    await screen.findByRole('heading', {
      name: 'No genres for this selection',
    }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('No counted music listens in this selection.'),
  ).not.toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onSearchAllHistory).toHaveBeenCalledTimes(1);
});

it('searches genre names on the server, hides the empty table, and offers Clear search recovery', async () => {
  const user = userEvent.setup();
  const fetcher = serve();
  mount({ initialKind: 'genres' });
  const search = await screen.findByLabelText('Search genres');
  await user.type(search, 'dream');
  expect(await screen.findByText('1 genre for “dream”')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'rock' }),
  ).not.toBeInTheDocument();
  expect(cells('dream pop')[0]).toBe('02');
  expect(requests(fetcher).at(-1)!.get('search')).toBe('dream');
  // Inline clear restores results immediately and keeps focus on the input.
  const inlineClear = search.parentElement!.querySelector<HTMLButtonElement>(
    'button.ui-search-clear',
  )!;
  await user.click(inlineClear);
  expect(search).toHaveValue('');
  expect(search).toHaveFocus();
  expect(
    await screen.findByRole('button', { name: 'rock' }),
  ).toBeInTheDocument();
  await user.type(search, 'polka');
  expect(
    await screen.findByRole('heading', { name: 'No genres match “polka”' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  // The coverage describes the selection, not the search.
  expect(
    screen.getByRole('group', { name: 'Genre coverage' }),
  ).toHaveTextContent(
    '100 of 200 counted music listens have a known genre (50%).',
  );
  const emptySection = screen
    .getByRole('heading', { name: 'No genres match “polka”' })
    .closest('section')!;
  await user.click(
    within(emptySection).getByRole('button', { name: 'Clear search' }),
  );
  expect(
    await screen.findByRole('button', { name: 'rock' }),
  ).toBeInTheDocument();
});

it('ignores the Content filter for metadata search diagnostics and invokes recovery on narrowed periods', async () => {
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  const onResetFilters = vi.fn();
  serve();
  // Content=podcast alone is ignored because genres count music only.
  mount({
    initialKind: 'genres',
    report: report('podcast'),
    query: 'timezone=UTC&content=podcast',
    recovery: { onAllHistory, onResetFilters },
  });
  const search = await screen.findByLabelText('Search genres');
  await user.type(search, 'polka');
  expect(
    await screen.findByRole('heading', { name: 'No genres match “polka”' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Switch to All history' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Reset filters' }),
  ).not.toBeInTheDocument();

  cleanup();
  window.history.replaceState(null, '', '/');
  // Narrowed period offers Switch to All history and Reset filters.
  mount({
    initialKind: 'decades',
    query: 'range=28d&timezone=UTC&content=music',
    filters: {
      timezone: 'UTC',
      range: '28d',
      anchor: 'latest',
      from: '',
      to: '',
      content: 'music',
      minimum_ms: 0,
    },
    archive: { first_day: '2024-01-01', last_day: '2026-11-25' },
    recovery: { onAllHistory, onResetFilters },
  });
  const decadeSearch = await screen.findByLabelText('Search decades');
  await user.type(decadeSearch, '1950');
  expect(
    await screen.findByRole('heading', { name: 'No decades match “1950”' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onAllHistory).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(onResetFilters).toHaveBeenCalledTimes(1);
});

it('says the lists are music only when the Content filter is not Music', async () => {
  const user = userEvent.setup();
  serve();
  mount({
    initialKind: 'genres',
    report: report('podcast'),
    query: 'timezone=UTC&content=podcast',
  });
  expect(
    screen.getByText(
      'Genres are counted from music only. The Content filter is set to Podcasts, so this list shows the music listens of the same period settings instead.',
    ),
  ).toBeInTheDocument();
  await user.click(await screen.findByRole('button', { name: 'rock' }));
  await user.click(screen.getByRole('button', { name: 'Alpha' }));
  // The artist's details read the music selection the list was counted from.
  expect(
    await screen.findByRole('dialog', { name: 'Alpha' }),
  ).toHaveTextContent('artist · alpha · timezone=UTC&content=music');
  cleanup();
  mount({ initialKind: 'decades', report: report('all') });
  expect(
    screen.getByText(
      'Decades are counted from music only. Other content in this selection is left out.',
    ),
  ).toBeInTheDocument();
});

it('keeps genre and decade deep links, and Back, in the address', () => {
  for (const kind of ['genres', 'decades'] as const) {
    const search = locationSearch({
      tab: 'favorites',
      section: 'top',
      rankingKind: kind,
    });
    expect(search).toBe('?tab=favorites&section=top&kind=' + kind);
    expect(parseLocation(search)).toMatchObject({
      tab: 'favorites',
      section: 'top',
      rankingKind: kind,
    });
  }
  expect(
    parseLocation('?tab=favorites&section=top&kind=moods').rankingKind,
  ).toBe('tracks');
  serve();
  mount({ initialKind: 'decades' });
  expect(
    screen.getByRole('button', { name: 'decades', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByRole('heading', { name: 'Your most recorded decades' }),
  ).toBeInTheDocument();
});

it('switches Genres to Measured time without showing previous rows while loading and updates expanded leader notes', async () => {
  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&kind=genres',
  );
  const user = userEvent.setup();
  let releaseMeasured = () => {};
  const holdMeasured = new Promise<void>((resolve) => {
    releaseMeasured = resolve;
  });
  const measuredGenres: GenreRankedItem[] = [
    { ...genres[1], rank: 1, measured_ms: 18000000, measured_events: 37.5 },
    { ...genres[0], rank: 2 },
  ];
  const mock = vi.fn(async (input: string) => {
    const sort = new URL(input, 'http://local').searchParams.get('sort');
    const items = sort === 'measured_time' ? measuredGenres : genres;
    if (sort === 'measured_time') await holdMeasured;
    return Response.json({
      kind: 'genres',
      total: items.length,
      offset: 0,
      limit: 50,
      coverage,
      items,
    });
  });
  vi.stubGlobal('fetch', mock);

  try {
    mount({ initialKind: 'genres' });
    await screen.findByRole('button', { name: 'rock' });
    expect(
      screen.getByRole('columnheader', { name: 'Listens' }),
    ).toHaveAttribute('aria-sort', 'descending');

    const rankBy = screen.getByRole('group', { name: 'Rank by' });
    await user.click(
      within(rankBy).getByRole('button', { name: 'Measured time' }),
    );

    // Delayed response: new heading must never show rows from the previous measure order.
    expect(
      screen.getByRole('heading', { name: 'Your most listened genres' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'rock' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Loading rankings…')).toBeInTheDocument();

    releaseMeasured();
    const table = await screen.findByRole('table');
    expect(
      within(table).getByRole('columnheader', { name: 'Time listened' }),
    ).toHaveAttribute('aria-sort', 'descending');
    expect(
      within(table).getByRole('columnheader', { name: 'Listens' }),
    ).not.toHaveAttribute('aria-sort');
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('dream pop');
    expect(
      mock.mock.calls.some(([input]) =>
        String(input).includes('sort=measured_time'),
      ),
    ).toBe(true);

    await user.click(screen.getByRole('button', { name: 'rock' }));
    expect(
      screen.getByText(/by measured time credited to this genre/i),
    ).toBeInTheDocument();

    const search = locationSearch({
      tab: 'favorites',
      section: 'top',
      rankingKind: 'genres',
      rankingSort: 'measured_time',
    });
    expect(search).toBe(
      '?tab=favorites&section=top&kind=genres&sort=measured_time',
    );
    expect(parseLocation(search)).toMatchObject({
      rankingKind: 'genres',
      rankingSort: 'measured_time',
    });
  } finally {
    releaseMeasured();
    window.history.replaceState(null, '', '/');
  }
});
