import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Home } from '../../src/components/home/Home';
import { MonthScrubber } from '../../src/components/home/MonthScrubber';
import { wallQuery } from '../../src/components/home/wall-query';
import type { TimelineNames } from '../../src/components/home/names-types';
import type {
  HomeMonth,
  HomeSummary,
  HomeTimeline,
} from '../../src/shared/home-timeline';
import { homeReply } from './fixtures/home-panels';
import {
  leader,
  month as baseMonth,
  summary as baseSummary,
  timeline as baseTimeline,
} from './fixtures/home-timeline';

const { monthShortSpy, monthBarsSpy, monthReignsSpy, homeGoalSpy } = vi.hoisted(
  () => ({
    monthShortSpy: vi.fn(),
    monthBarsSpy: vi.fn(),
    monthReignsSpy: vi.fn(),
    homeGoalSpy: vi.fn(),
  }),
);

vi.mock('../../src/components/home/format', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/components/home/format')>();
  return {
    ...actual,
    monthShort: (month: string) => {
      monthShortSpy(month);
      return actual.monthShort(month);
    },
  };
});

vi.mock('../../src/components/home/month-wave', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/home/month-wave')
    >();
  return {
    ...actual,
    monthBars: (...args: Parameters<typeof actual.monthBars>) => {
      monthBarsSpy(...args);
      return actual.monthBars(...args);
    },
    monthReigns: (...args: Parameters<typeof actual.monthReigns>) => {
      monthReignsSpy(...args);
      return actual.monthReigns(...args);
    },
  };
});

vi.mock('../../src/components/home/deck-goal', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/home/deck-goal')
    >();
  return {
    ...actual,
    homeGoal: (...args: Parameters<typeof actual.homeGoal>) => {
      homeGoalSpy(...args);
      return actual.homeGoal(...args);
    },
  };
});

function monthsBetween(from: string, to: string) {
  const months: string[] = [];
  for (let [y, m] = from.split('-').map(Number); ; m++) {
    if (m > 12) [y, m] = [y + 1, 1];
    const next = `${y}-${String(m).padStart(2, '0')}`;
    if (next > to) return months;
    months.push(next);
  }
}

const YEAR_LEADS: Record<string, string> = {
  2019: 'alpha',
  2020: 'beta',
  2021: 'gamma',
  2022: 'delta',
  2023: 'epsilon',
  2024: 'zeta',
  2025: 'eta',
};

function makeSummary(months: HomeMonth[]): HomeSummary {
  const events = months.reduce((sum, m) => sum + m.events, 0);
  return baseSummary({
    events,
    measured_ms: events * 180000,
    measured_events: events,
    months: months.filter((m) => m.events > 0).length,
    leaders: events ? [leader('eta', Math.round(events / 3), 1 / 3)] : [],
  });
}

function makeTimeline(
  months: HomeMonth[],
  period: HomeTimeline['period'] = { from: null, to: null },
): HomeTimeline {
  const listened = months.filter((m) => m.events > 0);
  return baseTimeline(months, {
    period,
    from: listened.length ? listened[0].month + '-01' : null,
    to: listened.length ? listened.at(-1)!.month + '-28' : null,
    summary: makeSummary(months),
  });
}

const SEVEN_YEARS = makeTimeline(
  monthsBetween('2019-01', '2025-12').map((m) => {
    const events = 20 + Number(m.slice(5)) * 3;
    return baseMonth(m, {
      events,
      measured_ms: events * 180000,
      measured_events: events,
      leaders: [leader(YEAR_LEADS[m.slice(0, 4)], events, 0.45)],
    });
  }),
);

function sliceTimeline(all: HomeTimeline, first: string, last: string) {
  const months = all.months.filter((m) => m.month >= first && m.month <= last);
  return makeTimeline(months, { from: first + '-01', to: last + '-28' });
}

const q = (range: string) =>
  new URLSearchParams({
    timezone: 'UTC',
    range,
    anchor: 'latest',
    from: '',
    to: '',
    content: 'music',
    minimum_ms: '0',
  }).toString();

function stubHomeFetch(all: HomeTimeline) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.startsWith('/api/home-timeline')) {
        const params = new URLSearchParams(url.split('?')[1]);
        const body =
          params.get('range') === '6m'
            ? sliceTimeline(all, '2025-07', '2025-12')
            : all;
        return new Response(JSON.stringify(body));
      }
      return homeReply(url, {
        chapters: [
          {
            id: 'winter',
            title: 'Winter',
            note: '',
            from_day: '2025-12-01',
            to_day: '2025-12-31',
            created_at: '',
            updated_at: '',
          },
        ],
        eraNames: [{ month: '2025-12', name: 'Snow', updated_at: '' }],
      });
    }),
  );
}

function clearSpies() {
  monthShortSpy.mockClear();
  monthBarsSpy.mockClear();
  monthReignsSpy.mockClear();
  homeGoalSpy.mockClear();
}

afterEach(() => {
  cleanup();
  clearSpies();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  // @ts-expect-error jsdom has no scrollIntoView of its own to restore.
  delete Element.prototype.scrollIntoView;
});

it('re-renders only changed WallSlot tiles and skips timeline derivations while scrubbing', async () => {
  stubHomeFetch(SEVEN_YEARS);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });

  render(
    <QueryClientProvider client={client}>
      <Home query={q('all')} timezone="UTC" />
    </QueryClientProvider>,
  );

  // Wait for the lazy RecordWall and all background queries to settle.
  await screen.findByText(/^Every month since 2019/, { selector: 'h2' });
  // The names chunk can still be importing when isFetching first reaches zero.
  // Measure scrubbing only after both query results have reached MonthScrubber.
  await waitFor(() => {
    expect(monthBarsSpy.mock.lastCall?.[1]).toMatchObject({
      chapters: [{ title: 'Winter' }],
      eras: { '2025-12': 'Snow' },
    });
  });
  await waitFor(() => expect(client.isFetching()).toBe(0));

  const wall = screen.getByRole('region', { name: /^Every month since 2019/ });
  // Initial mount renders FIRST_YEARS (6 years = 72 tiles) and shows the expand button.
  expect(
    within(wall).getByRole('button', { name: 'Show all 7 years' }),
  ).toBeInTheDocument();

  clearSpies();

  // Stepping from summary (selected === null) to the latest month (2025-12)
  // only changes that single tile's pressed state (tabbable was already 2025-12).
  const scrubber = screen.getByRole('region', { name: 'Who led each month' });
  fireEvent.click(
    within(scrubber).getByRole('button', { name: /December 2025/ }),
  );
  expect(
    within(wall).getByRole('button', { name: /December 2025/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(monthShortSpy).toHaveBeenCalledTimes(1);
  expect(monthShortSpy).toHaveBeenCalledWith('2025-12');
  expect(monthBarsSpy).not.toHaveBeenCalled();
  expect(monthReignsSpy).not.toHaveBeenCalled();
  expect(homeGoalSpy).not.toHaveBeenCalled();

  // Subsequent month-to-month scrub steps re-render exactly the 2 changed tiles.
  const expectedSteps: [string, string, RegExp][] = [
    ['2025-12', '2025-11', /November 2025/],
    ['2025-11', '2025-10', /October 2025/],
    ['2025-10', '2025-09', /September 2025/],
    ['2025-09', '2025-07', /July 2025/],
  ];
  for (const [prev, next, label] of expectedSteps) {
    clearSpies();
    fireEvent.click(within(scrubber).getByRole('button', { name: label }));
    expect(monthShortSpy).toHaveBeenCalledTimes(2);
    expect(monthShortSpy.mock.calls.map(([m]) => m).sort()).toEqual(
      [prev, next].sort(),
    );
    expect(monthBarsSpy).not.toHaveBeenCalled();
    expect(monthReignsSpy).not.toHaveBeenCalled();
    expect(homeGoalSpy).not.toHaveBeenCalled();
  }

  // The expand button still opens all years.
  fireEvent.click(
    within(wall).getByRole('button', { name: 'Show all 7 years' }),
  );
  expect(
    within(wall)
      .getAllByRole('heading', { level: 3 })
      .map((h) => h.textContent),
  ).toEqual(['2025', '2024', '2023', '2022', '2021', '2020', '2019']);
});

it('keeps wall tile selection working with updated callbacks and switches to All history when needed', async () => {
  stubHomeFetch(SEVEN_YEARS);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const firstMonthChange = vi.fn();
  const secondMonthChange = vi.fn();
  const firstAllHistory = vi.fn();
  const secondAllHistory = vi.fn();

  function Harness({
    onMonthChange,
    onAllHistory,
  }: {
    onMonthChange: (month: string | null) => void;
    onAllHistory: () => void;
  }) {
    const [query, setQuery] = useState(q('6m'));
    return (
      <Home
        query={query}
        timezone="UTC"
        onMonthChange={onMonthChange}
        recovery={{
          onAllHistory: () => {
            onAllHistory();
            setQuery((current) => wallQuery(current));
          },
        }}
      />
    );
  }

  const { rerender } = render(
    <QueryClientProvider client={client}>
      <Harness
        onMonthChange={firstMonthChange}
        onAllHistory={firstAllHistory}
      />
    </QueryClientProvider>,
  );

  await screen.findByText(/^Every month since 2019/, { selector: 'h2' });
  await waitFor(() => expect(client.isFetching()).toBe(0));

  // Replace parent callbacks before interacting so stale closures would fail.
  rerender(
    <QueryClientProvider client={client}>
      <Harness
        onMonthChange={secondMonthChange}
        onAllHistory={secondAllHistory}
      />
    </QueryClientProvider>,
  );

  const user = userEvent.setup();
  const wall = screen.getByRole('region', { name: /^Every month since 2019/ });

  // Selecting an in-period month updates the active month using the latest callback.
  await user.click(within(wall).getByRole('button', { name: /October 2025/ }));
  expect(firstMonthChange).not.toHaveBeenCalled();
  expect(secondMonthChange).toHaveBeenCalledWith('2025-10');
  expect(
    within(wall).getByRole('button', { name: /October 2025/ }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Selecting a month outside the 6m period invokes the latest onAllHistory and opens it.
  await user.click(within(wall).getByRole('button', { name: /March 2024/ }));
  expect(firstAllHistory).not.toHaveBeenCalled();
  expect(secondAllHistory).toHaveBeenCalledTimes(1);
  await waitFor(() => {
    const nextWall = screen.getByRole('region', {
      name: /^Every month since 2019/,
    });
    expect(
      within(nextWall).getByRole('button', { name: /March 2024/ }),
    ).toHaveAttribute('aria-pressed', 'true');
  });
});

it('recomputes monthBars when names change without recomputing monthReigns', () => {
  const months = SEVEN_YEARS.months.slice(-6);
  const tag = { title: 'Last listen', text: 'Dec 28, 2025' };
  const onSelect = vi.fn();

  const { rerender } = render(
    <MonthScrubber
      months={months}
      selected={null}
      onSelect={onSelect}
      names={null}
      total={200}
      since="counted listens"
      tag={tag}
      goal={null}
    />,
  );

  expect(monthBarsSpy).toHaveBeenCalledTimes(1);
  expect(monthReignsSpy).toHaveBeenCalledTimes(1);

  clearSpies();

  const names = {
    label: (month: string) => (month === '2025-12' ? ', Winter Era' : ''),
  } as unknown as TimelineNames;

  rerender(
    <MonthScrubber
      months={months}
      selected={null}
      onSelect={onSelect}
      names={names}
      total={200}
      since="counted listens"
      tag={tag}
      goal={null}
    />,
  );

  expect(monthBarsSpy).toHaveBeenCalledTimes(1);
  expect(monthReignsSpy).not.toHaveBeenCalled();
  expect(
    screen.getByRole('button', { name: /December 2025.*Winter Era/ }),
  ).toBeInTheDocument();
});
