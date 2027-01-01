import { afterEach, expect, it, vi } from 'vitest';
import { onlineManager } from '@tanstack/react-query';
import { act, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import userEvent from '@testing-library/user-event';
import { Activity } from '../../src/components/Activity';
import { searchDelayMs } from '../../src/retained-query';
import type { CatalogItem, Observation } from '../../src/shared/types';
import { renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const observation: Observation = {
  id: 'event',
  source: 'recent',
  content_type: 'music',
  occurred_at: Date.parse('2026-09-12T12:00:00Z'),
  timestamp_kind: 'reported',
  precision: 'millisecond',
  title: 'Fixture song',
  artist: 'Fixture artist',
  album: 'Fixture album',
  uri: null,
  ms_played: null,
  track_duration_ms: 180000,
  skipped: null,
  reason_end: null,
  match_key: 'fixture',
  identity_key: 'fixture',
  occurrence: 1,
  raw_json: '{}',
};

const catalog: CatalogItem = {
  kind: 'track',
  id: 'a'.repeat(22),
  name: 'Fixture song',
  artist: 'Fixture artist',
  album: 'Fixture album',
  album_id: null,
  image: null,
  genres: [],
  release_date: null,
  source: 'recent-api',
  recovered_at: '2026-09-12T12:00:00Z',
  duration_ms: 240000,
};

const cases: {
  name: string;
  values: Partial<Observation & { catalog: CatalogItem }>;
  displayed: string;
  length: string | null;
  fallback?: boolean;
}[] = [
  {
    name: 'recent music with unknown listening time',
    values: {},
    displayed: '3.00 min',
    length: null,
    fallback: true,
  },
  {
    name: 'recent music using saved catalog duration when the observation lacks it',
    values: { track_duration_ms: null, catalog },
    displayed: '4.00 min',
    length: null,
    fallback: true,
  },
  {
    name: 'recent music preferring its observed track duration over catalog duration',
    values: { catalog },
    displayed: '3.00 min',
    length: null,
    fallback: true,
  },
  {
    name: 'music with no saved track length',
    values: { track_duration_ms: null },
    displayed: 'Unknown',
    length: null,
  },
  {
    name: 'a measured zero-duration extended event',
    values: { source: 'extended', ms_played: 0, skipped: 1 },
    displayed: '0.00 min',
    length: '3.00 min',
  },
  {
    name: 'a measured partial standard event',
    values: { source: 'standard', ms_played: 45000, skipped: 0 },
    displayed: '0.75 min',
    length: '3.00 min',
  },
  {
    name: 'a saved zero track length distinct from measured listening',
    values: { track_duration_ms: 0, ms_played: 15000 },
    displayed: '0.25 min',
    length: '0.00 min',
  },
  {
    name: 'recent music with a measured zero rather than a duration fallback',
    values: { ms_played: 0 },
    displayed: '0.00 min',
    length: '3.00 min',
  },
  {
    name: 'recent music with a known zero track duration fallback',
    values: { track_duration_ms: 0 },
    displayed: '0.00 min',
    length: null,
    fallback: true,
  },
  ...(['extended', 'standard'] as const).map((source) => ({
    name: `${source} content without an unrequested listening-time fallback`,
    values: { source },
    displayed: 'Unknown',
    length: '3.00 min',
  })),
  ...(['podcast', 'audiobook', 'unknown'] as const).map((content_type) => ({
    name: `${content_type} content without a music track-length label`,
    values: { content_type },
    displayed: 'Unknown',
    length: null,
  })),
];

it.each(cases)(
  'displays the requested recent-song fallback without changing measured evidence: $name',
  async ({ values, displayed, length, fallback = false }) => {
    const fetcher = vi.fn(async (input: string) => {
      if (input !== '/api/history?range=all&offset=0&limit=50&search=')
        throw new Error(`Unexpected request: ${input}`);
      return new Response(
        JSON.stringify({ total: 1, items: [{ ...observation, ...values }] }),
      );
    });
    vi.stubGlobal('fetch', fetcher);
    renderWithQuery(<Activity query="range=all" timezone="UTC" />, {
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    await screen.findByRole('button', { name: 'Fixture song' });
    const cells = screen.getAllByRole('cell');
    const metadata = cells[1];
    const time = cells[2];
    expect(within(time).getByText(displayed, { exact: true })).toBeVisible();
    expect(time).not.toHaveTextContent('% listened');
    expect(time).not.toHaveTextContent('Track length:');
    if (fallback) {
      expect(
        within(time).getByText('Track duration', { exact: true }),
      ).toBeVisible();
    } else {
      expect(
        within(time).queryByText('Track duration', { exact: true }),
      ).not.toBeInTheDocument();
    }
    if (length === null) {
      expect(screen.queryByText(/Track length:/)).not.toBeInTheDocument();
    } else {
      expect(
        within(metadata).getByText(`Track length: ${length}`, { exact: true }),
      ).toBeVisible();
    }
    expect(fetcher).toHaveBeenCalledOnce();
  },
);

it('debounces search, aborts superseded requests, retains rows with aria-busy, never flashes 0 results, and clears immediately', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const pending: {
    url: string;
    signal?: AbortSignal;
    resolve: (res: Response) => void;
  }[] = [];
  const fetcher = vi.fn((input: string, init?: RequestInit) => {
    return new Promise<Response>((resolve) => {
      pending.push({ url: input, signal: init?.signal ?? undefined, resolve });
    });
  });
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(<Activity query="range=all" timezone="UTC" />);

  // Before first data arrives, show neutral loading label instead of "0 results".
  expect(screen.getByText('Loading results…')).toBeInTheDocument();
  expect(screen.queryByText('0 results')).not.toBeInTheDocument();
  expect(pending).toHaveLength(1);

  await act(async () => {
    pending[0].resolve(
      Response.json({
        total: 120,
        items: [{ ...observation, id: 'row-1', title: 'Initial song' }],
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText('Initial song')).toBeInTheDocument();
  expect(screen.getByText('1–50 of 120')).toBeInTheDocument();

  const input = screen.getByLabelText('Search history');
  await user.click(input);
  expect(document.activeElement).toBe(input);

  // Rapid typing should fire zero requests before 250ms.
  await user.type(input, 'F');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  await user.type(input, 'r');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  await user.type(input, 'ed');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs - 1);
  });
  expect(fetcher).toHaveBeenCalledTimes(1);

  // At 250ms, one request fires while prior rows stay mounted with aria-busy="true".
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(pending[1].url).toContain('search=Fred');
  expect(screen.getByText('Initial song')).toBeInTheDocument();
  expect(screen.getByText('Updating your listening data…')).toBeInTheDocument();
  expect(screen.getByText('1–50 of 120')).toBeInTheDocument();
  expect(screen.queryByText('0 results')).not.toBeInTheDocument();
  expect(document.querySelector('.query-results')).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(document.activeElement).toBe(input);

  // Typing a new query while the previous request is in-flight aborts it.
  await user.type(input, ' again');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(pending[1].signal?.aborted).toBe(true);
  expect(pending[2].url).toContain('search=Fred%20again');

  await act(async () => {
    pending[2].resolve(
      Response.json({
        total: 2,
        items: [{ ...observation, id: 'row-2', title: 'Delilah' }],
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText('Delilah')).toBeInTheDocument();
  expect(screen.getByText('1–2 of 2')).toBeInTheDocument();
  expect(document.querySelector('.query-results')).toHaveAttribute(
    'aria-busy',
    'false',
  );

  // Clearing the input restores the unfiltered query immediately without waiting 250ms.
  await user.clear(input);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText('Initial song')).toBeInTheDocument();
  expect(screen.getByText('1–50 of 120')).toBeInTheDocument();
});

it('keeps Activity rows mounted with aria-busy and updating status while paging', async () => {
  let resolvePage2!: (res: Response) => void;
  const fetcher = vi.fn((input: string) => {
    if (input.includes('offset=50')) {
      return new Promise<Response>((resolve) => {
        resolvePage2 = resolve;
      });
    }
    return Promise.resolve(
      Response.json({
        total: 120,
        items: [{ ...observation, id: 'p1', title: 'Page 1 song' }],
      }),
    );
  });
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(<Activity query="range=all" timezone="UTC" />);

  const user = userEvent.setup();
  await screen.findByText('Page 1 song');
  const nav = screen.getByRole('navigation', { name: 'Activity pages' });
  const scrollBox = document.querySelector('.query-results') as HTMLElement;
  const scrollIntoView = vi.fn();
  scrollBox.scrollIntoView = scrollIntoView;
  await user.click(within(nav).getByRole('button', { name: 'Next' }));
  expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });

  expect(
    await screen.findByText('Updating your listening data…'),
  ).toBeInTheDocument();
  expect(screen.getByText('Page 1 song')).toBeInTheDocument();
  expect(screen.getByText('1–50 of 120')).toBeInTheDocument();
  expect(document.querySelector('.query-results')).toHaveAttribute(
    'aria-busy',
    'true',
  );

  await act(async () => {
    resolvePage2(
      Response.json({
        total: 120,
        items: [{ ...observation, id: 'p2', title: 'Page 2 song' }],
      }),
    );
  });
  expect(await screen.findByText('Page 2 song')).toBeInTheDocument();
  expect(screen.getByText('51–100 of 120')).toBeInTheDocument();
  expect(document.querySelector('.query-results')).toHaveAttribute(
    'aria-busy',
    'false',
  );
});

it('returns to the first page whenever the search term changes, clearing included', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (input: string) => {
    const params = new URLSearchParams(input.split('?')[1]);
    const offset = Number(params.get('offset'));
    const search = params.get('search') ?? '';
    return Response.json({
      total: 200,
      items: [
        {
          ...observation,
          id: `row-${search}-${offset}`,
          title: `Row ${search || 'all'} at ${offset}`,
        },
      ],
    });
  });
  vi.stubGlobal('fetch', fetcher);
  renderWithQuery(<Activity query="range=all" timezone="UTC" />);
  await screen.findByText('Row all at 0');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByText('Row all at 50');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('Row all at 100')).toBeInTheDocument();
  expect(screen.getByText('101–150 of 200')).toBeInTheDocument();

  const input = screen.getByLabelText('Search history');
  await user.type(input, 'x');
  expect(await screen.findByText('Row x at 0')).toBeInTheDocument();
  expect(screen.getByText('1–50 of 200')).toBeInTheDocument();

  await user.clear(input);
  expect(await screen.findByText('Row all at 0')).toBeInTheDocument();
  expect(screen.getByText('1–50 of 200')).toBeInTheDocument();
  expect(
    fetcher.mock.calls.filter(([url]) => url.includes('search=x')),
  ).toHaveLength(1);
  expect(fetcher.mock.calls.at(-1)?.[0]).toContain('offset=0');
});

it('resets to the first page without a stale-offset fetch when global query changes', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (input: string) => {
    const params = new URLSearchParams(input.split('?')[1]);
    const range = params.get('range');
    const offset = Number(params.get('offset'));
    const total = range === '30d' ? 12 : 200;
    const items =
      offset < total
        ? [
            {
              ...observation,
              id: `row-${range}-${offset}`,
              title: `Row ${range} at ${offset}`,
            },
          ]
        : [];
    return Response.json({ total, offset, limit: 50, items });
  });
  vi.stubGlobal('fetch', fetcher);
  const { rerender } = renderWithQuery(
    <Activity query="range=all" timezone="UTC" />,
  );

  await screen.findByText('Row all at 0');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByText('Row all at 50');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('Row all at 100')).toBeInTheDocument();
  expect(screen.getByText('101–150 of 200')).toBeInTheDocument();

  rerender(<Activity query="range=30d" timezone="UTC" />);

  expect(await screen.findByText('Row 30d at 0')).toBeInTheDocument();
  expect(screen.getByText('1–12 of 12')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  const narrowedCalls = fetcher.mock.calls
    .map(([url]) => url)
    .filter((url) => url.includes('range=30d'));
  expect(narrowedCalls).toEqual([
    '/api/history?range=30d&offset=0&limit=50&search=',
  ]);
});

it('clamps offset to the last valid page when total shrinks under a later page', async () => {
  const user = userEvent.setup();
  let total = 200;
  let omitOffset = false;
  const fetcher = vi.fn(async (input: string) => {
    const params = new URLSearchParams(input.split('?')[1]);
    const offset = Number(params.get('offset'));
    const items =
      offset < total
        ? [
            {
              ...observation,
              id: `row-${total}-${offset}`,
              title: `Row total ${total} at ${offset}`,
            },
          ]
        : [];
    return Response.json(
      omitOffset ? { total, items } : { total, offset, limit: 50, items },
    );
  });
  vi.stubGlobal('fetch', fetcher);
  const { client } = renderWithQuery(
    <Activity query="range=all" timezone="UTC" />,
  );

  await screen.findByText('Row total 200 at 0');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await screen.findByText('Row total 200 at 50');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(await screen.findByText('Row total 200 at 100')).toBeInTheDocument();
  expect(screen.getByText('101–150 of 200')).toBeInTheDocument();

  // Shrink total to 75: offset 100 should clamp to the last valid page (offset 50).
  total = 75;
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['activity'] });
  });
  expect(await screen.findByText('Row total 75 at 50')).toBeInTheDocument();
  expect(screen.getByText('51–75 of 75')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

  // Shrink total to 10 with a mock omitting offset: offset 50 should clamp to 0.
  total = 10;
  omitOffset = true;
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['activity'] });
  });
  expect(await screen.findByText('Row total 10 at 0')).toBeInTheDocument();
  expect(screen.getByText('1–10 of 10')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
});

const renderHistory = (items: unknown[], total = items.length) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ total, items }))),
  );
  renderWithQuery(<Activity query="range=all" timezone="UTC" />, {
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
};

it('labels a listen’s source, content type and timestamp, and counts one event', async () => {
  renderHistory([observation]);
  await screen.findByRole('button', { name: 'Fixture song' });
  const cells = screen.getAllByRole('cell');
  expect(cells[0]).toHaveTextContent('Reported · millisecond precision');
  expect(cells[3]).toHaveTextContent('Recent activityMusic');
  expect(screen.getByText('1 event')).toBeInTheDocument();
});

it('shows values this client does not know instead of failing the table', async () => {
  // An archive written by a newer server can carry values the client lacks.
  renderHistory([
    {
      ...observation,
      source: 'future-source',
      content_type: 'video',
      timestamp_kind: 'started',
      precision: 'day',
    },
  ]);
  await screen.findByRole('button', { name: 'Fixture song' });
  const cells = screen.getAllByRole('cell');
  expect(cells[0]).toHaveTextContent('started · day');
  expect(cells[3]).toHaveTextContent('future-sourcevideo');
});

it('syncs debounced search to ?search= via replaceState, preserves other params, and clears ?search= when empty', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  window.history.replaceState(
    null,
    '',
    '/?tab=data&section=activity&range=12m',
  );
  const replaceSpy = vi.spyOn(window.history, 'replaceState');
  const pushSpy = vi.spyOn(window.history, 'pushState');
  const fetcher = vi.fn(async () =>
    Response.json({ total: 1, items: [observation] }),
  );
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(<Activity query="range=12m" timezone="UTC" />);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(replaceSpy).not.toHaveBeenCalled();

  const input = screen.getByLabelText('Search history');
  await user.type(input, 'radiohead');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(window.location.search).toBe(
    '?tab=data&section=activity&range=12m&search=radiohead',
  );
  expect(pushSpy).not.toHaveBeenCalled();

  await user.clear(input);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(window.location.search).toBe('?tab=data&section=activity&range=12m');
  expect(pushSpy).not.toHaveBeenCalled();
});

it('initializes search input and query from ?search= on mount', async () => {
  window.history.replaceState(
    null,
    '',
    '/?tab=data&section=activity&search=radiohead',
  );
  const fetcher = vi.fn(async () =>
    Response.json({ total: 1, items: [observation] }),
  );
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(<Activity query="range=all" timezone="UTC" />);

  expect(screen.getByLabelText('Search history')).toHaveValue('radiohead');
  await screen.findByRole('button', { name: 'Fixture song' });
  expect(fetcher).toHaveBeenCalledWith(
    '/api/history?range=all&offset=0&limit=50&search=radiohead',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
});

it('renders EmptySelectionState with recovery actions and hides empty table/pagination for zero-event global filters', async () => {
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  const onResetFilters = vi.fn();
  const onOpenData = vi.fn();
  const fetcher = vi.fn(async () => Response.json({ total: 0, items: [] }));
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(
    <Activity
      query="range=custom&from=2020-01-01&to=2020-01-31&content=music&minimum_ms=0"
      timezone="UTC"
      archive={{ first_day: '2022-11-01', last_day: '2026-11-19' }}
      recovery={{ onAllHistory, onResetFilters, onOpenData }}
    />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  expect(
    await screen.findByRole('heading', {
      name: 'No listening events in this selection',
    }),
  ).toBeVisible();
  expect(screen.getByText('0 events')).toBeVisible();
  expect(screen.getByLabelText('Search history')).toBeVisible();
  expect(
    screen.getByText(
      'Your active filters fall outside your recorded listening history.',
    ),
  ).toBeVisible();
  expect(screen.getByText('Selected period: Jan 1 – 31, 2020')).toBeVisible();
  expect(
    screen.getByText('Recorded history: Nov 1, 2022 – Nov 19, 2026'),
  ).toBeVisible();
  expect(screen.getByText('Content: Music · Count: Every event')).toBeVisible();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Previous' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Next' }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText('0 results')).not.toBeInTheDocument();

  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));
  await user.click(screen.getByRole('button', { name: 'Open your data' }));
  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(onResetFilters).toHaveBeenCalledOnce();
  expect(onOpenData).toHaveBeenCalledOnce();
});

it('renders Clear search recovery for zero-event local search, hides empty table/pagination, and clears URL search', async () => {
  const user = userEvent.setup();
  window.history.replaceState(
    null,
    '',
    '/?tab=data&section=activity&range=all&search=nonexistent',
  );
  const onAllHistory = vi.fn();
  const onResetFilters = vi.fn();
  const fetcher = vi.fn(async (input: string) => {
    const params = new URLSearchParams(input.split('?')[1]);
    if (params.get('search')) {
      return Response.json({ total: 0, items: [] });
    }
    return Response.json({ total: 1, items: [observation] });
  });
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(
    <Activity
      query="range=all"
      timezone="UTC"
      recovery={{ onAllHistory, onResetFilters }}
    />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  const emptyHeading = await screen.findByRole('heading', {
    name: 'No events match “nonexistent”',
  });
  expect(emptyHeading).toBeVisible();
  expect(screen.getByLabelText('Search history')).toHaveValue('nonexistent');
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Previous' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Switch to All history' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Reset filters' }),
  ).not.toBeInTheDocument();

  const emptySection = emptyHeading.closest('section')!;
  await user.click(
    within(emptySection).getByRole('button', { name: 'Clear search' }),
  );
  expect(screen.getByLabelText('Search history')).toHaveValue('');
  expect(window.location.search).toBe('?tab=data&section=activity&range=all');
  expect(
    await screen.findByRole('button', { name: 'Fixture song' }),
  ).toBeVisible();

  // Typing a query reveals the inline clear button, which clears and restores focus.
  const searchInput = screen.getByLabelText('Search history');
  await user.type(searchInput, 'fixture');
  const inlineClear = document.querySelector(
    'button.ui-search-clear',
  ) as HTMLButtonElement;
  expect(inlineClear).toBeVisible();
  await user.click(inlineClear);
  expect(searchInput).toHaveValue('');
  expect(searchInput).toHaveFocus();
});

it('includes secondary global filter recovery actions when zero-event local search also has narrowed filters', async () => {
  const user = userEvent.setup();
  window.history.replaceState(
    null,
    '',
    '/?tab=data&section=activity&range=custom&from=2020-01-01&to=2020-01-31&search=radiohead',
  );
  const onAllHistory = vi.fn();
  const onResetFilters = vi.fn();
  const fetcher = vi.fn(async () => Response.json({ total: 0, items: [] }));
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(
    <Activity
      query="range=custom&from=2020-01-01&to=2020-01-31"
      filters={{
        timezone: 'UTC',
        range: 'custom',
        anchor: 'latest',
        from: '2020-01-01',
        to: '2020-01-31',
        content: 'music',
        minimum_ms: 0,
      }}
      archive={{ first_day: '2022-11-01', last_day: '2026-11-19' }}
      timezone="UTC"
      recovery={{ onAllHistory, onResetFilters }}
    />,
    { defaultOptions: { queries: { retry: false, gcTime: 0 } } },
  );

  const emptyHeading = await screen.findByRole('heading', {
    name: 'No events match “radiohead”',
  });
  expect(emptyHeading).toBeVisible();
  const emptySection = emptyHeading.closest('section')!;
  expect(
    within(emptySection).getByRole('button', { name: 'Clear search' }),
  ).toBeVisible();
  await user.click(
    screen.getByRole('button', { name: 'Switch to All history' }),
  );
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));
  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(onResetFilters).toHaveBeenCalledOnce();
});

it('does not show empty recovery state while placeholder rows are retained during refetch', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  let resolveSearch!: (res: Response) => void;
  const fetcher = vi.fn((input: string) => {
    if (input.includes('search=missing')) {
      return new Promise<Response>((resolve) => {
        resolveSearch = resolve;
      });
    }
    return Promise.resolve(Response.json({ total: 1, items: [observation] }));
  });
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(<Activity query="range=all" timezone="UTC" />);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText('Fixture song')).toBeVisible();

  await user.type(screen.getByLabelText('Search history'), 'missing');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(screen.getByText('Fixture song')).toBeVisible();
  expect(document.querySelector('.query-results')).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(
    screen.queryByRole('heading', { name: /No events match/ }),
  ).not.toBeInTheDocument();

  await act(async () => {
    resolveSearch(Response.json({ total: 0, items: [] }));
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(
    screen.getByRole('heading', { name: 'No events match “missing”' }),
  ).toBeVisible();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

it('omits the header event badge during loading and request errors without data, then shows it after retry', async () => {
  const user = userEvent.setup();
  let failing = true;
  const fetcher = vi.fn(async () =>
    failing
      ? Response.json(
          { error: 'History service unavailable.' },
          { status: 500 },
        )
      : Response.json({ total: 1, items: [observation] }),
  );
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(<Activity query="range=all" timezone="UTC" />, {
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  expect(screen.queryByText('… events')).not.toBeInTheDocument();
  expect(document.querySelector('.ui-panel-heading .ui-badge')).toBeNull();

  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't load these results.History service unavailable.",
  );
  expect(screen.queryByText('… events')).not.toBeInTheDocument();
  expect(document.querySelector('.ui-panel-heading .ui-badge')).toBeNull();

  failing = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('1 event')).toBeVisible();
});

it('omits the header event badge when paused offline without data', async () => {
  const fetcher = vi.fn(async () =>
    Response.json({ total: 1, items: [observation] }),
  );
  vi.stubGlobal('fetch', fetcher);

  onlineManager.setOnline(false);
  try {
    renderWithQuery(<Activity query="range=all" timezone="UTC" />);
    expect(
      await screen.findByText('Waiting for a connection.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('… events')).not.toBeInTheDocument();
    expect(document.querySelector('.ui-panel-heading .ui-badge')).toBeNull();
  } finally {
    onlineManager.setOnline(true);
  }
});

it('omits the header event badge and hides the search field when the archive is empty', async () => {
  let resolveHistory!: (res: Response) => void;
  const fetcher = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        resolveHistory = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(<Activity query="range=all" timezone="UTC" archiveEmpty />);

  expect(
    screen.getByRole('heading', { name: 'Your archive is empty' }),
  ).toBeVisible();
  expect(screen.queryByText('… events')).not.toBeInTheDocument();
  expect(document.querySelector('.ui-panel-heading .ui-badge')).toBeNull();
  expect(screen.queryByLabelText('Search history')).not.toBeInTheDocument();

  await act(async () => {
    resolveHistory(Response.json({ total: 0, items: [] }));
  });
  expect(
    screen.getByRole('heading', { name: 'Your archive is empty' }),
  ).toBeVisible();
  expect(screen.queryByText('… events')).not.toBeInTheDocument();
  expect(document.querySelector('.ui-panel-heading .ui-badge')).toBeNull();
  expect(screen.queryByLabelText('Search history')).not.toBeInTheDocument();
});
