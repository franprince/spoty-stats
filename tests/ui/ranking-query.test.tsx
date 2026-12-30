import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import {
  pageSize,
  searchDelayMs,
  useRankingPeriod,
  useRankingQuery,
  type RankingQueryPage,
} from '../../src/components/favorites/ranking-query';
import {
  RankingPagination,
  RankingSearchField,
} from '../../src/components/favorites/RankingControls';
import {
  rankingSearchLimit,
  type RankingKind,
  type RankingSort,
} from '../../src/shared/rankings';
import { renderWithQuery } from './fixtures/query-harness';

interface TestPage extends RankingQueryPage {
  label: string;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Harness({
  kind,
  query = 'timezone=UTC',
  shouldFetch,
  sort,
  scrollIntoView,
}: {
  kind: RankingKind;
  query?: string;
  shouldFetch?: (params: {
    offset: number;
    term: string;
    sort: RankingSort;
  }) => boolean;
  sort?: RankingSort;
  scrollIntoView?: (options?: ScrollIntoViewOptions) => void;
}) {
  const {
    search,
    term,
    offset,
    onSearchChange,
    rankings,
    loaded,
    tableRef,
    go,
  } = useRankingQuery<TestPage>(kind, query, shouldFetch, sort);
  const attachRef = (node: HTMLDivElement | null) => {
    tableRef.current = node;
    if (node && scrollIntoView) {
      node.scrollIntoView = scrollIntoView;
    }
  };
  return (
    <div>
      <RankingSearchField
        label="Search rankings"
        placeholder="Type to filter"
        value={search}
        onChange={onSearchChange}
      />
      <output data-testid="state">
        {JSON.stringify({
          search,
          term,
          offset,
          label: rankings.data?.label ?? null,
          loadedLabel: loaded?.label ?? null,
          placeholder: rankings.isPlaceholderData,
        })}
      </output>
      <div ref={attachRef} data-testid="table" />
      <RankingPagination
        offset={offset}
        total={rankings.data?.total ?? null}
        onPageChange={go}
      />
    </div>
  );
}

const readState = () =>
  JSON.parse(screen.getByTestId('state').textContent || '{}') as {
    search: string;
    term: string;
    offset: number;
    label: string | null;
    loadedLabel: string | null;
    placeholder: boolean;
  };

const requests = (mock: ReturnType<typeof vi.fn>) =>
  mock.mock.calls.map(
    ([input]) => new URL(input as string, 'http://local').searchParams,
  );

it('debounces search by 250 ms into one offset-0 request and clears immediately on empty or whitespace input', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://local');
    const kind = url.searchParams.get('kind') as RankingKind;
    const offset = Number(url.searchParams.get('offset'));
    const search = url.searchParams.get('search') ?? '';
    return Response.json({
      kind,
      total: 130,
      offset,
      label: `${kind}:${offset}:${search}`,
    });
  });
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(<Harness kind="tracks" />);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(readState().loadedLabel).toBe('tracks:0:');
  expect(fetcher).toHaveBeenCalledTimes(1);

  // Move to page 2 before typing.
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(readState().offset).toBe(pageSize);
  expect(fetcher).toHaveBeenCalledTimes(2);

  // Rapid typing should not trigger a fetch before searchDelayMs (250 ms).
  const input = screen.getByLabelText('Search rankings');
  fireEvent.change(input, { target: { value: '  ro' } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs - 50);
  });
  fireEvent.change(input, { target: { value: '  rock  ' } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs - 1);
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(readState().term).toBe('');

  // Once 250 ms elapses, one trimmed request fires at offset 0.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(readState().term).toBe('rock');
  expect(readState().offset).toBe(0);
  expect(requests(fetcher).at(-1)?.get('search')).toBe('rock');
  expect(requests(fetcher).at(-1)?.get('offset')).toBe('0');
  expect(requests(fetcher).at(-1)?.get('limit')).toBe(String(pageSize));

  // Move to page 2 of search results, then clear with whitespace: resets immediately without waiting 250 ms.
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(readState().offset).toBe(pageSize);

  fireEvent.change(input, { target: { value: '   ' } });
  expect(readState().term).toBe('');
  expect(readState().offset).toBe(0);

  // Clearing to empty string also resets immediately.
  fireEvent.change(input, { target: { value: 'jazz' } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(readState().term).toBe('jazz');
  fireEvent.change(input, { target: { value: '' } });
  expect(readState().term).toBe('');
  expect(readState().offset).toBe(0);
});

it('clamps out-of-range offsets when the result count shrinks', async () => {
  const user = userEvent.setup();
  let total = 130;
  const fetcher = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://local');
    const kind = url.searchParams.get('kind') as RankingKind;
    const offset = Number(url.searchParams.get('offset'));
    return Response.json({
      kind,
      total,
      offset,
      label: `${kind}:${offset}:${total}`,
    });
  });
  vi.stubGlobal('fetch', fetcher);

  const { client } = renderWithQuery(<Harness kind="tracks" />);

  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:0:130'));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() => expect(readState().offset).toBe(100));

  // Shrink dataset to 60 items -> offset 100 clamps to 50.
  total = 60;
  await client.invalidateQueries({ queryKey: ['rankings'] });
  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:50:60'));
  expect(readState().offset).toBe(50);

  // Shrink dataset to 0 items -> offset 50 clamps to 0.
  total = 0;
  await client.invalidateQueries({ queryKey: ['rankings'] });
  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:0:0'));
  expect(readState().offset).toBe(0);
});

it('resets offset to 0 on kind switch and never retains placeholder data from the previous kind', async () => {
  const user = userEvent.setup();
  let releaseArtists = () => {};
  const holdArtists = new Promise<void>((resolve) => {
    releaseArtists = resolve;
  });
  const fetcher = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://local');
    const kind = url.searchParams.get('kind') as RankingKind;
    const offset = Number(url.searchParams.get('offset'));
    if (kind === 'artists') await holdArtists;
    return Response.json({
      kind,
      total: 130,
      offset,
      label: `${kind}:${offset}`,
    });
  });
  vi.stubGlobal('fetch', fetcher);

  const { rerender } = renderWithQuery(<Harness kind="tracks" />);

  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:0'));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:50'));
  expect(readState().offset).toBe(50);

  // Switch kind without unmounting: offset resets immediately and previous kind's data is not kept.
  rerender(<Harness kind="artists" />);
  expect(readState().offset).toBe(0);
  expect(readState().label).toBeNull();
  expect(requests(fetcher).at(-1)?.get('kind')).toBe('artists');
  expect(requests(fetcher).at(-1)?.get('offset')).toBe('0');

  releaseArtists();
  await waitFor(() => expect(readState().loadedLabel).toBe('artists:0'));
});

const sortFetcher = (holdMeasured?: Promise<void>) =>
  vi.fn(async (input: string) => {
    const { searchParams } = new URL(input, 'http://local');
    const kind = searchParams.get('kind') as RankingKind;
    const sort = searchParams.get('sort') ?? 'events';
    const offset = Number(searchParams.get('offset'));
    if (sort === 'measured_time' && holdMeasured) await holdMeasured;
    return Response.json({
      kind,
      total: 130,
      offset,
      label: `${kind}:${sort}:${offset}`,
    });
  });

it('resets offset to 0 on sort switch and never retains placeholder data from the previous measure', async () => {
  const user = userEvent.setup();
  let releaseMeasured = () => {};
  const holdMeasured = new Promise<void>((r) => (releaseMeasured = r));
  const fetcher = sortFetcher(holdMeasured);
  vi.stubGlobal('fetch', fetcher);

  const { rerender } = renderWithQuery(<Harness kind="tracks" sort="events" />);

  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:events:0'));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:events:50'));
  expect(readState().offset).toBe(50);

  // Switch sort without unmounting: offset resets immediately and previous measure's rows are not kept.
  rerender(<Harness kind="tracks" sort="measured_time" />);
  expect(readState().offset).toBe(0);
  expect(readState().label).toBeNull();
  expect(readState().placeholder).toBe(false);
  expect(requests(fetcher).at(-1)?.get('kind')).toBe('tracks');
  expect(requests(fetcher).at(-1)?.get('sort')).toBe('measured_time');
  expect(requests(fetcher).at(-1)?.get('offset')).toBe('0');

  releaseMeasured();
  await waitFor(() =>
    expect(readState().loadedLabel).toBe('tracks:measured_time:0'),
  );
});

it('stays on page 1 when switching sort away and back after advancing pages', async () => {
  const user = userEvent.setup();
  vi.stubGlobal('fetch', sortFetcher());

  const { rerender } = renderWithQuery(<Harness kind="tracks" sort="events" />);

  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:events:0'));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:events:50'));
  expect(readState().offset).toBe(50);

  // Switch measure to measured_time -> resets to page 1.
  rerender(<Harness kind="tracks" sort="measured_time" />);
  expect(readState().offset).toBe(0);
  await waitFor(() =>
    expect(readState().loadedLabel).toBe('tracks:measured_time:0'),
  );

  // Switch measure back to events -> must stay on page 1, not restore page 2.
  rerender(<Harness kind="tracks" sort="events" />);
  expect(readState().offset).toBe(0);
  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:events:0'));
});

it('resets pagination, preserves search, and discards placeholder data when query changes without unmounting', async () => {
  const user = userEvent.setup();
  let releasePage2 = () => {};
  const holdPage2 = new Promise<void>((r) => (releasePage2 = r));
  let release28d = () => {};
  const hold28d = new Promise<void>((r) => (release28d = r));
  const fetcher = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://local');
    const kind = url.searchParams.get('kind') as RankingKind;
    const offset = Number(url.searchParams.get('offset'));
    const search = url.searchParams.get('search') ?? '';
    const range = url.searchParams.get('range') ?? 'all';
    if (range === 'all' && offset === pageSize) await holdPage2;
    if (range === '28d') await hold28d;
    return Response.json({
      kind,
      total: 130,
      offset,
      label: `${range}:${offset}:${search}`,
    });
  });
  vi.stubGlobal('fetch', fetcher);

  const { rerender } = renderWithQuery(
    <Harness kind="tracks" query="timezone=UTC&range=all" />,
  );

  await waitFor(() => expect(readState().loadedLabel).toBe('all:0:'));
  await user.type(screen.getByLabelText('Search rankings'), 'rock');
  await waitFor(() => expect(readState().loadedLabel).toBe('all:0:rock'));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(readState().offset).toBe(pageSize);
  expect(readState().label).toBe('all:0:rock');
  expect(readState().placeholder).toBe(true);
  releasePage2();
  await waitFor(() => expect(readState().loadedLabel).toBe('all:50:rock'));
  expect(new URLSearchParams(window.location.search).get('search')).toBe(
    'rock',
  );

  rerender(<Harness kind="tracks" query="timezone=UTC&range=28d" />);

  expect(readState().offset).toBe(0);
  expect(readState().search).toBe('rock');
  expect(readState().term).toBe('rock');
  expect(readState().label).toBeNull();
  expect(readState().placeholder).toBe(false);
  expect(new URLSearchParams(window.location.search).get('search')).toBe(
    'rock',
  );
  release28d();
  await waitFor(() => expect(readState().loadedLabel).toBe('28d:0:rock'));
});

it('scrolls the table ref to start when paging with go()', async () => {
  const user = userEvent.setup();
  const scrollIntoView = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://local');
      return Response.json({
        kind: url.searchParams.get('kind') as RankingKind,
        total: 130,
        offset: Number(url.searchParams.get('offset')),
        label: 'ok',
      });
    }),
  );

  renderWithQuery(<Harness kind="tracks" scrollIntoView={scrollIntoView} />);

  await waitFor(() => expect(readState().loadedLabel).toBe('ok'));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
});

it('renders RankingPagination for nullable totals, multi-page totals, and hides single-page totals', async () => {
  const user = userEvent.setup();
  const onPageChange = vi.fn();

  // Nullable total (report-seeded albums before total arrives)
  const { rerender } = render(
    <RankingPagination offset={0} total={null} onPageChange={onPageChange} />,
  );
  expect(
    screen.getByRole('navigation', { name: 'Ranking pages' }),
  ).toBeInTheDocument();
  expect(screen.getByText('1–50')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(onPageChange).toHaveBeenCalledWith(50);

  // Single-page total hides pagination
  rerender(
    <RankingPagination
      offset={0}
      total={pageSize}
      onPageChange={onPageChange}
    />,
  );
  expect(
    screen.queryByRole('navigation', { name: 'Ranking pages' }),
  ).not.toBeInTheDocument();

  // Last page disables Next and clamps end to total
  rerender(
    <RankingPagination offset={100} total={130} onPageChange={onPageChange} />,
  );
  expect(screen.getByText('101–130 of 130')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Previous' }));
  expect(onPageChange).toHaveBeenLastCalledWith(50);
});

it('renders RankingSearchField with accessible markup, maxLength, and onChange', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  const { container } = render(
    <RankingSearchField
      label="Search genres"
      placeholder="Genre name"
      value="rock"
      onChange={onChange}
    />,
  );
  const wrapper = container.querySelector('div.ui-search');
  expect(wrapper).toBeInTheDocument();
  const label = wrapper?.querySelector('label');
  expect(label).toBeInTheDocument();
  expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  const input = screen.getByLabelText('Search genres');
  expect(label).toHaveAttribute('for', input.id);
  expect(label?.querySelector('button')).toBeNull();
  expect(input).toHaveAttribute('maxlength', String(rankingSearchLimit));
  expect(input).toHaveAttribute('placeholder', 'Genre name');
  expect(input).toHaveValue('rock');
  fireEvent.change(input, { target: { value: 'jazz' } });
  expect(onChange).toHaveBeenCalledWith('jazz');

  const clearBtn = screen.getByRole('button', { name: 'Clear search' });
  expect(clearBtn).toHaveClass('ui-search-clear');
  await user.click(clearBtn);
  expect(onChange).toHaveBeenLastCalledWith('');
  expect(input).toHaveFocus();
});

it('skips fetching when shouldFetch returns false and fetches when offset or term enables it', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://local');
    const kind = url.searchParams.get('kind') as RankingKind;
    const offset = Number(url.searchParams.get('offset'));
    const search = url.searchParams.get('search') ?? '';
    return Response.json({
      kind,
      total: 130,
      offset,
      label: `${kind}:${offset}:${search}`,
    });
  });
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(
    <Harness
      kind="tracks"
      shouldFetch={({ offset, term }) => Boolean(term) || offset >= 100}
    />,
  );

  // Page 1 (offset 0, empty term) is guarded off.
  expect(fetcher).not.toHaveBeenCalled();
  expect(readState().loadedLabel).toBeNull();

  // Typing a search term enables fetching after debounce.
  await user.type(screen.getByLabelText('Search rankings'), 'rock');
  await waitFor(() => expect(readState().loadedLabel).toBe('tracks:0:rock'));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(requests(fetcher)[0].get('search')).toBe('rock');
  expect(requests(fetcher)[0].get('offset')).toBe('0');

  // Clearing search returns to offset 0, empty term: guarded off again.
  await user.clear(screen.getByLabelText('Search rankings'));
  expect(readState().term).toBe('');
  expect(readState().offset).toBe(0);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('initializes search from the URL, syncs debounced edits with replaceState, and reacts to popstate', async () => {
  vi.useFakeTimers();
  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&kind=tracks&search=radiohead',
  );
  const replaceSpy = vi.spyOn(window.history, 'replaceState');
  const fetcher = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://local');
    return Response.json({
      kind: url.searchParams.get('kind') as RankingKind,
      total: 130,
      offset: Number(url.searchParams.get('offset')),
      label: `${url.searchParams.get('search') ?? ''}:${url.searchParams.get('offset')}`,
    });
  });
  vi.stubGlobal('fetch', fetcher);

  renderWithQuery(<Harness kind="tracks" />);

  expect(screen.getByLabelText('Search rankings')).toHaveValue('radiohead');
  expect(readState().term).toBe('radiohead');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(readState().loadedLabel).toBe('radiohead:0');
  expect(requests(fetcher)[0].get('search')).toBe('radiohead');

  // Debounced edit updates ?search= via replaceState.
  replaceSpy.mockClear();
  fireEvent.change(screen.getByLabelText('Search rankings'), {
    target: { value: 'portishead' },
  });
  expect(replaceSpy).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&kind=tracks&search=portishead',
  );
  expect(replaceSpy).toHaveBeenCalledTimes(1);

  // Move to page 2, then simulate browser Back via popstate.
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(readState().offset).toBe(pageSize);

  window.history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&kind=tracks&search=bjork',
  );
  await act(async () => {
    window.dispatchEvent(new PopStateEvent('popstate'));
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByLabelText('Search rankings')).toHaveValue('bjork');
  expect(readState().term).toBe('bjork');
  expect(readState().offset).toBe(0);
  expect(readState().loadedLabel).toBe('bjork:0');

  replaceSpy.mockRestore();
});

it('useRankingPeriod prefers the newest active valid page over an inactive invalidated cached page', async () => {
  let period = { from: '2026-05-05', to: '2026-06-01' };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const url = new URL(input, 'http://local');
      return Response.json({
        kind: url.searchParams.get('kind') as RankingKind,
        total: 10,
        offset: 0,
        label: `${url.searchParams.get('kind')}:${period.to}`,
        period,
      });
    }),
  );
  function PeriodHarness({ kind }: { kind: RankingKind }) {
    const { loaded } = useRankingQuery<TestPage>(
      kind,
      'range=28d&timezone=UTC',
    );
    const resolved = useRankingPeriod('range=28d&timezone=UTC', true);
    return (
      <output data-testid="period">
        {JSON.stringify({ loaded: loaded?.label ?? null, resolved })}
      </output>
    );
  }
  const { client, rerender } = renderWithQuery(<PeriodHarness kind="tracks" />);
  await waitFor(() =>
    expect(
      JSON.parse(screen.getByTestId('period').textContent || '{}'),
    ).toEqual({ loaded: 'tracks:2026-06-01', resolved: period }),
  );
  rerender(<PeriodHarness kind="artists" />);
  await waitFor(() =>
    expect(
      JSON.parse(screen.getByTestId('period').textContent || '{}').loaded,
    ).toBe('artists:2026-06-01'),
  );
  period = { from: '2026-05-06', to: '2026-06-02' };
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['rankings'] });
  });
  await waitFor(() =>
    expect(
      JSON.parse(screen.getByTestId('period').textContent || '{}'),
    ).toEqual({ loaded: 'artists:2026-06-02', resolved: period }),
  );
});
