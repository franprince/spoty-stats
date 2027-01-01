import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import ts from 'typescript';
import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { useAnalyticsFreshness } from '../../src/analytics-freshness';
import { Moments } from '../../src/components/moments/Moments';
import {
  dayIn,
  historyQuery,
  shiftMonthDay,
} from '../../src/components/moments/panel-query';
import type { OnThisDay, OnThisDayYear } from '../../src/shared/on-this-day';
import { restoreDialog, stubDialog } from './fixtures/dialog';
import {
  homeReply,
  oneMonthTimeline as timeline,
} from './fixtures/home-panels';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';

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
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreDialog();
});
function mount(
  reply: Reply = () => undefined,
  query = 'range=28d&anchor=today&content=music&minimum_ms=30000&timezone=UTC',
  onAllHistory?: () => void,
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return (await reply(url)) ?? homeReply(url, { onThisDay: panel() });
    }),
  );
  renderWithQuery(
    <Moments
      section="on-this-day"
      query={query}
      timezone="UTC"
      recovery={onAllHistory ? { onAllHistory } : undefined}
    />,
  );
  return calls;
}
const onThisDay = () => screen.findByRole('region', { name: 'On this day' });
const panelCalls = (calls: string[]) =>
  calls.filter((url) => url.startsWith('/api/on-this-day'));

// The deck rests on its landing year unless a test plays the moment.
const reduceMotion = () =>
  localStorage.setItem('spotystats-reduced-motion', 'true');
const tower = (region: HTMLElement) =>
  within(region).findByRole('list', { name: /^Every November 18 since/ });
const spine = (region: HTMLElement, year: number) =>
  within(region).getByRole('button', { name: `Load ${year} into the deck` });
const loaded = (region: HTMLElement, year: number) =>
  within(region).getByRole('region', { name: `In the deck: ${year}` });

it('reads the tower as a list of years, blank ones included', async () => {
  reduceMotion();
  mount();
  const region = await onThisDay();
  const list = await tower(region);
  // Last 28 days: the tower runs from the first day's year to the newest record.
  expect(list).toHaveAccessibleName('Every November 18 since 2019');
  const rows = within(list)
    .getAllByRole('listitem')
    .map((row) => row.textContent?.replace(/\s+/g, ' ').trim());
  expect(rows).toEqual([
    '2025 Tuesday, a year ago Load 2025 into the deck Alpha 12 listens',
    '2024 Monday, 2 years ago Load 2024 into the deck No records on this date.',
    '2023 Saturday, 3 years ago Load 2023 into the deck No records on this date.',
    '2022 Friday, 4 years ago Load 2022 into the deck Alpha 12 listens In the deck',
    '2021 Thursday, 5 years ago Load 2021 into the deck No records on this date.',
    '2020 Wednesday, 6 years ago Load 2020 into the deck No records on this date.',
    '2019 Monday, 7 years ago Load 2019 into the deck No records on this date.',
  ]);
  // Each year's artists open their details from the tape itself.
  expect(
    within(within(list).getAllByRole('listitem')[0]).getByRole('button', {
      name: 'Alpha',
    }),
  ).toBeVisible();
  // The deck rests on the oldest year with records.
  expect(spine(region, 2022)).toHaveAttribute('aria-current', 'true');
  expect(spine(region, 2025)).not.toHaveAttribute('aria-current');
  expect(region).toHaveTextContent(
    '2 of 7 earlier years have records on November 18.',
  );
  expect(region).toHaveTextContent(/isn’t proof that nothing was played/);
  // The deck draws the same, hidden from assistive technology; its plate and
  // transport stay operable.
  for (const part of [
    '.kit-deck-counter',
    '.kit-deck-cassette',
    '.kit-deck-meter',
  ])
    expect(region.querySelector(part)).toHaveAttribute('aria-hidden', 'true');
  expect(
    within(region).getByRole('group', { name: 'Transport' }),
  ).toBeVisible();
});

it('says in words what is in the deck, songs and unknown time included', async () => {
  reduceMotion();
  const user = userEvent.setup();
  mount();
  const region = await onThisDay();
  await tower(region);
  const old = loaded(region, 2022);
  expect(old).toHaveTextContent('Friday · 12 listens counted');
  expect(old).toHaveTextContent('measured time unknown');
  expect(within(old).getByRole('button', { name: 'Alpha' })).toBeVisible();
  // Songs and artists alike end their row with the listen count.
  expect(
    within(old).getByRole('button', { name: 'Song one' }).closest('li'),
  ).toHaveTextContent('Song oneAlpha4 listens');
  expect(within(old).getByText('7 listens')).toBeInTheDocument();
  await user.click(spine(region, 2025));
  expect(loaded(region, 2025)).toHaveTextContent(
    'Tuesday · 12 listens counted · 1.5 measured hours',
  );
});

it('loads a year from its spine, the keys and the slider, and announces it', async () => {
  reduceMotion();
  const user = userEvent.setup();
  mount();
  const region = await onThisDay();
  await tower(region);
  const status = region.querySelector('[aria-live="polite"]')!;
  expect(status).toHaveTextContent('');
  await user.click(spine(region, 2025));
  expect(spine(region, 2025)).toHaveAttribute('aria-current', 'true');
  expect(status).toHaveTextContent(
    'In the deck: 2025, Tuesday, a year ago: 12 listens.',
  );
  const keys = within(region).getByRole('group', { name: 'Transport' });
  const later = within(keys).getByRole('button', { name: 'Later' });
  expect(later).toBeDisabled();
  await user.click(within(keys).getByRole('button', { name: 'Earlier' }));
  expect(loaded(region, 2024)).toHaveTextContent(
    'No records on November 18, 2024.',
  );
  expect(status).toHaveTextContent('no records on this date.');
  const slider = within(region).getByRole('slider', { name: 'Wind to a year' });
  expect(slider).toHaveAttribute('aria-valuetext', '2024, no records');
  // Oldest on the left: 2019 is 0, 2025 is 6.
  fireEvent.change(slider, { target: { value: '3' } });
  expect(slider).toHaveAttribute('aria-valuetext', '2022, 12 listens');
  expect(spine(region, 2022)).toHaveAttribute('aria-current', 'true');
  fireEvent.change(slider, { target: { value: '0' } });
  expect(spine(region, 2019)).toHaveAttribute('aria-current', 'true');
  expect(within(keys).getByRole('button', { name: 'Earlier' })).toBeDisabled();
  // Rewind from today, with motion reduced, goes straight to the landing year.
  await user.click(
    within(keys).getByRole('button', { name: 'Rewind from today' }),
  );
  expect(spine(region, 2022)).toHaveAttribute('aria-current', 'true');
});

it('hands focus to the other key when Earlier or Later reaches an end', async () => {
  reduceMotion();
  const user = userEvent.setup();
  mount();
  const region = await onThisDay();
  await tower(region);
  const keys = within(region).getByRole('group', { name: 'Transport' });
  const earlier = within(keys).getByRole('button', { name: 'Earlier' });
  const later = within(keys).getByRole('button', { name: 'Later' });
  // The deck rests on 2022; the tower runs from 2019 to 2025.
  for (let i = 0; i < 3; i++) await user.click(earlier);
  expect(spine(region, 2019)).toHaveAttribute('aria-current', 'true');
  expect(earlier).toBeDisabled();
  expect(later).toHaveFocus();
  for (let i = 0; i < 6; i++) await user.keyboard('{Enter}');
  expect(spine(region, 2025)).toHaveAttribute('aria-current', 'true');
  expect(later).toBeDisabled();
  expect(earlier).toHaveFocus();
  for (let i = 0; i < 6; i++) await user.keyboard('{Enter}');
  expect(spine(region, 2019)).toHaveAttribute('aria-current', 'true');
  expect(later).toHaveFocus();
  for (let i = 0; i < 6; i++) await user.click(later);
  expect(spine(region, 2025)).toHaveAttribute('aria-current', 'true');
  expect(earlier).toHaveFocus();
  // Focus is live on the key, not merely set: Enter loads the next year.
  await user.keyboard('{Enter}');
  expect(spine(region, 2024)).toHaveAttribute('aria-current', 'true');
});

it('rewinds from today once per visit, year by year, and replays', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    mount();
    const region = await onThisDay();
    await tower(region);
    expect(region).toHaveAttribute('data-moment', 'play');
    // The counter starts on today, and nothing is in the deck yet.
    const counter = () =>
      region.querySelector('.kit-deck-counter .sr-only')?.textContent;
    expect(counter()).toBe('2026');
    expect(spine(region, 2022)).not.toHaveAttribute('aria-current');
    // A lead-in on today, then a year a step.
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(counter()).toBe('2025');
    await act(() => vi.advanceTimersByTimeAsync(240));
    expect(counter()).toBe('2024');
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(counter()).toBe('2022');
    expect(spine(region, 2022)).toHaveAttribute('aria-current', 'true');
    expect(region).toHaveAttribute('data-moment', 'still');
    expect(sessionStorage.getItem('spotystats-moment:on-this-day')).toBe('1');
    // A visitor's wind takes over, and Rewind from today plays it again.
    await user.click(spine(region, 2025));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(spine(region, 2025)).toHaveAttribute('aria-current', 'true');
    await user.click(
      within(region).getByRole('button', { name: 'Rewind from today' }),
    );
    expect(region).toHaveAttribute('data-moment', 'play');
    expect(counter()).toBe('2026');
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(spine(region, 2022)).toHaveAttribute('aria-current', 'true');
    // The next visit opens at rest on the landing year.
    cleanup();
    mount();
    const again = await onThisDay();
    await tower(again);
    expect(again).toHaveAttribute('data-moment', 'still');
    expect(spine(again, 2022)).toHaveAttribute('aria-current', 'true');
  } finally {
    vi.useRealTimers();
  }
});

it('lets a visitor take over a running rewind, and stops winding when it leaves', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const error = vi.spyOn(console, 'error');
  try {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    mount();
    const region = await onThisDay();
    await tower(region);
    const counter = () =>
      region.querySelector('.kit-deck-counter .sr-only')?.textContent;
    await act(() => vi.advanceTimersByTimeAsync(300 + 240));
    expect(counter()).toBe('2024');
    // Mid-rewind, a spine winds from where the tape is to its year.
    await user.click(spine(region, 2025));
    await act(() => vi.advanceTimersByTimeAsync(240));
    expect(counter()).toBe('2025');
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(spine(region, 2025)).toHaveAttribute('aria-current', 'true');
    expect(spine(region, 2022)).not.toHaveAttribute('aria-current');
    // Leaving mid-wind leaves nothing running behind.
    await user.click(spine(region, 2019));
    cleanup();
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(error).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('counts years ago from today, not from the leap year asked for 29 February', async () => {
  reduceMotion();
  const user = userEvent.setup();
  mount((url) => {
    if (!url.startsWith('/api/on-this-day')) return undefined;
    const day = new URL(url, 'http://local').searchParams.get('day');
    return response(
      day === '2028-02-29'
        ? panel({
            day,
            today: false,
            first_day: '2015-01-01',
            years: [year(2024, { day: '2024-02-29' })],
          })
        : panel({ day: '2026-02-28' }),
    );
  });
  const region = await onThisDay();
  await within(region).findByText('February 28');
  await user.click(within(region).getByRole('button', { name: 'Next day' }));
  const list = await within(region).findByRole('list', {
    name: 'Every February 29 since 2016',
  });
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent?.match(/^\d{4} \w+, [^L]+/)?.[0].trim()),
  ).toEqual([
    '2024 Thursday, 2 years ago',
    '2020 Saturday, 6 years ago',
    '2016 Monday, 10 years ago',
  ]);
});

it('sends the whole selection and names it in the heading line', async () => {
  reduceMotion();
  const query =
    'range=12m&timezone=UTC&content=music&anchor=latest&from=&to=&minimum_ms=0';
  const calls = mount(() => undefined, query);
  const region = await onThisDay();
  await tower(region);
  expect(panelCalls(calls)).toEqual(['/api/on-this-day?' + query]);
  expect(region).toHaveTextContent(
    'November 18 · today · Last 12 months · Music',
  );
  expect(region).toHaveTextContent('Within the last 12 months.');
  cleanup();
  mount(() => undefined, 'range=all&content=music&timezone=UTC');
  const all = await onThisDay();
  // All history runs the tower up to last year.
  expect(await tower(all)).toHaveAccessibleName('Every November 18 since 2019');
  expect(spine(all, 2025)).toBeInTheDocument();
  expect(all).toHaveTextContent('November 18 · today · All history · Music');
  expect(all).toHaveTextContent('Your history starts Mar 2, 2019.');
});

it('pictures the loaded year by its lead, else initials', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const portrait = 'https://i.scdn.co/image/ab6761610000e5eb' + '1'.repeat(24);
  mount((url) =>
    url.startsWith('/api/on-this-day')
      ? response(
          panel({
            years: [year(2025), year(2024)],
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
  await tower(region);
  await user.click(spine(region, 2025));
  const label = region.querySelector('.kit-deck-photo');
  expect(label?.querySelector('img')).toHaveAttribute('src', portrait);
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
  expect(within(region).queryByRole('list')).not.toBeInTheDocument();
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
    await within(await onThisDay()).findByRole('heading', {
      name: 'No listening events in this selection',
    }),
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
  stubDialog();
  reduceMotion();
  const calls = mount();
  const region = await onThisDay();
  await tower(region);
  await user.click(spine(region, 2025));
  await user.click(
    within(loaded(region, 2025)).getByRole('button', { name: 'Alpha' }),
  );
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  await waitFor(() =>
    expect(calls).toContain(
      '/api/entity?anchor=today&content=music&minimum_ms=30000&timezone=UTC&range=custom&from=2025-11-18&to=2025-11-18&kind=artist&key=alpha',
    ),
  );
  await user.click(screen.getByRole('button', { name: 'Close details' }));
  await user.click(spine(region, 2022));
  await user.click(
    within(loaded(region, 2022)).getByRole('button', { name: 'Song one' }),
  );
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
  expect(await tower(region)).toBeInTheDocument();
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
  const tree = (query: string) => (
    <Moments section="on-this-day" query={query} timezone="UTC" />
  );
  const { rerender } = renderWithQuery(
    tree('range=28d&content=music&timezone=UTC'),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'On this day couldn’t be shown.',
  );
  rerender(tree('range=12m&content=music&timezone=UTC'));
  expect(
    await screen.findByRole('list', { name: /^Every November 18/ }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('stacks narrow year-card artist names below the header without mid-word breaks', () => {
  const css = readFileSync('src/components/moments/time-machine.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
  expect(css).toMatch(
    /\.otd-tower-col \{[^}]*container: otd-tower \/ inline-size;/,
  );
  expect(css).toMatch(
    /@container otd-tower \(max-width: 480px\) \{[^@]*\.otd-tower \.kit-spine\[data-size='large'\] \.kit-spine-label \{[^}]*flex: 1 1 auto;/,
  );
  expect(css).toMatch(
    /@container otd-tower \(max-width: 480px\) \{[^@]*\.otd-tower \.kit-spine\[data-size='large'\] \.kit-spine-body \{[^}]*order: 1;[^}]*flex: 1 0 100%;[^}]*min-width: 100%;/,
  );
  expect(css).toMatch(
    /\.moments-panel \.otd-spine-names \.ui-button\.is-text \{[^}]*overflow-wrap: break-word;/,
  );
});

it('jumps directly to another month and day in one API request via the inline date picker', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const query = 'range=all&content=music&timezone=UTC';
  const calls = mount((url) => {
    if (!url.startsWith('/api/on-this-day')) return undefined;
    const day = new URL(url, 'http://local').searchParams.get('day');
    return response(
      panel({
        day: day ?? '2026-12-16',
        today: !day,
        years: [
          year(2025, { day: (day ?? '2026-12-16').replace('2026', '2025') }),
        ],
      }),
    );
  }, query);
  const region = await onThisDay();
  expect(await within(region).findByText('December 16')).toBeInTheDocument();
  const trigger = within(region).getByRole('button', {
    name: 'Choose date, December 16',
  });
  expect(trigger).toHaveTextContent('Dec 16');
  expect(panelCalls(calls)).toHaveLength(1);

  await user.click(trigger);
  const dialog = within(region).getByRole('dialog', { name: 'Jump to date' });
  const monthSelect = within(dialog).getByLabelText('Month');
  const daySelect = within(dialog).getByLabelText('Day');
  expect(monthSelect).toHaveFocus();

  // Changing month and day in the popover makes no API call until Jump to date.
  await user.selectOptions(monthSelect, '6');
  await user.selectOptions(daySelect, '15');
  expect(panelCalls(calls)).toHaveLength(1);

  await user.click(
    within(dialog).getByRole('button', { name: 'Jump to date' }),
  );
  expect(
    within(region).queryByRole('dialog', { name: 'Jump to date' }),
  ).not.toBeInTheDocument();
  expect(await within(region).findByText('June 15')).toBeInTheDocument();
  expect(
    within(region).getByRole('button', { name: 'Choose date, June 15' }),
  ).toHaveFocus();
  expect(panelCalls(calls)).toEqual([
    '/api/on-this-day?' + query,
    '/api/on-this-day?' + query + '&day=2026-06-15',
  ]);
});

it('supports February 29 and clamps invalid days when switching months in the picker', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const query = 'range=all&content=music&timezone=UTC';
  const calls = mount((url) => {
    if (!url.startsWith('/api/on-this-day')) return undefined;
    const day = new URL(url, 'http://local').searchParams.get('day');
    return response(
      panel({
        day: day ?? '2026-01-31',
        today: !day,
        years: day?.endsWith('02-29')
          ? [year(2024, { day: '2024-02-29' })]
          : [year(2025, { day: '2025-01-31' })],
      }),
    );
  }, query);
  const region = await onThisDay();
  expect(await within(region).findByText('January 31')).toBeInTheDocument();

  await user.click(
    within(region).getByRole('button', { name: 'Choose date, January 31' }),
  );
  const dialog = within(region).getByRole('dialog', { name: 'Jump to date' });
  const monthSelect = within(dialog).getByLabelText('Month');
  const daySelect = within(dialog).getByLabelText('Day');

  // Switching from January 31 to February clamps day to 29.
  await user.selectOptions(monthSelect, '2');
  expect(daySelect).toHaveValue('29');
  await user.click(
    within(dialog).getByRole('button', { name: 'Jump to date' }),
  );
  expect(await within(region).findByText('February 29')).toBeInTheDocument();
  expect(panelCalls(calls).at(-1)).toBe(
    '/api/on-this-day?' + query + '&day=2028-02-29',
  );
});

it('closes the inline date picker on Escape (returning focus) and outside click', async () => {
  reduceMotion();
  const user = userEvent.setup();
  mount();
  const region = await onThisDay();
  await within(region).findByText('November 18');
  const trigger = within(region).getByRole('button', {
    name: 'Choose date, November 18',
  });

  await user.click(trigger);
  expect(
    within(region).getByRole('dialog', { name: 'Jump to date' }),
  ).toBeVisible();
  await user.keyboard('{Escape}');
  expect(
    within(region).queryByRole('dialog', { name: 'Jump to date' }),
  ).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();

  await user.click(trigger);
  expect(
    within(region).getByRole('dialog', { name: 'Jump to date' }),
  ).toBeVisible();
  await user.click(within(region).getByText('November 18'));
  expect(
    within(region).queryByRole('dialog', { name: 'Jump to date' }),
  ).not.toBeInTheDocument();
});

it('cancels superseded in-flight /api/on-this-day requests during rapid stepping', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const signals = new Map<string, AbortSignal>();
  const resolvers = new Map<string, (res: Response) => void>();
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/api/on-this-day')) {
        const day = new URL(url, 'http://local').searchParams.get('day');
        if (day && init?.signal) {
          signals.set(day, init.signal);
          return new Promise<Response>((resolve) => {
            resolvers.set(day, resolve);
          });
        }
        return Promise.resolve(response(panel({ day: '2026-11-18' })));
      }
      return Promise.resolve(homeReply(url, { onThisDay: panel() }));
    }),
  );
  renderWithQuery(
    <Moments
      section="on-this-day"
      query="range=all&content=music&timezone=UTC"
      timezone="UTC"
    />,
  );
  const region = await onThisDay();
  await within(region).findByText('November 18');

  const nextBtn = within(region).getByRole('button', { name: 'Next day' });
  await user.click(nextBtn);
  await waitFor(() => expect(signals.has('2026-11-19')).toBe(true));
  expect(signals.get('2026-11-19')?.aborted).toBe(false);

  // Rapid second click supersedes the first in-flight request.
  await user.click(nextBtn);
  await waitFor(() => expect(signals.get('2026-11-19')?.aborted).toBe(true));
  await waitFor(() => expect(signals.has('2026-11-20')).toBe(true));
  expect(signals.get('2026-11-20')?.aborted).toBe(false);

  resolvers.get('2026-11-20')?.(
    response(panel({ day: '2026-11-20', today: false })),
  );
  expect(await within(region).findByText('November 20')).toBeInTheDocument();
});

it('shows Switch to All history recovery under narrow periods in empty and populated states', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  mount(
    (url) =>
      url.startsWith('/api/on-this-day')
        ? response(panel({ years: [], first_day: '2026-01-04' }))
        : undefined,
    'range=custom&from=2026-01-01&to=2026-12-31&content=music&timezone=UTC',
    onAllHistory,
  );
  const region = await onThisDay();
  expect(
    await within(region).findByText(
      'Within 2026 there are no earlier years to look back on.',
    ),
  ).toBeInTheDocument();
  await user.click(
    within(region).getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onAllHistory).toHaveBeenCalledOnce();

  // Populated narrow-period view also shows the scope callout bar.
  cleanup();
  onAllHistory.mockClear();
  mount(() => undefined, 'range=12m&content=music&timezone=UTC', onAllHistory);
  const scoped = await onThisDay();
  await tower(scoped);
  await user.click(
    within(scoped).getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onAllHistory).toHaveBeenCalledOnce();

  // All history view does not render the recovery button.
  cleanup();
  mount(() => undefined, 'range=all&content=music&timezone=UTC', onAllHistory);
  const all = await onThisDay();
  await tower(all);
  expect(
    within(all).queryByRole('button', { name: 'Switch to All history' }),
  ).not.toBeInTheDocument();
});

it('keeps the chosen day and focus in the panel when switching to All history, and only then', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const scoped = 'range=12m&content=music&timezone=UTC';
  const all = 'range=all&content=music&timezone=UTC';
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (!url.startsWith('/api/on-this-day'))
        return homeReply(url, { onThisDay: panel() });
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(panel({ day: day ?? '2026-11-18', today: !day }));
    }),
  );
  function Harness() {
    const [query, set] = useState(scoped);
    return (
      <>
        <button type="button" onClick={() => set(scoped)}>
          Last 12 months
        </button>
        <Moments
          section="on-this-day"
          query={query}
          timezone="UTC"
          recovery={{ onAllHistory: () => set(all) }}
        />
      </>
    );
  }
  renderWithQuery(<Harness />);
  let region = await onThisDay();
  await tower(region);
  await user.click(within(region).getByRole('button', { name: 'Next day' }));
  expect(await within(region).findByText('November 19')).toBeInTheDocument();
  const beforeSwitch = panelCalls(calls).length;
  await user.click(
    within(region).getByRole('button', { name: 'Switch to All history' }),
  );

  // The new selection opens on the same day, and focus stays in the panel.
  region = await onThisDay();
  expect(await within(region).findByText('November 19')).toBeInTheDocument();
  expect(
    within(region).getByRole('heading', { name: 'On this day' }),
  ).toHaveFocus();
  expect(
    within(region).getByRole('button', { name: 'Today' }),
  ).not.toBeDisabled();
  expect(panelCalls(calls).slice(beforeSwitch)).toEqual([
    '/api/on-this-day?' + all + '&day=2026-11-19',
  ]);

  // Any other change of selection still starts afresh, on today.
  await user.click(screen.getByRole('button', { name: 'Last 12 months' }));
  region = await onThisDay();
  expect(await within(region).findByText('November 18')).toBeInTheDocument();
  expect(within(region).getByRole('button', { name: 'Today' })).toBeDisabled();
});

it('sizes date navigation controls to the 44px large control token', () => {
  const css = readFileSync('src/components/moments/moments.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
  expect(css).toMatch(
    /\.moments-step \{[^}]*min-width: var\(--control-l\);[^}]*min-height: var\(--control-l\);/,
  );
});

it('renders EmptySelectionState with recovery actions when populated archive has first_day === null', async () => {
  const user = userEvent.setup();
  const onShowAllMusic = vi.fn();
  const onOpenImport = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/on-this-day')
        ? response(panel({ years: [], first_day: null, content: 'unknown' }))
        : homeReply(url, { onThisDay: panel() }),
    ),
  );
  renderWithQuery(
    <Moments
      section="on-this-day"
      query="range=all&content=unknown&timezone=UTC"
      timezone="UTC"
      archive={{
        first_day: '2023-01-01',
        last_day: '2026-12-16',
        day: '2026-12-16',
      }}
      archiveEmpty={false}
      recovery={{ onShowAllMusic, onOpenData: onOpenImport }}
    />,
  );

  const region = await onThisDay();
  expect(
    await within(region).findByRole('heading', {
      name: 'No listening events in this selection',
    }),
  ).toBeInTheDocument();
  expect(within(region).getByText(/Content: Unidentified/)).toBeInTheDocument();
  await user.click(
    within(region).getByRole('button', { name: 'Show all music' }),
  );
  expect(onShowAllMusic).toHaveBeenCalledOnce();
  await user.click(
    within(region).getByRole('button', { name: 'Open your data' }),
  );
  expect(onOpenImport).toHaveBeenCalledOnce();
});

it('carries the picked day when switching to All history from OnThisDay EmptySelectionState', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const scoped = 'range=28d&content=unknown&timezone=UTC';
  const all = 'range=all&content=unknown&timezone=UTC';
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (!url.startsWith('/api/on-this-day'))
        return homeReply(url, { onThisDay: panel() });
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(
        panel({
          day: day ?? '2026-11-18',
          today: !day,
          content: 'unknown',
          first_day: null,
          years: [],
        }),
      );
    }),
  );
  function Harness() {
    const [query, setQuery] = useState(scoped);
    return (
      <Moments
        section="on-this-day"
        query={query}
        timezone="UTC"
        archiveEmpty={false}
        recovery={{
          onAllHistory: () => setQuery(all),
          onResetFilters: vi.fn(),
        }}
      />
    );
  }
  renderWithQuery(<Harness />);

  let region = await onThisDay();
  await within(region).findByRole('heading', {
    name: 'No listening events in this selection',
  });
  await user.click(within(region).getByRole('button', { name: 'Next day' }));
  expect(await within(region).findByText('November 19')).toBeInTheDocument();
  const beforeSwitch = panelCalls(calls).length;
  await user.click(
    within(region).getByRole('button', { name: 'Switch to All history' }),
  );

  region = await onThisDay();
  expect(await within(region).findByText('November 19')).toBeInTheDocument();
  expect(panelCalls(calls).slice(beforeSwitch)).toEqual([
    '/api/on-this-day?' + all + '&day=2026-11-19',
  ]);
});

it('re-enables and fetches the today query when returning to today from a carried date', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const scoped = 'range=12m&content=music&timezone=UTC';
  const all = 'range=all&content=music&timezone=UTC';

  async function openCarried() {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        if (!url.startsWith('/api/on-this-day'))
          return homeReply(url, { onThisDay: panel() });
        const day = new URL(url, 'http://local').searchParams.get('day');
        return response(panel({ day: day ?? '2026-11-18', today: !day }));
      }),
    );
    function Harness() {
      const [query, setQuery] = useState(scoped);
      return (
        <Moments
          section="on-this-day"
          query={query}
          timezone="UTC"
          recovery={{ onAllHistory: () => setQuery(all) }}
        />
      );
    }
    renderWithQuery(<Harness />);
    let region = await onThisDay();
    await tower(region);
    await user.click(within(region).getByRole('button', { name: 'Next day' }));
    expect(await within(region).findByText('November 19')).toBeInTheDocument();
    const beforeSwitch = panelCalls(calls).length;
    await user.click(
      within(region).getByRole('button', { name: 'Switch to All history' }),
    );
    region = await onThisDay();
    expect(await within(region).findByText('November 19')).toBeInTheDocument();
    expect(panelCalls(calls).slice(beforeSwitch)).toEqual([
      '/api/on-this-day?' + all + '&day=2026-11-19',
    ]);
    return { region, calls, beforeSwitch };
  }

  // 1. Clicking Today re-enables and fetches the today query.
  let state = await openCarried();
  await user.click(within(state.region).getByRole('button', { name: 'Today' }));
  expect(
    await within(state.region).findByText('November 18'),
  ).toBeInTheDocument();
  expect(
    within(state.region).getByRole('button', { name: 'Today' }),
  ).toBeDisabled();
  expect(panelCalls(state.calls).slice(state.beforeSwitch)).toEqual([
    '/api/on-this-day?' + all + '&day=2026-11-19',
    '/api/on-this-day?' + all,
  ]);
  cleanup();

  // 2. Stepping back to today re-enables and fetches the today query.
  state = await openCarried();
  await user.click(
    within(state.region).getByRole('button', { name: 'Previous day' }),
  );
  expect(
    await within(state.region).findByText('November 18'),
  ).toBeInTheDocument();
  expect(
    within(state.region).getByRole('button', { name: 'Today' }),
  ).toBeDisabled();
  expect(panelCalls(state.calls).slice(state.beforeSwitch)).toEqual([
    '/api/on-this-day?' + all + '&day=2026-11-19',
    '/api/on-this-day?' + all,
  ]);
  cleanup();

  // 3. Picking today in the date picker re-enables and fetches the today query.
  state = await openCarried();
  await user.click(
    within(state.region).getByRole('button', {
      name: 'Choose date, November 19',
    }),
  );
  await user.selectOptions(within(state.region).getByLabelText('Day'), '18');
  await user.click(
    within(state.region).getByRole('button', { name: 'Jump to date' }),
  );
  expect(
    await within(state.region).findByText('November 18'),
  ).toBeInTheDocument();
  expect(
    within(state.region).getByRole('button', { name: 'Today' }),
  ).toBeDisabled();
  expect(panelCalls(state.calls).slice(state.beforeSwitch)).toEqual([
    '/api/on-this-day?' + all + '&day=2026-11-19',
    '/api/on-this-day?' + all,
  ]);
});

it('preserves leap-year calculation and anchor year when carrying February 29 to All history', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const scoped = 'range=12m&content=music&timezone=UTC';
  const all = 'range=all&content=music&timezone=UTC';
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (!url.startsWith('/api/on-this-day'))
        return homeReply(url, { onThisDay: panel() });
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(
        day === '2028-02-29'
          ? panel({
              day,
              today: false,
              first_day: '2015-01-01',
              years: [year(2024, { day: '2024-02-29' })],
            })
          : panel({ day: '2026-02-28' }),
      );
    }),
  );
  function Harness() {
    const [query, setQuery] = useState(scoped);
    return (
      <Moments
        section="on-this-day"
        query={query}
        timezone="UTC"
        recovery={{ onAllHistory: () => setQuery(all) }}
      />
    );
  }
  renderWithQuery(<Harness />);

  let region = await onThisDay();
  await within(region).findByText('February 28');
  await user.click(within(region).getByRole('button', { name: 'Next day' }));
  await within(region).findByText('February 29');
  const beforeSwitch = panelCalls(calls).length;
  await user.click(
    within(region).getByRole('button', { name: 'Switch to All history' }),
  );

  region = await onThisDay();
  const list = await within(region).findByRole('list', {
    name: 'Every February 29 since 2016',
  });
  expect(panelCalls(calls).slice(beforeSwitch)).toEqual([
    '/api/on-this-day?' + all + '&day=2028-02-29',
  ]);
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent?.match(/^\d{4} \w+, [^L]+/)?.[0].trim()),
  ).toEqual([
    '2024 Thursday, 2 years ago',
    '2020 Saturday, 6 years ago',
    '2016 Monday, 10 years ago',
  ]);
});

it('re-enables today query and updates anchor date and year when analytics-revision day advances on a carried date', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const scoped = 'range=12m&content=music&timezone=UTC';
  const all = 'range=all&content=music&timezone=UTC';
  const revision = (day: string) => ({
    revision: 1,
    catalog_revision: 0,
    version: 'analytics-load-v7',
    instance: 'server-a',
    day,
  });

  // 1. Same-year rollover onto the carried day itself (2026-11-18 -> 2026-11-19).
  let serverToday = '2026-11-18';
  let calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (!url.startsWith('/api/on-this-day'))
        return homeReply(url, { onThisDay: panel() });
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(panel({ day: day ?? serverToday, today: !day }));
    }),
  );
  function Harness() {
    const [query, setQuery] = useState(scoped);
    return (
      <Moments
        section="on-this-day"
        query={query}
        timezone="UTC"
        recovery={{ onAllHistory: () => setQuery(all) }}
      />
    );
  }
  let client = createQueryClient();
  client.setQueryData(['analytics-revision', 'UTC'], revision(serverToday));
  renderWithQuery(<Harness />, client);

  let region = await onThisDay();
  await tower(region);
  await user.click(within(region).getByRole('button', { name: 'Next day' }));
  expect(await within(region).findByText('November 19')).toBeInTheDocument();
  let beforeSwitch = panelCalls(calls).length;
  await user.click(
    within(region).getByRole('button', { name: 'Switch to All history' }),
  );

  region = await onThisDay();
  expect(await within(region).findByText('November 19')).toBeInTheDocument();
  expect(
    within(region).getByRole('button', { name: 'Today' }),
  ).not.toBeDisabled();
  // Without a day change, only the carried-date request fires.
  expect(panelCalls(calls).slice(beforeSwitch)).toEqual([
    '/api/on-this-day?' + all + '&day=2026-11-19',
  ]);

  // Advancing the local day in analytics-revision re-enables and fetches today.
  serverToday = '2026-11-19';
  act(() => {
    client.setQueryData(['analytics-revision', 'UTC'], revision(serverToday));
  });
  await waitFor(() => {
    expect(panelCalls(calls).slice(beforeSwitch)).toEqual([
      '/api/on-this-day?' + all + '&day=2026-11-19',
      '/api/on-this-day?' + all,
    ]);
  });
  await waitFor(() => {
    expect(
      within(region).getByRole('button', { name: 'Today' }),
    ).toBeDisabled();
  });
  expect(region.querySelector('.moments-panel-sub')).toHaveTextContent(
    /November 19 · today/,
  );
  cleanup();

  // 2. Year rollover (2026-12-31 -> 2027-01-01) updates anchor year and relative ages.
  serverToday = '2026-12-31';
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (!url.startsWith('/api/on-this-day'))
        return homeReply(url, { onThisDay: panel() });
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(
        panel({
          day: day ?? serverToday,
          today: !day,
          first_day: '2024-01-01',
          years: [year(2025, { day: '2025-11-19' })],
        }),
      );
    }),
  );
  client = createQueryClient();
  client.setQueryData(['analytics-revision', 'UTC'], revision(serverToday));
  renderWithQuery(<Harness />, client);

  region = await onThisDay();
  await within(region).findByText('December 31');
  await user.click(
    within(region).getByRole('button', { name: 'Choose date, December 31' }),
  );
  await user.selectOptions(within(region).getByLabelText('Month'), '11');
  await user.selectOptions(within(region).getByLabelText('Day'), '19');
  await user.click(
    within(region).getByRole('button', { name: 'Jump to date' }),
  );
  expect(await within(region).findByText('November 19')).toBeInTheDocument();
  beforeSwitch = panelCalls(calls).length;
  await user.click(
    within(region).getByRole('button', { name: 'Switch to All history' }),
  );

  region = await onThisDay();
  let list = await within(region).findByRole('list', {
    name: 'Every November 19 since 2024',
  });
  expect(panelCalls(calls).slice(beforeSwitch)).toEqual([
    '/api/on-this-day?' + all + '&day=2026-11-19',
  ]);
  expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent(
    '2025 Wednesday, a year ago',
  );

  serverToday = '2027-01-01';
  act(() => {
    client.setQueryData(['analytics-revision', 'UTC'], revision(serverToday));
  });
  await waitFor(() => {
    expect(panelCalls(calls).slice(beforeSwitch)).toEqual([
      '/api/on-this-day?' + all + '&day=2026-11-19',
      '/api/on-this-day?' + all + '&day=2027-11-19',
    ]);
  });
  list = await within(region).findByRole('list', {
    name: 'Every November 19 since 2024',
  });
  await waitFor(() => {
    expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent(
      '2025 Wednesday, 2 years ago',
    );
  });
});

it('prioritizes carried anchor date over stale previous-year cached All-history today data while today query is disabled', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const scoped = 'range=12m&content=music&timezone=UTC';
  const all = 'range=all&content=music&timezone=UTC';
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (!url.startsWith('/api/on-this-day'))
        return homeReply(url, { onThisDay: panel() });
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(
        panel({
          day: day ?? '2027-01-01',
          today: !day,
          first_day: '2024-01-01',
          years: [year(2025, { day: '2025-11-19' })],
        }),
      );
    }),
  );
  function Harness() {
    const [query, setQuery] = useState(scoped);
    return (
      <Moments
        section="on-this-day"
        query={query}
        timezone="UTC"
        recovery={{ onAllHistory: () => setQuery(all) }}
      />
    );
  }
  const client = createQueryClient();
  // Revision already reflects the new year, while All-history today still holds
  // stale cached data from the previous year.
  client.setQueryData(['analytics-revision', 'UTC'], {
    revision: 1,
    catalog_revision: 0,
    version: 'analytics-load-v7',
    instance: 'server-a',
    day: '2027-01-01',
  });
  client.setQueryData(
    ['on-this-day', all],
    panel({
      day: '2026-12-31',
      today: true,
      first_day: '2024-01-01',
      years: [year(2025, { day: '2025-12-31' })],
    }),
  );
  renderWithQuery(<Harness />, client);

  let region = await onThisDay();
  await within(region).findByText('January 1');
  await user.click(
    within(region).getByRole('button', { name: 'Choose date, January 1' }),
  );
  await user.selectOptions(within(region).getByLabelText('Month'), '11');
  await user.selectOptions(within(region).getByLabelText('Day'), '19');
  await user.click(
    within(region).getByRole('button', { name: 'Jump to date' }),
  );
  expect(await within(region).findByText('November 19')).toBeInTheDocument();
  const beforeSwitch = panelCalls(calls).length;
  await user.click(
    within(region).getByRole('button', { name: 'Switch to All history' }),
  );

  region = await onThisDay();
  const list = await within(region).findByRole('list', {
    name: 'Every November 19 since 2024',
  });
  expect(panelCalls(calls).slice(beforeSwitch)).toEqual([
    '/api/on-this-day?' + all + '&day=2027-11-19',
  ]);
  expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent(
    '2025 Wednesday, 2 years ago',
  );
});

it('preserves EmptyArchiveState when archiveEmpty is true on On this day', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.startsWith('/api/on-this-day')
        ? response(panel({ years: [], first_day: null }))
        : homeReply(url, { onThisDay: panel() }),
    ),
  );
  renderWithQuery(
    <Moments
      section="on-this-day"
      query="range=all&content=unknown&timezone=UTC"
      timezone="UTC"
      archiveEmpty
      recovery={{ onOpenData: vi.fn() }}
    />,
  );

  const region = await onThisDay();
  expect(
    await within(region).findByRole('heading', {
      name: 'Your archive is empty',
    }),
  ).toBeInTheDocument();
  expect(
    within(region).queryByRole('heading', {
      name: 'No listening events in this selection',
    }),
  ).toBeNull();
});

it('type-checks on-this-day test mounts against current Moments props', () => {
  const file = resolve('tests/ui/on-this-day.test.tsx');
  const config = ts.readConfigFile('tsconfig.app.json', ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    process.cwd(),
  );
  const program = ts.createProgram([file], {
    ...parsed.options,
    noEmit: true,
    types: ['vite/client', 'node'],
  });
  const sourceFile = program.getSourceFile(file);
  expect(sourceFile).toBeDefined();
  const diagnostics = ts
    .getPreEmitDiagnostics(program, sourceFile)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
  expect(diagnostics).toEqual([]);
});

it('renders nearest recorded date jump buttons on an empty All-history date and navigates on click', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const query = 'range=all&content=music&timezone=UTC';
  const calls = mount((url) => {
    if (!url.startsWith('/api/on-this-day')) return undefined;
    const day = new URL(url, 'http://local').searchParams.get('day');
    if (day === '2026-12-21') {
      return response(
        panel({
          day,
          today: false,
          first_day: '2022-01-01',
          years: [year(2024, { day: '2024-12-21' })],
        }),
      );
    }
    return response(
      panel({
        day: '2026-12-24',
        today: true,
        first_day: '2022-01-01',
        years: [],
        nearest: { previous: '12-21', next: '12-26' },
      }),
    );
  }, query);

  const region = await onThisDay();
  expect(
    await within(region).findByText(
      'No records on this date in earlier years.',
    ),
  ).toBeInTheDocument();
  expect(
    within(region).getByText(/isn’t proof that nothing was played/),
  ).toBeInTheDocument();

  const prevBtn = within(region).getByRole('button', {
    name: 'Previous · Dec 21',
  });
  const nextBtn = within(region).getByRole('button', {
    name: 'Next · Dec 26',
  });
  expect(prevBtn).toBeVisible();
  expect(nextBtn).toBeVisible();
  expect(within(region).getByRole('button', { name: 'Today' })).toBeDisabled();

  await user.click(prevBtn);
  expect(
    await within(region).findByRole('list', {
      name: 'Every December 21 since 2022',
    }),
  ).toBeInTheDocument();
  expect(
    within(region).getByRole('heading', { name: 'On this day' }),
  ).toHaveFocus();
  expect(panelCalls(calls)).toEqual([
    '/api/on-this-day?' + query,
    '/api/on-this-day?' + query + '&day=2026-12-21',
  ]);
  expect(
    within(region).getByRole('button', { name: 'Today' }),
  ).not.toBeDisabled();
});

it('deduplicates nearest jump buttons when previous and next are the same date and keeps Switch to All history when scoped', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  const query = 'range=12m&content=music&timezone=UTC';
  const calls = mount(
    (url) => {
      if (!url.startsWith('/api/on-this-day')) return undefined;
      const day = new URL(url, 'http://local').searchParams.get('day');
      if (day === '2026-07-04') {
        return response(
          panel({
            day,
            today: false,
            first_day: '2023-07-04',
            years: [year(2025, { day: '2025-07-04' })],
          }),
        );
      }
      return response(
        panel({
          day: '2026-12-24',
          today: true,
          first_day: '2023-07-04',
          years: [],
          nearest: { previous: '07-04', next: '07-04' },
        }),
      );
    },
    query,
    onAllHistory,
  );

  const region = await onThisDay();
  const jumpBtn = await within(region).findByRole('button', {
    name: 'Jump to Jul 4',
  });
  expect(jumpBtn).toBeVisible();
  expect(
    within(region).queryByRole('button', { name: /Previous ·/ }),
  ).not.toBeInTheDocument();
  expect(
    within(region).queryByRole('button', { name: /Next ·/ }),
  ).not.toBeInTheDocument();
  expect(
    within(region).getByRole('button', { name: 'Switch to All history' }),
  ).toBeVisible();

  await user.click(jumpBtn);
  expect(
    await within(region).findByRole('list', {
      name: 'Every July 4 since 2023',
    }),
  ).toBeInTheDocument();
  expect(
    within(region).getByRole('heading', { name: 'On this day' }),
  ).toHaveFocus();
  expect(panelCalls(calls).at(-1)).toBe(
    '/api/on-this-day?' + query + '&day=2026-07-04',
  );
});

it('hides nearest jump buttons when no earlier-year nearest dates exist', async () => {
  mount(
    (url) =>
      url.startsWith('/api/on-this-day')
        ? response(
            panel({
              day: '2026-12-24',
              first_day: '2026-03-01',
              years: [],
              nearest: { previous: null, next: null },
            }),
          )
        : undefined,
    'range=all&content=music&timezone=UTC',
  );
  const region = await onThisDay();
  expect(
    await within(region).findByText(
      /Your recorded history starts in 2026, so there are no earlier years/,
    ),
  ).toBeInTheDocument();
  expect(
    within(region).queryByRole('button', { name: /Previous ·|Next ·|Jump to/ }),
  ).not.toBeInTheDocument();
});

it('links recorded years in the Loaded card to Activity and omits the link for blank years', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const onOpenActivityDay = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => homeReply(url, { onThisDay: panel() })),
  );
  renderWithQuery(
    <Moments
      section="on-this-day"
      query="range=all&content=music&minimum_ms=30000&timezone=UTC"
      timezone="UTC"
      onOpenActivityDay={onOpenActivityDay}
    />,
  );
  const region = await onThisDay();
  await tower(region);

  // Oldest recorded year (2022) loads first with a View in Activity link.
  const loaded2022 = loaded(region, 2022);
  const link2022 = within(loaded2022).getByRole('link', {
    name: 'View in Activity for 2022-11-18',
  });
  expect(link2022).toHaveTextContent('View in Activity');
  expect(
    (link2022.getAttribute('aria-label') ?? '').startsWith('View in Activity'),
  ).toBe(true);
  expect(
    (link2022.getAttribute('aria-label') ?? '').endsWith('2022-11-18'),
  ).toBe(true);
  expect(link2022).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2022-11-18&to=2022-11-18&content=all',
  );

  // Modified and middle clicks follow href without preventDefault.
  for (const init of [
    { ctrlKey: true, button: 0 },
    { metaKey: true, button: 0 },
    { button: 1 },
  ]) {
    const event = new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    link2022.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  }
  expect(onOpenActivityDay).not.toHaveBeenCalled();

  // Plain left-click calls onOpenActivityDay with the loaded tape's ISO date.
  const plainClick = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
  });
  link2022.dispatchEvent(plainClick);
  expect(plainClick.defaultPrevented).toBe(true);
  expect(onOpenActivityDay).toHaveBeenCalledTimes(1);
  expect(onOpenActivityDay).toHaveBeenLastCalledWith('2022-11-18');

  // Switching to a blank year (2024) omits the Activity link.
  await user.click(spine(region, 2024));
  const loaded2024 = loaded(region, 2024);
  expect(within(loaded2024).queryByRole('link')).toBeNull();

  // Switching to another recorded year (2025) updates the link target.
  await user.click(spine(region, 2025));
  const loaded2025 = loaded(region, 2025);
  expect(
    within(loaded2025).getByRole('link', {
      name: 'View in Activity for 2025-11-18',
    }),
  ).toHaveAttribute(
    'href',
    '?tab=data&section=activity&range=custom&from=2025-11-18&to=2025-11-18&content=all',
  );
});

it('anchors picked-date deep links on cached analytics-revision day without fetching today', async () => {
  reduceMotion();
  const query = 'range=all&content=music&minimum_ms=30000&timezone=UTC';
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (!url.startsWith('/api/on-this-day'))
        return homeReply(url, { onThisDay: panel() });
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(
        panel({
          day: day ?? '2026-12-30',
          today: !day,
          years: [year(2024, { day: '2024-06-15' })],
        }),
      );
    }),
  );
  const client = createQueryClient();
  client.setQueryData(['analytics-revision', 'UTC'], {
    revision: 1,
    catalog_revision: 0,
    version: 'analytics-load-v7',
    instance: 'server-a',
    day: '2026-12-30',
  });
  renderWithQuery(
    <Moments
      section="on-this-day"
      query={query}
      timezone="UTC"
      day="06-15"
      onDayChange={vi.fn()}
    />,
    client,
  );

  const region = await onThisDay();
  await within(region).findByRole('list', {
    name: 'Every June 15 since 2019',
  });
  expect(panelCalls(calls)).toEqual([
    '/api/on-this-day?' + query + '&day=2026-06-15',
  ]);
});

it('sends one /api/on-this-day request per Period, Content, Min play time, and Timezone filter change on a picked date', async () => {
  reduceMotion();
  const user = userEvent.setup();
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith('/api/analytics/revision')) {
        const tz = new URL(url, 'http://local').searchParams.get('timezone');
        return response({
          revision: 1,
          catalog_revision: 0,
          stories_revision: 0,
          version: 'analytics-load-v7',
          instance: 'server-a',
          day: tz === 'Pacific/Kiritimati' ? '2026-12-31' : '2026-12-30',
        });
      }
      if (!url.startsWith('/api/on-this-day'))
        return homeReply(url, { onThisDay: panel() });
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(
        panel({
          day: day ?? '2026-12-30',
          today: !day,
          years: [year(2024, { day: '2024-06-15' })],
        }),
      );
    }),
  );
  const steps = [
    {
      label: 'initial',
      query: 'range=12m&content=music&minimum_ms=30000&timezone=UTC',
      timezone: 'UTC',
    },
    {
      label: 'period',
      query: 'range=all&content=music&minimum_ms=30000&timezone=UTC',
      timezone: 'UTC',
    },
    {
      label: 'content',
      query: 'range=all&content=podcast&minimum_ms=30000&timezone=UTC',
      timezone: 'UTC',
    },
    {
      label: 'min-play',
      query: 'range=all&content=podcast&minimum_ms=60000&timezone=UTC',
      timezone: 'UTC',
    },
    {
      label: 'timezone',
      query:
        'range=all&content=podcast&minimum_ms=60000&timezone=Pacific%2FKiritimati',
      timezone: 'Pacific/Kiritimati',
    },
  ];
  function Harness() {
    const [index, setIndex] = useState(0);
    const current = steps[index];
    useAnalyticsFreshness(true, current.timezone);
    return (
      <>
        <button type="button" onClick={() => setIndex((i) => i + 1)}>
          Next filter
        </button>
        <Moments
          section="on-this-day"
          query={current.query}
          timezone={current.timezone}
          day="06-15"
          onDayChange={vi.fn()}
        />
      </>
    );
  }
  renderWithQuery(<Harness />);

  for (let i = 0; i < steps.length; i++) {
    const expectedUrl =
      '/api/on-this-day?' + steps[i].query + '&day=2026-06-15';
    await waitFor(() => {
      expect(panelCalls(calls)).toHaveLength(i + 1);
      expect(panelCalls(calls)[i]).toBe(expectedUrl);
    });
    if (i < steps.length - 1) {
      await user.click(screen.getByRole('button', { name: 'Next filter' }));
    }
  }
  expect(
    panelCalls(calls).filter(
      (url) => !new URL(url, 'http://local').searchParams.has('day'),
    ),
  ).toEqual([]);
});

it('waits for in-flight analytics-revision on a picked-date deep link and falls back to today if revision errors', async () => {
  reduceMotion();
  const query = 'range=all&content=music&timezone=UTC';

  // 1. In-flight revision succeeds -> only picked-date request fires.
  let resolveRevision!: (res: Response) => void;
  let calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      calls.push(url);
      if (url.startsWith('/api/analytics/revision')) {
        return new Promise<Response>((resolve) => {
          resolveRevision = resolve;
        });
      }
      const day = new URL(url, 'http://local').searchParams.get('day');
      return Promise.resolve(
        response(
          panel({
            day: day ?? '2026-12-30',
            today: !day,
            years: [year(2024, { day: '2024-06-15' })],
          }),
        ),
      );
    }),
  );
  function FreshnessHarness() {
    useAnalyticsFreshness(true, 'UTC');
    return (
      <Moments
        section="on-this-day"
        query={query}
        timezone="UTC"
        day="06-15"
        onDayChange={vi.fn()}
      />
    );
  }
  renderWithQuery(<FreshnessHarness />);
  await waitFor(() => {
    expect(calls.some((url) => url.startsWith('/api/analytics/revision'))).toBe(
      true,
    );
  });
  expect(panelCalls(calls)).toEqual([]);

  resolveRevision(
    response({
      revision: 1,
      catalog_revision: 0,
      stories_revision: 0,
      version: 'analytics-load-v7',
      instance: 'server-a',
      day: '2026-12-30',
    }),
  );
  const region = await onThisDay();
  await within(region).findByRole('list', {
    name: 'Every June 15 since 2019',
  });
  expect(panelCalls(calls)).toEqual([
    '/api/on-this-day?' + query + '&day=2026-06-15',
  ]);
  cleanup();

  // 2. Revision errors -> falls back to fetching today, then the picked date.
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.startsWith('/api/analytics/revision')) {
        return response({ error: 'unavailable' }, 503);
      }
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(
        panel({
          day: day ?? '2026-12-30',
          today: !day,
          years: [year(2024, { day: '2024-06-15' })],
        }),
      );
    }),
  );
  renderWithQuery(<FreshnessHarness />);
  const fallbackRegion = await onThisDay();
  await within(fallbackRegion).findByRole('list', {
    name: 'Every June 15 since 2019',
  });
  expect(panelCalls(calls)).toEqual([
    '/api/on-this-day?' + query,
    '/api/on-this-day?' + query + '&day=2026-06-15',
  ]);
});

it('fetches today, normalizes URL, and disables Today button when picked day matches revisionDay', async () => {
  reduceMotion();
  const query = 'range=all&content=music&timezone=UTC';
  const calls: string[] = [];
  const onDayChange = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return response(
        panel({
          day: '2026-12-30',
          today: true,
          years: [year(2024, { day: '2024-12-30' })],
        }),
      );
    }),
  );
  const client = createQueryClient();
  client.setQueryData(['analytics-revision', 'UTC'], {
    revision: 1,
    catalog_revision: 0,
    version: 'analytics-load-v7',
    instance: 'server-a',
    day: '2026-12-30',
  });
  renderWithQuery(
    <Moments
      section="on-this-day"
      query={query}
      timezone="UTC"
      day="12-30"
      onDayChange={onDayChange}
    />,
    client,
  );

  const region = await onThisDay();
  await within(region).findByRole('list', {
    name: 'Every December 30 since 2019',
  });
  expect(panelCalls(calls)).toEqual(['/api/on-this-day?' + query]);
  expect(onDayChange).toHaveBeenCalledWith(null);
  expect(within(region).getByRole('button', { name: 'Today' })).toBeDisabled();
  expect(region.querySelector('.moments-panel-sub')).toHaveTextContent(
    /December 30 · today/,
  );
});

it('resolves February 29 via dayIn and keeps revisionDay year as thisYear without fetching today', async () => {
  reduceMotion();
  const query = 'range=all&content=music&timezone=UTC';
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(
        panel({
          day: day ?? '2026-12-30',
          today: !day,
          first_day: '2015-01-01',
          years: [year(2024, { day: '2024-02-29' })],
        }),
      );
    }),
  );
  const client = createQueryClient();
  client.setQueryData(['analytics-revision', 'UTC'], {
    revision: 1,
    catalog_revision: 0,
    version: 'analytics-load-v7',
    instance: 'server-a',
    day: '2026-12-30',
  });
  renderWithQuery(
    <Moments
      section="on-this-day"
      query={query}
      timezone="UTC"
      day="02-29"
      onDayChange={vi.fn()}
    />,
    client,
  );

  const region = await onThisDay();
  const list = await within(region).findByRole('list', {
    name: 'Every February 29 since 2016',
  });
  expect(panelCalls(calls)).toEqual([
    '/api/on-this-day?' + query + '&day=2028-02-29',
  ]);
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent?.match(/^\d{4} \w+, [^L]+/)?.[0].trim()),
  ).toEqual([
    '2024 Thursday, 2 years ago',
    '2020 Saturday, 6 years ago',
    '2016 Monday, 10 years ago',
  ]);
});

it('falls back to fetching today when mounted standalone with a picked day and no analytics-revision query', async () => {
  reduceMotion();
  const query = 'range=all&content=music&timezone=UTC';
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      const day = new URL(url, 'http://local').searchParams.get('day');
      return response(
        panel({
          day: day ?? '2026-12-30',
          today: !day,
          years: [year(2024, { day: '2024-06-15' })],
        }),
      );
    }),
  );
  renderWithQuery(
    <Moments
      section="on-this-day"
      query={query}
      timezone="UTC"
      day="06-15"
      onDayChange={vi.fn()}
    />,
  );

  const region = await onThisDay();
  await within(region).findByRole('list', {
    name: 'Every June 15 since 2019',
  });
  expect(panelCalls(calls)).toEqual([
    '/api/on-this-day?' + query,
    '/api/on-this-day?' + query + '&day=2026-06-15',
  ]);
});

it('keeps the picked date and list visible when analytics-revision retries after an initial error', async () => {
  reduceMotion();
  const query = 'range=all&content=music&timezone=UTC';
  const calls: string[] = [];
  let revisionAttempts = 0;
  let resolveRetry!: (res: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      calls.push(url);
      if (url.startsWith('/api/analytics/revision')) {
        revisionAttempts += 1;
        if (revisionAttempts === 1) {
          return Promise.resolve(response({ error: 'unavailable' }, 503));
        }
        return new Promise<Response>((resolve) => {
          resolveRetry = resolve;
        });
      }
      const day = new URL(url, 'http://local').searchParams.get('day');
      return Promise.resolve(
        response(
          day
            ? panel({
                day,
                today: false,
                years: [year(2024, { day: '2024-06-15' })],
              })
            : panel({
                day: '2026-12-30',
                today: true,
                years: [year(2025, { day: '2025-12-30' })],
              }),
        ),
      );
    }),
  );
  function FreshnessHarness() {
    useAnalyticsFreshness(true, 'UTC');
    return (
      <Moments
        section="on-this-day"
        query={query}
        timezone="UTC"
        day="06-15"
        onDayChange={vi.fn()}
      />
    );
  }
  const client = createQueryClient();
  renderWithQuery(<FreshnessHarness />, client);

  const region = await onThisDay();
  expect(
    await within(region).findByRole('list', {
      name: 'Every June 15 since 2019',
    }),
  ).toBeInTheDocument();
  expect(region.querySelector('.moments-panel-sub')).toHaveTextContent(
    /June 15/,
  );
  expect(
    within(region).getByRole('button', { name: 'Today' }),
  ).not.toBeDisabled();

  // Trigger a subsequent revision retry and keep it pending.
  act(() => {
    void client.refetchQueries({
      queryKey: ['analytics-revision', 'UTC'],
      exact: true,
    });
  });
  await waitFor(() => expect(revisionAttempts).toBe(2));

  // The picked date, its list, and date controls must remain visible and enabled.
  expect(
    within(region).getByRole('list', { name: 'Every June 15 since 2019' }),
  ).toBeInTheDocument();
  expect(
    within(region).queryByRole('list', {
      name: 'Every December 30 since 2019',
    }),
  ).toBeNull();
  expect(region.querySelector('.moments-panel-sub')).toHaveTextContent(
    /June 15/,
  );
  expect(
    within(region).getByRole('button', { name: 'Previous day' }),
  ).not.toBeDisabled();
  expect(
    within(region).getByRole('button', { name: 'Choose date, June 15' }),
  ).not.toBeDisabled();
  expect(
    within(region).getByRole('button', { name: 'Today' }),
  ).not.toBeDisabled();
  expect(
    within(region).getByRole('button', { name: 'Next day' }),
  ).not.toBeDisabled();
  expect(panelCalls(calls)).toEqual([
    '/api/on-this-day?' + query,
    '/api/on-this-day?' + query + '&day=2026-06-15',
  ]);

  // Clean up pending promise.
  resolveRetry(
    response({
      revision: 1,
      catalog_revision: 0,
      stories_revision: 0,
      version: 'analytics-load-v7',
      instance: 'server-a',
      day: '2026-12-30',
    }),
  );
});

it('does not show cached today data while waiting for an initial in-flight analytics-revision query', async () => {
  reduceMotion();
  const query = 'range=all&content=music&timezone=UTC';
  const calls: string[] = [];
  let resolveRevision!: (res: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      calls.push(url);
      if (url.startsWith('/api/analytics/revision')) {
        return new Promise<Response>((resolve) => {
          resolveRevision = resolve;
        });
      }
      const day = new URL(url, 'http://local').searchParams.get('day');
      return Promise.resolve(
        response(
          panel({
            day: day ?? '2026-12-30',
            today: !day,
            years: [year(2024, { day: '2024-06-15' })],
          }),
        ),
      );
    }),
  );
  function FreshnessHarness() {
    useAnalyticsFreshness(true, 'UTC');
    return (
      <Moments
        section="on-this-day"
        query={query}
        timezone="UTC"
        day="06-15"
        onDayChange={vi.fn()}
      />
    );
  }
  const client = createQueryClient();
  client.setQueryData(
    ['on-this-day', query],
    panel({
      day: '2026-12-30',
      today: true,
      years: [year(2025, { day: '2025-12-30' })],
    }),
  );
  renderWithQuery(<FreshnessHarness />, client);

  await waitFor(() => {
    expect(calls.some((url) => url.startsWith('/api/analytics/revision'))).toBe(
      true,
    );
  });
  const region = await onThisDay();
  expect(
    within(region).queryByRole('list', {
      name: 'Every December 30 since 2019',
    }),
  ).toBeNull();
  expect(within(region).getByText('Looking up this date…')).toBeInTheDocument();
  expect(panelCalls(calls)).toEqual([]);

  resolveRevision(
    response({
      revision: 1,
      catalog_revision: 0,
      stories_revision: 0,
      version: 'analytics-load-v7',
      instance: 'server-a',
      day: '2026-12-30',
    }),
  );
  expect(
    await within(region).findByRole('list', {
      name: 'Every June 15 since 2019',
    }),
  ).toBeInTheDocument();
  expect(panelCalls(calls)).toEqual([
    '/api/on-this-day?' + query + '&day=2026-06-15',
  ]);
});

it('prefers the loaded today response day over a stale cached analytics-revision day when viewing today', async () => {
  reduceMotion();
  const query = 'range=all&content=music&timezone=UTC';
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (!url.startsWith('/api/on-this-day'))
        return homeReply(url, { onThisDay: panel() });
      return response(
        panel({
          day: '2026-12-31',
          today: true,
          years: [year(2025, { day: '2025-12-31' })],
        }),
      );
    }),
  );
  const client = createQueryClient();
  client.setQueryData(['analytics-revision', 'UTC'], {
    revision: 1,
    catalog_revision: 0,
    stories_revision: 0,
    version: 'analytics-load-v7',
    instance: 'server-a',
    day: '2026-12-30',
  });
  renderWithQuery(
    <Moments section="on-this-day" query={query} timezone="UTC" />,
    client,
  );

  const region = await onThisDay();
  expect(await within(region).findByText('December 31')).toBeInTheDocument();
  expect(region.querySelector('.moments-panel-sub')).toHaveTextContent(
    /December 31 · today/,
  );
});
