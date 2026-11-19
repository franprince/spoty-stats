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
import { Home } from '../../src/components/home/Home';
import { dayIn, shiftMonthDay } from '../../src/components/home/panel-query';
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
      <Home query={query} timezone="UTC" onPlayStory={vi.fn()} />
    </QueryClientProvider>,
  );
  return calls;
}
const onThisDay = () => screen.findByRole('region', { name: 'On this day' });
const panelCalls = (calls: string[]) =>
  calls.filter((url) => url.startsWith('/api/on-this-day'));

it('asks for the panel only after the timeline answered, without the period filters', async () => {
  let release!: (value: Response) => void;
  const calls = mount((url) =>
    url.startsWith('/api/home-timeline')
      ? new Promise<Response>((resolve) => (release = resolve))
      : undefined,
  );
  const region = await onThisDay();
  expect(within(region).getByRole('status')).toHaveTextContent(
    'Looking up this date…',
  );
  expect(
    within(region).getByRole('button', { name: 'Next day' }),
  ).toBeDisabled();
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatch(/^\/api\/home-timeline\?/);
  release(response(timeline));
  expect(
    await within(region).findByRole('article', { name: '2025' }),
  ).toBeInTheDocument();
  expect(panelCalls(calls)).toEqual([
    '/api/on-this-day?content=music&timezone=UTC',
  ]);
  expect(screen.getByRole('button', { name: /February 2025/ })).toBeVisible();
});

it('shows the most recent earlier year in short, then every year on request', async () => {
  const user = userEvent.setup();
  mount();
  const region = await onThisDay();
  const latest = await within(region).findByRole('article', { name: '2025' });
  expect(within(region).getByText('November 18')).toBeInTheDocument();
  expect(region).toHaveTextContent('November 18 · today · all history · Music');
  expect(latest).toHaveTextContent('12 listens counted · 1.5 measured hours');
  expect(within(latest).getByRole('button', { name: 'Alpha' })).toBeVisible();
  expect(within(latest).getByText('7 listens')).toBeInTheDocument();
  expect(
    within(latest).getByRole('button', { name: 'Song one' }),
  ).toBeVisible();
  expect(within(latest).getByText('4 listens')).toBeInTheDocument();
  expect(within(region).getAllByRole('article')).toHaveLength(1);
  await user.click(
    within(region).getByRole('button', { name: 'Show all 2 years' }),
  );
  const recent = within(region).getByRole('article', { name: '2025' });
  expect(recent).toHaveTextContent(
    'Tuesday · 12 listens counted · 1.5 measured hours',
  );
  expect(within(recent).getByRole('button', { name: 'Alpha' })).toBeVisible();
  expect(within(recent).getByText('Alpha · 4 listens')).toBeInTheDocument();
  const old = within(region).getByRole('article', { name: '2022' });
  expect(old).toHaveTextContent('measured time unknown');
  const articles = within(region).getAllByRole('article');
  expect(articles.map((item) => item.getAttribute('aria-labelledby'))).toEqual(
    [recent, old].map((item) => item.getAttribute('aria-labelledby')),
  );
  expect(region).toHaveTextContent(
    'Earlier years only, from your full recorded history: the Period and minimum-duration filters don’t apply.',
  );
  expect(region).toHaveTextContent(/isn’t proof that nothing was played/);
});

it('keeps long histories compact until every year is asked for', async () => {
  const user = userEvent.setup();
  mount((url) =>
    url.startsWith('/api/on-this-day')
      ? response(
          panel({ years: [2025, 2024, 2023, 2022, 2021].map((y) => year(y)) }),
        )
      : undefined,
  );
  const region = await onThisDay();
  await within(region).findByRole('article', { name: '2025' });
  expect(within(region).getAllByRole('article')).toHaveLength(1);
  const more = within(region).getByRole('button', { name: 'Show all 5 years' });
  expect(more).toHaveAttribute('aria-expanded', 'false');
  await user.click(more);
  expect(within(region).getAllByRole('article')).toHaveLength(5);
  const less = within(region).getByRole('button', { name: 'Show less' });
  expect(less).toHaveAttribute('aria-expanded', 'true');
  await user.click(less);
  expect(within(region).getAllByRole('article')).toHaveLength(1);
  cleanup();
  mount((url) =>
    url.startsWith('/api/on-this-day')
      ? response(panel({ years: [year(2025)] }))
      : undefined,
  );
  expect(
    await within(await onThisDay()).findByRole('button', {
      name: 'Show more from 2025',
    }),
  ).toHaveAttribute('aria-expanded', 'false');
});

it('gives each opened year its own picture in place of the card picture', async () => {
  const user = userEvent.setup();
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
            ],
            media: {
              'artist:alpha': {
                image: portrait,
                kind: 'artist',
                name: 'Alpha',
                artwork_kind: 'artist',
              },
            },
          }),
        )
      : undefined,
  );
  const region = await onThisDay();
  await within(region).findByRole('article', { name: '2025' });
  expect(region).not.toHaveClass('is-open');
  await user.click(
    within(region).getByRole('button', { name: 'Show all 2 years' }),
  );
  expect(region).toHaveClass('is-open');
  const pictureOf = (y: string) =>
    within(region)
      .getByRole('article', { name: y })
      .querySelector(':scope > .otd-year-art');
  // A year's top artist pictures it, else its top song, with initials when
  // nothing is saved. The picture repeats the list's lead, so it is hidden
  // from assistive technology.
  const first = pictureOf('2025');
  expect(first).toHaveAttribute('aria-hidden', 'true');
  expect(first?.querySelector('img')).toHaveAttribute('src', portrait);
  const second = pictureOf('2024');
  expect(second).toHaveAttribute('aria-hidden', 'true');
  expect(second).toHaveTextContent('LO');
});

it('says when there are no records rather than that nothing was played', async () => {
  mount((url) =>
    url.startsWith('/api/on-this-day')
      ? response(panel({ years: [] }))
      : undefined,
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
  mount((url) =>
    url.startsWith('/api/on-this-day')
      ? response(panel({ years: [], first_day: '2026-03-01' }))
      : undefined,
  );
  expect(
    await within(await onThisDay()).findByText(
      /Your recorded history starts in 2026, so there are no earlier years/,
    ),
  ).toBeInTheDocument();
  cleanup();
  mount((url) =>
    url.startsWith('/api/on-this-day')
      ? response(panel({ years: [], first_day: null }))
      : undefined,
  );
  expect(
    await within(await onThisDay()).findByText(
      'Nothing is recorded for this content yet.',
    ),
  ).toBeInTheDocument();
});

it('steps a day at a time, reaches 29 February and returns to today', async () => {
  const user = userEvent.setup();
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
  });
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
    '/api/on-this-day?content=music&timezone=UTC&day=2028-02-29',
  );
  await user.click(within(region).getByRole('button', { name: 'Next day' }));
  expect(await within(region).findByText('March 1')).toBeInTheDocument();
  expect(panelCalls(calls).at(-1)).toBe(
    '/api/on-this-day?content=music&timezone=UTC&day=2026-03-01',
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

it('opens details for a name, scoped to that local day of full history', async () => {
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
      '/api/entity?content=music&timezone=UTC&range=custom&from=2025-11-18&to=2025-11-18&kind=artist&key=alpha',
    ),
  );
  await user.click(screen.getByRole('button', { name: 'Close details' }));
  await user.click(
    within(region).getByRole('button', { name: 'Show all 2 years' }),
  );
  const old = within(region).getByRole('article', { name: '2022' });
  await user.click(within(old).getByRole('button', { name: 'Song one' }));
  await waitFor(() =>
    expect(calls).toContain(
      '/api/entity?content=music&timezone=UTC&range=custom&from=2022-11-18&to=2022-11-18&kind=track&key=spotify%3Atrack%3Aone',
    ),
  );
});

it('keeps the timeline when the panel fails and retries on request', async () => {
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
  expect(screen.getByRole('button', { name: /February 2025/ })).toBeVisible();
  expect(screen.getByRole('region', { name: 'February 2025' })).toBeVisible();
  expect(screen.getByRole('region', { name: 'Milestones' })).toBeVisible();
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
  expect(screen.getByRole('button', { name: /February 2025/ })).toBeVisible();
  cleanup();
  mount((url) =>
    url.startsWith('/api/on-this-day')
      ? response(panel({ years: [null as unknown as OnThisDayYear] }))
      : undefined,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'On this day couldn’t be shown.',
  );
  expect(screen.getByRole('button', { name: /February 2025/ })).toBeVisible();
});
