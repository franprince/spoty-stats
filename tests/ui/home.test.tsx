import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import '@testing-library/jest-dom/vitest';
import {
  isAllHistory,
  selectionLabel,
  selectionPhrase,
} from '../../src/components/filters/selection-label';
import { renderWithQuery } from './fixtures/query-harness';
import { Home } from '../../src/components/home/Home';
import { monthQuery, spanDates } from '../../src/components/home/month-query';
import { identityColor } from '../../src/components/motion/identityColor';
import { MOMENT_MS } from '../../src/components/motion/useMoment';
import type {
  HomeMonth,
  HomeSummary,
  HomeTimeline,
} from '../../src/shared/home-timeline';
import { restoreDialog, stubDialog } from './fixtures/dialog';
import { homeReply } from './fixtures/home-panels';
import {
  leader,
  month as baseMonth,
  summary as baseSummary,
  timeline as makeTimeline,
} from './fixtures/home-timeline';

vi.mock('../../src/components/home/record-wall-loader', () => ({
  useRecordWall: () => null,
}));

const month = (m: string, extra: Partial<HomeMonth> = {}): HomeMonth =>
  baseMonth(m, {
    songs: [
      {
        key: 's1',
        name: 'Song one',
        artist: 'ALPHA',
        events: 7,
        measured_ms: 0,
      },
    ],
    ...extra,
  });
const summary = (extra: Partial<HomeSummary> = {}): HomeSummary =>
  baseSummary({
    events: 112,
    measured_ms: 7200000,
    measured_events: 112,
    active_days: 18,
    months: 3,
    leaders: [leader('alpha', 40, 40 / 112), leader('beta', 30, 30 / 112)],
    songs: [
      {
        key: 's1',
        name: 'Song one',
        artist: 'ALPHA',
        events: 14,
        measured_ms: 0,
      },
    ],
    ...extra,
  });
const timeline: HomeTimeline = makeTimeline(
  [
    month('2024-11', { partial: true }),
    month('2024-12', {
      events: 0,
      leaders: [],
      songs: [],
      active_days: 0,
      supported: false,
    }),
    month('2025-01', { supported: false, events: 12 }),
    month('2025-02', { partial: true, leaders: [leader('gamma', 9, 0.6)] }),
  ],
  {
    from: '2024-11-03',
    to: '2025-02-14',
    summary: summary(),
  },
);
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  restoreDialog();
});
function mount(
  onPlayStory = vi.fn(),
  body: HomeTimeline = timeline,
  query = 'range=all&timezone=UTC',
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return homeReply(url, { timeline: body });
    }),
  );
  const home = (query: string) => (
    <Home query={query} timezone="UTC" onPlayStory={onPlayStory} />
  );
  const { client, rerender } = renderWithQuery(home(query));
  return { calls, client, rerender: (next: string) => rerender(home(next)) };
}
/** The month strip, where at most one month is pressed. */
const strip = () => screen.getByRole('region', { name: 'Who led each month' });
const pressed = () =>
  within(strip()).queryAllByRole('button', { pressed: true });
const accent = () =>
  document.documentElement.style.getPropertyValue('--view-accent');
const deck = () => document.querySelector<HTMLElement>('.home-deck')!;
/** A figure on the deck: the words under it, then its value. */
const figure = (root: HTMLElement, term: string) =>
  within(root).getByText(term).parentElement!;
/** The view's own words: all but the scrubber, which is about months. */
const ownText = (view: HTMLElement) =>
  view.textContent!.replace(strip().textContent!, '');

it('selects a month on request, groups by year and loads only the timeline', async () => {
  const user = userEvent.setup();
  const { calls } = mount();
  const latest = await screen.findByRole('button', {
    name: /February 2025: GAMMA 60%/,
  });
  expect(latest).toHaveAttribute('aria-pressed', 'false');
  expect(within(strip()).getByText('2025')).toBeInTheDocument();
  expect(within(strip()).getByText('2024')).toBeInTheDocument();
  // Life chapters and era names ask for their own data once it has answered.
  expect(calls[0]).toBe(
    '/api/home-timeline?range=all&timezone=UTC&view=overview',
  );
  expect(
    calls.filter(
      (url) => !['/api/chapters', '/api/listening-era-names'].includes(url),
    ),
  ).toEqual(['/api/home-timeline?range=all&timezone=UTC&view=overview']);
  await user.click(latest);
  expect(latest).toHaveAttribute('aria-pressed', 'true');
  expect(
    screen.getByRole('region', { name: 'February 2025' }),
  ).toBeInTheDocument();
});

it('has no On this day or Milestones panel and never asks for them', async () => {
  const { calls } = mount();
  await screen.findByRole('region', { name: 'All history' });
  expect(screen.queryByRole('region', { name: 'On this day' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Milestones' })).toBeNull();
  expect(
    calls.filter((url) => /^\/api\/(on-this-day|milestones)/.test(url)),
  ).toEqual([]);
});

it('cycles through artist totals and returns to the leader when changing months', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('region', { name: 'All history' });
  const controls = within(deck());
  await user.click(controls.getByRole('button', { name: 'Next artist' }));
  expect(controls.getByRole('button', { name: 'BETA' })).toBeVisible();
  expect(figure(deck(), 'counted listens')).toHaveTextContent('30');
  await user.click(controls.getByRole('button', { name: 'Latest month' }));
  expect(controls.getByRole('button', { name: 'GAMMA' })).toBeVisible();
  expect(controls.queryByRole('button', { name: 'Next artist' })).toBeNull();
  await user.click(
    controls.getByRole('button', { name: 'Back to All history' }),
  );
  expect(controls.getByRole('button', { name: 'ALPHA' })).toBeVisible();
});

it('heads every artist card with wording that fits its rank', async () => {
  const user = userEvent.setup();
  mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  const controls = within(deck());
  await user.click(controls.getByRole('button', { name: 'Next artist' }));
  expect(controls.getByRole('button', { name: 'BETA' })).toBeVisible();
  // The second card is not the top artist; the kicker stays rank-neutral.
  expect(
    within(view).getByRole('heading', { name: 'Now playing · All history' }),
  ).toBeInTheDocument();
  expect(within(view).queryByText(/Top artist/)).toBeNull();
  expect(view.querySelector('.home-deck-sub')).toHaveTextContent('Ranked #2');
});

it('counts a single listen in the singular', async () => {
  mount(undefined, {
    ...timeline,
    summary: summary({
      events: 1,
      measured_events: 1,
      leaders: [leader('alpha', 1, 1)],
      songs: [],
    }),
  });
  const view = await screen.findByRole('region', { name: 'All history' });
  expect(figure(view, 'of your 1 counted listen')).toHaveTextContent(
    'of your 1 counted listen100.0%',
  );
});

it('adds no stats disclosure under the deck', async () => {
  mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  expect(within(view).queryByText('How stats are counted')).toBeNull();
  expect(view.querySelector('details')).toBeNull();
});

it('opens on a summary of the selection with no month selected', async () => {
  mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  expect(
    within(view).getByRole('heading', {
      name: 'Now playing · All history',
    }),
  ).toBeInTheDocument();
  expect(
    within(view).getByRole('button', { name: 'ALPHA' }),
  ).toBeInTheDocument();
  expect(view.querySelector('.home-deck-sub')).toHaveTextContent(
    'Your leading artist, 10 listens ahead of BETA. Most played song: Song one, 14 listens.',
  );
  expect(figure(view, 'of your 112 counted listens')).toHaveTextContent(
    '35.7%',
  );
  expect(figure(view, 'counted listens')).toHaveTextContent(
    /^counted listens40$/,
  );
  expect(figure(view, 'measured hours')).toHaveTextContent(/^measured hours0$/);
  expect(view.querySelector('.home-clock p')).toHaveTextContent(
    '112 counted listens since Nov 3, 2024, over 2 measured hours',
  );
  expect(
    within(
      within(view).getByRole('list', {
        name: 'Next leaders in your whole history',
      }),
    ).getByRole('button', { name: /BETA/ }),
  ).toBeInTheDocument();
  expect(
    within(view).getByRole('button', { name: 'Song one' }),
  ).toBeInTheDocument();
  expect(
    within(view).getByRole('heading', {
      name: 'The records behind your whole history',
    }),
  ).toBeInTheDocument();
  expect(
    within(view).getByText(
      'Albums and songs by counted listens in your whole history.',
    ),
  ).toBeInTheDocument();
  // Only a month has a run, a story, a card and names of its own.
  expect(screen.queryByRole('button', { name: 'Play as story' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save card' })).toBeNull();
  expect(screen.queryByText(/months running at the top/)).toBeNull();
  expect(screen.queryByText(/month at the top/)).toBeNull();
  expect(screen.queryByRole('button', { name: /^Back to/ })).toBeNull();
  const headings = within(view)
    .getAllByRole('heading')
    .filter((h) => !strip().contains(h));
  expect(headings.length).toBeGreaterThan(2);
  for (const heading of headings)
    expect(heading).not.toHaveTextContent(/month/i);
  expect(ownText(view)).not.toMatch(/month/i);
  expect(pressed()).toEqual([]);
  expect(
    screen.getByText(/divided by all counted listens in the selection\./),
  ).toBeInTheDocument();
  // The accent follows the summary's leading artist.
  expect(accent()).toBe(identityColor('alpha'));
});

it('puts the leader on the deck with Up next behind it', async () => {
  mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  const share = within(view)
    .getByText('of your 112 counted listens')
    .parentElement!.querySelector('dd')!;
  // The share rolls in on an odometer and is read once.
  expect(share.querySelector('.kit-odo')).not.toBeNull();
  expect(share.textContent).toBe('35.7%');
  expect(view.querySelector('.home-kicker .kit-eq')).not.toBeNull();
  expect(
    within(view).getByRole('heading', { name: 'Up next' }),
  ).toBeInTheDocument();
  // Each next leader is measured against the one above it.
  const beta = within(
    within(view).getByRole('list', {
      name: 'Next leaders in your whole history',
    }),
  )
    .getByRole('button', { name: /BETA/ })
    .closest('li')!;
  expect(beta.querySelector('.home-queue-gap')!.textContent).toBe(
    '10 listens behind ALPHA',
  );
  expect(beta.querySelectorAll('.kit-eq .is-lit')).toHaveLength(9);
});

const album = (key: string, name: string, events: number) => ({
  key,
  name,
  artist: 'ALPHA',
  image: null,
  events,
  measured_ms: 0,
});
/** A timeline whose selection has albums at and between the marks. */
const certifiedTimeline: HomeTimeline = {
  ...timeline,
  summary: summary({
    albums: [
      album('gold', 'Gold LP', 12000),
      album('silver', 'Silver LP', 5000),
      album('bronze', 'Bronze LP', 2748),
      album('demo', 'Demo', 400),
    ],
  }),
  months: timeline.months.map((m) =>
    m.month === '2025-02'
      ? { ...m, albums: [album('feb', 'Cold LP', 1200)] }
      : m,
  ),
};
/** Each album's tier, pill and next mark (as shown, and as read). */
const certifications = (view: HTMLElement) =>
  [
    ...within(view)
      .getByRole('list', { name: 'Top albums' })
      .querySelectorAll('li'),
  ].map((li) => ({
    tier: li.querySelector('.kit-vinyl')!.getAttribute('data-tier'),
    pill: li.querySelector('.home-cert [aria-hidden]')?.textContent ?? null,
    next:
      li.querySelector('.home-cert-next [aria-hidden]')?.textContent ?? null,
    spoken: li.querySelector('.home-cert-next .sr-only')?.textContent ?? null,
  }));

it("certifies the selection's albums at 1,000, 5,000 and 10,000 listens", async () => {
  const user = userEvent.setup();
  mount(vi.fn(), certifiedTimeline);
  const view = await screen.findByRole('region', { name: 'All history' });
  const items = [
    ...within(view)
      .getByRole('list', { name: 'Top albums' })
      .querySelectorAll('li'),
  ];
  // The next mark reads as what is left, never as a range.
  expect(certifications(view)).toEqual([
    { tier: 'gold', pill: '10K', next: null, spoken: null },
    {
      tier: 'silver',
      pill: '5K',
      next: '5,000 more to 10K',
      spoken: '5,000 more to 10,000 counted listens',
    },
    {
      tier: 'bronze',
      pill: '1K',
      next: '2,252 more to 5K',
      spoken: '2,252 more to 5,000 counted listens',
    },
    {
      tier: null,
      pill: null,
      next: '600 more to 1K',
      spoken: '600 more to 1,000 counted listens',
    },
  ]);
  expect(items[3].querySelector('.home-cert')).toBeNull();
  expect(
    within(items[0]).getByText('Certified at 10,000 counted listens'),
  ).toHaveClass('sr-only');
  expect(
    items.map((li) =>
      li.querySelector('.kit-vinyl')!.hasAttribute('data-spin'),
    ),
  ).toEqual([true, false, false, false]);
  // With bands in the row, every disc holds room for one, so they line up.
  expect(
    items.map((li) =>
      li.querySelector('.kit-vinyl')!.hasAttribute('data-band'),
    ),
  ).toEqual([true, true, true, true]);
  expect(
    within(view).getByText(
      'An album is certified at 1,000, 5,000 and 10,000 counted listens, the marks an artist passes.',
    ),
  ).toBeInTheDocument();
  expect(ownText(view)).not.toMatch(/month/i);
  // Months are not certified.
  await user.click(screen.getByRole('button', { name: /^February 2025/ }));
  const february = screen.getByRole('region', { name: 'February 2025' });
  expect(february.querySelector('.kit-vinyl')).not.toBeNull();
  expect(
    february.querySelector(
      '.home-cert, .home-cert-next, .kit-vinyl-progress, [data-band]',
    ),
  ).toBeNull();
  expect(within(february).queryByText(/An album is certified/)).toBeNull();
});

it('outside All history, albums keep their tier but show no next mark', async () => {
  mount(vi.fn(), certifiedTimeline, 'range=12m&timezone=UTC');
  const view = await screen.findByRole('region', { name: 'Last 12 months' });
  // Certified within the period: ring and pill stay; no line, no band.
  expect(certifications(view)).toEqual([
    { tier: 'gold', pill: '10K', next: null, spoken: null },
    { tier: 'silver', pill: '5K', next: null, spoken: null },
    { tier: 'bronze', pill: '1K', next: null, spoken: null },
    { tier: null, pill: null, next: null, spoken: null },
  ]);
  expect(
    view.querySelector('.home-cert-next, .kit-vinyl-progress, [data-band]'),
  ).toBeNull();
  // An album with nothing to show holds no empty line.
  const demo = within(view)
    .getByRole('button', { name: 'Demo' })
    .closest('li')!;
  expect(demo.querySelector('.home-cert-line')).toBeNull();
  expect(
    within(view).getByText(/An album is certified at 1,000/),
  ).toBeInTheDocument();
});

it('selecting a month opens it and Back returns to the summary', async () => {
  const user = userEvent.setup();
  mount();
  await user.click(
    await screen.findByRole('button', { name: /^February 2025/ }),
  );
  const month = screen.getByRole('region', { name: 'February 2025' });
  expect(
    within(month).getByRole('heading', { name: 'On the deck · February 2025' }),
  ).toBeInTheDocument();
  expect(
    within(month).getByRole('button', { name: 'Play as story' }),
  ).toBeInTheDocument();
  expect(pressed()).toEqual([
    screen.getByRole('button', { name: /^February 2025/ }),
  ]);
  expect(screen.queryByRole('region', { name: 'All history' })).toBeNull();
  expect(
    screen.getByText(/divided by all counted listens that month\./),
  ).toBeInTheDocument();
  expect(accent()).toBe(identityColor('gamma'));
  await user.click(
    within(month).getByRole('button', { name: 'Back to All history' }),
  );
  const view = screen.getByRole('region', { name: 'All history' });
  expect(
    within(view).getByRole('heading', {
      name: 'Now playing · All history',
    }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'February 2025' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Play as story' })).toBeNull();
  expect(pressed()).toEqual([]);
  expect(accent()).toBe(identityColor('alpha'));
});

it('names the selection in the summary', async () => {
  mount(vi.fn(), timeline, 'range=12m&timezone=UTC');
  expect(
    await screen.findByRole('heading', {
      name: 'Now playing · Last 12 months',
    }),
  ).toBeInTheDocument();
  cleanup();
  const user = userEvent.setup();
  mount(vi.fn(), timeline, 'range=custom&from=2023-01-01&to=2023-12-31');
  expect(
    await screen.findByRole('heading', { name: 'Now playing · 2023' }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /^January 2025/ }));
  expect(
    screen.getByRole('button', { name: 'Back to 2023' }),
  ).toBeInTheDocument();
});

it('Back moves keyboard focus to the summary heading', async () => {
  const user = userEvent.setup();
  mount();
  const heading = await screen.findByRole('heading', {
    name: 'Now playing · All history',
  });
  // Opening on the summary takes no focus.
  expect(heading).not.toHaveFocus();
  await user.click(screen.getByRole('button', { name: /^February 2025/ }));
  await user.click(screen.getByRole('button', { name: 'Back to All history' }));
  expect(document.activeElement).toBe(
    screen.getByRole('heading', { name: 'Now playing · All history' }),
  );
});

it('a joint lead is called joint', async () => {
  mount(vi.fn(), {
    ...timeline,
    summary: summary({
      leaders: [leader('alpha', 40, 40 / 112), leader('beta', 40, 40 / 112)],
    }),
  });
  expect(
    (await screen.findByRole('region', { name: 'All history' })).querySelector(
      '.home-deck-sub',
    ),
  ).toHaveTextContent(
    'Your joint leading artist, level with BETA at 40 listens. Most played song: Song one, 14 listens.',
  );
});

it('a new selection returns to the summary', async () => {
  const user = userEvent.setup();
  const { rerender } = mount();
  await user.click(
    await screen.findByRole('button', { name: /^February 2025/ }),
  );
  expect(pressed()).toHaveLength(1);
  rerender('range=12m&timezone=UTC');
  expect(
    await screen.findByRole('heading', {
      name: 'Now playing · Last 12 months',
    }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'February 2025' })).toBeNull();
  expect(pressed()).toEqual([]);
});

it('the strip is reachable by keyboard with no month selected', async () => {
  mount();
  await screen.findByRole('region', { name: 'All history' });
  const stops = within(strip())
    .getAllByRole('button')
    .filter((button) => button.tabIndex === 0);
  expect(stops).toEqual([
    screen.getByRole('button', { name: /^February 2025/ }),
  ]);
});

it('opens details from the summary over the whole selection', async () => {
  const user = userEvent.setup();
  stubDialog();
  const { calls } = mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  await user.click(within(view).getByRole('button', { name: 'ALPHA' }));
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  await waitFor(() =>
    expect(calls).toContain(
      '/api/entity?range=all&timezone=UTC&kind=artist&key=alpha',
    ),
  );
});

it('labels gaps, partial and low-evidence months', async () => {
  mount();
  expect(
    await screen.findByRole('button', {
      name: 'December 2024: no recorded listening',
    }),
  ).toBeDisabled();
  expect(
    screen.getByRole('button', { name: /November 2024: .*partial month/ }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /January 2025: .*few listens/ }),
  ).toBeInTheDocument();
});

it('shows month detail, moves with arrow keys and plays the story at that month', async () => {
  const user = userEvent.setup();
  const onPlayStory = vi.fn();
  mount(onPlayStory);
  const latest = await screen.findByRole('button', { name: /February 2025/ });
  await user.click(latest);
  await user.keyboard('{ArrowLeft}');
  const detail = screen.getByRole('region', { name: 'January 2025' });
  expect(figure(detail, 'counted listens that month')).toHaveTextContent(
    /^counted listens that month12$/,
  );
  expect(within(detail).getByText(/Fewer than 40 listens/)).toBeInTheDocument();
  expect(
    within(detail).getByRole('button', { name: 'ALPHA' }),
  ).toBeInTheDocument();
  expect(within(detail).getByText('40.0%')).toBeInTheDocument();
  expect(
    within(detail).getByRole('button', { name: 'Song one' }),
  ).toBeInTheDocument();
  await user.click(
    within(detail).getByRole('button', { name: 'Play as story' }),
  );
  expect(onPlayStory).toHaveBeenCalledWith('2025-01');
});

it('names the selection as sentences and headings do', () => {
  expect(selectionLabel('range=all&timezone=UTC')).toBe('All history');
  expect(selectionLabel('range=12m&timezone=UTC')).toBe('Last 12 months');
  expect(selectionLabel('range=6m&anchor=latest')).toBe('Last 6 months');
  expect(selectionLabel('range=28d&anchor=today')).toBe('Last 28 days');
  expect(
    selectionLabel('range=custom&from=2023-01-01&to=2023-12-31&timezone=UTC'),
  ).toBe('2023');
  expect(selectionLabel('range=custom&from=2023-01-01&to=2023-03-03')).toBe(
    '2023-01-01 – 2023-03-03',
  );
});

it('month queries intersect the month with the selected period', () => {
  expect(
    monthQuery('range=all&timezone=UTC', '2025-02', { from: null, to: null }),
  ).toBe('range=custom&timezone=UTC&from=2025-02-01&to=2025-02-28');
  expect(
    monthQuery('range=6m&anchor=latest&timezone=UTC', '2024-09', {
      from: '2024-09-14',
      to: '2025-03-14',
    }),
  ).toBe('range=custom&timezone=UTC&from=2024-09-14&to=2024-09-30');
});

it('skips recording gaps with arrow keys and jumps with Home and End', async () => {
  const user = userEvent.setup();
  mount();
  const latest = await screen.findByRole('button', { name: /February 2025/ });
  await user.click(latest);
  await user.keyboard('{Home}');
  const first = screen.getByRole('button', { name: /November 2024/ });
  expect(first).toHaveAttribute('aria-pressed', 'true');
  expect(first).toHaveFocus();
  expect(
    screen.getByRole('region', { name: 'November 2024' }),
  ).toHaveTextContent(/Partial month/);
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('button', { name: /January 2025/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await user.keyboard('{End}');
  expect(screen.getByRole('button', { name: /February 2025/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(
    screen.getByRole('region', { name: 'February 2025' }),
  ).toHaveTextContent(/Partial month: the selection/);
});

it('reports truncation, unknown measured time and empty selections', async () => {
  const user = userEvent.setup();
  mount(vi.fn(), {
    ...timeline,
    truncated: true,
    summary: {
      events: 0,
      measured_ms: 0,
      measured_events: 0,
      active_days: 0,
      months: 0,
      leaders: [],
      songs: [],
      albums: [],
    },
    months: [month('2025-03', { measured_events: 0, measured_ms: 0 })],
  });
  // The 240-month window caps the timeline under both views.
  const march = await screen.findByRole('button', { name: /^March 2025/ });
  expect(screen.getByRole('region', { name: 'All history' })).toBeVisible();
  expect(
    screen.getByText('The timeline shows the latest 240 months.'),
  ).toBeVisible();
  await user.click(march);
  expect(
    screen.getByText('The timeline shows the latest 240 months.'),
  ).toBeVisible();
  expect(
    figure(
      screen.getByRole('region', { name: 'March 2025' }),
      'measured hours that month',
    ),
  ).toHaveTextContent(/unknown$/);
  // The summary has no listens, so no next mark is drawn.
  expect(document.querySelector('.home-clock-goal')).toBeNull();
  cleanup();
  mount(vi.fn(), { ...timeline, months: [] });
  expect(
    await screen.findByText('No listening in this selection.'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('region', { name: 'Who led each month' }),
  ).toBeNull();
});

it("draws each month as a bar in its leader's colour, with a band under each run", async () => {
  mount();
  expect(
    await screen.findByRole('heading', { name: 'Who led each month' }),
  ).toBeInTheDocument();
  // The recorded gap in December ends the run: January starts a new band.
  expect(
    [...strip().querySelectorAll<HTMLElement>('.kit-wave-band')].map((b) => [
      b.textContent,
      b.style.getPropertyValue('--start'),
      b.style.getPropertyValue('--span'),
    ]),
  ).toEqual([
    ['ALPHA', '0', '1'],
    ['ALPHA', '2', '1'],
    ['GAMMA', '3', '1'],
  ]);
  // Bars carry no text: their labels say it all.
  const february = screen.getByRole('button', { name: /^February 2025/ });
  expect(february.style.getPropertyValue('--bar-color')).toBe(
    identityColor('gamma'),
  );
  expect(february.style.getPropertyValue('--h')).toBe('1');
  expect(february.textContent).toBe('');
  expect(
    screen
      .getByRole('button', { name: /^January 2025/ })
      .style.getPropertyValue('--h'),
  ).toBe('0.24');
});

it('puts the waveform inside the deck, under the leader and above Up next', async () => {
  const { calls, client, rerender } = mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  expect(deck()).toContainElement(strip());
  const heading = within(view).getByRole('heading', {
    name: 'Now playing · All history',
  });
  expect(
    heading.compareDocumentPosition(strip()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    strip().compareDocumentPosition(
      within(view).getByRole('heading', { name: 'Up next' }),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  // Chapters arrive late, so none sit in the tile.
  expect(deck().querySelector('.home-chapters')).toBeNull();
  await waitFor(() => {
    expect(calls).toContain('/api/chapters');
    expect(client.isFetching()).toBe(0);
  });
  expect(document.querySelector('.home-chapters')).toBeNull();
  expect(view.querySelector('.home-clock p')).toHaveTextContent(
    '112 counted listens since Nov 3, 2024, over 2 measured hours',
  );
  // The tag over the playhead says when the last listen was.
  expect(
    within(strip()).getByText('Last listen').parentElement,
  ).toHaveTextContent('Last listen Feb 14, 2025');
  // The moment's replay is the deck's play button, not a control of the waveform.
  expect(within(strip()).queryByRole('button', { name: /^Replay/ })).toBeNull();
  expect(
    within(deck()).getByRole('button', { name: 'Replay since 2024' }),
  ).toBeInTheDocument();
  rerender('range=12m&timezone=UTC');
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  expect(document.querySelector('.home-clock p')).toHaveTextContent(
    '112 counted listens in the last 12 months, over 2 measured hours',
  );
});

it('draws the way to the next listens mark over All history only', async () => {
  const { rerender } = mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  expect(view.querySelector('.home-clock-goal')).toHaveTextContent(
    '−888 to 1,000 listens: about 74 months at the pace of your last month. 98 hours to 100 hours.',
  );
  // From the last listen, half way through February, to a flag held at the end of its room.
  const flag = strip().querySelector<HTMLElement>('.kit-wave-goal')!;
  expect(flag).toHaveAttribute('aria-hidden', 'true');
  expect(flag).toHaveTextContent('1,000');
  expect(flag.style.getPropertyValue('--goal-from')).toBe('3.5');
  expect(flag).toHaveAttribute('data-beyond');
  expect(document.querySelector('.home-footnote')).toHaveTextContent(
    'The pace is your last complete month with listening, January 2025: 12 listens.',
  );
  rerender('range=12m&timezone=UTC');
  await screen.findByRole('heading', { name: 'Now playing · Last 12 months' });
  expect(document.querySelector('.home-clock-goal')).toBeNull();
  expect(strip().querySelector('.kit-wave-goal')).toBeNull();
  expect(document.querySelector('.home-footnote')).not.toHaveTextContent(
    /pace/,
  );
});

it('a month goes on the deck in place: the waveform stays, with focus on its bar', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('region', { name: 'All history' });
  const group = within(strip()).getByRole('group');
  await user.click(screen.getByRole('button', { name: /^February 2025/ }));
  await user.keyboard('{ArrowLeft}');
  const view = screen.getByRole('region', { name: 'January 2025' });
  expect(
    within(view).getByRole('heading', { name: 'On the deck · January 2025' }),
  ).toBeInTheDocument();
  expect(view).toContainElement(strip());
  expect(within(strip()).getByRole('group')).toBe(group);
  expect(screen.getByRole('button', { name: /^January 2025/ })).toHaveFocus();
  // A bar says which month it is itself: the deck announces only its steps.
  expect(within(deck()).getByRole('status')).toBeEmptyDOMElement();
  expect(view.querySelector('.home-deck-sub')).toHaveTextContent(
    'The leading artist of January 2025, 10 listens ahead of BETA. Most played song: Song one, 7 listens.',
  );
  expect(figure(view, 'of the month’s counted listens')).toHaveTextContent(
    '40.0%',
  );
  expect(within(strip()).getByText('Jan 2025').parentElement).toHaveTextContent(
    'Jan 2025 ALPHA 40%',
  );
  expect(within(view).getByText(/^Fewer than 40 listens/)).toBeInTheDocument();
});

it('steps through listened months in place, skipping gaps, and keeps focus at the ends', async () => {
  const user = userEvent.setup();
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  const later = within(view).getByRole('button', { name: 'Later month' });
  expect(later).toHaveAttribute('aria-disabled', 'true');
  const earlier = within(view).getByRole('button', { name: 'Latest month' });
  const status = within(deck()).getByRole('status');
  expect(status).toBeEmptyDOMElement();
  await user.click(earlier);
  expect(
    screen.getByRole('region', { name: 'February 2025' }),
  ).toBeInTheDocument();
  // The step moved the deck away from the focus, so it is announced.
  expect(status).toHaveTextContent(/^On the deck: February 2025$/);
  expect(earlier).toHaveAccessibleName('Earlier month');
  expect(earlier).toHaveFocus();
  expect(pressed()).toEqual([
    screen.getByRole('button', { name: /^February 2025/ }),
  ]);
  // December had no listening: the deck skips it.
  await user.click(earlier);
  expect(
    screen.getByRole('region', { name: 'January 2025' }),
  ).toBeInTheDocument();
  expect(status).toHaveTextContent(/^On the deck: January 2025$/);
  expect(later).toHaveAttribute('aria-disabled', 'false');
  await user.click(earlier);
  expect(
    screen.getByRole('region', { name: 'November 2024' }),
  ).toBeInTheDocument();
  expect(earlier).toHaveAttribute('aria-disabled', 'true');
  await user.click(earlier);
  expect(
    screen.getByRole('region', { name: 'November 2024' }),
  ).toBeInTheDocument();
  expect(earlier).toHaveFocus();
  await user.click(later);
  expect(
    screen.getByRole('region', { name: 'January 2025' }),
  ).toBeInTheDocument();
  expect(scroll).not.toHaveBeenCalled();
  // @ts-expect-error jsdom has no scrollIntoView of its own to restore.
  delete Element.prototype.scrollIntoView;
});

it('Pause motion holds the page’s loops, across months, until Play motion', async () => {
  const user = userEvent.setup();
  // The moment has played this session, so the page is at rest.
  sessionStorage.setItem('spotystats-moment:home', '1');
  mount();
  await screen.findByRole('region', { name: 'All history' });
  const home = document.querySelector<HTMLElement>('.home')!;
  const pause = within(deck()).getByRole('button', { name: 'Pause motion' });
  expect(home).not.toHaveAttribute('data-paused');
  // It holds the page, not only the tile: the kicker's bars, the live month,
  // and below the tile Up next's bars.
  expect(home).toContainElement(document.querySelector('.home-kicker .kit-eq'));
  expect(home).toContainElement(
    document.querySelector('.home-queue-gap .kit-eq'),
  );
  expect(deck()).not.toContainElement(
    document.querySelector('.home-queue-gap .kit-eq'),
  );
  expect(
    screen.getByRole('button', { name: /^February 2025/ }),
  ).toHaveAttribute('data-live');
  await user.click(pause);
  expect(home).toHaveAttribute('data-paused');
  expect(deck()).not.toHaveAttribute('data-paused');
  expect(pause).toHaveAccessibleName('Play motion');
  expect(pause).toHaveFocus();
  // A month on the deck keeps the pause.
  await user.click(screen.getByRole('button', { name: /^January 2025/ }));
  expect(home).toHaveAttribute('data-paused');
  expect(pause).toHaveAccessibleName('Play motion');
  await user.click(pause);
  expect(home).not.toHaveAttribute('data-paused');
});

it('Replay ends a pause, and a pause during the moment waits for it to land', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  sessionStorage.setItem('spotystats-moment:home', '1');
  mount();
  await screen.findByRole('region', { name: 'All history' });
  const home = document.querySelector<HTMLElement>('.home')!;
  const pause = within(deck()).getByRole('button', { name: 'Pause motion' });
  await user.click(pause);
  expect(home).toHaveAttribute('data-paused');
  await user.click(
    within(deck()).getByRole('button', { name: 'Replay since 2024' }),
  );
  expect(home).toHaveAttribute('data-moment', 'play');
  expect(home).not.toHaveAttribute('data-paused');
  expect(pause).toHaveAccessibleName('Pause motion');
  // Paused mid-moment, the entrances still land; the loops pause after.
  await user.click(pause);
  expect(pause).toHaveAccessibleName('Play motion');
  expect(home).toHaveAttribute('data-moment', 'play');
  expect(home).not.toHaveAttribute('data-paused');
  act(() => vi.advanceTimersByTime(MOMENT_MS));
  expect(home).toHaveAttribute('data-moment', 'still');
  expect(home).toHaveAttribute('data-paused');
});

it('drops a new leader’s picture in, never on page open or while paused', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('region', { name: 'All history' });
  const art = () => deck().querySelector('.home-deck-art')!;
  expect(art()).not.toHaveClass('is-swapped');
  // February is GAMMA's: its picture drops in.
  await user.click(
    within(deck()).getByRole('button', { name: 'Latest month' }),
  );
  expect(art()).toHaveClass('is-swapped');
  // January is ALPHA's: while motion is paused, it simply appears, and
  // playing motion again drops nothing.
  await user.click(
    within(deck()).getByRole('button', { name: 'Pause motion' }),
  );
  await user.click(
    within(deck()).getByRole('button', { name: 'Earlier month' }),
  );
  expect(
    screen.getByRole('region', { name: 'January 2025' }),
  ).toBeInTheDocument();
  expect(art()).not.toHaveClass('is-swapped');
  await user.click(within(deck()).getByRole('button', { name: 'Play motion' }));
  expect(art()).not.toHaveClass('is-swapped');
  await user.click(within(deck()).getByRole('button', { name: 'Later month' }));
  expect(art()).toHaveClass('is-swapped');
});

it('sets a CJK leader in its own spacing', async () => {
  mount(vi.fn(), {
    ...timeline,
    summary: summary({ leaders: [leader('植田真梨恵', 40, 40 / 112)] }),
  });
  const name = (
    await screen.findByRole('button', { name: '植田真梨恵' })
  ).closest('.home-deck-name')!;
  expect(name).toHaveAttribute('data-cjk');
  expect(name).not.toHaveAttribute('data-long');
});

it('plays the timeline once per session and replays it on request', async () => {
  const user = userEvent.setup();
  sessionStorage.clear();
  mount();
  await screen.findByRole('region', { name: 'All history' });
  expect(document.querySelector('.home')).toHaveAttribute(
    'data-moment',
    'play',
  );
  expect(sessionStorage.getItem('spotystats-moment:home')).toBe('1');
  cleanup();
  mount();
  await screen.findByRole('region', { name: 'All history' });
  expect(document.querySelector('.home')).toHaveAttribute(
    'data-moment',
    'still',
  );
  await user.click(screen.getByRole('button', { name: 'Replay since 2024' }));
  expect(document.querySelector('.home')).toHaveAttribute(
    'data-moment',
    'play',
  );
});

it('a new selection opens on the finished timeline', async () => {
  sessionStorage.clear();
  const { rerender } = mount();
  await screen.findByRole('region', { name: 'All history' });
  rerender('range=12m&timezone=UTC');
  await screen.findByRole('heading', {
    name: 'Now playing · Last 12 months',
  });
  expect(document.querySelector('.home')).toHaveAttribute(
    'data-moment',
    'still',
  );
});

it('reduced motion shows the finished timeline with no replay', async () => {
  sessionStorage.clear();
  localStorage.setItem('spotystats-reduced-motion', 'true');
  mount();
  await screen.findByRole('region', { name: 'All history' });
  expect(document.querySelector('.home')).toHaveAttribute(
    'data-moment',
    'still',
  );
  expect(screen.queryByRole('button', { name: /^Replay/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /motion$/ })).toBeNull();
});

it('names the selection mid-sentence', () => {
  expect(selectionPhrase('range=all&timezone=UTC')).toBe('your whole history');
  expect(selectionPhrase('range=12m&timezone=UTC')).toBe('the last 12 months');
  expect(selectionPhrase('range=6m&anchor=latest')).toBe('the last 6 months');
  expect(selectionPhrase('range=28d&anchor=today')).toBe('the last 28 days');
  expect(
    selectionPhrase('range=custom&from=2023-01-01&to=2023-12-31&timezone=UTC'),
  ).toBe('2023');
  expect(selectionPhrase('range=custom&from=2023-01-01&to=2023-03-03')).toBe(
    '2023-01-01 – 2023-03-03',
  );
  expect(selectionPhrase('range=custom')).toBe('custom dates');
});

it('detects All history by the range', () => {
  expect(isAllHistory('')).toBe(true);
  expect(isAllHistory('range=all&timezone=UTC')).toBe(true);
  expect(isAllHistory('range=12m')).toBe(false);
  expect(isAllHistory('range=custom&from=2023-01-01&to=2023-12-31')).toBe(
    false,
  );
});

/**
 * Home as the app mounts it: a span becomes the custom period in the same
 * update, and the earlier period is offered as the way back.
 */
function mountSpans(
  first = 'range=12m&timezone=UTC',
  body: HomeTimeline = timeline,
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return homeReply(url, { timeline: body });
    }),
  );
  const onSelectPeriod = vi.fn();
  const onBack = vi.fn();
  function Harness() {
    const [query, setQuery] = useState(first);
    return (
      <Home
        query={query}
        timezone="UTC"
        onSelectPeriod={(from, to) => {
          onSelectPeriod(from, to);
          setQuery(`range=custom&from=${from}&to=${to}&timezone=UTC`);
        }}
        periodBack={
          query === first
            ? undefined
            : {
                label: 'Last 12 months',
                onBack: () => {
                  onBack();
                  setQuery(first);
                },
              }
        }
      />
    );
  }
  renderWithQuery(<Harness />);
  const timelines = () =>
    calls.filter((url) => url.startsWith('/api/home-timeline'));
  return { timelines, onSelectPeriod, onBack };
}
const months = () => within(strip()).getByRole('group');
const measured = () =>
  vi.spyOn(months(), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 400,
  } as DOMRect);

it('a span of months covers whole months inside the period’s own edges', () => {
  const open = { from: null, to: null };
  expect(spanDates('2024-11', '2025-02', open)).toEqual({
    from: '2024-11-01',
    to: '2025-02-28',
  });
  expect(spanDates('2024-02', '2024-02', open).to).toBe('2024-02-29');
  expect(
    spanDates('2024-11', '2025-02', { from: '2024-11-03', to: '2025-02-14' }),
  ).toEqual({ from: '2024-11-03', to: '2025-02-14' });
});

it('dragging across the timeline makes the months the period, on release only', async () => {
  const user = userEvent.setup();
  const { timelines, onSelectPeriod } = mountSpans();
  await screen.findByRole('heading', { name: /Now playing/ });
  measured();

  await user.pointer([
    { keys: '[MouseLeft>]', target: months(), coords: { clientX: 10 } },
    { coords: { clientX: 250 } },
  ]);
  // The span is named over the bars; the deck still shows the summary.
  expect(document.querySelector('.kit-wave-tag')).toHaveTextContent(
    'Nov 2024 – Jan 2025 62 listens',
  );
  expect(pressed()).toHaveLength(0);
  expect(onSelectPeriod).not.toHaveBeenCalled();
  expect(timelines()).toHaveLength(1);

  await user.pointer({ keys: '[/MouseLeft]' });
  expect(onSelectPeriod.mock.calls).toEqual([['2024-11-01', '2025-01-31']]);
  // The new period is asked for once, and opens on its summary.
  await waitFor(() => expect(timelines()).toHaveLength(2));
  expect(timelines()[1]).toContain(
    'range=custom&from=2024-11-01&to=2025-01-31',
  );
  await screen.findByRole('heading', { name: /Now playing/ });
  expect(pressed()).toHaveLength(0);

  // A click still puts its month on the deck.
  await user.click(
    within(strip()).getByRole('button', { name: /^January 2025/ }),
  );
  expect(pressed()).toHaveLength(1);
  expect(onSelectPeriod).toHaveBeenCalledTimes(1);
});

it('Shift with the arrows and Enter make the same span the period', async () => {
  const user = userEvent.setup();
  const { onSelectPeriod } = mountSpans();
  await screen.findByRole('heading', { name: /Now playing/ });
  expect(strip()).toHaveTextContent(/Drag across months, or hold Shift/);
  within(strip())
    .getByRole('button', { name: /^February 2025/ })
    .focus();
  await user.keyboard('{Shift>}{ArrowLeft}{ArrowLeft}{/Shift}');
  expect(within(strip()).getByRole('status')).toHaveTextContent(
    'December 2024 to February 2025, 62 listens. Enter to apply, Escape to cancel.',
  );
  await user.keyboard('{Enter}');
  expect(onSelectPeriod.mock.calls).toEqual([['2024-12-01', '2025-02-28']]);
  expect(pressed()).toHaveLength(0);
});

it('offers the way back from a dragged span and lands focus on the new period', async () => {
  const user = userEvent.setup();
  const { onBack } = mountSpans();
  await screen.findByRole('heading', { name: /Now playing/ });
  expect(
    screen.queryByRole('button', { name: /^Back to/ }),
  ).not.toBeInTheDocument();
  measured();
  await user.pointer([
    { keys: '[MouseLeft>]', target: months(), coords: { clientX: 10 } },
    { coords: { clientX: 250 } },
    { keys: '[/MouseLeft]' },
  ]);
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: /Now playing/ })).toHaveFocus(),
  );
  expect(
    screen.getByRole('heading', { name: /Now playing/ }),
  ).toHaveTextContent('2024-11-01 – 2025-01-31');

  await user.click(
    screen.getByRole('button', { name: 'Back to Last 12 months' }),
  );
  expect(onBack).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: /Now playing/ })).toHaveFocus(),
  );
  expect(
    screen.queryByRole('button', { name: /^Back to/ }),
  ).not.toBeInTheDocument();
});

it('without a way to set the period, a drag browses months as before', async () => {
  const user = userEvent.setup();
  mount(vi.fn(), timeline, 'range=12m&timezone=UTC');
  await screen.findByRole('heading', { name: /Now playing/ });
  expect(strip()).not.toHaveTextContent(/Drag across months/);
  measured();
  await user.pointer([
    { keys: '[MouseLeft>]', target: months(), coords: { clientX: 10 } },
    { coords: { clientX: 250 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(pressed().map((bar) => bar.getAttribute('aria-label'))).toEqual([
    expect.stringMatching(/^January 2025/),
  ]);
  expect(document.querySelector('.kit-wave-span')).toBeNull();
});

it('a span of months with no listening is not made the period', async () => {
  const user = userEvent.setup();
  const quiet = { events: 0, leaders: [], songs: [], active_days: 0 };
  const { timelines, onSelectPeriod } = mountSpans(undefined, {
    ...timeline,
    months: timeline.months.map((m) =>
      m.month === '2025-01' ? { ...m, ...quiet } : m,
    ),
  });
  await screen.findByRole('heading', { name: /Now playing/ });
  measured();
  // December 2024 and January 2025 are both gaps.
  await user.pointer([
    { keys: '[MouseLeft>]', target: months(), coords: { clientX: 110 } },
    { coords: { clientX: 250 } },
  ]);
  expect(document.querySelector('.kit-wave-tag')).toHaveTextContent(
    'Dec 2024 – Jan 2025 0 listens',
  );
  await user.pointer({ keys: '[/MouseLeft]' });
  expect(onSelectPeriod).not.toHaveBeenCalled();
  expect(timelines()).toHaveLength(1);
  expect(document.querySelector('.kit-wave-span')).toBeNull();
});

it('fetches view=month once on demand for slim overview months and caches revisits', async () => {
  const user = userEvent.setup();
  const overviewPayload: HomeTimeline = {
    ...timeline,
    view: 'overview',
    months: timeline.months.map((m) => ({
      ...m,
      leaders: m.leaders.slice(0, 1),
      songs: [],
      albums: [],
    })),
    media: {
      'artist:gamma': { image: null, url: null },
      'artist:alpha': { image: null, url: null },
    },
  };
  const febBase = timeline.months.find((m) => m.month === '2025-02')!;
  const febFull = {
    ...febBase,
    leaders: [febBase.leaders[0], leader('delta', 12, 0.24)],
    songs: [
      {
        key: 'gamma-song',
        name: 'Gamma Song',
        artist: 'GAMMA',
        events: 9,
        measured_ms: 1800000,
      },
    ],
  };
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes('view=month') && url.includes('month=2025-02')) {
        return new Response(
          JSON.stringify({
            view: 'month',
            revision: timeline.revision,
            period: timeline.period,
            from: timeline.from,
            to: timeline.to,
            month: febFull,
            media: {
              'artist:delta': {
                image: 'https://i.scdn.co/image/delta-portrait',
                url: null,
              },
            },
          }),
        );
      }
      return homeReply(url, { timeline: overviewPayload });
    }),
  );
  renderWithQuery(<Home query="range=all&timezone=UTC" timezone="UTC" />);
  const febButton = await screen.findByRole('button', {
    name: /February 2025: GAMMA 60%/,
  });
  expect(calls.filter((u) => u.includes('view=month'))).toHaveLength(0);

  // Clicking February 2025 fetches view=month once and renders full MonthDetail.
  await user.click(febButton);
  expect(
    await screen.findByRole('heading', { name: 'Up next in February 2025' }),
  ).toBeInTheDocument();
  expect(screen.getByText('Gamma Song')).toBeInTheDocument();
  expect(calls.filter((u) => u.includes('view=month'))).toEqual([
    '/api/home-timeline?range=all&timezone=UTC&view=month&month=2025-02',
  ]);

  // Returning to summary and revisiting February 2025 uses TanStack Query cache (no second fetch).
  await user.click(screen.getByRole('button', { name: 'Back to All history' }));
  await user.click(febButton);
  expect(
    await screen.findByRole('heading', { name: 'Up next in February 2025' }),
  ).toBeInTheDocument();
  expect(calls.filter((u) => u.includes('view=month'))).toHaveLength(1);
});

it('skips view=month fetch when overview already carries detail_month (even with zero songs/albums)', async () => {
  const emptyDetailMonth = month('2025-02', {
    leaders: [leader('gamma', 30, 0.6)],
    songs: [],
    albums: [],
  });
  const overviewWithDetail: HomeTimeline = {
    ...timeline,
    view: 'overview',
    detail_month: '2025-02',
    months: [emptyDetailMonth],
  };
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return homeReply(url, { timeline: overviewWithDetail });
    }),
  );
  renderWithQuery(
    <Home query="range=all&timezone=UTC" timezone="UTC" month="2025-02" />,
  );
  await screen.findByRole('region', { name: 'February 2025' });
  expect(screen.getByRole('button', { name: 'Save card' })).toBeInTheDocument();
  expect(calls.filter((u) => u.includes('view=month'))).toHaveLength(0);
});

it('debounces view=month fetches when scrubbing across months with arrow keys', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const overviewPayload: HomeTimeline = {
    ...timeline,
    view: 'overview',
    months: timeline.months.map((m) => ({
      ...m,
      leaders: m.leaders.slice(0, 1),
      songs: [],
      albums: [],
    })),
    media: {
      'artist:gamma': { image: null, url: null },
      'artist:alpha': { image: null, url: null },
    },
  };
  const novBase = timeline.months.find((m) => m.month === '2024-11')!;
  const novFull = {
    ...novBase,
    leaders: [novBase.leaders[0], leader('beta', 10, 0.2)],
    songs: [
      {
        key: 'nov-song',
        name: 'November Song',
        artist: 'ALPHA',
        events: 8,
        measured_ms: 1200000,
      },
    ],
  };
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes('view=month') && url.includes('month=2024-11')) {
        return new Response(
          JSON.stringify({
            view: 'month',
            revision: timeline.revision,
            period: timeline.period,
            from: timeline.from,
            to: timeline.to,
            month: novFull,
            media: {},
          }),
        );
      }
      return homeReply(url, { timeline: overviewPayload });
    }),
  );
  renderWithQuery(<Home query="range=all&timezone=UTC" timezone="UTC" />);
  const febButton = await screen.findByRole('button', {
    name: /February 2025: GAMMA 60%/,
  });

  // Rapidly move from February 2025 -> January 2025 -> November 2024 without pausing.
  await user.click(febButton);
  await user.keyboard('{ArrowLeft}{ArrowLeft}');
  expect(
    screen.getByRole('region', { name: 'November 2024' }),
  ).toBeInTheDocument();
  expect(calls.filter((u) => u.includes('view=month'))).toEqual([]);

  // After the chosen month settles for ~250 ms, only the final month is fetched.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(250);
  });
  expect(
    await screen.findByRole('heading', { name: 'Up next in November 2024' }),
  ).toBeInTheDocument();
  expect(screen.getByText('November Song')).toBeInTheDocument();
  expect(calls.filter((u) => u.includes('view=month'))).toEqual([
    '/api/home-timeline?range=all&timezone=UTC&view=month&month=2024-11',
  ]);
});

it('does not claim sole leadership on a tied month while view=month is loading or fails', async () => {
  const user = userEvent.setup();
  const overviewPayload: HomeTimeline = {
    ...timeline,
    view: 'overview',
    months: timeline.months.map((m) =>
      m.month === '2025-02'
        ? {
            ...m,
            events: 50,
            leaders: [leader('gamma', 20, 0.4)],
            songs: [],
            albums: [],
          }
        : {
            ...m,
            leaders: m.leaders.slice(0, 1),
            songs: [],
            albums: [],
          },
    ),
    media: {
      'artist:gamma': { image: null, url: null },
      'artist:alpha': { image: null, url: null },
    },
  };
  const febTied = {
    ...timeline.months.find((m) => m.month === '2025-02')!,
    events: 50,
    leaders: [leader('gamma', 20, 0.4), leader('delta', 20, 0.4)],
    songs: [],
    albums: [],
  };
  let attempt = 0;
  let releaseFirst: (() => void) | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('view=month') && url.includes('month=2025-02')) {
        attempt += 1;
        if (attempt === 1) {
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
          return new Response(JSON.stringify({ error: 'Server busy' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            view: 'month',
            revision: timeline.revision,
            period: timeline.period,
            from: timeline.from,
            to: timeline.to,
            month: febTied,
            media: {},
          }),
        );
      }
      return homeReply(url, { timeline: overviewPayload });
    }),
  );
  renderWithQuery(<Home query="range=all&timezone=UTC" timezone="UTC" />);
  const febButton = await screen.findByRole('button', {
    name: /February 2025: GAMMA 40%/,
  });

  await user.click(febButton);
  const view = screen.getByRole('region', { name: 'February 2025' });
  // While debouncing and while loading, the deck must not assert sole leadership.
  expect(view.querySelector('.home-deck-sub')).toBeNull();
  expect(deck().textContent).not.toContain(
    'The leading artist of February 2025',
  );

  await waitFor(() => expect(releaseFirst).not.toBeNull());
  expect(view.querySelector('.home-deck-sub')).toBeNull();
  expect(deck().textContent).not.toContain(
    'The leading artist of February 2025',
  );

  // If the month detail request fails, the deck still must not assert sole leadership.
  releaseFirst!();
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(view.querySelector('.home-deck-sub')).toBeNull();
  expect(deck().textContent).not.toContain(
    'The leading artist of February 2025',
  );

  // Once the retry resolves, the true joint-leadership copy appears.
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() =>
    expect(view.querySelector('.home-deck-sub')).toHaveTextContent(
      'Joint leading artist of February 2025, level with DELTA at 20 listens.',
    ),
  );
});

it('requests view=overview with active month on mount and keeps MonthDetail mounted across refetches', async () => {
  const query = 'range=all&timezone=UTC';
  const febBase = timeline.months.find((m) => m.month === '2025-02')!;
  const febFull = {
    ...febBase,
    leaders: [leader('gamma', 30, 0.6), leader('delta', 20, 0.4)],
    songs: [
      {
        key: 'feb-song',
        name: 'February Song',
        artist: 'GAMMA',
        events: 12,
        measured_ms: 1800000,
      },
    ],
  };
  const overviewWithDetail: HomeTimeline = {
    ...timeline,
    view: 'overview',
    detail_month: '2025-02',
    months: timeline.months.map((m) =>
      m.month === '2025-02'
        ? febFull
        : { ...m, leaders: m.leaders.slice(0, 1), songs: [], albums: [] },
    ),
  };
  const overviewWithoutDetail: HomeTimeline = {
    ...timeline,
    view: 'overview',
    months: timeline.months.map((m) => ({
      ...m,
      leaders: m.leaders.slice(0, 1),
      songs: [],
      albums: [],
    })),
  };
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith('/api/home-timeline')) {
        const params = new URL(url, 'http://localhost').searchParams;
        const body =
          params.get('view') === 'overview' && params.get('month') === '2025-02'
            ? overviewWithDetail
            : overviewWithoutDetail;
        return homeReply(url, { timeline: body });
      }
      return homeReply(url, { timeline: overviewWithDetail });
    }),
  );

  const { client } = renderWithQuery(
    <Home query={query} timezone="UTC" month="2025-02" />,
  );

  const detailHeading = await screen.findByRole('heading', {
    name: 'Up next in February 2025',
  });
  expect(screen.getByText('February Song')).toBeInTheDocument();
  expect(calls.filter((u) => u.startsWith('/api/home-timeline'))).toEqual([
    '/api/home-timeline?range=all&timezone=UTC&view=overview&month=2025-02',
  ]);
  expect(calls.filter((u) => u.includes('view=month'))).toHaveLength(0);

  await act(async () => {
    await client.invalidateQueries({ queryKey: ['home-timeline', query] });
  });

  await waitFor(() =>
    expect(
      calls.filter((u) => u.startsWith('/api/home-timeline')),
    ).toHaveLength(2),
  );
  expect(calls.filter((u) => u.startsWith('/api/home-timeline'))).toEqual([
    '/api/home-timeline?range=all&timezone=UTC&view=overview&month=2025-02',
    '/api/home-timeline?range=all&timezone=UTC&view=overview&month=2025-02',
  ]);
  expect(calls.filter((u) => u.includes('view=month'))).toHaveLength(0);
  expect(
    screen.getByRole('heading', { name: 'Up next in February 2025' }),
  ).toBe(detailHeading);
  expect(screen.queryByText(/Gathering February 2025/)).not.toBeInTheDocument();
});

it('does not refetch overview when switching months on the scrubber and preserves the 250ms view=month debounce', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const febBase = timeline.months.find((m) => m.month === '2025-02')!;
  const novBase = timeline.months.find((m) => m.month === '2024-11')!;
  const novFull = {
    ...novBase,
    leaders: [novBase.leaders[0], leader('beta', 10, 0.2)],
    songs: [
      {
        key: 'nov-song',
        name: 'November Song',
        artist: 'ALPHA',
        events: 8,
        measured_ms: 1200000,
      },
    ],
  };
  const overviewWithFebDetail: HomeTimeline = {
    ...timeline,
    view: 'overview',
    detail_month: '2025-02',
    months: timeline.months.map((m) =>
      m.month === '2025-02'
        ? { ...febBase, leaders: [leader('gamma', 30, 0.6)] }
        : { ...m, leaders: m.leaders.slice(0, 1), songs: [], albums: [] },
    ),
  };
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes('view=month') && url.includes('month=2024-11')) {
        return new Response(
          JSON.stringify({
            view: 'month',
            revision: timeline.revision,
            period: timeline.period,
            from: timeline.from,
            to: timeline.to,
            month: novFull,
            media: {},
          }),
        );
      }
      return homeReply(url, { timeline: overviewWithFebDetail });
    }),
  );

  renderWithQuery(
    <Home query="range=all&timezone=UTC" timezone="UTC" month="2025-02" />,
  );

  await screen.findByRole('region', { name: 'February 2025' });
  expect(calls.filter((u) => u.includes('view=overview'))).toEqual([
    '/api/home-timeline?range=all&timezone=UTC&view=overview&month=2025-02',
  ]);
  expect(calls.filter((u) => u.includes('view=month'))).toEqual([]);

  const novButton = screen.getByRole('button', {
    name: /November 2024:/,
  });
  await user.click(novButton);
  expect(
    screen.getByRole('region', { name: 'November 2024' }),
  ).toBeInTheDocument();
  expect(calls.filter((u) => u.includes('view=overview'))).toHaveLength(1);
  expect(calls.filter((u) => u.includes('view=month'))).toEqual([]);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(249);
  });
  expect(calls.filter((u) => u.includes('view=month'))).toEqual([]);

  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(
    await screen.findByRole('heading', { name: 'Up next in November 2024' }),
  ).toBeInTheDocument();
  expect(screen.getByText('November Song')).toBeInTheDocument();
  expect(calls.filter((u) => u.includes('view=overview'))).toHaveLength(1);
  expect(calls.filter((u) => u.includes('view=month'))).toEqual([
    '/api/home-timeline?range=all&timezone=UTC&view=month&month=2024-11',
  ]);
});
