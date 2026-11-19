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
    id: 'song:250:track' + i,
    kind: 'song',
    threshold: 250,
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
  query = 'range=all&anchor=today&content=music&minimum_ms=30000&timezone=UTC',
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
      <Moments
        section="milestones"
        query={query}
        timezone="UTC"
        onSection={vi.fn()}
      />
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

const saved = (
  kind: 'artist' | 'track',
  name: string,
  image: string | null = `https://i.scdn.co/image/${name.toLowerCase()}`,
) => ({
  image,
  kind,
  name,
  artwork_kind: kind === 'artist' ? ('artist' as const) : ('album' as const),
});

it('lists every reached milestone newest first as facts about the recorded archive', async () => {
  mount(
    only(
      panel({
        media: {
          'artist:alpha': saved('artist', 'Alpha'),
          'track:spotify:track:nth': saved('track', 'Nth song'),
        },
      }),
    ),
    'range=all&content=music&timezone=UTC',
  );
  const region = await milestones();
  expect(
    await within(region).findByText(/26,250 counted listens recorded/),
  ).toBeInTheDocument();
  expect(within(region).getByText('All history · Music')).toBeInTheDocument();
  expect(region).not.toHaveTextContent(/Counted within/);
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
  // An artist milestone pictures its year ahead of the Nth listen's song, both
  // having saved artwork. The picture repeats a name in its list, so it is
  // hidden from assistive technology.
  const art = y2026.querySelector(':scope > .otd-year-art');
  expect(art).toHaveAttribute('aria-hidden', 'true');
  expect(art?.querySelector('img')).toHaveAttribute(
    'alt',
    'Alpha · artist portrait',
  );
  // A year whose lead has no saved artwork, or none at all, gets no blank
  // square.
  for (const year of [y2025, y2024]) {
    expect(year.querySelector(':scope > .otd-year-art')).toBeNull();
    expect(year).toHaveClass('no-art');
  }
  expect(region).toHaveTextContent(
    'Recorded archive only: dates can move if older history is imported.',
  );
  expect(
    within(region).queryByRole('button', { name: /^Show/ }),
  ).not.toBeInTheDocument();
});

it('words anniversaries as a first recorded listen and states who is considered', async () => {
  mount();
  const region = await milestones();
  const list = await within(region).findByRole('list', { name: 'Coming up' });
  expect(rows(list)).toEqual([
    'Gamma7 years since your first recorded listen on Nov 18, 2019Today',
    'Delta1 year since your first recorded listen on Dec 1, 2025In 13 days',
  ]);
  expect(region).toHaveTextContent(
    'Anniversaries in the next 30 days among your 50 most-recorded artists with 20 or more counted listens.',
  );
  expect(region).not.toHaveTextContent(/first heard/i);
});

it('lists every milestone and says when older song milestones are not kept', async () => {
  mount(only(panel({ reached: many(14), total: 14, upcoming: [] })));
  const region = await milestones();
  const year = await within(region).findByRole('article', { name: '2024' });
  expect(within(year).getAllByRole('listitem')).toHaveLength(14);
  expect(
    within(year).getByRole('heading', {
      name: '250 counted listens · 14 songs',
    }),
  ).toBeInTheDocument();
  expect(region).not.toHaveTextContent(/Showing the latest/);
  expect(
    within(region).queryByRole('button', { name: /^Show/ }),
  ).not.toBeInTheDocument();
  cleanup();
  mount(only(panel({ reached: many(100), total: 150 })));
  const capped = await milestones();
  expect(
    await within(capped).findByText(
      'Showing the latest 100 of 150 song milestones.',
    ),
  ).toBeInTheDocument();
});

it('pictures a year with the milestone that has artwork, and with none when none is saved', async () => {
  mount(
    only(
      panel({
        media: {
          // The artist outranks the song, but only the song has a saved file.
          'artist:alpha': saved('artist', 'Alpha', null),
          'track:spotify:track:nth': saved('track', 'Nth song'),
        },
      }),
    ),
  );
  const region = await milestones();
  const newest = await within(region).findByRole('article', { name: '2026' });
  expect(newest.querySelector(':scope > .otd-year-art img')).toHaveAttribute(
    'alt',
    'Nth song · cover artwork',
  );
  cleanup();
  mount(
    only(
      panel({
        media: {
          'artist:alpha': saved('artist', 'Alpha', null),
          'track:spotify:track:nth': saved('track', 'Nth song', null),
        },
      }),
    ),
  );
  const bare = await within(await milestones()).findByRole('article', {
    name: '2026',
  });
  expect(bare.querySelector(':scope > .otd-year-art')).toBeNull();
  expect(bare).toHaveClass('no-art');
});

it('folds a long song group to its heading and opens it on a click', async () => {
  const user = userEvent.setup();
  mount(only(panel({ reached: many(14), total: 14, upcoming: [] })));
  const region = await milestones();
  const year = await within(region).findByRole('article', { name: '2024' });
  const heading = within(year).getByRole('heading', {
    name: '250 counted listens · 14 songs',
  });
  const song = within(year).getByRole('button', { name: 'Song 0' });
  expect(heading).toBeVisible();
  expect(song).not.toBeVisible();
  await user.click(heading);
  expect(song).toBeVisible();
  await user.click(heading);
  expect(song).not.toBeVisible();
});

it('leaves a short song group open', async () => {
  mount(only(panel({ reached: many(3), total: 3, upcoming: [] })));
  const region = await milestones();
  const year = await within(region).findByRole('article', { name: '2024' });
  expect(
    within(year).getByRole('heading', {
      name: '250 counted listens · 3 songs',
    }),
  ).toBeVisible();
  expect(within(year).getByRole('button', { name: 'Song 2' })).toBeVisible();
});

it('fills each Next bar from the previous mark', async () => {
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
  const [listens, measured] = within(
    await within(region).findByRole('list', { name: 'Next' }),
  ).getAllByRole('listitem');
  expect(listens.querySelector('.ms-meter > span')).toHaveStyle({
    width: '34.7%',
  });
  expect(measured.querySelector('.ms-meter > span')).toHaveStyle({
    width: '84.6%',
  });
});

it('says Next and Coming up count the whole history when the answer has none', async () => {
  const calls = mount(
    only(panel({ next: null, upcoming: [] })),
    'range=28d&anchor=today&content=music&minimum_ms=30000&timezone=UTC',
  );
  const region = await milestones();
  expect(
    await within(region).findByText(
      'Coming up and Next count your whole history. Choose All history to see them.',
    ),
  ).toBeInTheDocument();
  for (const name of ['Next', 'Coming up'])
    expect(
      within(region).queryByRole('heading', { name }),
    ).not.toBeInTheDocument();
  expect(calls.filter((url) => url.startsWith('/api/milestones'))).toEqual([
    '/api/milestones?range=28d&anchor=today&content=music&minimum_ms=30000&timezone=UTC',
  ]);
});

it('counts within the selection and says where the totals start', async () => {
  mount(
    only(
      panel({
        next: null,
        upcoming: [],
        events: 1800,
        first_day: '2023-01-01',
      }),
    ),
    'range=custom&from=2023-01-01&to=2023-12-31&content=music&timezone=UTC',
  );
  const region = await milestones();
  expect(
    await within(region).findByText(/1,800 counted listens in 2023/),
  ).toBeInTheDocument();
  expect(
    within(region).getByText(
      'Counted within 2023: totals start on Jan 1, 2023.',
    ),
  ).toBeInTheDocument();
  expect(within(region).getByText('2023 · Music')).toBeInTheDocument();
});

it('names the selection when it reached no milestones', async () => {
  mount(
    only(
      panel({ reached: [], total: 0, next: null, upcoming: [], events: 90 }),
    ),
    'range=28d&content=music&timezone=UTC',
  );
  const region = await milestones();
  expect(
    await within(region).findByText(
      'No milestones reached within the last 28 days.',
    ),
  ).toBeInTheDocument();
});

it('explains empty states and never reports unknown measured time as zero', async () => {
  mount(
    only({ ...emptyMilestones, events: 420 }),
    'range=all&content=music&timezone=UTC',
  );
  const region = await milestones();
  expect(
    await within(region).findByText('No milestones recorded yet.'),
  ).toBeInTheDocument();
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
    within(podcasts).getByText('All history · Podcasts'),
  ).toBeInTheDocument();
});

it('opens details within the selection for milestone and anniversary names', async () => {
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
  const calls = mount(
    () => undefined,
    'range=12m&anchor=latest&content=music&minimum_ms=0&timezone=UTC',
  );
  const region = await milestones();
  await user.click(
    await within(region).findByRole('button', { name: 'Gamma' }),
  );
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  await waitFor(() =>
    expect(calls).toContain(
      '/api/entity?range=12m&anchor=latest&content=music&minimum_ms=0&timezone=UTC&kind=artist&key=gamma',
    ),
  );
  await user.click(screen.getByRole('button', { name: 'Close details' }));
  await user.click(within(region).getByRole('button', { name: 'Nth song' }));
  await waitFor(() =>
    expect(calls).toContain(
      '/api/entity?range=12m&anchor=latest&content=music&minimum_ms=0&timezone=UTC&kind=track&key=spotify%3Atrack%3Anth',
    ),
  );
});

it('a section that fails says so and retries', async () => {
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
  fail = false;
  await user.click(within(region).getByRole('button', { name: 'Try again' }));
  expect(
    await within(region).findByRole('list', { name: 'Next' }),
  ).toBeInTheDocument();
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
  cleanup();
  mount((url) =>
    url.startsWith('/api/milestones')
      ? response(panel({ reached: [null as unknown as Milestone] }))
      : undefined,
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Milestones couldn’t be shown.');
  expect(alert).toHaveTextContent('The rest of the page is unaffected.');
});
