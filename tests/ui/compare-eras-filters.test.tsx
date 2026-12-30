import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { Explore } from '../../src/components/Explore';
import { CompareEras } from '../../src/components/explore/CompareEras';
import type { ComparePeriods } from '../../src/components/explore/discography/Liner';
import {
  filterAndSortLeaders,
  matchesLeaderFilter,
  type Leader,
} from '../../src/components/explore/compare-leaders';
import { EntityDetailsProvider } from '../../src/components/entity-details-context';
import type { RecordedSpan } from '../../src/components/filters/period-years';
import { renderWithQuery } from './fixtures/query-harness';

const ARCHIVE: RecordedSpan = {
  day: '2026-12-25',
  first_day: '2023-01-01',
  last_day: '2026-12-24',
};

const LEADERS: Leader[] = [
  {
    key: 'massive-attack',
    name: 'Massive Attack',
    earlier: 120,
    later: 0,
    change: -120,
    earlier_rank: 1,
    later_rank: null,
    music_artist: true,
  },
  {
    key: 'radiohead',
    name: 'Radiohead',
    earlier: 30,
    later: 140,
    change: 110,
    earlier_rank: 3,
    later_rank: 1,
    music_artist: true,
  },
  {
    key: 'khruangbin',
    name: 'Khruangbin',
    earlier: 90,
    later: 10,
    change: -80,
    earlier_rank: 2,
    later_rank: 4,
    music_artist: true,
  },
  {
    key: 'bicep',
    name: 'Bicep',
    earlier: 0,
    later: 75,
    change: 75,
    earlier_rank: null,
    later_rank: 2,
    music_artist: true,
  },
  {
    key: 'bjork',
    name: 'Bjork',
    earlier: 25,
    later: 25,
    change: 0,
    earlier_rank: 4,
    later_rank: 3,
    music_artist: true,
  },
];

function stubCompare({
  leaders = LEADERS,
  leadersForParams,
  chapters = [],
  relationship = {
    shared_artists: 12,
    new_artists: 8,
    past_artists: 15,
    overlap_percent: 34,
  },
}: {
  leaders?: Leader[];
  leadersForParams?: (params: URLSearchParams) => Leader[];
  chapters?: Array<{
    id: string;
    title: string;
    note: string;
    from_day: string;
    to_day: string;
  }>;
  relationship?: {
    shared_artists: number;
    new_artists: number;
    past_artists: number;
    overlap_percent: number;
  };
} = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/chapters')) {
        return Response.json({ chapters });
      }
      if (input.startsWith('/api/entity')) {
        const url = new URL(input, 'http://localhost');
        const key = url.searchParams.get('key') ?? '';
        const found = leaders.find((item) => item.key === key);
        return Response.json({
          kind: 'artist',
          key,
          name: found?.name ?? key,
          artist: found?.name ?? key,
          music_artist: true,
          events: (found?.earlier ?? 0) + (found?.later ?? 0),
          measured_ms: 600_000,
          measured_events: 10,
          first: '2025-01-01T00:00:00Z',
          last: '2026-06-01T00:00:00Z',
          tracks: [],
          albums: [],
        });
      }
      if (input.startsWith('/api/explore/compare')) {
        const params = new URLSearchParams(input.split('?')[1] ?? '');
        const resolvedLeaders = leadersForParams
          ? leadersForParams(params)
          : leaders;
        return Response.json({
          earlier: {
            from: params.get('earlier_from') ?? '2025-01-01',
            to: params.get('earlier_to') ?? '2025-12-31',
            events: 265,
            measured_ms: 3_600_000,
            measured_events: 265,
            active_days: 120,
          },
          later: {
            from: params.get('later_from') ?? '2026-01-01',
            to: params.get('later_to') ?? '2026-12-24',
            events: 250,
            measured_ms: 3_200_000,
            measured_events: 250,
            active_days: 110,
          },
          relationship,
          leaders: resolvedLeaders,
        });
      }
      return new Response('Not found', { status: 404 });
    }),
  );
}

function visibleLeaderNames(container: HTMLElement): string[] {
  return [
    ...container.querySelectorAll('.explore-leader-content .is-text'),
  ].map((node) => node.textContent ?? '');
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('compare-leaders helpers', () => {
  it('derives leader categories from earlier, later, and change fields', () => {
    expect(
      LEADERS.filter((item) => matchesLeaderFilter(item, 'all')),
    ).toHaveLength(5);
    expect(
      LEADERS.filter((item) => matchesLeaderFilter(item, 'rising')).map(
        (item) => item.name,
      ),
    ).toEqual(['Radiohead', 'Bicep']);
    expect(
      LEADERS.filter((item) => matchesLeaderFilter(item, 'falling')).map(
        (item) => item.name,
      ),
    ).toEqual(['Massive Attack', 'Khruangbin']);
    expect(
      LEADERS.filter((item) => matchesLeaderFilter(item, 'shared')).map(
        (item) => item.name,
      ),
    ).toEqual(['Radiohead', 'Khruangbin', 'Bjork']);
    expect(
      LEADERS.filter((item) => matchesLeaderFilter(item, 'new')).map(
        (item) => item.name,
      ),
    ).toEqual(['Bicep']);
    expect(
      LEADERS.filter((item) => matchesLeaderFilter(item, 'earlier_only')).map(
        (item) => item.name,
      ),
    ).toEqual(['Massive Attack']);
  });

  it('sorts leaders deterministically for every sort option', () => {
    expect(
      filterAndSortLeaders(LEADERS, 'all', 'biggest_shift').map(
        (item) => item.name,
      ),
    ).toEqual(['Massive Attack', 'Radiohead', 'Khruangbin', 'Bicep', 'Bjork']);
    expect(
      filterAndSortLeaders(LEADERS, 'all', 'most_later').map(
        (item) => item.name,
      ),
    ).toEqual(['Radiohead', 'Bicep', 'Bjork', 'Khruangbin', 'Massive Attack']);
    expect(
      filterAndSortLeaders(LEADERS, 'all', 'most_earlier').map(
        (item) => item.name,
      ),
    ).toEqual(['Massive Attack', 'Khruangbin', 'Radiohead', 'Bjork', 'Bicep']);
    expect(
      filterAndSortLeaders(LEADERS, 'all', 'biggest_rise').map(
        (item) => item.name,
      ),
    ).toEqual(['Radiohead', 'Bicep', 'Bjork', 'Khruangbin', 'Massive Attack']);
    expect(
      filterAndSortLeaders(LEADERS, 'all', 'biggest_drop').map(
        (item) => item.name,
      ),
    ).toEqual(['Massive Attack', 'Khruangbin', 'Bjork', 'Bicep', 'Radiohead']);
    expect(
      filterAndSortLeaders(LEADERS, 'all', 'name').map((item) => item.name),
    ).toEqual(['Bicep', 'Bjork', 'Khruangbin', 'Massive Attack', 'Radiohead']);
  });
});

describe('CompareEras filters, sorting, and drill-downs', () => {
  it('filters and sorts artists client-side and updates the visible count caption', async () => {
    const user = userEvent.setup();
    stubCompare();

    const { container } = renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('Artists that changed most'),
    ).toBeInTheDocument();
    expect(screen.getByText('5 top shifts')).toBeInTheDocument();
    expect(visibleLeaderNames(container)).toEqual([
      'Massive Attack',
      'Radiohead',
      'Khruangbin',
      'Bicep',
      'Bjork',
    ]);

    const filterGroup = screen.getByRole('group', {
      name: 'Filter artist shifts',
    });
    expect(filterGroup).toHaveClass('ui-chips', 'is-segmented');

    await user.click(
      within(filterGroup).getByRole('button', { name: 'Rising' }),
    );
    expect(screen.getByText('2 of 5 top shifts')).toBeInTheDocument();
    expect(visibleLeaderNames(container)).toEqual(['Radiohead', 'Bicep']);

    await user.click(
      within(filterGroup).getByRole('button', { name: 'Falling' }),
    );
    expect(screen.getByText('2 of 5 top shifts')).toBeInTheDocument();
    expect(visibleLeaderNames(container)).toEqual([
      'Massive Attack',
      'Khruangbin',
    ]);

    await user.click(
      within(filterGroup).getByRole('button', { name: 'Shared' }),
    );
    expect(screen.getByText('3 of 5 top shifts')).toBeInTheDocument();
    expect(visibleLeaderNames(container)).toEqual([
      'Radiohead',
      'Khruangbin',
      'Bjork',
    ]);

    const sortSelect = screen.getByLabelText('Sort');
    await user.selectOptions(sortSelect, 'name');
    expect(visibleLeaderNames(container)).toEqual([
      'Bjork',
      'Khruangbin',
      'Radiohead',
    ]);

    await user.selectOptions(sortSelect, 'most_earlier');
    expect(visibleLeaderNames(container)).toEqual([
      'Khruangbin',
      'Radiohead',
      'Bjork',
    ]);

    await user.click(within(filterGroup).getByRole('button', { name: 'All' }));
    expect(screen.getByText('5 top shifts')).toBeInTheDocument();
    await user.selectOptions(sortSelect, 'most_later');
    expect(visibleLeaderNames(container)).toEqual([
      'Radiohead',
      'Bicep',
      'Bjork',
      'Khruangbin',
      'Massive Attack',
    ]);
  });

  it('toggles matching filters from the interactive overlap banner counts', async () => {
    const user = userEvent.setup();
    stubCompare();

    const { container } = renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('Artists that changed most'),
    ).toBeInTheDocument();

    const sharedTrigger = screen.getByRole('button', {
      name: /12 artists appear in both selections/i,
    });
    const newTrigger = screen.getByRole('button', {
      name: /8 new in the later era/i,
    });
    const pastTrigger = screen.getByRole('button', {
      name: /15 only in the earlier era/i,
    });

    await user.click(sharedTrigger);
    expect(sharedTrigger).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Shared' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('3 of 5 top shifts')).toBeInTheDocument();
    expect(visibleLeaderNames(container)).toEqual([
      'Radiohead',
      'Khruangbin',
      'Bjork',
    ]);

    await user.click(newTrigger);
    expect(newTrigger).toHaveAttribute('aria-pressed', 'true');
    expect(sharedTrigger).toHaveAttribute('aria-pressed', 'false');
    expect(visibleLeaderNames(container)).toEqual(['Bicep']);

    await user.click(pastTrigger);
    expect(pastTrigger).toHaveAttribute('aria-pressed', 'true');
    expect(visibleLeaderNames(container)).toEqual(['Massive Attack']);

    // Clicking an active overlap trigger toggles back to All.
    await user.click(pastTrigger);
    expect(pastTrigger).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('5 top shifts')).toBeInTheDocument();
  });

  it('shows an explanatory empty state with Reset filter when no top leader matches', async () => {
    const user = userEvent.setup();
    stubCompare({
      leaders: LEADERS.filter((item) => item.earlier > 0),
      relationship: {
        shared_artists: 12,
        new_artists: 4,
        past_artists: 15,
        overlap_percent: 39,
      },
    });

    const { container } = renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('Artists that changed most'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'New in later' }));
    expect(screen.getByText('0 of 4 top shifts')).toBeInTheDocument();
    expect(
      screen.getByText(/No new in later artists in the top 4 shifts/i),
    ).toBeInTheDocument();

    const resetButton = screen.getByRole('button', { name: 'Reset filter' });
    await user.click(resetButton);

    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'All' })).toHaveFocus();
    expect(visibleLeaderNames(container)).toHaveLength(4);
  });

  it('resets Show all when the active filter changes', async () => {
    const user = userEvent.setup();
    const manyLeaders: Leader[] = Array.from({ length: 12 }, (_, idx) => ({
      key: `artist-${idx + 1}`,
      name: `Artist ${idx + 1}`,
      earlier: idx < 10 ? 20 + idx : 50,
      later: idx < 10 ? 60 + idx : 10,
      change: idx < 10 ? 40 : -40,
      earlier_rank: idx + 1,
      later_rank: idx + 1,
      music_artist: true,
    }));
    stubCompare({ leaders: manyLeaders });

    const { container } = renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('Artists that changed most'),
    ).toBeInTheDocument();
    expect(visibleLeaderNames(container)).toHaveLength(8);

    await user.click(
      screen.getByRole('button', { name: 'Show all 12 artists' }),
    );
    expect(visibleLeaderNames(container)).toHaveLength(12);

    // Changing filter resets showAll back to the 8-item slice.
    await user.click(screen.getByRole('button', { name: 'Rising' }));
    expect(visibleLeaderNames(container)).toHaveLength(8);
    expect(
      screen.getByRole('button', { name: 'Show all 10 artists' }),
    ).toBeInTheDocument();
  });

  it('opens artist details from era deck top artists and wires Open in Top lists through Explore', async () => {
    const user = userEvent.setup();
    stubCompare();
    const onFilterChapter = vi.fn();

    renderWithQuery(
      <EntityDetailsProvider
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        timezone="UTC"
      >
        <CompareEras
          active
          archive={ARCHIVE}
          query="timezone=UTC&range=all&content=music&minimum_ms=0"
          onFilterChapter={onFilterChapter}
          onArtistJourney={vi.fn()}
        />
      </EntityDetailsProvider>,
    );

    const earlierTopButton = await screen.findByRole('button', {
      name: 'Massive Attack, top artist in earlier era',
    });
    await user.click(earlierTopButton);
    const detailsDialog = await screen.findByRole('dialog', {
      name: 'Massive Attack',
    });
    expect(detailsDialog).toBeInTheDocument();
    await user.click(
      within(detailsDialog).getByRole('button', { name: 'Close details' }),
    );

    const laterTopButton = screen.getByRole('button', {
      name: 'Radiohead, top artist in later era',
    });
    await user.click(laterTopButton);
    expect(
      await screen.findByRole('dialog', { name: 'Radiohead' }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Open in Top lists for earlier era' }),
    );
    expect(onFilterChapter).toHaveBeenLastCalledWith(
      '2025-01-01',
      '2025-12-31',
    );

    await user.click(
      screen.getByRole('button', { name: 'Open in Top lists for later era' }),
    );
    expect(onFilterChapter).toHaveBeenLastCalledWith(
      '2026-01-01',
      '2026-12-24',
    );
  });

  it('passes onFilterChapter from Explore into CompareEras', async () => {
    const user = userEvent.setup();
    stubCompare();
    const onFilterChapter = vi.fn();

    renderWithQuery(
      <Explore
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        section="compare"
        month=""
        onFilterChapter={onFilterChapter}
        onSection={vi.fn()}
      />,
    );

    const openEarlier = await screen.findByRole('button', {
      name: 'Open in Top lists for earlier era',
    });
    await user.click(openEarlier);
    expect(onFilterChapter).toHaveBeenCalledWith('2025-01-01', '2025-12-31');
  });
});

function makeManyLeaders(prefix = 'Artist'): Leader[] {
  return Array.from({ length: 12 }, (_, idx) => ({
    key: `${prefix.toLowerCase()}-${idx + 1}`,
    name: `${prefix} ${String(idx + 1).padStart(2, '0')}`,
    earlier: idx < 10 ? 20 + idx : 50,
    later: idx < 10 ? 60 + idx : 10,
    change: idx < 10 ? 40 : -40,
    earlier_rank: idx + 1,
    later_rank: idx + 1,
    music_artist: true,
  }));
}

describe('CompareEras era-transition resets', () => {
  const CHAPTERS = [
    {
      id: 'ch-college',
      title: 'College years',
      note: '',
      from_day: '2023-09-01',
      to_day: '2024-05-31',
    },
    {
      id: 'ch-new-job',
      title: 'New job',
      note: '',
      from_day: '2025-02-01',
      to_day: '2026-08-31',
    },
  ];

  async function applyRisingExpandedAndNameSort(
    user: ReturnType<typeof userEvent.setup>,
    container: HTMLElement,
  ) {
    const filterGroup = screen.getByRole('group', {
      name: 'Filter artist shifts',
    });
    await user.click(
      within(filterGroup).getByRole('button', { name: 'Rising' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Show all 10 artists' }),
    );
    await user.selectOptions(screen.getByLabelText('Sort'), 'name');

    expect(
      within(filterGroup).getByRole('button', { name: 'Rising' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(visibleLeaderNames(container)).toHaveLength(10);
    expect(screen.getByLabelText('Sort')).toHaveValue('name');
  }

  function expectResetWithSortPreserved(container: HTMLElement) {
    const filterGroup = screen.getByRole('group', {
      name: 'Filter artist shifts',
    });
    expect(
      within(filterGroup).getByRole('button', { name: 'All' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(filterGroup).getByRole('button', { name: 'Rising' }),
    ).toHaveAttribute('aria-pressed', 'false');
    expect(visibleLeaderNames(container)).toHaveLength(8);
    expect(
      screen.getByRole('button', { name: 'Show all 12 artists' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Sort')).toHaveValue('name');
  }

  it('resets leaderFilter and showAll on quick presets, deck presets, date edits, and Swap dates while preserving leaderSort', async () => {
    const user = userEvent.setup();
    stubCompare({ leaders: makeManyLeaders(), chapters: CHAPTERS });

    const { container } = renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('Artists that changed most'),
    ).toBeInTheDocument();

    // 1. Quick era preset chip resets filter and showAll, preserves sort.
    await applyRisingExpandedAndNameSort(user, container);
    await user.click(
      screen.getByRole('button', { name: 'First year vs latest' }),
    );
    await screen.findByText('EARLIER · 2023 · 2023-01-01 to 2023-12-31');
    expectResetWithSortPreserved(container);

    // 2. Deck year preset resets filter and showAll, preserves sort.
    await applyRisingExpandedAndNameSort(user, container);
    const earlierDeck = screen.getByRole('group', { name: 'Earlier era' });
    const earlierPreset = within(earlierDeck).getByLabelText('Preset');
    await user.selectOptions(earlierPreset, 'year:2024');
    await screen.findByText('EARLIER · 2024 · 2024-01-01 to 2024-12-31');
    expectResetWithSortPreserved(container);

    // 3. Deck chapter preset resets filter and showAll, preserves sort.
    await applyRisingExpandedAndNameSort(user, container);
    await within(earlierDeck).findByRole('option', { name: 'College years' });
    await user.selectOptions(earlierPreset, 'chapter:ch-college');
    await screen.findByText(
      'EARLIER · College years · 2023-09-01 to 2024-05-31',
    );
    expectResetWithSortPreserved(container);

    // 4. Valid date edit committed via Enter resets filter and showAll, preserves sort.
    await applyRisingExpandedAndNameSort(user, container);
    const earlierThrough = within(earlierDeck).getByLabelText('Through');
    fireEvent.change(earlierThrough, { target: { value: '2024-04-30' } });
    fireEvent.keyDown(earlierThrough, { key: 'Enter' });
    await screen.findByText('EARLIER · 2023-09-01 to 2024-04-30');
    expectResetWithSortPreserved(container);

    // 5. Inverted draft keeps filter and showAll, then Swap dates commits a new era and resets them.
    await applyRisingExpandedAndNameSort(user, container);
    fireEvent.change(earlierThrough, { target: { value: '2023-01-15' } });
    expect(within(earlierDeck).getByRole('alert')).toBeInTheDocument();
    expect(visibleLeaderNames(container)).toHaveLength(10);
    expect(
      within(
        screen.getByRole('group', { name: 'Filter artist shifts' }),
      ).getByRole('button', { name: 'Rising' }),
    ).toHaveAttribute('aria-pressed', 'true');

    await user.click(
      within(earlierDeck).getByRole('button', { name: 'Swap dates' }),
    );
    await screen.findByText('EARLIER · 2023-01-15 to 2023-09-01');
    expectResetWithSortPreserved(container);
  });

  it('keeps leaderFilter and showAll unchanged on incomplete drafts, Swap sides, and re-selecting the committed preset', async () => {
    const user = userEvent.setup();
    stubCompare({ leaders: makeManyLeaders(), chapters: CHAPTERS });

    const { container } = renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('Artists that changed most'),
    ).toBeInTheDocument();

    await applyRisingExpandedAndNameSort(user, container);
    const filterGroup = screen.getByRole('group', {
      name: 'Filter artist shifts',
    });

    // Incomplete date draft does not reset filter or expansion.
    const earlierDeck = screen.getByRole('group', { name: 'Earlier era' });
    const earlierFrom = within(earlierDeck).getByLabelText('From');
    fireEvent.change(earlierFrom, { target: { value: '' } });
    expect(within(earlierDeck).getByRole('alert')).toBeInTheDocument();
    expect(
      within(filterGroup).getByRole('button', { name: 'Rising' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(visibleLeaderNames(container)).toHaveLength(10);

    // Restore valid committed value via quick preset chip for the already-committed pair.
    await user.click(screen.getByRole('button', { name: 'This year vs last' }));
    expect(
      within(filterGroup).getByRole('button', { name: 'Rising' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(visibleLeaderNames(container)).toHaveLength(10);

    // Swap sides toggles visual deck order without resetting filter or expansion.
    await user.click(screen.getByRole('button', { name: 'Swap sides' }));
    expect(screen.getByRole('button', { name: 'Swap sides' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      within(filterGroup).getByRole('button', { name: 'Rising' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(visibleLeaderNames(container)).toHaveLength(10);
    expect(screen.getByLabelText('Sort')).toHaveValue('name');
  });

  it('resets leaderFilter and showAll on seed prop changes and preserves them on no-op seed updates', async () => {
    const user = userEvent.setup();
    stubCompare({ leaders: makeManyLeaders() });

    const initialSeed: ComparePeriods = {
      earlier_from: '2024-01-01',
      earlier_to: '2024-12-31',
      later_from: '2025-01-01',
      later_to: '2025-12-31',
    };
    const nextSeed: ComparePeriods = {
      earlier_from: '2023-01-01',
      earlier_to: '2023-12-31',
      later_from: '2026-01-01',
      later_to: '2026-12-24',
    };

    const { container, rerender } = renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        seed={initialSeed}
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('EARLIER · 2024 · 2024-01-01 to 2024-12-31'),
    ).toBeInTheDocument();

    await applyRisingExpandedAndNameSort(user, container);

    // Passing a new object reference with identical dates is a no-op.
    rerender(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        seed={{ ...initialSeed }}
        onArtistJourney={vi.fn()}
      />,
    );
    expect(
      within(
        screen.getByRole('group', { name: 'Filter artist shifts' }),
      ).getByRole('button', { name: 'Rising' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(visibleLeaderNames(container)).toHaveLength(10);

    // Passing a different valid seed resets leaderFilter and showAll, preserving leaderSort.
    rerender(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        seed={nextSeed}
        onArtistJourney={vi.fn()}
      />,
    );
    expect(
      await screen.findByText('EARLIER · 2023 · 2023-01-01 to 2023-12-31'),
    ).toBeInTheDocument();
    expectResetWithSortPreserved(container);
  });

  it('resets leaderFilter and showAll on popstate URL navigation to a different era pair and ignores same-era popstate', async () => {
    const user = userEvent.setup();
    stubCompare({ leaders: makeManyLeaders() });

    const { container } = renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('EARLIER · 2025 · 2025-01-01 to 2025-12-31'),
    ).toBeInTheDocument();

    await applyRisingExpandedAndNameSort(user, container);

    // popstate with the same committed periods leaves filter and expansion intact.
    window.history.replaceState(
      null,
      '',
      '?earlier_from=2025-01-01&earlier_to=2025-12-31&later_from=2026-01-01&later_to=2026-12-24',
    );
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(
      within(
        screen.getByRole('group', { name: 'Filter artist shifts' }),
      ).getByRole('button', { name: 'Rising' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(visibleLeaderNames(container)).toHaveLength(10);

    // popstate with a different period pair resets leaderFilter and showAll, preserving leaderSort.
    window.history.replaceState(
      null,
      '',
      '?earlier_from=2023-01-01&earlier_to=2023-12-31&later_from=2024-01-01&later_to=2024-12-31',
    );
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(
      await screen.findByText('EARLIER · 2023 · 2023-01-01 to 2023-12-31'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expectResetWithSortPreserved(container);
    });
  });

  it('avoids an unexpected empty state when switching eras after filtering to New in later', async () => {
    const user = userEvent.setup();
    const eraTwoLeaders = LEADERS.filter((item) => item.earlier > 0);
    stubCompare({
      leadersForParams: (params) =>
        params.get('earlier_from') === '2023-01-01' ? eraTwoLeaders : LEADERS,
    });

    const { container } = renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('Artists that changed most'),
    ).toBeInTheDocument();

    // Filter to New in later (matches Bicep in the initial era).
    await user.click(screen.getByRole('button', { name: 'New in later' }));
    expect(visibleLeaderNames(container)).toEqual(['Bicep']);

    // Switch to First year vs latest, whose leaders have no New in later artists.
    await user.click(
      screen.getByRole('button', { name: 'First year vs latest' }),
    );
    await screen.findByText('EARLIER · 2023 · 2023-01-01 to 2023-12-31');

    // Filter resets to All and displays the new era's leaders instead of an empty state.
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      screen.queryByText(/No new in later artists/i),
    ).not.toBeInTheDocument();
    expect(screen.getByText('4 top shifts')).toBeInTheDocument();
    expect(visibleLeaderNames(container)).toEqual([
      'Massive Attack',
      'Radiohead',
      'Khruangbin',
      'Bjork',
    ]);
  });
});
