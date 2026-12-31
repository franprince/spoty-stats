import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { onlineManager } from '@tanstack/react-query';
import '@testing-library/jest-dom/vitest';
import type { CoverageDayRecord } from '../../src/shared/explore';
import type { Coverage } from '../../src/shared/types';
import type { RecordedSpan } from '../../src/components/filters/period-years';
import { CoverageCalendar } from '../../src/components/explore/CoverageCalendar';
import {
  dayLevel,
  dayState,
  gapWords,
  yearTape,
} from '../../src/components/explore/coverage-tape';
import { MOMENT_MS } from '../../src/components/motion/useMoment';
import { json, renderWithQuery } from './fixtures/query-harness';

vi.mock('../../src/components/explore/coverage-tape', { spy: true });
const actualTape = await vi.importActual<
  typeof import('../../src/components/explore/coverage-tape')
>('../../src/components/explore/coverage-tape');

const on = (day: string, total = 1): CoverageDayRecord => ({
  day,
  total,
  sources: { extended: total, standard: 0, recent: 0 },
});

describe('yearTape', () => {
  const days = [on('2015-09-06'), on('2015-09-07', 3), on('2015-09-10')];

  it('counts only the days on the tape, from the first record on', () => {
    const tape = yearTape(2015, days, '2015-09-06', '2016-01-10');
    expect(tape).toMatchObject({
      year: 2015,
      onTape: 117,
      recorded: 3,
      records: 5,
    });
    for (const month of tape.months.slice(0, 8))
      expect(month).toMatchObject({ onTape: 0, recorded: 0, gaps: [] });
    expect(tape.months[8]).toMatchObject({
      month: 8,
      days: 30,
      onTape: 25,
      recorded: 3,
      records: 5,
      gaps: [
        { from: '2015-09-08', to: '2015-09-09', days: 2 },
        { from: '2015-09-11', to: '2015-09-30', days: 20 },
      ],
    });
    expect(tape.months[9].gaps).toEqual([
      { from: '2015-10-01', to: '2015-10-31', days: 31 },
    ]);
  });

  it('keeps a blank stretch whole across months, clipped to the year', () => {
    expect(yearTape(2015, days, '2015-09-06', '2016-01-10').gaps).toEqual([
      { from: '2015-09-08', to: '2015-09-09', days: 2 },
      { from: '2015-09-11', to: '2015-12-31', days: 112 },
    ]);
  });

  it('ends the tape at the last record, with no gap after it', () => {
    const tape = yearTape(2016, [on('2016-01-10')], '2015-09-06', '2016-01-10');
    expect(tape).toMatchObject({ onTape: 10, recorded: 1, records: 1 });
    expect(tape.gaps).toEqual([
      { from: '2016-01-01', to: '2016-01-09', days: 9 },
    ]);
    expect(tape.months[1].days).toBe(29);
    for (const month of tape.months.slice(1))
      expect(month).toMatchObject({ onTape: 0, recorded: 0, gaps: [] });
  });

  it('has nothing on the tape for an empty archive', () => {
    const tape = yearTape(2026, [], null, null);
    expect(tape).toMatchObject({ onTape: 0, recorded: 0, records: 0 });
    expect(tape.gaps).toEqual([]);
    expect(tape.months).toHaveLength(12);
  });
});

describe('dayLevel', () => {
  it("keeps today's thresholds", () => {
    expect([0, 1, 3, 7, 8].map(dayLevel)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('gapWords', () => {
  const gap = (from: string, to: string, days: number) => ({ from, to, days });
  it('says the blank stretches in words', () => {
    expect(gapWords({ gaps: [], recorded: 0, onTape: 0 })).toBe('No records');
    expect(gapWords({ gaps: [], recorded: 0, onTape: 31 })).toBe('No records');
    expect(gapWords({ gaps: [], recorded: 12, onTape: 12 })).toBe(
      'No blank stretches',
    );
    expect(
      gapWords({
        gaps: [gap('2015-02-02', '2015-03-07', 34)],
        recorded: 3,
        onTape: 40,
      }),
    ).toBe('1 blank stretch, 34 days, Feb 2 – Mar 7');
    expect(
      gapWords({
        gaps: [gap('2015-02-02', '2015-02-02', 1)],
        recorded: 3,
        onTape: 4,
      }),
    ).toBe('1 blank stretch, 1 day, Feb 2');
    expect(
      gapWords({
        gaps: [
          gap('2015-01-05', '2015-01-06', 2),
          gap('2015-02-02', '2015-03-07', 34),
          gap('2015-04-01', '2015-04-03', 3),
        ],
        recorded: 50,
        onTape: 120,
      }),
    ).toBe('3 blank stretches, longest 34 days, Feb 2 – Mar 7');
    expect(
      gapWords({
        gaps: [
          gap('2015-01-05', '2015-01-05', 1),
          gap('2015-01-09', '2015-01-09', 1),
        ],
        recorded: 7,
        onTape: 9,
      }),
    ).toBe('2 blank stretches, longest 1 day, Jan 5');
  });
});

// The archive runs from 1 March 2024 to 10 January 2026: 2024 has records,
// 2025 has none, and 2026 has records with blank stretches between them.
// The report's coverage gives UTC instants; the coverage API, local days.
const FIRST = '2024-03-01';
const LAST = '2026-01-10';
type TapeSource = {
  archive: RecordedSpan;
  timezone: string;
  sources: Coverage['sources'];
};
const tapeSource: TapeSource = {
  timezone: 'UTC',
  archive: {
    first_day: '2024-03-01T09:00:00.000Z',
    last_day: '2026-01-10T20:00:00.000Z',
  },
  sources: [
    {
      source: 'extended',
      count: 12,
      first: '2024-03-01T09:00:00.000Z',
      last: '2026-01-10T20:00:00.000Z',
    },
    {
      source: 'recent',
      count: 1,
      first: '2026-01-04T08:00:00.000Z',
      last: '2026-01-04T08:00:00.000Z',
    },
  ],
};
const answers: Record<string, CoverageDayRecord[]> = {
  '2024': [on('2024-03-01', 3), on('2024-03-02')],
  '2025': [],
  '2026': [
    on('2026-01-01'),
    {
      day: '2026-01-04',
      total: 2,
      sources: { extended: 1, standard: 0, recent: 1 },
    },
    on('2026-01-10', 8),
  ],
};
const summaryOf = (
  year: number,
  days: CoverageDayRecord[],
  first: string | null,
  last: string | null,
) => {
  const tape = actualTape.yearTape(year, days, first, last);
  const longestGap = tape.gaps.length
    ? tape.gaps.reduce((a, b) => (b.days > a.days ? b : a))
    : null;
  return {
    year,
    onTape: tape.onTape,
    recorded: tape.recorded,
    records: tape.records,
    monthOnTape: tape.months.map((m) => m.onTape),
    monthRecorded: tape.months.map((m) => m.recorded),
    gapCount: tape.gaps.length,
    longestGap,
  };
};
const archiveAnswer = (
  years: Record<string, CoverageDayRecord[]> = answers,
  first: string | null = FIRST,
  last: string | null = LAST,
  requestedYear?: number,
) => {
  const keys = Object.keys(years)
    .map(Number)
    .sort((a, b) => a - b);
  const startYear = keys.length ? keys[0] : null;
  const endYear = keys.length ? keys[keys.length - 1] : null;
  const activeYear =
    startYear !== null &&
    endYear !== null &&
    requestedYear !== undefined &&
    requestedYear >= startYear &&
    requestedYear <= endYear
      ? requestedYear
      : endYear;
  return {
    first,
    last,
    year: activeYear,
    days: activeYear !== null ? (years[String(activeYear)] ?? []) : [],
    yearSummaries: keys.map((y) =>
      summaryOf(y, years[String(y)] ?? [], first, last),
    ),
  };
};
const respondCoverage =
  (
    years: Record<string, CoverageDayRecord[]> = answers,
    first: string | null = FIRST,
    last: string | null = LAST,
  ) =>
  async (url: string) => {
    const params = new URL(url, 'http://local').searchParams;
    const yearParam = params.get('year');
    const compact = params.get('compact') === '1';
    if (compact) {
      return json(
        archiveAnswer(
          years,
          first,
          last,
          yearParam !== null ? Number(yearParam) : undefined,
        ),
      );
    }
    if (yearParam !== null) {
      const y = Number(yearParam);
      return json({
        year: y,
        days: years[String(y)] ?? [],
        first,
        last,
      });
    }
    return json(archiveAnswer(years, first, last));
  };
function mount(
  respond: (url: string) => Promise<Response> = respondCoverage(),
  shown: TapeSource = tapeSource,
  year?: number | null,
  onOpenActivityDay?: (day: string) => void,
) {
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) => {
      requests.push(input);
      return respond(input);
    }),
  );
  const view = renderWithQuery(
    <CoverageCalendar
      active
      archive={shown.archive}
      timezone={shown.timezone}
      sources={shown.sources}
      year={year}
      onOpenActivityDay={onOpenActivityDay}
    />,
  );
  return { ...view, requests };
}
// The month tapes hold about 370 day buttons, and a role query over the
// whole page checks every one of them, so queries are scoped to a part (the
// tower, the transport keys, the header), and named things are found by
// their label, which needs no role computation.
const TOWER = 'Every year on the tape';
/** Waits for the tower: the ordered list named "Every year on the tape". */
const tower = async () => {
  const list = await screen.findByLabelText(TOWER);
  expect(list.tagName).toBe('OL');
  return list;
};
const yearButton = (year: number) =>
  within(screen.getByLabelText(TOWER)).getByRole('button', {
    name: new RegExp(`^${year} `),
  });
const key = (name: 'Earlier' | 'Later') =>
  within(screen.getByLabelText('Transport')).getByRole('button', { name });
const replay = () =>
  within(document.querySelector<HTMLElement>('.cov-head')!).queryByRole(
    'button',
    { name: 'Replay' },
  );
/** The h3 over the loaded year's months. */
const monthsHeading = async (year: number) => {
  const heading = await screen.findByText(
    `In the deck: ${year}, month by month`,
  );
  expect(heading.tagName).toBe('H3');
  return heading;
};
/** A day button, by its accessible name (its aria-label). */
const dayButton = (name: string) => {
  const button = screen.getByLabelText(name);
  expect(button.tagName).toBe('BUTTON');
  return button;
};
const monthTape = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('.cov-months > li')].find((item) =>
    item.querySelector('.kit-spine-title')?.textContent?.startsWith(name),
  )!;
const deck = () => document.querySelector('.kit-deck')!;

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

describe('Coverage as tape', () => {
  it('asks for the full archive in one request and stacks years newest first', async () => {
    const { requests } = mount();
    expect(
      screen.getByRole('heading', { name: 'A year, day by day.' }),
    ).toBeInTheDocument();
    const list = await tower();
    const years = within(list)
      .getAllByRole('button')
      .map((button) => button.textContent?.slice(0, 4));
    expect(years).toEqual(['2026', '2025', '2024']);
    expect(yearButton(2025)).toHaveTextContent('No records');
    expect(yearButton(2026)).toHaveAttribute('aria-pressed', 'true');
    expect(requests).toEqual(['/api/explore/coverage?timezone=UTC&compact=1']);
    // The honesty sentence stays, word for word.
    expect(
      screen.getByText(
        'Each colored day has a retained effective record. An uncolored day means no record here; it does not prove you did not listen.',
      ),
    ).toBeInTheDocument();
  });

  it('runs yearTape only for the active year on initial load and does not recompute when selecting days', async () => {
    const user = userEvent.setup();
    const spy = vi.mocked(yearTape);
    spy.mockClear();
    const { requests } = mount();
    await tower();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(2026, answers['2026'], FIRST, LAST);
    spy.mockClear();

    await user.click(dayButton('2026-01-04: 2 records'));
    expect(document.querySelector('.coverage-selection')).toHaveTextContent(
      '2026-01-04: 2 records',
    );
    expect(spy).not.toHaveBeenCalled();

    // Switching to an unvisited year fetches only that year once, and repeat visits hit cache.
    await user.click(yearButton(2024));
    expect(await monthsHeading(2024)).toBeInTheDocument();
    expect(requests).toEqual([
      '/api/explore/coverage?timezone=UTC&compact=1',
      '/api/explore/coverage?timezone=UTC&year=2024',
    ]);
    await user.click(dayButton('2024-03-01: 3 records'));
    expect(document.querySelector('.coverage-selection')).toHaveTextContent(
      '2024-03-01: 3 records (Extended history 3)',
    );
    await user.click(yearButton(2026));
    expect(await monthsHeading(2026)).toBeInTheDocument();
    await user.click(yearButton(2024));
    expect(await monthsHeading(2024)).toBeInTheDocument();
    expect(requests).toEqual([
      '/api/explore/coverage?timezone=UTC&compact=1',
      '/api/explore/coverage?timezone=UTC&year=2024',
    ]);
  });

  it('loads a non-latest initial year in one composed compact request and switches years without refetching summaries', async () => {
    const user = userEvent.setup();
    const requests: string[] = [];
    const respond = respondCoverage();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string) => {
        requests.push(input);
        return respond(input);
      }),
    );
    function ControlledCoverage() {
      const [year, setYear] = useState<number | null>(2024);
      return (
        <CoverageCalendar
          active
          archive={tapeSource.archive}
          timezone={tapeSource.timezone}
          sources={tapeSource.sources}
          year={year}
          onYearChange={setYear}
        />
      );
    }
    renderWithQuery(<ControlledCoverage />);
    await tower();
    expect(await monthsHeading(2024)).toBeInTheDocument();
    expect(yearButton(2024)).toHaveAttribute('aria-pressed', 'true');
    expect(dayButton('2024-03-01: 3 records')).toBeInTheDocument();
    expect(requests).toEqual([
      '/api/explore/coverage?timezone=UTC&compact=1&year=2024',
    ]);

    // Switching to another year uses the single-year endpoint and does not refetch compact summaries.
    await user.click(yearButton(2026));
    expect(await monthsHeading(2026)).toBeInTheDocument();
    expect(requests).toEqual([
      '/api/explore/coverage?timezone=UTC&compact=1&year=2024',
      '/api/explore/coverage?timezone=UTC&year=2026',
    ]);

    // Switching back to the initial year hits the cached year entry.
    await user.click(yearButton(2024));
    expect(await monthsHeading(2024)).toBeInTheDocument();
    expect(requests).toEqual([
      '/api/explore/coverage?timezone=UTC&compact=1&year=2024',
      '/api/explore/coverage?timezone=UTC&year=2026',
    ]);
  });

  it('omits out-of-bounds initial years from the compact request', async () => {
    const { requests } = mount(respondCoverage(), tapeSource, 1800);
    await tower();
    expect(requests[0]).toBe('/api/explore/coverage?timezone=UTC&compact=1');
  });

  it('only re-renders the 1 or 2 affected months when selecting days or moving focus across months', async () => {
    const user = userEvent.setup();
    const dayStateSpy = vi.mocked(dayState);
    mount();
    await tower();

    const renderedMonths = () =>
      new Set(dayStateSpy.mock.calls.map(([day]) => day.slice(0, 7)));

    // Switch to 2025 (all 12 months on tape) to verify cross-month re-render isolation.
    await user.click(yearButton(2025));
    await monthsHeading(2025);

    // Initial activeIndex is 0 (January). Clicking another January day affects only January.
    dayStateSpy.mockClear();
    await user.click(dayButton('2025-01-04: 0 records'));
    expect(renderedMonths()).toEqual(new Set(['2025-01']));

    // Clicking a day in March affects only January (previous) and March (new).
    dayStateSpy.mockClear();
    await user.click(dayButton('2025-03-10: 0 records'));
    expect(renderedMonths()).toEqual(new Set(['2025-01', '2025-03']));

    // Moving focus with PageDown to April without changing selectedDay affects only March and April.
    dayStateSpy.mockClear();
    await user.keyboard('{PageDown}');
    expect(dayButton('2025-04-10: 0 records')).toHaveFocus();
    expect(dayButton('2025-04-10: 0 records')).toHaveAttribute('tabindex', '0');
    expect(dayButton('2025-03-10: 0 records')).toHaveAttribute(
      'tabindex',
      '-1',
    );
    expect(dayButton('2025-03-10: 0 records')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(renderedMonths()).toEqual(new Set(['2025-03', '2025-04']));
    expect(dayStateSpy).toHaveBeenCalledTimes(61);
  });

  it('keeps the previous year mounted inline with busy state while an uncached year loads', async () => {
    const user = userEvent.setup();
    let resolve2024: ((response: Response) => void) | null = null;
    const { requests } = mount(async (url) => {
      const params = new URL(url, 'http://local').searchParams;
      if (params.get('year') === '2024') {
        return new Promise<Response>((resolve) => {
          resolve2024 = resolve;
        });
      }
      return json(archiveAnswer());
    });
    await tower();
    expect(dayButton('2026-01-04: 2 records')).toBeInTheDocument();

    await user.click(yearButton(2024));
    // No top-level skeleton above .explore-coverage; .cov-loaded stays mounted.
    expect(document.querySelector('.analytics-loading')).toBeNull();
    expect(await monthsHeading(2024)).toBeInTheDocument();
    const loadedSection = document.querySelector<HTMLElement>('.cov-loaded')!;
    expect(loadedSection).toBeInTheDocument();
    expect(within(loadedSection).getByRole('status')).toHaveTextContent(
      'Reading 2024…',
    );
    const months = loadedSection.querySelector<HTMLElement>('.cov-months')!;
    expect(months).toHaveAttribute('aria-busy', 'true');
    // Retained previous year's days stay paired with 2026 until 2024 arrives.
    expect(dayButton('2026-01-04: 2 records')).toBeInTheDocument();
    expect(
      screen.queryByLabelText('2024-03-01: 3 records'),
    ).not.toBeInTheDocument();

    await act(async () => {
      resolve2024!(
        json({
          year: 2024,
          days: answers['2024'],
          first: FIRST,
          last: LAST,
        }),
      );
    });
    await waitFor(() =>
      expect(dayButton('2024-03-01: 3 records')).toBeInTheDocument(),
    );
    expect(months).toHaveAttribute('aria-busy', 'false');
    expect(within(loadedSection).queryByRole('status')).not.toBeInTheDocument();
    expect(requests).toEqual([
      '/api/explore/coverage?timezone=UTC&compact=1',
      '/api/explore/coverage?timezone=UTC&year=2024',
    ]);
  });

  it('dims retained previous-year days and clarifies the shown year while offline, then recovers online', async () => {
    const user = userEvent.setup();
    const { requests } = mount();
    await tower();
    expect(dayButton('2026-01-04: 2 records')).toBeInTheDocument();

    act(() => {
      onlineManager.setOnline(false);
    });
    await user.click(yearButton(2024));

    expect(document.querySelector('.analytics-loading')).toBeNull();
    expect(document.querySelector('.query-update')).toBeNull();
    expect(await monthsHeading(2024)).toBeInTheDocument();
    const loadedSection = document.querySelector<HTMLElement>('.cov-loaded')!;
    expect(within(loadedSection).getByRole('status')).toHaveTextContent(
      'Waiting for a connection. Showing 2026.',
    );
    const months = loadedSection.querySelector<HTMLElement>('.cov-months')!;
    expect(months).toHaveAttribute('aria-busy', 'true');
    expect(dayButton('2026-01-04: 2 records')).toBeInTheDocument();
    expect(
      screen.queryByLabelText('2024-03-01: 3 records'),
    ).not.toBeInTheDocument();
    expect(requests).toEqual(['/api/explore/coverage?timezone=UTC&compact=1']);

    act(() => {
      onlineManager.setOnline(true);
    });
    await waitFor(() =>
      expect(dayButton('2024-03-01: 3 records')).toBeInTheDocument(),
    );
    expect(months).toHaveAttribute('aria-busy', 'false');
    expect(within(loadedSection).queryByRole('status')).not.toBeInTheDocument();
    expect(requests.filter((url) => url.includes('year=2024'))).toEqual([
      '/api/explore/coverage?timezone=UTC&year=2024',
    ]);
  });

  it('shows inline retry feedback inside .cov-loaded when an unvisited year fails without top-level alert or blank grid', async () => {
    const user = userEvent.setup();
    let failYear = true;
    const { requests } = mount(async (url) => {
      const params = new URL(url, 'http://local').searchParams;
      if (params.get('year') === '2024') {
        if (failYear) {
          return new Response(JSON.stringify({ error: 'Year failed.' }), {
            status: 500,
          });
        }
        return json({
          year: 2024,
          days: answers['2024'],
          first: FIRST,
          last: LAST,
        });
      }
      return json(archiveAnswer());
    });
    await tower();
    await user.click(yearButton(2024));
    // Tape Deck updates immediately from compact summary.
    expect(document.querySelector('.kit-deck-title')).toHaveTextContent('2024');
    // Error renders inline inside .cov-loaded with no top-level .query-error.
    expect(document.querySelector('.query-error')).toBeNull();
    const loadedSection = document.querySelector<HTMLElement>('.cov-loaded')!;
    expect(loadedSection).toBeInTheDocument();
    expect(await monthsHeading(2024)).toBeInTheDocument();
    const alert = await within(loadedSection).findByRole('alert');
    expect(alert).toHaveClass('ui-notice', 'is-error', 'cov-loaded-error');
    expect(alert).toHaveTextContent("Couldn't load 2024.");
    expect(alert).toHaveTextContent('Year failed.');
    expect(loadedSection.querySelector('.cov-months')).toBeNull();

    failYear = false;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(dayButton('2024-03-01: 3 records')).toBeInTheDocument(),
    );
    expect(within(loadedSection).queryByRole('alert')).not.toBeInTheDocument();
    expect(requests).toEqual([
      '/api/explore/coverage?timezone=UTC&compact=1',
      '/api/explore/coverage?timezone=UTC&year=2024',
      '/api/explore/coverage?timezone=UTC&year=2024',
    ]);
  });

  it('renders an empty archive without triggering a per-year request', async () => {
    const emptySource: TapeSource = {
      ...tapeSource,
      archive: { first_day: null, last_day: null },
      sources: [],
    };
    const { requests } = mount(
      async () =>
        json({
          first: null,
          last: null,
          year: null,
          days: [],
          yearSummaries: [],
        }),
      emptySource,
    );
    await tower();
    expect(document.querySelector('.cov-loaded')).toBeInTheDocument();
    expect(document.querySelector('.cov-months')).toBeInTheDocument();
    expect(requests).toEqual(['/api/explore/coverage?timezone=UTC&compact=1']);
  });

  it('loads a year from the tower into the deck', async () => {
    const user = userEvent.setup();
    mount();
    await tower();
    await user.click(yearButton(2024));
    expect(yearButton(2024)).toHaveAttribute('aria-pressed', 'true');
    expect(yearButton(2026)).toHaveAttribute('aria-pressed', 'false');
    expect(await monthsHeading(2024)).toBeInTheDocument();
    expect(document.querySelector('.kit-deck-title')).toHaveTextContent('2024');
    expect(screen.getByText(/active days?/).closest('span')).toHaveTextContent(
      '2 active days in 2024',
    );
  });

  it('steps a year at a time, winding the reels, and stops at the ends', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    mount();
    await tower();
    const keys = screen.getByLabelText('Transport');
    expect(keys).toHaveAttribute('role', 'group');
    const earlier = key('Earlier');
    const later = key('Later');
    expect(later).toBeDisabled();
    await user.click(earlier);
    expect(deck()).toHaveAttribute('data-reels', 'rewind');
    expect(await monthsHeading(2025)).toBeInTheDocument();
    await user.click(earlier);
    expect(await monthsHeading(2024)).toBeInTheDocument();
    expect(earlier).toBeDisabled();
    // The key that disabled itself handed focus to the other one.
    expect(later).toHaveFocus();
    await user.click(later);
    expect(deck()).toHaveAttribute('data-reels', 'wind');
    expect(await monthsHeading(2025)).toBeInTheDocument();
    // The reels wind for 600ms after a change, then rest.
    act(() => vi.advanceTimersByTime(600));
    expect(deck()).toHaveAttribute('data-reels', 'still');
    await user.keyboard('{Enter}');
    expect(later).toBeDisabled();
    expect(earlier).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await monthsHeading(2025)).toBeInTheDocument();
  });

  it('winds straight to a year on the scrub', async () => {
    mount();
    await tower();
    const scrub = screen.getByLabelText('Wind to a year');
    expect(scrub).toHaveAttribute('type', 'range');
    expect(scrub).toHaveAttribute('aria-valuetext', '2026: 3 recorded days');
    fireEvent.change(scrub, { target: { value: '0' } });
    expect(yearButton(2024)).toHaveAttribute('aria-pressed', 'true');
    expect(scrub).toHaveAttribute('aria-valuetext', '2024: 2 recorded days');
    fireEvent.change(scrub, { target: { value: '1' } });
    expect(scrub).toHaveAttribute('aria-valuetext', '2025: no records');
  });

  it('says what a picked day holds, and marks blank and off-tape days', async () => {
    const user = userEvent.setup();
    mount();
    await tower();
    const day = dayButton('2026-01-04: 2 records');
    expect(day).toHaveAttribute('title', '2026-01-04: 2 records');
    expect(day).toHaveClass('recorded', 'level-2');
    await user.click(day);
    expect(day).toHaveAttribute('aria-pressed', 'true');
    const line = document.querySelector('.coverage-selection')!;
    expect(line).toHaveTextContent('SELECTED DAY');
    expect(line).toHaveTextContent(
      '2026-01-04: 2 records (Extended history 1, Recent activity 1)',
    );
    // In one column the same line sits under the day's month instead.
    expect(
      monthTape('January').querySelector('.cov-selection-near'),
    ).toHaveTextContent(
      '2026-01-04: 2 records (Extended history 1, Recent activity 1)',
    );
    expect(document.querySelectorAll('.cov-selection-near')).toHaveLength(1);
    const gap = dayButton('2026-01-05: 0 records');
    expect(gap).toHaveAttribute('data-gap');
    expect(gap).not.toHaveAttribute('data-off');
    await user.click(gap);
    expect(line).toHaveTextContent('2026-01-05: No recorded effective events');
    const off = dayButton('2026-01-11: 0 records');
    expect(off).toHaveAttribute('data-off');
    expect(off).not.toHaveAttribute('data-gap');
    expect(dayButton('2026-01-10: 8 records')).toHaveClass('level-4');
  });

  it('links recorded days to Activity for that single day and omits the link for blank or off-tape days', async () => {
    const user = userEvent.setup();
    const onOpenActivityDay = vi.fn();
    mount(respondCoverage(), tapeSource, undefined, onOpenActivityDay);
    await tower();

    await user.click(dayButton('2026-01-04: 2 records'));
    const expectedHref =
      '?tab=data&section=activity&range=custom&from=2026-01-04&to=2026-01-04&content=all';
    const deckReadout = document.querySelector<HTMLElement>(
      '.cov-deck-col .coverage-selection',
    )!;
    const nearReadout = monthTape('January').querySelector<HTMLElement>(
      '.cov-selection-near',
    )!;
    const deckLink = within(deckReadout).getByRole('link', {
      name: 'View in Activity',
    });
    const nearLink = within(nearReadout).getByRole('link', {
      name: 'View in Activity',
    });
    expect(deckLink).toHaveAttribute('href', expectedHref);
    expect(nearLink).toHaveAttribute('href', expectedHref);

    // Modified and non-primary clicks preserve default link behavior.
    for (const init of [
      { ctrlKey: true, button: 0 },
      { metaKey: true, button: 0 },
      { shiftKey: true, button: 0 },
      { altKey: true, button: 0 },
      { button: 1 },
    ]) {
      const event = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        ...init,
      });
      deckLink.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    expect(onOpenActivityDay).not.toHaveBeenCalled();

    // Plain left-click prevents default and invokes onOpenActivityDay.
    const plainDeckClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    deckLink.dispatchEvent(plainDeckClick);
    expect(plainDeckClick.defaultPrevented).toBe(true);
    expect(onOpenActivityDay).toHaveBeenCalledTimes(1);
    expect(onOpenActivityDay).toHaveBeenLastCalledWith('2026-01-04');

    const plainNearClick = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
    });
    nearLink.dispatchEvent(plainNearClick);
    expect(plainNearClick.defaultPrevented).toBe(true);
    expect(onOpenActivityDay).toHaveBeenCalledTimes(2);
    expect(onOpenActivityDay).toHaveBeenLastCalledWith('2026-01-04');

    // Blank-stretch day omits the Activity link in both readouts.
    await user.click(dayButton('2026-01-05: 0 records'));
    expect(
      within(deckReadout).queryByRole('link', { name: 'View in Activity' }),
    ).toBeNull();
    expect(
      within(
        monthTape('January').querySelector<HTMLElement>('.cov-selection-near')!,
      ).queryByRole('link', { name: 'View in Activity' }),
    ).toBeNull();

    // Off-tape day omits the Activity link in both readouts.
    await user.click(dayButton('2026-01-11: 0 records'));
    expect(
      within(deckReadout).queryByRole('link', { name: 'View in Activity' }),
    ).toBeNull();
    expect(
      within(
        monthTape('January').querySelector<HTMLElement>('.cov-selection-near')!,
      ).queryByRole('link', { name: 'View in Activity' }),
    ).toBeNull();
  });

  it('says the blank stretches in words, in the tower and the months', async () => {
    const user = userEvent.setup();
    mount();
    await tower();
    expect(monthTape('January')).toHaveTextContent(
      '2 blank stretches, longest 5 days, Jan 5 – Jan 9',
    );
    expect(monthTape('February')).toBeUndefined();
    const notes2026 = [
      ...document.querySelectorAll<HTMLElement>('.cov-off-tape-note'),
    ];
    expect(notes2026).toHaveLength(1);
    expect(notes2026[0]).toHaveTextContent(
      'February – December · Not on the tape',
    );
    expect(within(notes2026[0]).queryAllByRole('button')).toHaveLength(0);
    expect(yearButton(2026)).toHaveTextContent('3 of 10 days');
    expect(yearButton(2024)).toHaveTextContent(
      '1 blank stretch, 304 days, Mar 3 – Dec 31',
    );
    await user.click(yearButton(2024));
    await monthsHeading(2024);
    expect(monthTape('January')).toBeUndefined();
    expect(monthTape('February')).toBeUndefined();
    const notes2024 = [
      ...document.querySelectorAll<HTMLElement>('.cov-off-tape-note'),
    ];
    expect(notes2024).toHaveLength(1);
    expect(notes2024[0]).toHaveTextContent(
      'January – February · Not on the tape',
    );
    expect(monthTape('March')).toHaveTextContent('2 of 31 days');
    expect(monthTape('March')).toHaveTextContent(
      '1 blank stretch, 29 days, Mar 3 – Mar 31',
    );

    // A wholly blank year on the tape keeps all 12 expanded month spines.
    await user.click(yearButton(2025));
    await monthsHeading(2025);
    expect(document.querySelectorAll('.cov-off-tape-note')).toHaveLength(0);
    expect(monthTape('January')).toHaveTextContent('0 of 31 days');
    expect(monthTape('January')).toHaveTextContent('No records');
    expect(monthTape('December')).toHaveTextContent('0 of 31 days');
  });

  it('collapses a single off-tape month without repeating the month name', async () => {
    const singleOffSource: TapeSource = {
      ...tapeSource,
      archive: {
        first_day: '2026-01-01T12:00:00.000Z',
        last_day: '2026-11-20T12:00:00.000Z',
      },
    };
    mount(
      respondCoverage(
        { '2026': [on('2026-01-01'), on('2026-11-20')] },
        '2026-01-01',
        '2026-11-20',
      ),
      singleOffSource,
    );
    await tower();
    expect(monthTape('November')).toHaveTextContent('1 of 20 days');
    expect(monthTape('December')).toBeUndefined();
    const notes = [
      ...document.querySelectorAll<HTMLElement>('.cov-off-tape-note'),
    ];
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent(/^December · Not on the tape$/);
  });

  it('lists the sources on the tape', async () => {
    mount();
    await tower();
    const sources = screen.getByLabelText('Sources on the tape');
    expect(sources.tagName).toBe('UL');
    const rows = within(sources).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent(
      /Extended history.*12.*Mar 1, 2024.*Jan 10, 2026/,
    );
    expect(rows[1]).toHaveTextContent(
      /Recent activity.*1.*Jan 4, 2026.*Jan 4, 2026/,
    );
  });

  it('plays the tape arriving once, then opens finished', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const first = mount();
    await tower();
    const root = () => document.querySelector('.explore-coverage')!;
    expect(root()).toHaveAttribute('data-moment', 'play');
    act(() => vi.advanceTimersByTime(MOMENT_MS));
    expect(root()).toHaveAttribute('data-moment', 'still');
    first.unmount();
    mount();
    await tower();
    expect(root()).toHaveAttribute('data-moment', 'still');
    expect(replay()).toBeInTheDocument();
  });

  it('shows final states under reduced motion', async () => {
    localStorage.setItem('spotystats-reduced-motion', 'true');
    const user = userEvent.setup();
    mount();
    await tower();
    expect(document.querySelector('.explore-coverage')).toHaveAttribute(
      'data-moment',
      'still',
    );
    expect(replay()).not.toBeInTheDocument();
    await user.click(key('Earlier'));
    expect(deck()).toHaveAttribute('data-reels', 'still');
    expect(yearButton(2025)).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the picked day through a refresh', async () => {
    const user = userEvent.setup();
    let hold: ((response: Response) => void) | null = null;
    const { client } = mount();
    await tower();
    await user.click(dayButton('2026-01-04: 2 records'));
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            hold = resolve;
          }),
      ),
    );
    act(() => {
      void client.invalidateQueries({ queryKey: ['explore-coverage'] });
    });
    await screen.findByText('Updating your listening data…');
    expect(dayButton('2026-01-04: 2 records')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await act(async () => {
      hold!(
        json(
          archiveAnswer({
            ...answers,
            '2026': [
              {
                day: '2026-01-04',
                total: 3,
                sources: { extended: 3, standard: 0, recent: 0 },
              },
            ],
          }),
        ),
      );
    });
    expect(
      await screen.findByLabelText('2026-01-04: 3 records'),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(document.querySelector('.coverage-selection')).toHaveTextContent(
      '2026-01-04: 3 records (Extended history 3)',
    );
  });

  it('never calls a year blank before it is read', async () => {
    mount(() => new Promise<Response>(() => {}));
    await waitFor(() =>
      expect(document.querySelector('.analytics-skeleton')).toBeInTheDocument(),
    );
    await act(async () => {});
    expect(
      screen.queryByRole('list', { name: 'Every year on the tape' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/No records/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^2026-01-01/ }),
    ).not.toBeInTheDocument();
  });

  it('draws a year that failed to load as unread, never as blank', async () => {
    const user = userEvent.setup();
    let fail = true;
    mount(() =>
      fail
        ? Promise.resolve(
            new Response(JSON.stringify({ error: 'Boom.' }), { status: 500 }),
          )
        : new Promise<Response>(() => {}),
    );
    await tower();
    expect(yearButton(2025)).not.toHaveTextContent('No records');
    expect(yearButton(2025)).toHaveTextContent("Couldn't read this year");
    // Only the years read are counted, and unread ones are neither dots
    // with records nor blank rings on the scrub.
    expect(document.querySelector('.cov-tower-sum')).toHaveTextContent(
      '3 years not read yet. Pick one to load it into the deck.',
    );
    expect(
      [...document.querySelectorAll('.kit-deck-scrub-dots > span')].map((dot) =>
        dot.getAttribute('data-state'),
      ),
    ).toEqual(['unread', 'unread', 'unread']);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't load these results.",
    );
    expect(
      screen.queryByRole('heading', { name: /month by month/ }),
    ).not.toBeInTheDocument();
    // Asked again, the tower stays drawn and the years read as being read.
    fail = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await tower()).toBeInTheDocument();
    expect(yearButton(2025)).toHaveTextContent('Reading this year…');
    expect(yearButton(2025)).not.toHaveTextContent('No records');
  });
});

describe('Coverage across time zones', () => {
  // A local archive whose UTC instants fall in other years than its days.
  const zoned = (
    timezone: string,
    first: string,
    last: string,
  ): TapeSource => ({
    timezone,
    archive: { first_day: first, last_day: last },
    sources: [],
  });
  const local = (
    first: string,
    last: string,
    years: Record<string, CoverageDayRecord[]>,
  ) => respondCoverage(years, first, last);
  const towerYears = async () =>
    within(await tower())
      .getAllByRole('button')
      .map((button) => button.textContent?.slice(0, 4));

  it('leaves out a UTC year with no local day on the tape (Tokyo)', async () => {
    // 2015-12-31T18:00Z is 1 January 2016 in Tokyo; 2016-12-31T18:00Z is
    // 1 January 2017.
    const { requests } = mount(
      local('2016-01-01', '2017-01-01', {
        '2016': [on('2016-01-01'), on('2016-06-01')],
        '2017': [on('2017-01-01')],
      }),
      zoned(
        'Asia/Tokyo',
        '2015-12-31T18:00:00.000Z',
        '2016-12-31T18:00:00.000Z',
      ),
    );
    expect(await towerYears()).toEqual(['2017', '2016']);
    // No year of the tower is a blank tape.
    const list = await tower();
    expect(within(list).queryByText(/No records/)).not.toBeInTheDocument();
    expect(list.querySelector('.kit-spine[data-blank]')).toBeNull();
    expect(yearButton(2017)).toHaveAttribute('aria-pressed', 'true');
    expect(yearButton(2017)).toHaveTextContent('1 of 1 days');
    expect(document.querySelector('.kit-deck-plate-model')).toHaveTextContent(
      'Jan 1, 2016 – Jan 1, 2017',
    );
    expect(requests).toEqual([
      '/api/explore/coverage?timezone=Asia%2FTokyo&compact=1',
    ]);
  });

  it('asks for the local year before a UTC first and after none (New York)', async () => {
    // 2016-01-01T02:00Z is 31 December 2015 in New York; 2017-01-01T02:00Z
    // is 31 December 2016.
    const { requests } = mount(
      local('2015-12-31', '2016-12-31', {
        '2015': [on('2015-12-31')],
        '2016': [on('2016-01-15'), on('2016-12-31')],
      }),
      zoned(
        'America/New_York',
        '2016-01-01T02:00:00.000Z',
        '2017-01-01T02:00:00.000Z',
      ),
    );
    expect(requests).toEqual([
      '/api/explore/coverage?timezone=America%2FNew_York&compact=1',
    ]);
    expect(await towerYears()).toEqual(['2016', '2015']);
    expect(yearButton(2015)).toHaveTextContent('1 of 1 days');
    expect(yearButton(2016)).toHaveAttribute('aria-pressed', 'true');
    expect(key('Later')).toBeDisabled();
    expect(document.querySelector('.kit-deck-plate-model')).toHaveTextContent(
      'Dec 31, 2015 – Dec 31, 2016',
    );
  });

  it("follows the archive's own first day when the report's year differs", async () => {
    const { requests } = mount(
      local('2015-12-31', '2016-02-01', {
        '2015': [on('2015-12-31')],
        '2016': [on('2016-02-01')],
      }),
      zoned('UTC', '2016-01-01T02:00:00.000Z', '2016-02-01T12:00:00.000Z'),
    );
    await waitFor(() => expect(yearButton(2015)).toBeInTheDocument());
    expect(await towerYears()).toEqual(['2016', '2015']);
    expect(yearButton(2015)).toHaveTextContent('1 of 1 days');
    expect(requests).toEqual(['/api/explore/coverage?timezone=UTC&compact=1']);
  });
});

describe('Coverage for keyboards and screen readers', () => {
  it('scrolls the deck into view for a pointer, never for a keyboard', async () => {
    const user = userEvent.setup();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const box = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const top = this.classList.contains('cov-deck') ? -600 : 0;
        return {
          top,
          bottom: top,
          left: 0,
          right: 0,
          width: 0,
          height: 0,
        } as DOMRect;
      });
    try {
      mount();
      await tower();
      yearButton(2024).focus();
      await user.keyboard('{Enter}');
      expect(yearButton(2024)).toHaveAttribute('aria-pressed', 'true');
      expect(yearButton(2024)).toHaveFocus();
      expect(scroll).not.toHaveBeenCalled();
      await user.click(yearButton(2025));
      expect(scroll).toHaveBeenCalledTimes(1);
    } finally {
      box.mockRestore();
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it('announces a year loaded by the keys or the tower, not by the scrub', async () => {
    const user = userEvent.setup();
    mount();
    await tower();
    const live = document.querySelector('[aria-live="polite"]')!;
    expect(live).toHaveTextContent(/^$/);
    await user.click(key('Earlier'));
    expect(live).toHaveTextContent('In the deck: 2025, no records');
    const scrub = screen.getByLabelText('Wind to a year');
    expect(scrub).toHaveAttribute('type', 'range');
    fireEvent.change(scrub, { target: { value: '0' } });
    expect(scrub).toHaveAttribute('aria-valuetext', '2024: 2 recorded days');
    expect(live).toHaveTextContent(/^$/);
    await user.click(yearButton(2026));
    expect(live).toHaveTextContent(
      'In the deck: 2026, 3 of 10 days recorded, 2 blank stretches, longest 5 days, Jan 5 – Jan 9',
    );
  });

  it('uses a single Tab stop across on-tape months with arrow and PageUp/PageDown navigation and resets on year change', async () => {
    const user = userEvent.setup();
    mount();
    await tower();

    const dayButtons = () => [
      ...document.querySelectorAll<HTMLButtonElement>(
        '.cov-days-grid > button',
      ),
    ];
    // In 2026, only January is on the tape (31 days); Feb–Dec are collapsed.
    expect(dayButtons()).toHaveLength(31);
    expect(dayButtons().filter((btn) => btn.tabIndex === 0)).toHaveLength(1);

    const jan1 = dayButton('2026-01-01: 1 record');
    expect(jan1).toHaveAttribute('tabindex', '0');

    act(() => jan1.focus());
    expect(jan1).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(dayButton('2026-01-02: 0 records')).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(dayButton('2026-01-09: 0 records')).toHaveFocus();

    await user.keyboard('{ArrowUp}');
    expect(dayButton('2026-01-02: 0 records')).toHaveFocus();

    await user.keyboard('{ArrowLeft}');
    expect(jan1).toHaveFocus();

    // Only January is rendered in 2026, so PageDown/PageUp stay on Jan 1.
    await user.keyboard('{PageDown}');
    expect(jan1).toHaveFocus();

    await user.keyboard('{End}');
    expect(dayButton('2026-01-31: 0 records')).toHaveFocus();

    // Tab exits the day grid in 1 stop.
    await user.tab();
    expect(document.activeElement?.closest('.cov-days-grid')).toBeNull();

    // Load 2024 (Mar–Dec on tape = 306 days; Jan–Feb collapsed).
    await user.click(yearButton(2024));
    await monthsHeading(2024);
    expect(dayButtons()).toHaveLength(306);
    expect(dayButtons().filter((btn) => btn.tabIndex === 0)).toHaveLength(1);
    expect(dayButton('2024-03-01: 3 records')).toHaveAttribute('tabindex', '0');

    const mar31_2024 = dayButton('2024-03-31: 0 records');
    act(() => mar31_2024.focus());
    await user.keyboard('{PageDown}');
    const apr30_2024 = dayButton('2024-04-30: 0 records');
    expect(apr30_2024).toHaveFocus();
    expect(apr30_2024).toHaveAttribute('tabindex', '0');

    await user.keyboard('{PageUp}');
    expect(dayButton('2024-03-30: 0 records')).toHaveFocus();

    // Switch to 2025 (all 12 months on tape = 365 days): active Tab stop resets cleanly.
    await user.click(yearButton(2025));
    await monthsHeading(2025);
    expect(dayButtons()).toHaveLength(365);
    expect(dayButtons().filter((btn) => btn.tabIndex === 0)).toHaveLength(1);
    expect(dayButton('2025-01-01: 0 records')).toHaveAttribute('tabindex', '0');

    const jan31_2025 = dayButton('2025-01-31: 0 records');
    act(() => jan31_2025.focus());
    await user.keyboard('{PageDown}');
    expect(dayButton('2025-02-28: 0 records')).toHaveFocus();
    await user.keyboard('{End}');
    expect(dayButton('2025-12-31: 0 records')).toHaveFocus();
  });

  it('clamps PageDown from January 31 to February 29 in a leap year when January and February are on the tape', async () => {
    const user = userEvent.setup();
    const leapSource: TapeSource = {
      ...tapeSource,
      archive: {
        first_day: '2024-01-01T12:00:00.000Z',
        last_day: '2024-12-31T12:00:00.000Z',
      },
    };
    mount(
      respondCoverage(
        { '2024': [on('2024-01-01'), on('2024-12-31')] },
        '2024-01-01',
        '2024-12-31',
      ),
      leapSource,
    );
    await tower();
    await monthsHeading(2024);

    const dayButtons = () => [
      ...document.querySelectorAll<HTMLButtonElement>(
        '.cov-days-grid > button',
      ),
    ];
    expect(dayButtons()).toHaveLength(366);
    expect(dayButtons().filter((btn) => btn.tabIndex === 0)).toHaveLength(1);

    const jan31_2024 = dayButton('2024-01-31: 0 records');
    act(() => jan31_2024.focus());
    await user.keyboard('{PageDown}');
    const feb29_2024 = dayButton('2024-02-29: 0 records');
    expect(feb29_2024).toHaveFocus();
    expect(feb29_2024).toHaveAttribute('tabindex', '0');
    expect(jan31_2024).toHaveAttribute('tabindex', '-1');
    expect(dayButtons().filter((btn) => btn.tabIndex === 0)).toHaveLength(1);
  });

  it('moves Up and Down by the columns the day strip shows and keeps the arrows inside a month', async () => {
    const user = userEvent.setup();
    // jsdom has no layout: say the strip shows 16 columns.
    const computed = window.getComputedStyle.bind(window);
    const style = vi
      .spyOn(window, 'getComputedStyle')
      .mockImplementation((element, pseudo) =>
        element.classList.contains('cov-days-grid')
          ? ({
              gridTemplateColumns: Array(16).fill('24px').join(' '),
            } as CSSStyleDeclaration)
          : computed(element, pseudo),
      );
    try {
      mount();
      await tower();
      // Switch to 2025 (all 12 months on tape) so February is rendered next to January.
      await user.click(yearButton(2025));
      await monthsHeading(2025);
      expect(dayButton('2025-02-01: 0 records')).toBeInTheDocument();

      act(() => dayButton('2025-01-01: 0 records').focus());

      // Straight down a column: one row is 16 days.
      await user.keyboard('{ArrowDown}');
      expect(dayButton('2025-01-17: 0 records')).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(dayButton('2025-01-01: 0 records')).toHaveFocus();

      // No row below Jan 20 in January: Down stays rather than enter February.
      act(() => dayButton('2025-01-20: 0 records').focus());
      await user.keyboard('{ArrowDown}');
      expect(dayButton('2025-01-20: 0 records')).toHaveFocus();

      // Right stops at the month's last day, Left at its first.
      act(() => dayButton('2025-01-31: 0 records').focus());
      await user.keyboard('{ArrowRight}');
      expect(dayButton('2025-01-31: 0 records')).toHaveFocus();
      act(() => dayButton('2025-02-01: 0 records').focus());
      await user.keyboard('{ArrowLeft}');
      expect(dayButton('2025-02-01: 0 records')).toHaveFocus();
      act(() => dayButton('2025-02-03: 0 records').focus());
      await user.keyboard('{ArrowUp}');
      expect(dayButton('2025-02-03: 0 records')).toHaveFocus();

      // A narrower strip (8 columns) is read again on the next key.
      style.mockImplementation((element, pseudo) =>
        element.classList.contains('cov-days-grid')
          ? ({
              gridTemplateColumns: Array(8).fill('24px').join(' '),
            } as CSSStyleDeclaration)
          : computed(element, pseudo),
      );
      await user.keyboard('{ArrowDown}');
      expect(dayButton('2025-02-11: 0 records')).toHaveFocus();
    } finally {
      style.mockRestore();
    }
  });
});

describe('Coverage of a long archive', () => {
  // Twelve years, 6 September 2015 to 20 November 2026, a record in each.
  const longSource: TapeSource = {
    ...tapeSource,
    archive: {
      first_day: '2015-09-06T12:00:00.000Z',
      last_day: '2026-11-20T12:00:00.000Z',
    },
  };
  const longAnswer = () =>
    archiveAnswer(
      Object.fromEntries(
        Array.from({ length: 12 }, (_, i) => {
          const year = 2015 + i;
          return [String(year), [on(`${year}-10-01`)]];
        }),
      ),
      '2015-09-06',
      '2026-11-20',
    );

  it('reads every year in a single request without overrunning the analytics service', async () => {
    // The service takes nine calculations at a time and answers any more
    // "busy" (analytics-cache/service.ts).
    let calculating = 0;
    let peakConcurrency = 0;
    const { requests } = mount(() => {
      if (calculating >= 9)
        return Promise.resolve(
          new Response(
            JSON.stringify({ error: 'Analytics is busy. Retry shortly.' }),
            { status: 503 },
          ),
        );
      calculating++;
      peakConcurrency = Math.max(peakConcurrency, calculating);
      return new Promise<Response>((resolve) =>
        setTimeout(() => {
          calculating--;
          resolve(json(longAnswer()));
        }, 5),
      );
    }, longSource);
    const rows = within(await tower()).getAllByRole('button');
    expect(rows.map((row) => row.textContent?.slice(0, 4))).toEqual([
      '2026',
      '2025',
      '2024',
      '2023',
      '2022',
      '2021',
      '2020',
      '2019',
      '2018',
      '2017',
      '2016',
      '2015',
    ]);
    for (const row of rows)
      expect(row).not.toHaveTextContent("Couldn't read this year");
    expect(document.querySelector('.cov-tower-sum')).toHaveTextContent(
      '12 of 12 years on the tape have records. Pick one to load it into the deck.',
    );
    // All 12 years load in one compact request with no year parameter, using 1 slot.
    expect(requests).toEqual(['/api/explore/coverage?timezone=UTC&compact=1']);
    expect(peakConcurrency).toBe(1);
  });
});
