import { readFileSync } from 'node:fs';
import { createRef, useImperativeHandle, useState, type Ref } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { installAnalyticsFreshness } from '../../src/analytics-freshness';
import { Home } from '../../src/components/home/Home';
import { wallQuery } from '../../src/components/home/wall-query';
import type { LifeChapter } from '../../src/shared/explore';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';
import type {
  HomeMonth,
  HomeSummary,
  HomeTimeline,
} from '../../src/shared/home-timeline';
import { homeReply } from './fixtures/home-panels';
import {
  leader,
  month as baseMonth,
  silent,
  summary as baseSummary,
  timeline as baseTimeline,
} from './fixtures/home-timeline';

const month = (m: string, extra: Partial<HomeMonth> = {}): HomeMonth =>
  baseMonth(m, { leaders: [leader('alpha', 20, 0.4)], ...extra });
const summary = (months: HomeMonth[]): HomeSummary => {
  const events = months.reduce((sum, m) => sum + m.events, 0);
  return baseSummary({
    events,
    months: months.filter((m) => m.events > 0).length,
    leaders: events ? [leader('alpha', Math.round(events / 3), 1 / 3)] : [],
  });
};
const timeline = (
  months: HomeMonth[],
  period: HomeTimeline['period'] = { from: null, to: null },
): HomeTimeline => {
  const listened = months.filter((m) => m.events > 0);
  return baseTimeline(months, {
    period,
    from: listened.length ? listened[0].month + '-01' : null,
    to: listened.length ? listened.at(-1)!.month + '-28' : null,
    summary: summary(months),
  });
};
/** Every month from `from` to `to`, both included. */
function monthsBetween(from: string, to: string) {
  const months: string[] = [];
  for (let [y, m] = from.split('-').map(Number); ; m++) {
    if (m > 12) [y, m] = [y + 1, 1];
    const next = `${y}-${String(m).padStart(2, '0')}`;
    if (next > to) return months;
    months.push(next);
  }
}
/**
 * Four years, 2022 to 2025. One artist leads each year, by a share that grows
 * through it (March 22%, July 38%), and the summer of 2023 is silent.
 */
const LEADS: Record<string, string> = {
  2022: 'alpha',
  2023: 'beta',
  2024: 'gamma',
  2025: 'delta',
};
const QUIET = ['2023-07', '2023-08', '2023-09'];
const ARCHIVE = timeline(
  monthsBetween('2022-03', '2025-06').map((m) => {
    if (QUIET.includes(m)) return silent(m);
    const events = 5 + Number(m.slice(5)) * 2;
    return month(m, {
      leaders: [leader(LEADS[m.slice(0, 4)], events, events / 50)],
    });
  }),
);
// One month outside the longest preset, then its partial and complete months.
const RECENT = timeline(ARCHIVE.months.slice(-13));

/**
 * The deck's answer for a picked period: the archive's months inside it, the
 * first one only partly covered, so its count is lower than the wall's.
 */
function slice(all: HomeTimeline, first: string, last: string) {
  const months = all.months
    .filter((m) => m.month >= first && m.month <= last)
    .map((m, at) =>
      at === 0 && m.events > 0
        ? {
            ...m,
            events: 30,
            partial: true,
            leaders: [leader(m.leaders[0].key, 12, 0.4)],
          }
        : m,
    );
  return timeline(months, { from: first + '-01', to: last + '-28' });
}
function answer(url: string, all: HomeTimeline) {
  const params = new URLSearchParams(url.split('?')[1]);
  switch (params.get('range')) {
    case 'all':
      return all;
    case '12m':
      return slice(all, '2024-07', '2025-06');
    case '6m':
      return slice(all, '2025-01', '2025-06');
    case '28d':
      return slice(all, '2025-06', '2025-06');
    default:
      return slice(
        all,
        params.get('from')!.slice(0, 7),
        params.get('to')!.slice(0, 7),
      );
  }
}
/** A query as App builds it: every filter, in App's order. */
const q = (range: string, extra: Record<string, string> = {}) =>
  new URLSearchParams({
    timezone: 'UTC',
    range,
    anchor: 'latest',
    from: '',
    to: '',
    content: 'music',
    minimum_ms: '0',
    ...extra,
  }).toString();
const timelineUrl = (
  query: string,
  view: 'overview' | 'wall' = 'overview',
  month?: string,
) =>
  '/api/home-timeline?' +
  query +
  '&view=' +
  view +
  (month ? '&month=' + month : '');

/** Each mounted client's freshness model, stopped after its test. */
const stops: (() => void)[] = [];
afterEach(() => {
  cleanup();
  stops.splice(0).forEach((stop) => stop());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
  // @ts-expect-error jsdom has no scrollIntoView of its own to restore.
  delete Element.prototype.scrollIntoView;
});

type Control = { show: (query: string) => void };
/**
 * How Home's way to All history behaves: it switches as App's does, it is
 * called but the period stays, or Home has none.
 */
type AllHistory = 'switch' | 'stay' | 'none';
/** Holds Home's query as App does: a test sets it, and so does All history. */
function Harness({
  start,
  ref,
  allHistory,
  onAllHistory,
}: {
  start: string;
  ref: Ref<Control>;
  allHistory: AllHistory;
  onAllHistory: () => void;
}) {
  const [query, setQuery] = useState(start);
  useImperativeHandle(ref, () => ({ show: setQuery }), []);
  return (
    <Home
      query={query}
      timezone="UTC"
      onPlayStory={vi.fn()}
      recovery={
        allHistory === 'none'
          ? undefined
          : {
              onAllHistory: () => {
                onAllHistory();
                if (allHistory === 'switch')
                  setQuery((current) => wallQuery(current));
              },
            }
      }
    />
  );
}
function mount({
  query = q('all'),
  all = RECENT,
  chapters = [] as LifeChapter[],
  allHistory = 'switch' as AllHistory,
  /** A query whose timeline answer waits until `release` is called. */
  held = null as string | null,
} = {}) {
  const calls: string[] = [];
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (held && url === timelineUrl(held)) await released;
      return url.startsWith('/api/home-timeline')
        ? new Response(JSON.stringify(answer(url, all)))
        : homeReply(url, { chapters });
    }),
  );
  const onAllHistory = vi.fn();
  const control = createRef<Control>();
  // The app's own client: its defaults, and the freshness model App installs,
  // which keeps every analytics answer fresh until the archive changes.
  const client = createQueryClient({
    defaultOptions: { queries: { retry: 1, staleTime: 30000 } },
  });
  stops.push(installAnalyticsFreshness(client));
  renderWithQuery(
    <Harness
      start={query}
      ref={control}
      allHistory={allHistory}
      onAllHistory={onAllHistory}
    />,
    client,
  );
  return {
    calls,
    onAllHistory,
    idle: () => waitFor(() => expect(client.isFetching()).toBe(0)),
    /** The timeline requests made for `query`. */
    asked: (
      query: string,
      view: 'overview' | 'wall' = 'overview',
      month?: string,
    ) => calls.filter((url) => url === timelineUrl(query, view, month)).length,
    rerender: (next: string) => act(() => control.current!.show(next)),
    /** Lets the held answer through. */
    release: () => act(release),
  };
}
const WALL = { name: /^Every month since/ };
const wall = () => screen.getByRole('region', WALL);
const findWall = async () => {
  // Wait for the lazy section before computing accessible names across Home.
  await screen.findByText(WALL.name, { selector: 'h2' });
  return wall();
};
const tile = (name: RegExp) => within(wall()).getByRole('button', { name });
const strip = () => screen.getByRole('region', { name: 'Who led each month' });
const yearHeadings = () =>
  within(wall())
    .getAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent);
/** What the wall says: every month's label and caption, and every year's head. */
const wallWords = (section = wall()) => ({
  months: [...section.querySelectorAll('.home-wall-tile')].map((t) => [
    t.getAttribute('aria-label'),
    t.textContent,
  ]),
  years: [...section.querySelectorAll('.home-wall-head')].map(
    (head) => head.textContent,
  ),
});
const before = (a: Element, b: Element) =>
  !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
/** A figure on the deck: the words under it, then its value. */
const figure = (root: HTMLElement, term: string) =>
  within(root).getByText(term).parentElement!;

async function mountPeriod(allHistory: AllHistory = 'switch') {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const app = mount({ query: q('12m'), allHistory });
  await findWall();
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  return { ...app, scroll };
}

it('draws the wall under the detail and above the chapters, and asks nothing more over All history', async () => {
  const { calls, idle } = mount({
    chapters: [
      {
        id: 'c1',
        title: 'Berlin',
        note: '',
        from_day: '2024-09-01',
        to_day: '2025-02-10',
        created_at: '',
        updated_at: '',
      },
    ],
  });
  const section = await findWall();
  const chapters = await screen.findByRole('region', {
    name: 'Your life chapters',
  });
  const view = document.querySelector('.home-view')!;
  expect(section).toHaveClass('home-wall');
  expect(before(view, section)).toBe(true);
  expect(view.contains(section)).toBe(false);
  expect(before(section, chapters)).toBe(true);
  expect(section.contains(chapters)).toBe(false);
  // Inside Home's root, whose container its sizes are measured against.
  expect(document.querySelector('.home')).toContainElement(section);
  // The months carry their chapters in their labels, as on the waveform.
  expect(tile(/^October 2024:/)).toHaveAccessibleName(/, chapter: Berlin$/);
  await idle();
  expect(calls.filter((url) => url.startsWith('/api/home-timeline'))).toEqual([
    timelineUrl(q('all')),
  ]);
});

it('keeps the wall whole when a period is picked', async () => {
  const { asked, rerender, idle } = mount({ query: q('12m'), all: ARCHIVE });
  const section = await findWall();
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  const words = wallWords(section);
  expect(words.months).toHaveLength(40);
  expect(words.years).toHaveLength(4);
  for (const [range, label] of [
    ['6m', 'Last 6 months'],
    ['28d', 'Last 28 days'],
  ]) {
    rerender(q(range));
    // At once, while the deck asks for its new period: no wait, no change.
    expect(wall()).not.toHaveAttribute('data-waiting');
    expect(wallWords()).toEqual(words);
    await screen.findByRole('heading', { name: `Now playing · ${label}` });
    expect(wallWords()).toEqual(words);
    expect(
      within(wall()).getByText(`Shaded: ${label}, the period on the deck`),
    ).toBeInTheDocument();
  }
  await idle();
  expect(asked(q('all'), 'wall')).toBe(1);
});

it("holds the wall in place under Home's loading state while a new period loads", async () => {
  const { asked, rerender, release } = mount({
    query: q('12m'),
    held: q('6m'),
  });
  const section = await findWall();
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  const words = wallWords(section);
  rerender(q('6m'));
  await waitFor(() => expect(asked(q('6m'))).toBe(1));
  // The new period's answer is held: Home shows its loading state, and the
  // wall stays under it with the same tiles.
  const loading = document.querySelector('.home > .analytics-loading')!;
  expect(loading).toHaveTextContent('Gathering your monthly timeline…');
  expect(before(loading, wall())).toBe(true);
  expect(wall()).not.toHaveAttribute('data-waiting');
  expect(wallWords()).toEqual(words);
  // The loading state is a screen tall, so the wall waits below the fold
  // and is not pushed down when the deck lands.
  expect(readFileSync('src/components/home/home.css', 'utf8')).toMatch(
    /\.home > \.analytics-loading \{\s*min-height: 100vh;\s*\}/,
  );
  await release();
  await screen.findByRole('heading', { name: 'Now playing · Last 6 months' });
  expect(document.querySelector('.home > .analytics-loading')).toBeNull();
  expect(wallWords()).toEqual(words);
  expect(asked(q('all'), 'wall')).toBe(1);
});

it('opens a month the period covers in place', async () => {
  const user = userEvent.setup();
  const { onAllHistory, asked, scroll } = await mountPeriod();
  await user.click(tile(/^March 2025:/));
  const view = screen.getByRole('region', { name: 'March 2025' });
  const heading = within(view).getByRole('heading', {
    name: 'On the deck · March 2025',
  });
  expect(heading).toHaveFocus();
  expect(scroll).toHaveBeenCalledOnce();
  expect(scroll.mock.contexts[0]).toBe(heading);
  expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
  expect(onAllHistory).not.toHaveBeenCalled();
  expect(tile(/^March 2025:/)).toHaveAttribute('aria-pressed', 'true');
  expect(asked(q('12m'))).toBe(1);
});

it("brings the deck back without a smooth scroll under the app's reduced motion", async () => {
  localStorage.setItem('spotystats-reduced-motion', 'true');
  const user = userEvent.setup();
  const { onAllHistory, scroll } = await mountPeriod();
  // A month the period covers opens in place; one it does not switches the
  // period first. Both jump straight to the deck.
  await user.click(tile(/^March 2025:/));
  await user.click(tile(/^June 2024:/));
  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(
    await screen.findByRole('heading', { name: 'On the deck · June 2024' }),
  ).toHaveFocus();
  expect(scroll.mock.calls).toEqual([
    [{ block: 'start', behavior: 'auto' }],
    [{ block: 'start', behavior: 'auto' }],
  ]);
});

// June is outside the period. July is its first, partially covered month.
it.each([
  ['June 2024', '2024-06', '34'],
  ['July 2024', '2024-07', '38'],
])(
  'opens %s from the cached full archive when the period does not cover it whole',
  async (name, monthKey, share) => {
    const user = userEvent.setup();
    const { onAllHistory, asked, idle, scroll } = await mountPeriod();
    const lead = 'GAMMA';
    const chosen = tile(new RegExp(`^${name}:`));
    expect(chosen).toHaveAccessibleName(
      new RegExp(`^${name}: ${lead} ${share}%`),
    );
    // Long after the wall's answer came, past the client's 30 seconds: the
    // freshness model keeps it fresh until the archive changes, so the deck
    // opens on it and asks nothing.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 60000);
    await user.click(chosen);
    expect(onAllHistory).toHaveBeenCalledOnce();
    // Switching to All history fetches the overview for the deck (while the wall used view=wall).
    const view = await screen.findByRole('region', { name });
    expect(
      within(view).getByRole('heading', { name: `On the deck · ${name}` }),
    ).toHaveFocus();
    expect(
      within(view).getByRole('button', { name: lead }),
    ).toBeInTheDocument();
    expect(figure(view, 'of the month’s counted listens')).toHaveTextContent(
      `${share}.0%`,
    );
    expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'smooth' });
    expect(screen.queryByText('Updating your listening data…')).toBeNull();
    expect(
      within(wall()).getByRole('button', { pressed: true }),
    ).toHaveAccessibleName(new RegExp(`^${name}:`));
    await idle();
    expect(screen.queryByText('Updating your listening data…')).toBeNull();
    expect(asked(q('all'), 'wall')).toBe(1);
    expect(asked(q('all'), 'overview', monthKey)).toBe(1);
  },
);

it('still draws the wall when the period holds no listening', async () => {
  const user = userEvent.setup();
  const empty = q('custom', { from: '2023-07-01', to: '2023-09-30' });
  const { onAllHistory } = mount({ query: empty, all: ARCHIVE });
  const notice = await screen.findByText('No listening in this selection.');
  const section = await findWall();
  expect(before(notice, section)).toBe(true);
  // The period's months are on the wall, silent, and no lane is drawn.
  expect(
    within(section).getByRole('img', {
      name: 'August 2023: no recorded listening',
    }),
  ).toBeInTheDocument();
  expect(section.querySelector('[data-lane]')).toBeNull();
  expect(within(section).queryByText(/^Shaded/)).toBeNull();
  await user.click(tile(/^March 2023:/));
  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(
    await screen.findByRole('region', { name: 'March 2023' }),
  ).toBeInTheDocument();
  expect(screen.queryByText('No listening in this selection.')).toBeNull();
});

it('drops a month left waiting when the switch never comes', async () => {
  const user = userEvent.setup();
  const { onAllHistory, rerender } = await mountPeriod('stay');
  await user.click(tile(/^June 2024:/));
  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(
    screen.getByRole('heading', { name: 'Now playing · Last 12 months' }),
  ).toBeInTheDocument();
  // Another period opens first, so June is forgotten: All history opens
  // later on its summary.
  rerender(q('6m'));
  await screen.findByRole('heading', { name: 'Now playing · Last 6 months' });
  rerender(q('all'));
  expect(
    await screen.findByRole('heading', { name: 'Now playing · All history' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'June 2024' })).toBeNull();
  expect(within(wall()).queryByRole('button', { pressed: true })).toBeNull();
});

it('leaves an uncovered month alone when Home has no way to All history', async () => {
  const user = userEvent.setup();
  const { asked, idle } = await mountPeriod('none');
  // July 2024 is the period's first month, which it covers only in part.
  await user.click(tile(/^July 2024:/));
  expect(
    screen.getByRole('heading', { name: 'Now playing · Last 12 months' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'July 2024' })).toBeNull();
  expect(within(wall()).queryByRole('button', { pressed: true })).toBeNull();
  await idle();
  expect(asked(q('all'), 'wall')).toBe(1);
  expect(asked(q('12m'))).toBe(1);
});

it('keeps opened years open across a period change', async () => {
  const user = userEvent.setup();
  const eight = timeline(
    Array.from({ length: 8 }, (_, at) => month(`${2018 + at}-06`)),
  );
  const { asked, rerender } = mount({ all: eight });
  await findWall();
  expect(yearHeadings()).toHaveLength(6);
  await user.click(
    within(wall()).getByRole('button', { name: 'Show all 8 years' }),
  );
  expect(yearHeadings()).toHaveLength(8);
  rerender(q('12m'));
  expect(yearHeadings()).toHaveLength(8);
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  expect(yearHeadings()).toHaveLength(8);
  expect(
    within(wall()).queryByRole('button', { name: /^Show all/ }),
  ).toBeNull();
  expect(asked(q('all'))).toBe(1);
  expect(asked(q('all'), 'wall')).toBe(0);
});

it('marks the month on the deck', async () => {
  const user = userEvent.setup();
  mount();
  await findWall();
  expect(within(wall()).queryByRole('button', { pressed: true })).toBeNull();
  await user.click(within(strip()).getByRole('button', { name: /^May 2025:/ }));
  expect(tile(/^May 2025:/)).toHaveAttribute('aria-pressed', 'true');
  expect(within(wall()).getAllByRole('button', { pressed: true })).toHaveLength(
    1,
  );
  await user.click(screen.getByRole('button', { name: 'Back to All history' }));
  expect(within(wall()).queryByRole('button', { pressed: true })).toBeNull();
});

it("does not flip the wall's sleeves under the moment or Replay", async () => {
  const user = userEvent.setup();
  const still = (section: HTMLElement) => {
    const sleeves = section.querySelectorAll('.kit-sleeve');
    expect(sleeves.length).toBeGreaterThan(30);
    for (const sleeve of sleeves) {
      expect(sleeve).toHaveAttribute('data-record', 'up');
      expect(sleeve).not.toHaveAttribute('data-enter');
    }
  };
  mount({ all: ARCHIVE });
  const first = await findWall();
  expect(document.querySelector('.home')).toHaveAttribute(
    'data-moment',
    'play',
  );
  still(first);

  cleanup();
  mount({ all: ARCHIVE });
  await findWall();
  expect(document.querySelector('.home')).toHaveAttribute(
    'data-moment',
    'still',
  );
  await user.click(screen.getByRole('button', { name: 'Replay since 2022' }));
  expect(document.querySelector('.home')).toHaveAttribute(
    'data-moment',
    'play',
  );
  still(wall());
});

it('follows content and minimum length', async () => {
  const { asked, rerender, idle } = mount({ query: q('12m') });
  await findWall();
  const podcast = { content: 'podcast' };
  const filters = [podcast, { ...podcast, minimum_ms: '30000' }];
  for (const filter of filters) {
    rerender(q('12m', filter));
    await waitFor(() => expect(asked(q('all', filter), 'wall')).toBe(1));
    await findWall();
  }
  await idle();
  for (const filter of [{}, ...filters])
    expect(asked(q('all', filter), 'wall')).toBe(1);
});

it('fetches the wall when the cached All history overview is invalidated while inactive', async () => {
  const updated = timeline(
    RECENT.months.map((m) =>
      m.month === '2024-06'
        ? month('2024-06', { leaders: [leader('omega', 35, 0.7)] })
        : m,
    ),
  );
  let current = RECENT;
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return url.startsWith('/api/home-timeline')
        ? new Response(JSON.stringify(answer(url, current)))
        : homeReply(url);
    }),
  );
  const client = createQueryClient({
    defaultOptions: { queries: { retry: 1, staleTime: 30000 } },
  });
  stops.push(installAnalyticsFreshness(client));

  const first = renderWithQuery(
    <Home query={q('all')} timezone="UTC" onPlayStory={vi.fn()} />,
    client,
  );
  await findWall();
  expect(tile(/^June 2024:/)).toHaveAccessibleName(/^June 2024: GAMMA 34%/);

  // Leave Home so the All history overview is inactive, then change the archive.
  first.unmount();
  current = updated;
  await client.invalidateQueries({ queryKey: ['home-timeline'] });
  expect(client.getQueryState(['home-timeline', q('all')])?.isInvalidated).toBe(
    true,
  );

  // Returning to Home on a 6-month period must fetch the wall rather than
  // copying the invalidated overview as fresh initialData.
  renderWithQuery(
    <Home query={q('6m')} timezone="UTC" onPlayStory={vi.fn()} />,
    client,
  );
  await screen.findByRole('heading', { name: 'Now playing · Last 6 months' });
  await findWall();
  await waitFor(() =>
    expect(
      calls.filter((url) => url === timelineUrl(q('all'), 'wall')),
    ).toHaveLength(1),
  );
  expect(tile(/^June 2024:/)).toHaveAccessibleName(/^June 2024: OMEGA 70%/);
});

it('keeps the active month and MonthDetail mounted when invalidating after focusing the wall on All history', async () => {
  const user = userEvent.setup();
  const detailedMay = month('2025-05', {
    leaders: [leader('delta', 15, 0.3)],
    songs: [
      {
        key: 'may-song',
        name: 'May song',
        artist: 'DELTA',
        events: 9,
        measured_ms: 0,
      },
    ],
  });
  const baseAll = timeline(
    RECENT.months.map((m) =>
      m.month === '2025-05' ? { ...detailedMay, songs: [] } : m,
    ),
  );
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith('/api/home-timeline?')) {
        const params = new URLSearchParams(url.split('?')[1]);
        const view = params.get('view');
        const requestedMonth = params.get('month');
        if (view === 'month' && requestedMonth === '2025-05') {
          return new Response(
            JSON.stringify({
              revision: baseAll.revision,
              period: baseAll.period,
              month: detailedMay,
              media: {},
            }),
          );
        }
        const includeDetail = requestedMonth === '2025-05';
        return new Response(
          JSON.stringify({
            ...baseAll,
            view: 'overview',
            detail_month: includeDetail ? '2025-05' : null,
            months: includeDetail
              ? baseAll.months.map((m) =>
                  m.month === '2025-05' ? detailedMay : m,
                )
              : baseAll.months,
          }),
        );
      }
      return homeReply(url);
    }),
  );
  const client = createQueryClient({
    defaultOptions: { queries: { retry: 1, staleTime: 30000 } },
  });
  stops.push(installAnalyticsFreshness(client));

  renderWithQuery(
    <Home query={q('all')} timezone="UTC" onPlayStory={vi.fn()} />,
    client,
  );
  await findWall();

  // Pick May 2025 on the scrubber and wait for MonthDetail to mount.
  await user.click(within(strip()).getByRole('button', { name: /^May 2025:/ }));
  const songBefore = await screen.findByText('May song');
  expect(screen.queryByText('Gathering May 2025…')).toBeNull();

  // Focus a tile on the real RecordWall so RecordWall re-renders on its own
  // and updates its observer on the shared ['home-timeline', query] cache key.
  act(() => {
    tile(/^May 2025:/).focus();
  });

  // Invalidate the shared overview query; the refetch must still include
  // month=2025-05 so MonthDetail stays mounted without a skeleton or extra
  // view=month request.
  await act(async () => {
    await client.invalidateQueries({
      queryKey: ['home-timeline', q('all')],
    });
  });
  await waitFor(() => expect(client.isFetching()).toBe(0));

  const overviewCalls = calls.filter(
    (url) =>
      url.startsWith('/api/home-timeline?') &&
      new URLSearchParams(url.split('?')[1]).get('view') === 'overview',
  );
  const monthCalls = calls.filter(
    (url) =>
      url.startsWith('/api/home-timeline?') &&
      new URLSearchParams(url.split('?')[1]).get('view') === 'month',
  );
  expect(overviewCalls).toHaveLength(2);
  expect(new URLSearchParams(overviewCalls[1].split('?')[1]).get('month')).toBe(
    '2025-05',
  );
  expect(monthCalls).toHaveLength(1);
  expect(screen.getByText('May song')).toBe(songBefore);
  expect(screen.queryByText('Gathering May 2025…')).toBeNull();
});
