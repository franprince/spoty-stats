import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Moments } from '../../src/components/moments/Moments';
import {
  dayIn,
  historyQuery,
  shiftMonthDay,
} from '../../src/components/moments/panel-query';
import type { OnThisDay, OnThisDayYear } from '../../src/shared/on-this-day';
import {
  homeReply,
  oneMonthTimeline as timeline,
} from './fixtures/home-panels';

const year = (
  y: number,
  extra: Partial<OnThisDayYear> = {},
): OnThisDayYear => ({
  year: y,
  day: `${y}-11-18`,
  events: 12,
  measured_ms: 5400000,
  measured_events: 12,
  artists: [
    {
      key: 'alpha',
      name: 'Alpha',
      events: 7,
      measured_ms: 0,
      measured_events: 0,
    },
  ],
  songs: [
    {
      key: 'spotify:track:one',
      name: 'Song one',
      artist: 'Alpha',
      events: 4,
      measured_ms: 0,
      measured_events: 0,
    },
  ],
  ...extra,
});
const panel = (extra: Partial<OnThisDay> = {}): OnThisDay => ({
  day: '2026-11-18',
  today: true,
  content: 'music',
  first_day: '2019-03-02',
  years: [year(2025), year(2022, { measured_ms: 0, measured_events: 0 })],
  media: {},
  ...extra,
});
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });
type Reply = (url: string) => Response | Promise<Response> | undefined;

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const name of ['showModal', 'close'])
    Reflect.deleteProperty(HTMLDialogElement.prototype, name);
});
function mount(
  reply: Reply = () => undefined,
  query = 'range=28d&anchor=today&content=music&minimum_ms=30000&timezone=UTC',
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return (await reply(url)) ?? homeReply(url, { onThisDay: panel() });
    }),
  );
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <Moments
        section="on-this-day"
        query={query}
        timezone="UTC"
        onSection={vi.fn()}
      />
    </QueryClientProvider>,
  );
  return calls;
}
const onThisDay = () => screen.findByRole('region', { name: 'On this day' });
const panelCalls = (calls: string[]) =>
  calls.filter((url) => url.startsWith('/api/on-this-day'));

it('shows every earlier year at once, with no disclosure buttons', async () => {
  mount((url) =>
    url.startsWith('/api/on-this-day')
      ? response(
          panel({ years: [2025, 2024, 2023, 2022, 2021].map((y) => year(y)) }),
        )
      : undefined,
  );
  const region = await onThisDay();
  const recent = await within(region).findByRole('article', { name: '2025' });
  expect(within(region).getAllByRole('article')).toHaveLength(5);
  expect(within(region).getByText('November 18')).toBeInTheDocument();
  expect(recent).toHaveTextContent(
    'Tuesday · 12 listens counted · 1.5 measured hours',
  );
  expect(within(recent).getByRole('button', { name: 'Alpha' })).toBeVisible();
  // Songs and artists alike end their row with the listen count.
  expect(
    within(recent).getByRole('button', { name: 'Song one' }).closest('li'),
  ).toHaveTextContent('Song oneAlpha4 listens');
  expect(within(recent).getByText('7 listens')).toBeInTheDocument();
  expect(
    within(region).queryByRole('button', { name: /^Show/ }),
  ).not.toBeInTheDocument();
  expect(region).toHaveTextContent(/isn’t proof that nothing was played/);
});

it('lists a year without measured time as unknown, never zero', async () => {
  mount();
  const region = await onThisDay();
  const old = await within(region).findByRole('article', { name: '2022' });
  expect(old).toHaveTextContent('measured time unknown');
  const articles = within(region).getAllByRole('article');
  expect(articles.map((item) => item.getAttribute('aria-labelledby'))).toEqual(
    ['2025', '2022'].map((name) =>
      within(region)
        .getByRole('article', { name })
        .getAttribute('aria-labelledby'),
    ),
  );
});

it('sends the whole selection and names it in the heading line', async () => {
  const query =
    'range=12m&timezone=UTC&content=music&anchor=latest&from=&to=&minimum_ms=0';
  const calls = mount(() => undefined, query);
  const region = await onThisDay();
  await within(region).findByRole('article', { name: '2025' });
  expect(panelCalls(calls)).toEqual(['/api/on-this-day?' + query]);
  expect(region).toHaveTextContent(
    'November 18 · today · Last 12 months · Music',
  );
  expect(region).toHaveTextContent(
    'Earlier years only, within the last 12 months.',
  );
  cleanup();
  mount(() => undefined, 'range=all&content=music&timezone=UTC');
  const all = await onThisDay();
  await within(all).findByRole('article', { name: '2025' });
  expect(all).toHaveTextContent('November 18 · today · All history · Music');
  expect(all).toHaveTextContent(
    'Earlier years only, from your full recorded history.',
  );
});

it('pictures a year only when its lead has saved artwork', async () => {
  const portrait = 'https://i.scdn.co/image/ab6761610000e5eb' + '1'.repeat(24);
  mount((url) =>
    url.startsWith('/api/on-this-day')
      ? response(
          panel({
            years: [
              year(2025),
              year(2024, {
                artists: [],
                songs: [{ ...year(2024).songs[0], name: 'Lone song' }],
              }),
              year(2023, {
                artists: [
                  { ...year(2023).artists[0], key: 'beta', name: 'Beta' },
                ],
              }),
            ],
            media: {
              'artist:alpha': {
                image: portrait,
                kind: 'artist',
                name: 'Alpha',
                artwork_kind: 'artist',
              },
              // A record without a saved file is no artwork either.
              'artist:beta': {
                image: null,
                kind: 'artist',
                name: 'Beta',
                artwork_kind: null,
              },
            },
          }),
        )
      : undefined,
  );
  const region = await onThisDay();
  await within(region).findByRole('article', { name: '2025' });
  const article = (y: string) =>
    within(region).getByRole('article', { name: y });
  const pictureOf = (y: string) =>
    article(y).querySelector(':scope > .otd-year-art');
  // A year's top artist pictures it, else its top song. The picture repeats
  // the list's lead, so it is hidden from assistive technology.
  const first = pictureOf('2025');
  expect(first).toHaveAttribute('aria-hidden', 'true');
  expect(first?.querySelector('img')).toHaveAttribute('src', portrait);
  expect(article('2025')).not.toHaveClass('no-art');
  // Without saved artwork there is no blank square: not for a lead with no
  // record at all, nor for one whose record holds no image. The year leads
  // with its heading instead.
  for (const y of ['2024', '2023']) {
    expect(pictureOf(y)).toBeNull();
    expect(article(y)).toHaveClass('no-art');
    expect(within(article(y)).getByRole('heading', { name: y })).toBeVisible();
  }
});

it('says when there are no records rather than that nothing was played', async () => {
  const allHistory = 'range=all&content=music&timezone=UTC';
  mount(
    (url) =>
      url.startsWith('/api/on-this-day')
        ? response(panel({ years: [] }))
        : undefined,
    allHistory,
  );
  const region = await onThisDay();
  expect(
    await within(region).findByText(
      'No records on this date in earlier years.',
    ),
  ).toBeInTheDocument();
  expect(
    within(region).getByText(/isn’t proof that nothing was played/),
  ).toBeInTheDocument();
  expect(within(region).queryByRole('article')).not.toBeInTheDocument();
  cleanup();
  mount(
    (url) =>
      url.startsWith('/api/on-this-day')
        ? response(panel({ years: [], first_day: '2026-03-01' }))
        : undefined,
    allHistory,
  );
  expect(
    await within(await onThisDay()).findByText(
      /Your recorded history starts in 2026, so there are no earlier years/,
    ),
  ).toBeInTheDocument();
  cleanup();
  mount(
    (url) =>
      url.startsWith('/api/on-this-day')
        ? response(panel({ years: [], first_day: null }))
        : undefined,
    allHistory,
  );
  expect(
    await within(await onThisDay()).findByText(
      'Nothing is recorded for this content yet.',
    ),
  ).toBeInTheDocument();
  cleanup();
  mount(
    (url) =>
      url.startsWith('/api/on-this-day')
        ? response(panel({ years: [] }))
        : undefined,
    'range=12m&content=music&timezone=UTC',
  );
  expect(
    await within(await onThisDay()).findByText(
      'No records on November 18 within the last 12 months.',
    ),
  ).toBeInTheDocument();
  cleanup();
  mount(
    (url) =>
      url.startsWith('/api/on-this-day')
        ? response(panel({ years: [], first_day: '2026-01-04' }))
        : undefined,
    'range=custom&from=2026-01-01&to=2026-12-31&content=music&timezone=UTC',
  );
  expect(
    await within(await onThisDay()).findByText(
      'Within 2026 there are no earlier years to look back on.',
    ),
  ).toBeInTheDocument();
});

it('steps a day at a time, reaches 29 February and returns to today', async () => {
  const user = userEvent.setup();
  const query = 'range=6m&anchor=today&content=music&timezone=UTC';
  const calls = mount((url) => {
    if (!url.startsWith('/api/on-this-day')) return undefined;
    const day = new URL(url, 'http://local').searchParams.get('day');
    return response(
      panel({
        day: day ?? '2026-02-28',
        today: !day,
        years: day?.endsWith('02-29') ? [] : [year(2025)],
      }),
    );
  }, query);
  const region = await onThisDay();
  expect(await within(region).findByText('February 28')).toBeInTheDocument();
  const today = within(region).getByRole('button', { name: 'Today' });
  expect(today).toBeDisabled();
  await user.click(within(region).getByRole('button', { name: 'Next day' }));
  expect(await within(region).findByText('February 29')).toBeInTheDocument();
  expect(
    await within(region).findByText(/29 February only occurs in leap years/),
  ).toBeInTheDocument();
  // 2026 has no 29 February: the next leap year has the same earlier years.
  expect(panelCalls(calls).at(-1)).toBe(
    '/api/on-this-day?' + query + '&day=2028-02-29',
  );
  await user.click(within(region).getByRole('button', { name: 'Next day' }));
  expect(await within(region).findByText('March 1')).toBeInTheDocument();
  expect(panelCalls(calls).at(-1)).toBe(
    '/api/on-this-day?' + query + '&day=2026-03-01',
  );
  await user.click(today);
  expect(await within(region).findByText('February 28')).toBeInTheDocument();
  expect(today).toBeDisabled();
  // Stepping back onto today's date is today again, not a dated request.
  await user.click(
    within(region).getByRole('button', { name: 'Previous day' }),
  );
  await user.click(within(region).getByRole('button', { name: 'Next day' }));
  expect(today).toBeDisabled();
  expect(panelCalls(calls)).toHaveLength(4);
});

it('wraps month-and-day steps around the year', () => {
  expect(shiftMonthDay('12-31', 1)).toBe('01-01');
  expect(shiftMonthDay('01-01', -1)).toBe('12-31');
  expect(shiftMonthDay('02-28', 1)).toBe('02-29');
  expect(shiftMonthDay('03-01', -1)).toBe('02-29');
  expect(dayIn(2026, '12-31')).toBe('2026-12-31');
  expect(dayIn(2028, '02-29')).toBe('2028-02-29');
  expect(dayIn(2100, '02-29')).toBe('2104-02-29');
});

it('scopes details to one day by replacing only the period', () => {
  expect(historyQuery('range=12m&content=music&timezone=UTC')).toBe(
    'range=12m&content=music&timezone=UTC',
  );
  expect(
    historyQuery(
      'range=12m&content=music&from=&to=&minimum_ms=0&anchor=latest',
      '2025-11-18',
    ),
  ).toBe(
    'content=music&minimum_ms=0&anchor=latest&range=custom&from=2025-11-18&to=2025-11-18',
  );
  expect(historyQuery('content=music', '2025-11-18')).toBe(
    'content=music&range=custom&from=2025-11-18&to=2025-11-18',
  );
});

it('opens details for a name, scoped to that local day within the selection', async () => {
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
  const calls = mount();
  const region = await onThisDay();
  const latest = await within(region).findByRole('article', { name: '2025' });
  await user.click(within(latest).getByRole('button', { name: 'Alpha' }));
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  await waitFor(() =>
    expect(calls).toContain(
      '/api/entity?anchor=today&content=music&minimum_ms=30000&timezone=UTC&range=custom&from=2025-11-18&to=2025-11-18&kind=artist&key=alpha',
    ),
  );
  await user.click(screen.getByRole('button', { name: 'Close details' }));
  const old = within(region).getByRole('article', { name: '2022' });
  await user.click(within(old).getByRole('button', { name: 'Song one' }));
  await waitFor(() =>
    expect(calls).toContain(
      '/api/entity?anchor=today&content=music&minimum_ms=30000&timezone=UTC&range=custom&from=2022-11-18&to=2022-11-18&kind=track&key=spotify%3Atrack%3Aone',
    ),
  );
});

it('a section that fails says so and retries', async () => {
  const user = userEvent.setup();
  let fail = true;
  mount((url) =>
    url.startsWith('/api/on-this-day') && fail
      ? response({ error: 'Analytics is busy. Retry shortly.' }, 503)
      : undefined,
  );
  const region = await onThisDay();
  expect(await within(region).findByRole('alert')).toHaveTextContent(
    'Analytics is busy. Retry shortly.',
  );
  fail = false;
  await user.click(within(region).getByRole('button', { name: 'Try again' }));
  expect(
    await within(region).findByRole('article', { name: '2025' }),
  ).toBeInTheDocument();
  expect(within(region).queryByRole('alert')).not.toBeInTheDocument();
});

it('contains an answer it cannot read or render', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mount((url) =>
    url.startsWith('/api/on-this-day') ? response(timeline) : undefined,
  );
  expect(await within(await onThisDay()).findByRole('alert')).toHaveTextContent(
    'Unexpected response.',
  );
  cleanup();
  mount((url) =>
    url.startsWith('/api/on-this-day')
      ? response(panel({ years: [null as unknown as OnThisDayYear] }))
      : undefined,
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('On this day couldn’t be shown.');
  expect(alert).toHaveTextContent('The rest of the page is unaffected.');
});

it('shows a failed section again when the selection changes', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/on-this-day')
        ? response(
            url.includes('range=12m')
              ? panel({ years: [year(2025)] })
              : panel({ years: [null as unknown as OnThisDayYear] }),
          )
        : homeReply(url, { onThisDay: panel() }),
    ),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const tree = (query: string) => (
    <QueryClientProvider client={client}>
      <Moments
        section="on-this-day"
        query={query}
        timezone="UTC"
        onSection={vi.fn()}
      />
    </QueryClientProvider>
  );
  const { rerender } = render(tree('range=28d&content=music&timezone=UTC'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'On this day couldn’t be shown.',
  );
  rerender(tree('range=12m&content=music&timezone=UTC'));
  expect(
    await screen.findByRole('article', { name: '2025' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
