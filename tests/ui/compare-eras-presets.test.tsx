import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { CompareEras } from '../../src/components/explore/CompareEras';
import type { RecordedSpan } from '../../src/components/filters/period-years';
import type { ComparePeriods } from '../../src/components/explore/discography/Liner';
import { renderWithQuery } from './fixtures/query-harness';

const ARCHIVE: RecordedSpan = {
  day: '2026-12-25',
  first_day: '2023-03-10',
  last_day: '2026-12-24',
};

const CHAPTERS = [
  {
    id: 'ch-new-job',
    title: 'New job',
    note: 'Commuting every morning',
    from_day: '2025-02-01',
    to_day: '2026-08-31',
  },
  {
    id: 'ch-college',
    title: 'College years',
    note: 'Late night study playlists',
    from_day: '2023-09-01',
    to_day: '2024-05-31',
  },
  {
    id: 'ch-summer',
    title: 'First summer',
    note: '',
    from_day: '2023-04-01',
    to_day: '2023-08-31',
  },
];

function makeCompareResponse(params: URLSearchParams) {
  return {
    earlier: {
      from: params.get('earlier_from') ?? '2025-01-01',
      to: params.get('earlier_to') ?? '2025-12-31',
      events: 1200,
      measured_ms: 3_600_000,
      measured_events: 1000,
      active_days: 220,
    },
    later: {
      from: params.get('later_from') ?? '2026-01-01',
      to: params.get('later_to') ?? '2026-12-24',
      events: 1450,
      measured_ms: 4_200_000,
      measured_events: 1200,
      active_days: 240,
    },
    relationship: {
      shared_artists: 12,
      new_artists: 8,
      past_artists: 6,
      overlap_percent: 46,
    },
    leaders: [
      {
        key: 'artist-a',
        name: 'Artist A',
        earlier: 120,
        later: 180,
        change: 60,
        earlier_rank: 1,
        later_rank: 1,
        music_artist: true,
      },
    ],
  };
}

function stubCompareFetch({
  chapters = CHAPTERS,
  failChapters = false,
}: {
  chapters?: typeof CHAPTERS;
  failChapters?: boolean;
} = {}) {
  const compareRequests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.startsWith('/api/chapters')) {
        if (failChapters) {
          return new Response('Internal error', { status: 500 });
        }
        return Response.json({ chapters });
      }
      if (input.startsWith('/api/explore/compare')) {
        compareRequests.push(input);
        const params = new URLSearchParams(input.split('?')[1] ?? '');
        return Response.json(makeCompareResponse(params));
      }
      return new Response('Not found', { status: 404 });
    }),
  );
  return compareRequests;
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('CompareEras year and chapter presets', () => {
  it('selects calendar years per deck, clamps in-progress year end, syncs URL, and updates readout', async () => {
    const user = userEvent.setup();
    const compareRequests = stubCompareFetch();
    const onPeriodsChange = vi.fn<(periods: ComparePeriods) => void>();

    renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onPeriodsChange={onPeriodsChange}
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('EARLIER · 2025 · 2025-01-01 to 2025-12-31'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('LATER · 2026 · 2026-01-01 to 2026-12-24'),
    ).toBeInTheDocument();

    const earlierDeck = screen.getByRole('group', { name: 'Earlier era' });
    const laterDeck = screen.getByRole('group', { name: 'Later era' });
    const earlierPreset = within(earlierDeck).getByLabelText('Preset');
    const laterPreset = within(laterDeck).getByLabelText('Preset');

    expect(earlierPreset).toHaveValue('year:2025');
    expect(laterPreset).toHaveValue('year:2026');

    // Select 2023 in Earlier era and 2024 in Later era.
    await user.selectOptions(earlierPreset, 'year:2023');
    expect(within(earlierDeck).getByLabelText('From')).toHaveValue(
      '2023-01-01',
    );
    expect(within(earlierDeck).getByLabelText('Through')).toHaveValue(
      '2023-12-31',
    );
    expect(onPeriodsChange).toHaveBeenLastCalledWith({
      earlier_from: '2023-01-01',
      earlier_to: '2023-12-31',
      later_from: '2026-01-01',
      later_to: '2026-12-24',
    });

    await user.selectOptions(laterPreset, 'year:2024');
    expect(within(laterDeck).getByLabelText('From')).toHaveValue('2024-01-01');
    expect(within(laterDeck).getByLabelText('Through')).toHaveValue(
      '2024-12-31',
    );
    expect(
      await screen.findByText('EARLIER · 2023 · 2023-01-01 to 2023-12-31'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('LATER · 2024 · 2024-01-01 to 2024-12-31'),
    ).toBeInTheDocument();

    // Selecting the in-progress 2026 year clamps Through to archive.last_day.
    await user.selectOptions(laterPreset, 'year:2026');
    expect(within(laterDeck).getByLabelText('From')).toHaveValue('2026-01-01');
    expect(within(laterDeck).getByLabelText('Through')).toHaveValue(
      '2026-12-24',
    );
    await waitFor(() =>
      expect(
        compareRequests.some(
          (url) =>
            url.includes('earlier_from=2023-01-01') &&
            url.includes('later_from=2026-01-01') &&
            url.includes('later_to=2026-12-24'),
        ),
      ).toBe(true),
    );
  });

  it('selects saved life chapters per deck and shows chapter titles in deck readouts', async () => {
    const user = userEvent.setup();
    stubCompareFetch();

    renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    const earlierDeck = screen.getByRole('group', { name: 'Earlier era' });
    const laterDeck = screen.getByRole('group', { name: 'Later era' });
    const earlierPreset = within(earlierDeck).getByLabelText('Preset');
    const laterPreset = within(laterDeck).getByLabelText('Preset');

    // Wait for chapters optgroup to load from /api/chapters.
    await within(earlierDeck).findByRole('option', { name: 'College years' });

    await user.selectOptions(earlierPreset, 'chapter:ch-college');
    await user.selectOptions(laterPreset, 'chapter:ch-new-job');

    expect(within(earlierDeck).getByLabelText('From')).toHaveValue(
      '2023-09-01',
    );
    expect(within(earlierDeck).getByLabelText('Through')).toHaveValue(
      '2024-05-31',
    );
    expect(within(laterDeck).getByLabelText('From')).toHaveValue('2025-02-01');
    expect(within(laterDeck).getByLabelText('Through')).toHaveValue(
      '2026-08-31',
    );

    expect(
      await screen.findByText(
        'EARLIER · College years · 2023-09-01 to 2024-05-31',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('LATER · New job · 2025-02-01 to 2026-08-31'),
    ).toBeInTheDocument();

    // URL query parameters sync via writeUrlCompare when onPeriodsChange is omitted.
    const url = new URL(window.location.href);
    expect(url.searchParams.get('earlier_from')).toBe('2023-09-01');
    expect(url.searchParams.get('earlier_to')).toBe('2024-05-31');
    expect(url.searchParams.get('later_from')).toBe('2025-02-01');
    expect(url.searchParams.get('later_to')).toBe('2026-08-31');
  });

  it('switches quick pair chips atomically and reflects aria-pressed state', async () => {
    const user = userEvent.setup();
    stubCompareFetch();

    renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    const presetsGroup = await screen.findByRole('group', {
      name: 'Quick era presets',
    });
    expect(presetsGroup).toHaveClass('ui-chips', 'is-segmented');
    const thisVsLast = within(presetsGroup).getByRole('button', {
      name: 'This year vs last',
    });
    const firstVsLatest = within(presetsGroup).getByRole('button', {
      name: 'First year vs latest',
    });
    const lastTwoChapters = await within(presetsGroup).findByRole('button', {
      name: 'Last two chapters',
    });

    // Initial defaultPeriods matches This year vs last (2025 vs 2026).
    expect(thisVsLast).toHaveAttribute('aria-pressed', 'true');
    expect(firstVsLatest).toHaveAttribute('aria-pressed', 'false');
    expect(lastTwoChapters).toHaveAttribute('aria-pressed', 'false');

    // Click First year vs latest (2023 vs 2026).
    await user.click(firstVsLatest);
    expect(firstVsLatest).toHaveAttribute('aria-pressed', 'true');
    expect(thisVsLast).toHaveAttribute('aria-pressed', 'false');
    expect(
      await screen.findByText('EARLIER · 2023 · 2023-01-01 to 2023-12-31'),
    ).toBeInTheDocument();

    // Click Last two chapters (College years vs New job).
    await user.click(lastTwoChapters);
    expect(lastTwoChapters).toHaveAttribute('aria-pressed', 'true');
    expect(firstVsLatest).toHaveAttribute('aria-pressed', 'false');
    expect(
      await screen.findByText(
        'EARLIER · College years · 2023-09-01 to 2024-05-31',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('LATER · New job · 2025-02-01 to 2026-08-31'),
    ).toBeInTheDocument();
  });

  it('switches to Custom dates on manual sub-year edit without resetting the other deck and preserves validation', async () => {
    stubCompareFetch();

    renderWithQuery(
      <CompareEras
        active
        archive={ARCHIVE}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    await screen.findByText('EARLIER · 2025 · 2025-01-01 to 2025-12-31');

    const earlierDeck = screen.getByRole('group', { name: 'Earlier era' });
    const laterDeck = screen.getByRole('group', { name: 'Later era' });
    const earlierPreset = within(earlierDeck).getByLabelText('Preset');
    const laterPreset = within(laterDeck).getByLabelText('Preset');
    const earlierThrough = within(earlierDeck).getByLabelText('Through');

    // Narrow Earlier era Through to June 30.
    fireEvent.change(earlierThrough, { target: { value: '2025-06-30' } });

    expect(earlierPreset).toHaveValue('custom');
    expect(laterPreset).toHaveValue('year:2026');
    expect(
      await screen.findByText('EARLIER · 2025-01-01 to 2025-06-30'),
    ).toBeInTheDocument();

    // Inverting Earlier era still shows inline validation alert.
    fireEvent.change(earlierThrough, { target: { value: '2024-12-01' } });
    expect(within(earlierDeck).getByRole('alert')).toHaveTextContent(
      /Earlier era start date must be on or before its end date/i,
    );
    expect(earlierPreset).toHaveValue('custom');
  });

  it('hides Life chapters group and chapter pair chip without error when /api/chapters fails', async () => {
    const user = userEvent.setup();
    stubCompareFetch({ failChapters: true });

    renderWithQuery(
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

    // No error banner or alert shown.
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // Chapter chip is absent, year chips still work.
    expect(
      screen.queryByRole('button', { name: 'Last two chapters' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'First year vs latest' }),
    ).toBeInTheDocument();

    // No Life chapters optgroup, Calendar years still work.
    const earlierDeck = screen.getByRole('group', { name: 'Earlier era' });
    expect(
      earlierDeck.querySelector('optgroup[label="Life chapters"]'),
    ).toBeNull();
    await user.selectOptions(
      within(earlierDeck).getByLabelText('Preset'),
      'year:2024',
    );
    expect(within(earlierDeck).getByLabelText('From')).toHaveValue(
      '2024-01-01',
    );
  });

  it('hides year pair chips when the archive spans only a single year', async () => {
    stubCompareFetch({ chapters: [] });

    renderWithQuery(
      <CompareEras
        active
        archive={{
          day: '2026-12-25',
          first_day: '2026-01-15',
          last_day: '2026-12-24',
        }}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('Artists that changed most'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: 'Quick era presets' }),
    ).not.toBeInTheDocument();
  });

  it('omits First year vs latest on a two-year archive so only one year preset is shown and selected', async () => {
    stubCompareFetch({ chapters: [] });

    renderWithQuery(
      <CompareEras
        active
        archive={{
          day: '2026-12-25',
          first_day: '2025-03-10',
          last_day: '2026-12-24',
        }}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    expect(
      await screen.findByText('EARLIER · 2025 · 2025-01-01 to 2025-12-31'),
    ).toBeInTheDocument();

    const presetsGroup = screen.getByRole('group', {
      name: 'Quick era presets',
    });
    const buttons = within(presetsGroup).getAllByRole('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]).toHaveTextContent('This year vs last');
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(presetsGroup).queryByRole('button', {
        name: 'First year vs latest',
      }),
    ).not.toBeInTheDocument();
  });

  it('does not call the latest recorded year this year when the archive stops earlier', async () => {
    stubCompareFetch({ chapters: [] });

    renderWithQuery(
      <CompareEras
        active
        archive={{
          day: '2026-12-25',
          first_day: '2023-03-10',
          last_day: '2024-11-30',
        }}
        query="timezone=UTC&range=all&content=music&minimum_ms=0"
        onArtistJourney={vi.fn()}
      />,
    );

    const presetsGroup = await screen.findByRole('group', {
      name: 'Quick era presets',
    });
    expect(
      within(presetsGroup).getByRole('button', {
        name: 'Latest year vs previous',
      }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(presetsGroup).queryByRole('button', { name: 'This year vs last' }),
    ).not.toBeInTheDocument();
  });
});
