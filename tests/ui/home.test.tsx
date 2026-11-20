import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  isAllHistory,
  selectionLabel,
  selectionPhrase,
} from '../../src/components/filters/selection-label';
import { Home } from '../../src/components/home/Home';
import { monthQuery } from '../../src/components/home/month-query';
import { identityColor } from '../../src/components/motion/identityColor';
import type {
  HomeMonth,
  HomeSummary,
  HomeTimeline,
} from '../../src/shared/home-timeline';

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
  leaders: [leader('alpha', 20, 0.4), leader('beta', 10, 0.2)],
  songs: [
    { key: 's1', name: 'Song one', artist: 'ALPHA', events: 7, measured_ms: 0 },
  ],
  albums: [],
  ...extra,
});
const summary = (extra: Partial<HomeSummary> = {}): HomeSummary => ({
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
  albums: [],
  ...extra,
});
const timeline: HomeTimeline = {
  revision: '1:1',
  period: { from: null, to: null },
  from: '2024-11-03',
  to: '2025-02-14',
  truncated: false,
  summary: summary(),
  months: [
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
  media: {},
};
const showModal = HTMLDialogElement.prototype.showModal;
const closeDialog = HTMLDialogElement.prototype.close;
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = showModal;
  HTMLDialogElement.prototype.close = closeDialog;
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
      return url.startsWith('/api/entity')
        ? new Response(JSON.stringify({ error: 'Not stubbed.' }), {
            status: 404,
          })
        : new Response(JSON.stringify(body));
    }),
  );
  const client = new QueryClient();
  const home = (query: string) => (
    <QueryClientProvider client={client}>
      <Home query={query} timezone="UTC" onPlayStory={onPlayStory} />
    </QueryClientProvider>
  );
  const { rerender } = render(home(query));
  return { calls, rerender: (next: string) => rerender(home(next)) };
}
/** The month strip, where at most one month is pressed. */
const strip = () => screen.getByRole('region', { name: 'Who led each month' });
const pressed = () =>
  within(strip()).queryAllByRole('button', { pressed: true });
const accent = () =>
  document.documentElement.style.getPropertyValue('--view-accent');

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
  expect(calls[0]).toBe('/api/home-timeline?range=all&timezone=UTC');
  expect(
    calls.filter(
      (url) => !['/api/chapters', '/api/listening-era-names'].includes(url),
    ),
  ).toEqual(['/api/home-timeline?range=all&timezone=UTC']);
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

it('opens on a summary of the selection with no month selected', async () => {
  mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  expect(
    within(view).getByRole('heading', {
      name: 'All history · Your leading artist',
    }),
  ).toBeInTheDocument();
  expect(
    within(view).getByRole('button', { name: 'ALPHA' }),
  ).toBeInTheDocument();
  const figure = (term: string) => within(view).getByText(term).parentElement!;
  expect(figure('of the selection’s counted listens')).toHaveTextContent(
    '35.7%',
  );
  expect(figure('counted listens')).toHaveTextContent('40 of 112');
  expect(
    within(view).getByText(
      /^112 counted listens · [\d.]+ measured hours · 18 active days$/,
    ),
  ).toBeInTheDocument();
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
  const headings = within(view).getAllByRole('heading');
  expect(headings.length).toBeGreaterThan(2);
  for (const heading of headings)
    expect(heading).not.toHaveTextContent(/month/i);
  expect(view).not.toHaveTextContent(/month/i);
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
    .getByText('of the selection’s counted listens')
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
  expect(view).not.toHaveTextContent(/month/i);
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
      name: 'All history · Your leading artist',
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
      name: 'Last 12 months · Your leading artist',
    }),
  ).toBeInTheDocument();
  cleanup();
  const user = userEvent.setup();
  mount(vi.fn(), timeline, 'range=custom&from=2023-01-01&to=2023-12-31');
  expect(
    await screen.findByRole('heading', { name: '2023 · Your leading artist' }),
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
    name: 'All history · Your leading artist',
  });
  // Opening on the summary takes no focus.
  expect(heading).not.toHaveFocus();
  await user.click(screen.getByRole('button', { name: /^February 2025/ }));
  await user.click(screen.getByRole('button', { name: 'Back to All history' }));
  expect(document.activeElement).toBe(
    screen.getByRole('heading', { name: 'All history · Your leading artist' }),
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
    await screen.findByRole('heading', {
      name: 'All history · Joint leading artist',
    }),
  ).toBeInTheDocument();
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
      name: 'Last 12 months · Your leading artist',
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
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    },
  });
  const { calls } = mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  await user.click(within(view).getByRole('button', { name: 'ALPHA' }));
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  await vi.waitFor(() =>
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
  expect(within(detail).getByText(/12 counted listens/)).toBeInTheDocument();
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
    within(screen.getByRole('region', { name: 'March 2025' })).getByText(
      /measured time unknown/,
    ),
  ).toBeInTheDocument();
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

it('puts the timeline above the summary and counts the selection on the clock', async () => {
  const { calls, rerender } = mount();
  const view = await screen.findByRole('region', { name: 'All history' });
  expect(
    strip().compareDocumentPosition(view) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  // Chapters arrive late, so they never sit above the summary: the tile
  // holds no line for them, and with none to show nothing is drawn.
  expect(
    strip().parentElement!.querySelector('.home-wave-chapters, .home-chapters'),
  ).toBeNull();
  await vi.waitFor(() => expect(calls).toContain('/api/chapters'));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(document.querySelector('.home-chapters')).toBeNull();
  expect(document.querySelector('.home-clock')).toHaveTextContent(
    '112 counted listens since Nov 3, 2024',
  );
  expect(within(strip()).queryByRole('button', { name: 'Replay' })).toBeNull();
  expect(
    within(document.querySelector<HTMLElement>('.home-clock')!).getByRole(
      'button',
      { name: 'Replay' },
    ),
  ).toBeInTheDocument();
  rerender('range=12m&timezone=UTC');
  await screen.findByRole('heading', {
    name: 'Last 12 months · Your leading artist',
  });
  expect(document.querySelector('.home-clock')).toHaveTextContent(
    '112 counted listens in the last 12 months',
  );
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
  await user.click(screen.getByRole('button', { name: 'Replay' }));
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
    name: 'Last 12 months · Your leading artist',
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
  expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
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
