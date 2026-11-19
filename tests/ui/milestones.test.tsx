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
import type { Milestone, Milestones } from '../../src/shared/milestones';
import {
  emptyMilestones,
  homeReply,
  oneMonthTimeline as timeline,
} from './fixtures/home-panels';

const reached: Milestone[] = [
  {
    id: 'artist:1000:alpha',
    kind: 'artist',
    threshold: 1000,
    day: '2026-10-02',
    artist: { key: 'alpha', name: 'Alpha' },
  },
  {
    id: 'listens:25000',
    kind: 'listens',
    threshold: 25000,
    day: '2026-08-14',
    track: { key: 'spotify:track:nth', name: 'Nth song', artist: 'Beta' },
  },
  { id: 'hours:1000', kind: 'hours', threshold: 1000, day: '2025-05-01' },
  {
    id: 'song:250:spotify:track:anthem',
    kind: 'song',
    threshold: 250,
    day: '2024-12-31',
    track: { key: 'spotify:track:anthem', name: 'Anthem', artist: 'Alpha' },
  },
];
const panel = (extra: Partial<Milestones> = {}): Milestones => ({
  ...emptyMilestones,
  events: 26250,
  measured_ms: 1234.5 * 3600000,
  measured_events: 26000,
  total: 1,
  reached,
  next: {
    listens: { from: 25000, threshold: 50000, remaining: 23750 },
    hours: { from: 1000, threshold: 2000, remaining_ms: 765.5 * 3600000 },
  },
  upcoming: [
    {
      key: 'gamma',
      name: 'Gamma',
      first_day: '2019-11-18',
      day: '2026-11-18',
      years: 7,
      days_until: 0,
      events: 300,
    },
    {
      key: 'delta',
      name: 'Delta',
      first_day: '2025-12-01',
      day: '2026-12-01',
      years: 1,
      days_until: 13,
      events: 40,
    },
  ],
  ...extra,
});
const many = (count: number): Milestone[] =>
  Array.from({ length: count }, (_, i) => ({
    id: 'song:100:track' + i,
    kind: 'song',
    threshold: 100,
    day: '2024-01-01',
    track: { key: 'track' + i, name: 'Song ' + i, artist: 'Alpha' },
  }));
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
      return (await reply(url)) ?? homeReply(url, { milestones: panel() });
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
const milestones = () => screen.findByRole('region', { name: 'Milestones' });
const only = (body: Milestones) => (url: string) =>
  url.startsWith('/api/milestones') ? response(body) : undefined;
const rows = (list: HTMLElement) =>
  within(list)
    .getAllByRole('listitem')
    // Skip the artwork: its placeholder carries the name's initials.
    .map((item) =>
      [...item.children]
        .slice(1)
        .map((child) => child.textContent)
        .join(''),
    );

it('asks for milestones only after the timeline answered, without the period filters', async () => {
  let release!: (value: Response) => void;
  const calls = mount((url) =>
    url.startsWith('/api/home-timeline')
      ? new Promise<Response>((resolve) => (release = resolve))
      : undefined,
  );
  const region = await milestones();
  expect(within(region).getByRole('status')).toHaveTextContent(
    'Counting your milestones…',
  );
  expect(calls).toHaveLength(1);
  release(response(timeline));
  expect(await within(region).findByText(/^Next: 50,000/)).toBeInTheDocument();
  expect(calls.filter((url) => url.startsWith('/api/milestones'))).toEqual([
    '/api/milestones?content=music&timezone=UTC',
  ]);
  expect(screen.getByRole('button', { name: /February 2025/ })).toBeVisible();
});

it('shows the latest four milestones, the nearest anniversary and what is next', async () => {
  mount();
  const region = await milestones();
  expect(
    await within(region).findByText(
      'Next: 50,000 counted listens (23,750 to go)',
    ),
  ).toBeInTheDocument();
  expect(within(region).getByText('all history · Music')).toBeInTheDocument();
  const [reachedList, comingUp] = within(region).getAllByRole('list');
  expect(rows(reachedList)).toEqual([
    'Alpha1,000 counted listens · Oct 2, 2026',
    '25,000th counted listenNth song · Aug 14, 2026',
    '1,000 measured hoursMeasured time only · May 1, 2025',
    'Anthem250 counted listens · Dec 31, 2024',
  ]);
  expect(comingUp).toHaveAccessibleName('Coming up');
  expect(rows(comingUp)).toEqual([
    'Gamma7 years since first recorded listen · Today',
  ]);
  for (const name of ['Alpha', 'Nth song', 'Gamma'])
    expect(within(region).getByRole('button', { name })).toBeVisible();
  expect(
    within(region).getByRole('button', { name: 'Show details' }),
  ).toHaveAttribute('aria-expanded', 'false');
});

it('lists every reached milestone newest first as facts about the recorded archive', async () => {
  const user = userEvent.setup();
  mount();
  const region = await milestones();
  await user.click(
    await within(region).findByRole('button', {
      name: 'Show details',
    }),
  );
  expect(
    within(region).getByText(/26,250 counted listens recorded/),
  ).toBeInTheDocument();
  expect(within(region).getByText(/1,234.5 measured hours/)).toBeVisible();
  // What comes next, as a figure and a bar.
  const next = within(region).getByRole('list', { name: 'Next' });
  expect(
    within(next)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([
    '50,000 counted listens23,750 to go',
    '2,000 measured hours765.5 to go',
  ]);
  // Reached milestones by year, newest first. Archive-wide and artist
  // milestones lead each year; songs are grouped by the count they reached.
  const years = within(region).getAllByRole('article');
  expect(years.map((year) => year.getAttribute('aria-labelledby'))).toEqual(
    ['2026', '2025', '2024'].map((name) =>
      within(region)
        .getByRole('article', { name })
        .getAttribute('aria-labelledby'),
    ),
  );
  const [y2026, y2025, y2024] = years;
  expect(within(y2026).getByText('2 milestones')).toBeInTheDocument();
  expect(within(y2025).getByText('1 milestone')).toBeInTheDocument();
  expect(rows(within(y2026).getByRole('list'))).toEqual([
    'Alpha1,000 counted listensOct 2',
    '25,000th counted listenNth song · BetaAug 14',
  ]);
  expect(rows(within(y2025).getByRole('list'))).toEqual([
    '1,000 measured hoursMeasured listening time onlyMay 1',
  ]);
  expect(
    within(y2024).getByRole('heading', {
      name: '250 counted listens · 1 song',
    }),
  ).toBeInTheDocument();
  expect(rows(within(y2024).getByRole('list'))).toEqual(['AnthemAlphaDec 31']);
  for (const [year, name] of [
    [y2026, 'Alpha'],
    [y2026, 'Nth song'],
    [y2024, 'Anthem'],
  ] as const)
    expect(within(year).getByRole('button', { name })).toBeVisible();
  // An artist milestone pictures its year ahead of the Nth listen's song.
  expect(y2026.querySelector(':scope > .otd-year-art')).toHaveTextContent('AL');
  // Each year's picture repeats a name in its list, so it is decorative.
  for (const year of years)
    expect(year.querySelector(':scope > .otd-year-art')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  expect(region).toHaveTextContent(
    'Recorded archive only: dates can move if older history is imported.',
  );
  expect(
    within(region).getByRole('button', { name: 'Show less' }),
  ).toHaveAttribute('aria-expanded', 'true');
});

it('words anniversaries as a first recorded listen and states who is considered', async () => {
  const user = userEvent.setup();
  mount();
  const region = await milestones();
  await user.click(
    await within(region).findByRole('button', {
      name: 'Show details',
    }),
  );
  const list = within(region).getByRole('list', { name: 'Coming up' });
  expect(rows(list)).toEqual([
    'Gamma7 years since your first recorded listen on Nov 18, 2019Today',
    'Delta1 year since your first recorded listen on Dec 1, 2025In 13 days',
  ]);
  expect(region).toHaveTextContent(
    'Anniversaries in the next 30 days among your 50 most-recorded artists with 20 or more counted listens.',
  );
  expect(region).not.toHaveTextContent(/first heard/i);
});

it('keeps a long list compact and says when older milestones are not kept', async () => {
  const user = userEvent.setup();
  mount(only(panel({ reached: many(14), total: 14, upcoming: [] })));
  const region = await milestones();
  const more = await within(region).findByRole('button', {
    name: 'Show all 14 milestones',
  });
  expect(within(region).getAllByRole('listitem')).toHaveLength(4);
  expect(more).toHaveAttribute('aria-expanded', 'false');
  await user.click(more);
  const year = within(region).getByRole('article', { name: '2024' });
  expect(within(year).getAllByRole('listitem')).toHaveLength(14);
  expect(
    within(year).getByRole('heading', {
      name: '100 counted listens · 14 songs',
    }),
  ).toBeInTheDocument();
  await user.click(within(region).getByRole('button', { name: 'Show less' }));
  expect(within(region).getAllByRole('listitem')).toHaveLength(4);
  cleanup();
  mount(only(panel({ reached: many(100), total: 150 })));
  const capped = await milestones();
  await user.click(
    await within(capped).findByRole('button', {
      name: 'Show the latest 100 milestones',
    }),
  );
  expect(
    within(capped).getByText('Showing the latest 100 of 150 song milestones.'),
  ).toBeInTheDocument();
});

it('fills each Next bar from the previous mark', async () => {
  const user = userEvent.setup();
  mount(
    only(
      panel({
        next: {
          listens: { from: 150000, threshold: 200000, remaining: 32639 },
          hours: {
            from: 8000,
            threshold: 9000,
            remaining_ms: 154.2 * 3600000,
          },
        },
      }),
    ),
  );
  const region = await milestones();
  await user.click(
    await within(region).findByRole('button', { name: 'Show details' }),
  );
  const [listens, measured] = within(
    within(region).getByRole('list', { name: 'Next' }),
  ).getAllByRole('listitem');
  expect(listens.querySelector('.ms-meter > span')).toHaveStyle({
    width: '34.7%',
  });
  expect(measured.querySelector('.ms-meter > span')).toHaveStyle({
    width: '84.6%',
  });
});

it('shows no Next group when the answer has none', async () => {
  const user = userEvent.setup();
  mount(only(panel({ next: null })));
  const region = await milestones();
  await user.click(
    await within(region).findByRole('button', { name: 'Show details' }),
  );
  expect(
    within(region).queryByRole('heading', { name: 'Next' }),
  ).not.toBeInTheDocument();
  expect(within(region).queryByText(/^Next:/)).not.toBeInTheDocument();
  expect(
    within(region).getByRole('heading', { name: 'Coming up' }),
  ).toBeVisible();
});

it('explains empty states and never reports unknown measured time as zero', async () => {
  const user = userEvent.setup();
  mount(only({ ...emptyMilestones, events: 420 }));
  const region = await milestones();
  expect(
    await within(region).findByText('No milestones recorded yet.'),
  ).toBeInTheDocument();
  expect(region).toHaveTextContent('Next: 1,000 counted listens (1,000 to go)');
  expect(within(region).queryByRole('list')).not.toBeInTheDocument();
  await user.click(
    within(region).getByRole('button', { name: 'Show details' }),
  );
  expect(within(region).getByText('No milestones recorded yet.')).toBeVisible();
  expect(within(region).getByText(/measured time unknown/)).toBeVisible();
  expect(region).toHaveTextContent(
    'No anniversaries of a first recorded listen in the next 30 days among your 50 most-recorded artists with 20 or more counted listens.',
  );
  // Without measured time there is no hours target to show.
  expect(
    within(within(region).getByRole('list', { name: 'Next' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['1,000 counted listens1,000 to go']);
  expect(region).not.toHaveTextContent('measured hours');
  cleanup();
  mount(
    only({ ...emptyMilestones, content: 'podcast' }),
    'content=podcast&timezone=UTC',
  );
  const podcasts = await milestones();
  expect(
    await within(podcasts).findByText(
      'Nothing is recorded for this content yet.',
    ),
  ).toBeInTheDocument();
  expect(
    within(podcasts).getByText('all history · Podcasts'),
  ).toBeInTheDocument();
});

it('opens details over full history for milestone and anniversary names', async () => {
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
  const region = await milestones();
  await user.click(
    await within(region).findByRole('button', { name: 'Gamma' }),
  );
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  await waitFor(() =>
    expect(calls).toContain(
      '/api/entity?content=music&timezone=UTC&range=all&kind=artist&key=gamma',
    ),
  );
  await user.click(screen.getByRole('button', { name: 'Close details' }));
  await user.click(within(region).getByRole('button', { name: 'Nth song' }));
  await waitFor(() =>
    expect(calls).toContain(
      '/api/entity?content=music&timezone=UTC&range=all&kind=track&key=spotify%3Atrack%3Anth',
    ),
  );
});

it('keeps the timeline and the other panel when milestones fail, and retries', async () => {
  const user = userEvent.setup();
  let fail = true;
  mount((url) =>
    url.startsWith('/api/milestones') && fail
      ? response({ error: 'Analytics is busy. Retry shortly.' }, 503)
      : undefined,
  );
  const region = await milestones();
  expect(await within(region).findByRole('alert')).toHaveTextContent(
    'Analytics is busy. Retry shortly.',
  );
  expect(screen.getByRole('button', { name: /February 2025/ })).toBeVisible();
  expect(screen.getByRole('region', { name: 'February 2025' })).toBeVisible();
  expect(
    await within(
      screen.getByRole('region', { name: 'On this day' }),
    ).findByText('Nothing is recorded for this content yet.'),
  ).toBeInTheDocument();
  fail = false;
  await user.click(within(region).getByRole('button', { name: 'Try again' }));
  expect(await within(region).findByText(/^Next: 50,000/)).toBeInTheDocument();
  expect(within(region).queryByRole('alert')).not.toBeInTheDocument();
});

it('contains an answer it cannot read or render', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mount((url) =>
    url.startsWith('/api/milestones') ? response(timeline) : undefined,
  );
  expect(
    await within(await milestones()).findByRole('alert'),
  ).toHaveTextContent('Unexpected response.');
  expect(screen.getByRole('button', { name: /February 2025/ })).toBeVisible();
  cleanup();
  mount(only(panel({ reached: [null as unknown as Milestone] })));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Milestones couldn’t be shown.',
  );
  expect(screen.getByRole('button', { name: /February 2025/ })).toBeVisible();
  expect(screen.getByRole('region', { name: 'On this day' })).toBeVisible();
});
