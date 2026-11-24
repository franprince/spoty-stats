import { readFileSync } from 'node:fs';
import { createRef, useImperativeHandle, useState, type Ref } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { installAnalyticsFreshness } from '../../src/analytics-freshness';
import { Home } from '../../src/components/home/Home';
import { wallQuery } from '../../src/components/home/wall-query';
import type { LifeChapter } from '../../src/shared/explore';
import type {
  HomeMonth,
  HomeSummary,
  HomeTimeline,
} from '../../src/shared/home-timeline';
import { homeReply } from './fixtures/home-panels';

const leader = (key: string, events: number, share: number) => ({
  key,
  name: key.toUpperCase(),
  events,
  measured_ms: 0,
  share,
  time_share: 0,
});
const month = (m: string, extra: Partial<HomeMonth> = {}): HomeMonth => ({
  month: m,
  events: 50,
  measured_ms: 3600000,
  measured_events: 50,
  active_days: 9,
  partial: false,
  supported: true,
  leaders: [leader('alpha', 20, 0.4)],
  songs: [],
  albums: [],
  ...extra,
});
const silent = (m: string) =>
  month(m, {
    events: 0,
    measured_ms: 0,
    measured_events: 0,
    active_days: 0,
    supported: false,
    leaders: [],
  });
const summary = (months: HomeMonth[]): HomeSummary => {
  const events = months.reduce((sum, m) => sum + m.events, 0);
  return {
    events,
    measured_ms: 0,
    measured_events: 0,
    active_days: 0,
    months: months.filter((m) => m.events > 0).length,
    leaders: events ? [leader('alpha', Math.round(events / 3), 1 / 3)] : [],
    songs: [],
    albums: [],
  };
};
const timeline = (
  months: HomeMonth[],
  period: HomeTimeline['period'] = { from: null, to: null },
): HomeTimeline => {
  const listened = months.filter((m) => m.events > 0);
  return {
    revision: '1:1',
    period,
    from: listened.length ? listened[0].month + '-01' : null,
    to: listened.length ? listened.at(-1)!.month + '-28' : null,
    truncated: false,
    summary: summary(months),
    months,
    media: {},
  };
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
const timelineUrl = (query: string) => '/api/home-timeline?' + query;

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
      onAllHistory={
        allHistory === 'none'
          ? undefined
          : () => {
              onAllHistory();
              if (allHistory === 'switch')
                setQuery((current) => wallQuery(current));
            }
      }
    />
  );
}
function mount({
  query = q('all'),
  all = ARCHIVE,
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
  const client = new QueryClient({
    defaultOptions: { queries: { retry: 1, staleTime: 30000 } },
  });
  stops.push(installAnalyticsFreshness(client));
  render(
    <QueryClientProvider client={client}>
      <Harness
        start={query}
        ref={control}
        allHistory={allHistory}
        onAllHistory={onAllHistory}
      />
    </QueryClientProvider>,
  );
  return {
    calls,
    onAllHistory,
    /** The timeline requests made for `query`. */
    asked: (query: string) =>
      calls.filter((url) => url === timelineUrl(query)).length,
    rerender: (next: string) => act(() => control.current!.show(next)),
    /** Lets the held answer through. */
    release: () => act(release),
  };
}
const WALL = { name: /^Every month since/ };
const wall = () => screen.getByRole('region', WALL);
const findWall = () => screen.findByRole('region', WALL);
const tile = (name: RegExp) => within(wall()).getByRole('button', { name });
const strip = () => screen.getByRole('region', { name: 'Who led each month' });
const yearHeadings = () =>
  within(wall())
    .getAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent);
/** What the wall says: every month's label and caption, and every year's head. */
const wallWords = () => ({
  months: [...wall().querySelectorAll('.home-wall-tile')].map((t) => [
    t.getAttribute('aria-label'),
    t.textContent,
  ]),
  years: [...wall().querySelectorAll('.home-wall-head')].map(
    (head) => head.textContent,
  ),
});
const before = (a: Element, b: Element) =>
  !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
/** A figure on the deck: the words under it, then its value. */
const figure = (root: HTMLElement, term: string) =>
  within(root).getByText(term).parentElement!;
const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 50)));

it('draws the wall under the detail and above the chapters, and asks nothing more over All history', async () => {
  const { calls } = mount({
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
  await findWall();
  const chapters = await screen.findByRole('region', {
    name: 'Your life chapters',
  });
  const view = document.querySelector('.home-view')!;
  const section = document.querySelector('.home-wall')!;
  expect(section).toBe(wall());
  expect(before(view, section)).toBe(true);
  expect(view.contains(section)).toBe(false);
  expect(before(section, chapters)).toBe(true);
  expect(section.contains(chapters)).toBe(false);
  // Inside Home's root, whose container its sizes are measured against.
  expect(document.querySelector('.home')).toContainElement(section);
  // The months carry their chapters in their labels, as on the waveform.
  expect(tile(/^October 2024:/)).toHaveAccessibleName(/, chapter: Berlin$/);
  await settle();
  expect(calls.filter((url) => url.startsWith('/api/home-timeline'))).toEqual([
    timelineUrl(q('all')),
  ]);
});

it('keeps the wall whole when a period is picked', async () => {
  const { asked, rerender } = mount({ query: q('12m') });
  await findWall();
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  const words = wallWords();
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
  await settle();
  expect(asked(q('all'))).toBe(1);
});

it("holds the wall in place under Home's loading state while a new period loads", async () => {
  const { asked, rerender, release } = mount({
    query: q('12m'),
    held: q('6m'),
  });
  await findWall();
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  const words = wallWords();
  rerender(q('6m'));
  await settle();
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
  expect(asked(q('all'))).toBe(1);
});

it('opens a month the period covers in place', async () => {
  const user = userEvent.setup();
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const { onAllHistory, asked } = mount({ query: q('12m') });
  await findWall();
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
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
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  const { onAllHistory } = mount({ query: q('12m') });
  await findWall();
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  // A month the period covers opens in place; one it does not switches the
  // period first. Both jump straight to the deck.
  await user.click(tile(/^March 2025:/));
  await user.click(tile(/^March 2023:/));
  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(
    screen.getByRole('heading', { name: 'On the deck · March 2023' }),
  ).toHaveFocus();
  expect(scroll.mock.calls).toEqual([
    [{ block: 'start', behavior: 'auto' }],
    [{ block: 'start', behavior: 'auto' }],
  ]);
});

it('switches to All history for a month the period does not cover whole', async () => {
  const user = userEvent.setup();
  // March 2023 is outside the last 12 months; July 2024 is their first
  // month, which the period covers only in part.
  for (const [name, lead, share] of [
    ['March 2023', 'BETA', '22'],
    ['July 2024', 'GAMMA', '38'],
  ]) {
    cleanup();
    vi.useRealTimers();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { onAllHistory, asked } = mount({ query: q('12m') });
    await findWall();
    await screen.findByRole('heading', {
      name: 'Now playing · Last 12 months',
    });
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
    // The deck draws the month at once, from the wall's answer.
    const view = screen.getByRole('region', { name });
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
    expect(screen.queryByText('Gathering your monthly timeline…')).toBeNull();
    expect(screen.queryByText('Updating your listening data…')).toBeNull();
    expect(
      within(wall()).getByRole('button', { pressed: true }),
    ).toHaveAccessibleName(new RegExp(`^${name}:`));
    await settle();
    expect(screen.queryByText('Updating your listening data…')).toBeNull();
    expect(asked(q('all'))).toBe(1);
  }
});

it('still draws the wall when the period holds no listening', async () => {
  const user = userEvent.setup();
  const empty = q('custom', { from: '2023-07-01', to: '2023-09-30' });
  const { onAllHistory } = mount({ query: empty });
  const notice = await screen.findByText('No listening in this selection.');
  await findWall();
  expect(before(notice, wall())).toBe(true);
  // The period's months are on the wall, silent, and no lane is drawn.
  expect(
    within(wall()).getByRole('img', {
      name: 'August 2023: no recorded listening',
    }),
  ).toBeInTheDocument();
  expect(wall().querySelector('[data-lane]')).toBeNull();
  expect(within(wall()).queryByText(/^Shaded/)).toBeNull();
  await user.click(tile(/^March 2023:/));
  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(
    screen.getByRole('region', { name: 'March 2023' }),
  ).toBeInTheDocument();
  expect(screen.queryByText('No listening in this selection.')).toBeNull();
});

it('drops a month left waiting when the switch never comes', async () => {
  const user = userEvent.setup();
  const { onAllHistory, rerender } = mount({
    query: q('12m'),
    allHistory: 'stay',
  });
  await findWall();
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  await user.click(tile(/^March 2023:/));
  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(
    screen.getByRole('heading', { name: 'Now playing · Last 12 months' }),
  ).toBeInTheDocument();
  // Another period opens first, so March is forgotten: All history opens
  // later on its summary.
  rerender(q('6m'));
  await screen.findByRole('heading', { name: 'Now playing · Last 6 months' });
  rerender(q('all'));
  expect(
    screen.getByRole('heading', { name: 'Now playing · All history' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'March 2023' })).toBeNull();
  expect(within(wall()).queryByRole('button', { pressed: true })).toBeNull();
});

it('leaves an uncovered month alone when Home has no way to All history', async () => {
  const user = userEvent.setup();
  const { asked } = mount({ query: q('12m'), allHistory: 'none' });
  await findWall();
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  // July 2024 is the period's first month, which it covers only in part.
  await user.click(tile(/^July 2024:/));
  expect(
    screen.getByRole('heading', { name: 'Now playing · Last 12 months' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'July 2024' })).toBeNull();
  expect(within(wall()).queryByRole('button', { pressed: true })).toBeNull();
  await settle();
  expect(asked(q('all'))).toBe(1);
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
  const still = () => {
    const sleeves = [...wall().querySelectorAll<HTMLElement>('.kit-sleeve')];
    expect(sleeves.length).toBeGreaterThan(30);
    for (const sleeve of sleeves) {
      expect(sleeve).toHaveAttribute('data-record', 'up');
      expect(sleeve).not.toHaveAttribute('data-enter');
    }
  };
  mount();
  await findWall();
  expect(document.querySelector('.home')).toHaveAttribute(
    'data-moment',
    'play',
  );
  still();

  cleanup();
  mount();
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
  still();
});

it('follows content and minimum length', async () => {
  const { asked, rerender } = mount({ query: q('12m') });
  await findWall();
  expect(asked(q('all'))).toBe(1);
  rerender(q('12m', { content: 'podcast' }));
  await vi.waitFor(() =>
    expect(asked(q('all', { content: 'podcast' }))).toBe(1),
  );
  await findWall();
  rerender(q('12m', { content: 'podcast', minimum_ms: '30000' }));
  await vi.waitFor(() =>
    expect(asked(q('all', { content: 'podcast', minimum_ms: '30000' }))).toBe(
      1,
    ),
  );
  await findWall();
  await settle();
  expect(asked(q('all'))).toBe(1);
  expect(asked(q('all', { content: 'podcast' }))).toBe(1);
  expect(asked(q('all', { content: 'podcast', minimum_ms: '30000' }))).toBe(1);
});
