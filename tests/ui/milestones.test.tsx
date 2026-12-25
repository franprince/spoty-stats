import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { Moments } from '../../src/components/moments/Moments';
import * as milestoneBadges from '../../src/components/moments/milestone-badges';
import * as plaqueCard from '../../src/components/moments/plaque-card';
import { readSeen, seenKey } from '../../src/components/moments/unlock-seen';
import { planImportUnlocks } from '../../src/components/archive/import-summary';
import type { Milestone, Milestones } from '../../src/shared/milestones';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';
import { restoreDialog, stubDialog } from './fixtures/dialog';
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
  localStorage.clear();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreDialog();
});
function mount(
  reply: Reply = () => undefined,
  query = 'range=all&anchor=today&content=music&minimum_ms=30000&timezone=UTC',
  client = createQueryClient(),
  onAllHistory?: () => void,
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return (await reply(url)) ?? homeReply(url, { milestones: panel() });
    }),
  );
  renderWithQuery(
    <Moments
      section="milestones"
      query={query}
      timezone="UTC"
      recovery={onAllHistory ? { onAllHistory } : undefined}
    />,
    { client },
  );
  return calls;
}
const milestones = () => screen.findByRole('region', { name: 'Milestones' });
const only = (body: Milestones) => (url: string) =>
  url.startsWith('/api/milestones') ? response(body) : undefined;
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
  // Milestones plays its arrival on every visit until it moves to useMoment.
  expect(region).toHaveAttribute('data-moment', 'play');
  expect(within(region).getByText('All history · Music')).toBeInTheDocument();
  expect(region).not.toHaveTextContent(/Counted within/);
  expect(within(region).getByText(/1,234.5 measured hours/)).toBeVisible();
  // What comes next: the target, how far to go, and how close it feels.
  const next = within(region).getByRole('list', { name: 'Next' });
  expect(
    within(next)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([
    'listens until 50,0005%23,750to goUnder way',
    'hours until 2,00023%765.5to goUnder way',
  ]);
  // The totals are drawn as widgets beside the sentence that reads them.
  const widgets = region.querySelector('.ms-widgets');
  expect(widgets).toHaveAttribute('aria-hidden', 'true');
  expect(widgets).toHaveTextContent('26,250');
  expect(widgets).toHaveTextContent('about 51 days of nonstop music');
  // Years newest first, each counted as badges and songs.
  const [y2026, y2025, y2024] = within(region).getAllByRole('article');
  expect(
    [y2026, y2025, y2024].map(
      (y) => within(y).getByRole('heading').textContent,
    ),
  ).toEqual(['2026', '2025', '2024']);
  expect(within(y2026).getByText('2 badges')).toBeInTheDocument();
  expect(within(y2025).getByText('1 badge')).toBeInTheDocument();
  expect(within(y2024).getByText('1 song')).toBeInTheDocument();
  // The 25,000th listen outranks a bronze artist mark, so it leads 2026.
  const lead = y2026.querySelector('.ms-headline .ms-badge')!;
  expect(lead).toHaveClass('ms-badge-large', 'tier-archive');
  expect(lead).toHaveTextContent(
    '25K25,000th counted listenAug 14 · Nth song · Beta',
  );
  expect(lead.querySelector('.ms-ring img')).toHaveAttribute(
    'alt',
    'Nth song · cover artwork',
  );
  const more = within(y2026).getByRole('list', {
    name: 'More milestones in 2026',
  });
  // Only the headline is a spinning record, ringed in its tier.
  const record = y2026.querySelector('.ms-headline .kit-vinyl');
  expect(record).toHaveAttribute('data-tier', 'archive');
  expect(record).toHaveAttribute('data-spin');
  expect(more.querySelector('.kit-vinyl')).toBeNull();
  const [alpha] = within(more).getAllByRole('listitem');
  expect(alpha.querySelector('.ms-badge')).toHaveClass(
    'ms-badge-small',
    'tier-bronze',
  );
  expect(alpha).toHaveTextContent('1K1,000 counted listensAlphaOct 2');
  // Hours lead 2025 with a clock; a lone 250 song leads 2024, with its artist.
  expect(y2025.querySelector('.ms-headline')).toHaveTextContent(
    '1,000 h1,000 measured hoursMay 1',
  );
  expect(y2025.querySelector('.ms-headline .ms-ring-icon svg')).not.toBeNull();
  // Only artwork turns as a label; the clock stays still.
  expect(y2025.querySelector('.ms-headline .kit-vinyl')).not.toHaveAttribute(
    'data-spin',
  );
  expect(within(y2025).queryByRole('list')).not.toBeInTheDocument();
  expect(y2024.querySelector('.ms-headline')).toHaveTextContent(
    '250AnthemDec 31 · 250 counted listens · Alpha',
  );
  for (const [year, name] of [
    [y2026, 'Alpha'],
    [y2026, 'Nth song'],
    [y2024, 'Anthem'],
  ] as const)
    expect(within(year).getByRole('button', { name })).toBeVisible();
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
  const items = within(list).getAllByRole('listitem');
  expect(
    items.map((item) => within(item).getByRole('button').textContent),
  ).toEqual(['Gamma', 'Delta']);
  for (const [item, phrases] of [
    [items[0], ['7 years since Nov 18, 2019', 'Today']],
    [items[1], ['1 year since Dec 1, 2025', 'In 13 days']],
  ] as const)
    for (const phrase of phrases) expect(item).toHaveTextContent(phrase);
  // The days left flip in on the arrivals board.
  expect(
    [...items[1].querySelectorAll('.kit-flap')].map((flap) =>
      flap.getAttribute('data-char'),
    ),
  ).toEqual(['1', '3']);
  expect(items[0].querySelector('.kit-flap')).toBeNull();
  expect(region).toHaveTextContent(
    'Anniversaries in the next 30 days among your 50 most-recorded artists with 20 or more counted listens.',
  );
  expect(region).toHaveTextContent('first recorded listens · next 30 days');
  expect(region).not.toHaveTextContent(/first heard/i);
});

it('lists every milestone and says when older song milestones are not kept', async () => {
  mount(only(panel({ reached: many(14), total: 14, upcoming: [] })));
  const region = await milestones();
  const year = await within(region).findByRole('article', { name: '2024' });
  expect(within(year).getByText('14 songs')).toBeInTheDocument();
  expect(
    within(year).getByRole('button', {
      name: '13 songs that reached 250 counted listens',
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

it('folds a year’s extra 250-listen songs into one badge that opens their list', async () => {
  const user = userEvent.setup();
  mount(only(panel({ reached: many(14), total: 14, upcoming: [] })));
  const year = await within(await milestones()).findByRole('article', {
    name: '2024',
  });
  expect(within(year).getByText('14 songs')).toBeInTheDocument();
  const fold = within(year).getByRole('button', {
    name: '13 songs that reached 250 counted listens',
  });
  expect(fold).toHaveTextContent('250 ×13');
  expect(fold).toHaveAttribute('aria-expanded', 'false');
  expect(
    within(year).queryByRole('button', { name: 'Song 1' }),
  ).not.toBeInTheDocument();
  await user.click(fold);
  expect(fold).toHaveAttribute('aria-expanded', 'true');
  const list = within(year).getByRole('list', {
    name: 'Songs that reached 250 counted listens in 2024',
  });
  expect(fold).toHaveAttribute('aria-controls', list.id);
  expect(list.id).not.toBe('');
  expect(within(list).getAllByRole('listitem')).toHaveLength(13);
  expect(within(list).getByRole('button', { name: 'Song 1' })).toBeVisible();
  // Song 0 leads the year, so it is not repeated in the list.
  expect(
    within(list).queryByRole('button', { name: 'Song 0' }),
  ).not.toBeInTheDocument();
  fold.focus();
  await user.keyboard('{Enter}');
  expect(fold).toHaveAttribute('aria-expanded', 'false');
  expect(list).not.toBeVisible();
});

it('gives songs at 500 and 1,000 their own badges, and a lone 250 song too', async () => {
  const song = (threshold: number, day: string, key: string): Milestone => ({
    id: `song:${threshold}:${key}`,
    kind: 'song',
    threshold,
    day,
    track: { key, name: key, artist: 'Alpha' },
  });
  mount(
    only(
      panel({
        upcoming: [],
        total: 3,
        reached: [
          song(1000, '2024-06-01', 'Gold song'),
          song(500, '2024-05-01', 'Silver song'),
          song(250, '2024-04-01', 'Bronze song'),
          {
            id: 'artist:5000:alpha',
            kind: 'artist',
            threshold: 5000,
            day: '2024-03-01',
            artist: { key: 'alpha', name: 'Alpha' },
          },
        ],
      }),
    ),
  );
  const year = await within(await milestones()).findByRole('article', {
    name: '2024',
  });
  expect(year.querySelector('.ms-headline .ms-badge')).toHaveClass('tier-gold');
  const badges = within(
    within(year).getByRole('list', { name: 'More milestones in 2024' }),
  ).getAllByRole('listitem');
  expect(
    badges.map((b) => [
      b.querySelector('.ms-badge')!.className.match(/tier-\w+/)![0],
      b.querySelector('.ms-pill [aria-hidden]')!.textContent,
    ]),
  ).toEqual([
    ['tier-silver', '5K'],
    ['tier-silver', '500'],
    ['tier-bronze', '250'],
  ]);
  expect(
    within(year).queryByRole('button', { name: /songs that reached/ }),
  ).not.toBeInTheDocument();
});

it('shows initials in the ring when no artwork is saved, and an unknown artist by name', async () => {
  mount(
    only(
      panel({
        upcoming: [],
        total: 1,
        reached: [
          {
            id: 'artist:1000:alpha',
            kind: 'artist',
            threshold: 1000,
            day: '2024-02-01',
            artist: { key: 'alpha', name: 'Alpha' },
          },
          {
            id: 'song:250:x',
            kind: 'song',
            threshold: 250,
            day: '2024-01-01',
            track: { key: 'x', name: 'Untitled', artist: '' },
          },
          {
            id: 'listens:1000',
            kind: 'listens',
            threshold: 1000,
            day: '2023-01-01',
            track: { key: 'y', name: 'First', artist: '' },
          },
          {
            id: 'song:250:z',
            kind: 'song',
            threshold: 250,
            day: '2022-01-01',
            track: { key: 'z', name: 'Lonely', artist: '' },
          },
        ],
      }),
    ),
  );
  const region = await milestones();
  const y2024 = await within(region).findByRole('article', { name: '2024' });
  // The artist outranks the song at the same tier and has no picture.
  expect(
    y2024.querySelector('.ms-headline .ms-ring .frame-empty'),
  ).toHaveTextContent('AL');
  const y2023 = within(region).getByRole('article', { name: '2023' });
  expect(y2023.querySelector('.ms-headline')).toHaveTextContent(
    'Jan 1 · First · Unknown artist',
  );
  const y2022 = within(region).getByRole('article', { name: '2022' });
  expect(y2022.querySelector('.ms-headline')).toHaveTextContent(
    '· Unknown artist',
  );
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
  // The equalizer lights up to the share of the way from the previous mark,
  // ending in a bright head bar.
  const lit = (goal: HTMLElement) => goal.querySelectorAll('.kit-eq > .is-lit');
  expect(lit(listens)).toHaveLength(11);
  expect(lit(measured)).toHaveLength(27);
  expect([...lit(measured)].at(-1)).toHaveClass('is-head');
  // What is left leads, and a goal within a quarter of its mark says so.
  expect(listens.querySelector('.ms-goal-left')).toHaveTextContent('32,639');
  expect(listens).toHaveTextContent('listens until 200,000');
  expect(listens.querySelector('.ms-goal-pct')).toHaveTextContent('34%');
  expect(listens.querySelector('.ms-goal-mood')).toHaveTextContent('Under way');
  expect(listens).not.toHaveClass('is-near');
  expect(measured.querySelector('.ms-goal-mood')).toHaveTextContent(
    'Almost there',
  );
  expect(measured).toHaveClass('ms-goal-hours', 'is-near');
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
  // The calendar page shows where counting starts.
  expect(region.querySelector('.ms-widget-cal')).toHaveTextContent(
    'Jan 20231Counting from',
  );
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
  ).toEqual(['listens until 1,0000%1,000to goUnder way']);
  expect(region).not.toHaveTextContent('measured hours');
  cleanup();
  mount(
    only({ ...emptyMilestones, content: 'podcast' }),
    'content=podcast&timezone=UTC',
  );
  const podcasts = await milestones();
  expect(
    await within(podcasts).findByRole('heading', {
      name: 'No listening events in this selection',
    }),
  ).toBeInTheDocument();
  expect(
    within(podcasts).getByText(
      'No recorded events match the active Content filter.',
    ),
  ).toBeInTheDocument();
  expect(
    within(podcasts).getByText('All history · Podcasts'),
  ).toBeInTheDocument();
  expect(podcasts.querySelector('.ms-widgets')).toBeNull();
  expect(within(podcasts).queryByRole('list', { name: 'Next' })).toBeNull();
  expect(within(podcasts).queryByRole('button', { name: /Replay/ })).toBeNull();
});

it('opens details within the selection for milestone and anniversary names', async () => {
  const user = userEvent.setup();
  stubDialog();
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

/** Every reached id seen before, except these. */
const seenAllBut = (...ids: string[]) =>
  localStorage.setItem(
    seenKey('music'),
    JSON.stringify(
      reached.map((item) => item.id).filter((id) => !ids.includes(id)),
    ),
  );
const celebration = () => screen.queryByRole('dialog');

it('seeds the seen set on the first visit and celebrates nothing', async () => {
  stubDialog();
  mount();
  const region = await milestones();
  await within(region).findByRole('list', { name: 'Reached' });
  await waitFor(() =>
    expect([...(readSeen('music') ?? [])].sort()).toEqual(
      reached.map((item) => item.id).sort(),
    ),
  );
  expect(celebration()).not.toBeInTheDocument();
  expect(within(region).queryByText('New')).not.toBeInTheDocument();
});

it('celebrates milestones new since the last visit, one after another', async () => {
  stubDialog();
  const user = userEvent.setup();
  seenAllBut('artist:1000:alpha', 'listens:25000');
  mount();
  const dialog = await screen.findByRole('dialog');
  // Strongest first: the archive's listen, then the bronze artist.
  expect(dialog).toHaveTextContent('New milestone 1 of 2');
  expect(
    within(dialog).getByRole('heading', { level: 2 }),
  ).toHaveAccessibleName(/^Archive milestone: 25,000th counted listen/);
  expect(dialog).toHaveTextContent('Played on Aug 14, 2026.');
  expect(dialog).toHaveTextContent(
    '1 more since your last visit: Alpha reached 1,000.',
  );
  // Each card is seen as it shows.
  expect(readSeen('music')).toContain('listens:25000');
  expect(readSeen('music')).not.toContain('artist:1000:alpha');
  await user.click(within(dialog).getByRole('button', { name: 'Next: Alpha' }));
  expect(dialog).toHaveTextContent('New milestone 2 of 2');
  expect(
    within(dialog).getByRole('heading', { level: 2 }),
  ).toHaveAccessibleName(/^Bronze milestone: 1,000 counted listens of Alpha/);
  await user.click(within(dialog).getByRole('button', { name: 'Done' }));
  expect(celebration()).not.toBeInTheDocument();
  expect(readSeen('music')).toContain('artist:1000:alpha');
  // They wait on the page with a New pill for the rest of the visit.
  const region = await milestones();
  expect(within(region).getAllByText('New')).toHaveLength(2);
  cleanup();
  mount();
  await within(await milestones()).findByRole('list', { name: 'Reached' });
  expect(celebration()).not.toBeInTheDocument();
});

it('never celebrates again what an import summary already certified', async () => {
  stubDialog();
  seenAllBut('artist:1000:alpha', 'listens:25000');
  // The import's summary takes the new milestones, as it lists them.
  const { unlocked } = planImportUnlocks(reached, 'music');
  expect(unlocked.map((item) => item.id)).toEqual([
    'listens:25000',
    'artist:1000:alpha',
  ]);
  mount();
  const region = await milestones();
  await within(region).findByRole('list', { name: 'Reached' });
  expect(celebration()).not.toBeInTheDocument();
  // They keep their New pill for the rest of the visit.
  expect(within(region).getAllByText('New')).toHaveLength(2);
});

it('queues three at most and seeds the rest silently', async () => {
  stubDialog();
  localStorage.setItem(seenKey('music'), JSON.stringify([]));
  mount();
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('New milestone 1 of 3');
  // The oldest new one, a 250-listen song from 2024, is seen without a show.
  await waitFor(() =>
    expect(readSeen('music')).toContain('song:250:spotify:track:anthem'),
  );
});

it('replays a year’s headline from its record, as a still card under reduced motion', async () => {
  stubDialog();
  const user = userEvent.setup();
  localStorage.setItem('spotystats-reduced-motion', 'true');
  mount();
  const region = await milestones();
  const year = await within(region).findByRole('article', { name: '2026' });
  const replay = within(year).getByRole('button', {
    name: /^Replay the moment: /,
  });
  await user.click(replay);
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('Certified');
  expect(dialog).not.toHaveTextContent(/of \d/);
  expect(dialog.querySelector('[data-moment]')).toHaveAttribute(
    'data-moment',
    'still',
  );
  expect(
    within(dialog).queryByRole('button', { name: 'Skip to the card' }),
  ).not.toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Close' }));
  expect(celebration()).not.toBeInTheDocument();
  await waitFor(() => expect(replay).toHaveFocus());
});

it('plays a new gold, silver or archive mark in full, and Skip lands on the card', async () => {
  stubDialog();
  const user = userEvent.setup();
  seenAllBut('listens:25000');
  mount();
  const dialog = await screen.findByRole('dialog');
  const stage = dialog.querySelector('[data-moment]');
  expect(stage).toHaveAttribute('data-moment', 'play');
  await user.click(
    within(dialog).getByRole('button', { name: 'Skip to the card' }),
  );
  expect(stage).toHaveAttribute('data-moment', 'still');
  expect(within(dialog).getByRole('button', { name: 'Done' })).toHaveFocus();
});

it('celebrates only under All history', async () => {
  stubDialog();
  seenAllBut('artist:1000:alpha');
  mount(
    () => undefined,
    'range=28d&anchor=today&content=music&minimum_ms=30000&timezone=UTC',
  );
  await within(await milestones()).findByRole('list', { name: 'Reached' });
  expect(celebration()).not.toBeInTheDocument();
});

it('keeps the queue when the answer changes while open', async () => {
  stubDialog();
  seenAllBut('artist:1000:alpha', 'listens:25000');
  const client = createQueryClient();
  let calls = 0;
  const newer: Milestone = {
    id: 'artist:5000:alpha',
    kind: 'artist',
    threshold: 5000,
    day: '2026-11-01',
    artist: { key: 'alpha', name: 'Alpha' },
  };
  mount(
    (url) =>
      url.startsWith('/api/milestones')
        ? response(panel(calls++ ? { reached: [newer, ...reached] } : {}))
        : undefined,
    undefined,
    client,
  );
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('1 of 2');
  // A refetch brings a different answer: the open queue is not planned again.
  await act(() => client.refetchQueries());
  await waitFor(() => expect(calls).toBe(2));
  expect(screen.getByRole('dialog')).toHaveTextContent('1 of 2');
  expect(screen.getByRole('dialog')).toHaveTextContent(
    '1 more since your last visit: Alpha reached 1,000.',
  );
});

it('celebrates the very first milestone after a visit with none', async () => {
  stubDialog();
  mount(only(panel({ reached: [], total: 0 })));
  await within(await milestones()).findByText('No milestones recorded yet.');
  await waitFor(() => expect(readSeen('music')).toEqual(new Set()));
  cleanup();
  seenAllBut('listens:25000');
  localStorage.setItem(seenKey('music'), '[]');
  mount(only(panel({ reached: [reached[1]] })));
  expect(await screen.findByRole('dialog')).toHaveTextContent('New milestone');
});

it('moves focus from Skip to Done when the show ends on its own', async () => {
  stubDialog();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    seenAllBut('listens:25000');
    mount();
    const dialog = await screen.findByRole('dialog');
    const skip = within(dialog).getByRole('button', {
      name: 'Skip to the card',
    });
    skip.focus();
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(skip).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Done' })).toHaveFocus();
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the New pills and a still page for the rest of the visit', async () => {
  stubDialog();
  const user = userEvent.setup();
  seenAllBut('listens:25000');
  mount();
  await user.click(
    within(await screen.findByRole('dialog')).getByRole('button', {
      name: 'Done',
    }),
  );
  // Another tab or period remounts the page: no new celebration, no arrival.
  cleanup();
  mount();
  const again = await milestones();
  await within(again).findByRole('list', { name: 'Reached' });
  expect(celebration()).not.toBeInTheDocument();
  expect(again).toHaveAttribute('data-moment', 'still');
  expect(within(again).getAllByText('New')).toHaveLength(1);
});

it('plays the page arrival once per visit, and not behind a celebration', async () => {
  stubDialog();
  const user = userEvent.setup();
  mount();
  const region = await milestones();
  await within(region).findByRole('list', { name: 'Reached' });
  expect(region).toHaveAttribute('data-moment', 'play');
  cleanup();
  sessionStorage.clear();
  seenAllBut('listens:25000');
  mount();
  const quiet = await milestones();
  await screen.findByRole('dialog');
  expect(quiet).toHaveAttribute('data-moment', 'still');
  await user.click(screen.getByRole('button', { name: 'Done' }));
  expect(quiet).toHaveAttribute('data-moment', 'still');
  // Replay plays it on request.
  await user.click(within(quiet).getByRole('button', { name: 'Replay' }));
  expect(quiet).toHaveAttribute('data-moment', 'play');
});

it('shows Switch to All history beside the narrow-period notice and omits it under All history', async () => {
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  mount(
    only(panel({ next: null, upcoming: [] })),
    'range=12m&anchor=today&content=music&minimum_ms=30000&timezone=UTC',
    createQueryClient(),
    onAllHistory,
  );
  const region = await milestones();
  expect(
    await within(region).findByText(
      'Coming up and Next count your whole history. Choose All history to see them.',
    ),
  ).toBeInTheDocument();
  await user.click(
    within(region).getByRole('button', { name: 'Switch to All history' }),
  );
  expect(onAllHistory).toHaveBeenCalledOnce();

  cleanup();
  mount(
    only(panel()),
    'range=all&anchor=today&content=music&minimum_ms=30000&timezone=UTC',
    createQueryClient(),
    onAllHistory,
  );
  const all = await milestones();
  await within(all).findByRole('list', { name: 'Next' });
  expect(
    within(all).queryByRole('button', { name: 'Switch to All history' }),
  ).not.toBeInTheDocument();
});

it('keeps a celebration open through a stray click on its backdrop', async () => {
  stubDialog();
  const user = userEvent.setup();
  seenAllBut('listens:25000');
  mount();
  const dialog = await screen.findByRole('dialog');
  await user.click(dialog);
  expect(celebration()).toBeInTheDocument();
  expect(readSeen('music')).toContain('listens:25000');
  await user.click(within(dialog).getByRole('button', { name: 'Done' }));
  expect(celebration()).not.toBeInTheDocument();
});

it('hides See it in Milestones during replay while keeping it for new unlocks', async () => {
  stubDialog();
  const user = userEvent.setup();
  seenAllBut('listens:25000');
  mount();
  const freshDialog = await screen.findByRole('dialog');
  expect(
    within(freshDialog).getByRole('button', { name: 'See it in Milestones' }),
  ).toBeInTheDocument();
  expect(
    within(freshDialog).getByRole('button', { name: 'Done' }),
  ).not.toHaveClass('unlock-push');
  await user.click(within(freshDialog).getByRole('button', { name: 'Done' }));
  expect(celebration()).not.toBeInTheDocument();

  const region = await milestones();
  const year = await within(region).findByRole('article', { name: '2026' });
  await user.click(
    within(year).getByRole('button', { name: /^Replay the moment: / }),
  );
  const replayDialog = await screen.findByRole('dialog');
  expect(
    within(replayDialog).queryByRole('button', {
      name: 'See it in Milestones',
    }),
  ).not.toBeInTheDocument();
  expect(
    within(replayDialog).getByRole('button', { name: 'Done' }),
  ).toHaveClass('unlock-push');
});

it('shows visible copy status feedback and marks copy errors', async () => {
  stubDialog();
  const user = userEvent.setup();
  const writeText = vi
    .fn()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('denied'));
  vi.stubGlobal('navigator', {
    ...navigator,
    clipboard: { writeText },
  });
  localStorage.setItem('spotystats-reduced-motion', 'true');
  mount();
  const region = await milestones();
  const year = await within(region).findByRole('article', { name: '2026' });
  await user.click(
    within(year).getByRole('button', { name: /^Replay the moment: / }),
  );
  const dialog = await screen.findByRole('dialog');
  const status = within(dialog).getByRole('status');
  expect(status).toHaveClass('unlock-status');
  expect(status).not.toHaveClass('sr-only');
  expect(status).toHaveTextContent('');

  await user.click(within(dialog).getByRole('button', { name: 'Copy text' }));
  expect(status).toHaveTextContent('Copied.');
  expect(status).not.toHaveClass('is-error');

  await user.click(within(dialog).getByRole('button', { name: 'Copy text' }));
  expect(status).toHaveTextContent('Copying isn’t available here.');
  expect(status).toHaveClass('is-error');
});

it('disables Save image with Saving… while exporting and reports success or failure visibly', async () => {
  stubDialog();
  const user = userEvent.setup();
  let resolveExport!: (sleeve: boolean) => void;
  let rejectExport!: (reason: Error) => void;
  vi.spyOn(plaqueCard, 'savePlaque')
    .mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          resolveExport = resolve;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise<boolean>((_, reject) => {
          rejectExport = reject;
        }),
    );
  localStorage.setItem('spotystats-reduced-motion', 'true');
  mount();
  const region = await milestones();
  const year = await within(region).findByRole('article', { name: '2026' });
  await user.click(
    within(year).getByRole('button', { name: /^Replay the moment: / }),
  );
  const dialog = await screen.findByRole('dialog');
  const status = within(dialog).getByRole('status');

  await user.click(within(dialog).getByRole('button', { name: 'Save image' }));
  const pendingButton = within(dialog).getByRole('button', { name: 'Saving…' });
  expect(pendingButton).toBeDisabled();
  expect(pendingButton).toHaveAttribute('aria-busy', 'true');
  expect(pendingButton.querySelector('.unlock-saving')).not.toBeNull();
  expect(status).toHaveTextContent('Preparing the image…');
  expect(status).not.toHaveClass('is-error');

  await act(async () => {
    resolveExport(false);
  });
  const readyButton = await within(dialog).findByRole('button', {
    name: 'Save image',
  });
  expect(readyButton).toBeEnabled();
  expect(status).toHaveTextContent('Image saved.');
  expect(status).not.toHaveClass('is-error');

  await user.click(readyButton);
  expect(
    within(dialog).getByRole('button', { name: 'Saving…' }),
  ).toBeDisabled();
  await act(async () => {
    rejectExport(new Error('Canvas export blocked.'));
  });
  expect(
    await within(dialog).findByRole('button', { name: 'Save image' }),
  ).toBeEnabled();
  expect(status).toHaveTextContent('Canvas export blocked.');
  expect(status).toHaveClass('is-error');
});

it('renders EmptySelectionState with recovery actions on Audiobooks and hides zero-event widgets', async () => {
  const user = userEvent.setup();
  const onShowAllMusic = vi.fn();
  const onOpenImport = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      response({
        ...emptyMilestones,
        content: 'audiobook',
        next: {
          listens: { from: 0, threshold: 1000, remaining: 1000 },
          hours: null,
        },
      }),
    ),
  );
  renderWithQuery(
    <Moments
      section="milestones"
      query="range=all&content=audiobook&minimum_ms=0&timezone=UTC"
      archive={{ first_day: '2022-01-15', last_day: '2026-12-18' }}
      timezone="UTC"
      recovery={{ onShowAllMusic, onOpenData: onOpenImport }}
    />,
  );
  const region = await milestones();
  expect(
    await within(region).findByRole('heading', {
      level: 3,
      name: 'No listening events in this selection',
    }),
  ).toBeInTheDocument();
  expect(
    within(region).getByText(
      'No recorded events match the active Content filter.',
    ),
  ).toBeInTheDocument();
  expect(region.querySelector('.ms-widgets')).toBeNull();
  expect(within(region).queryByRole('list', { name: 'Next' })).toBeNull();
  expect(
    within(region).queryByRole('heading', { name: 'Coming up' }),
  ).toBeNull();
  expect(within(region).queryByRole('heading', { name: 'Reached' })).toBeNull();
  expect(within(region).queryByRole('button', { name: /Replay/ })).toBeNull();

  await user.click(
    within(region).getByRole('button', { name: 'Show all music' }),
  );
  await user.click(
    within(region).getByRole('button', { name: 'Open your data' }),
  );
  expect(onShowAllMusic).toHaveBeenCalledOnce();
  expect(onOpenImport).toHaveBeenCalledOnce();
});

it('renders EmptySelectionState with All history and Reset filters on an out-of-range custom period', async () => {
  const user = userEvent.setup();
  const onAllHistory = vi.fn();
  const onResetFilters = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => response({ ...emptyMilestones, events: 0 })),
  );
  renderWithQuery(
    <Moments
      section="milestones"
      query="range=custom&from=2020-01-01&to=2020-01-31&content=music&minimum_ms=0&timezone=UTC"
      archive={{ first_day: '2022-01-15', last_day: '2026-12-18' }}
      timezone="UTC"
      recovery={{ onAllHistory, onResetFilters }}
    />,
  );
  const region = await milestones();
  expect(
    await within(region).findByRole('heading', {
      level: 3,
      name: 'No listening events in this selection',
    }),
  ).toBeInTheDocument();
  expect(
    within(region).getByText(
      'Your active filters fall outside your recorded listening history.',
    ),
  ).toBeInTheDocument();

  await user.click(
    within(region).getByRole('button', { name: 'Switch to All history' }),
  );
  await user.click(
    within(region).getByRole('button', { name: 'Reset filters' }),
  );
  expect(onAllHistory).toHaveBeenCalledOnce();
  expect(onResetFilters).toHaveBeenCalledOnce();
});

it('defers mounting collapsed song rows until expanded and updates aria-controls', async () => {
  const user = userEvent.setup();
  mount(only(panel({ reached: many(14), total: 14, upcoming: [] })));
  const year = await within(await milestones()).findByRole('article', {
    name: '2024',
  });
  const fold = within(year).getByRole('button', {
    name: '13 songs that reached 250 counted listens',
  });
  expect(fold).toHaveAttribute('aria-expanded', 'false');
  expect(fold).not.toHaveAttribute('aria-controls');
  expect(year.querySelector('.ms-song-list')).toBeNull();

  await user.click(fold);
  expect(fold).toHaveAttribute('aria-expanded', 'true');
  const list = within(year).getByRole('list', {
    name: 'Songs that reached 250 counted listens in 2024',
  });
  expect(fold).toHaveAttribute('aria-controls', list.id);
  expect(within(list).getAllByRole('listitem')).toHaveLength(13);

  await user.click(fold);
  expect(fold).toHaveAttribute('aria-expanded', 'false');
  expect(fold).not.toHaveAttribute('aria-controls');
  expect(year.querySelector('.ms-song-list')).toBeNull();
});

it('does not re-render unchanged MilestoneYear sections when opening EntityDetailsDialog', async () => {
  const user = userEvent.setup();
  stubDialog();
  const yearBadgesSpy = vi.spyOn(milestoneBadges, 'yearBadges');
  const monthDaySpy = vi.spyOn(milestoneBadges, 'monthDay');
  mount();
  const region = await milestones();
  await within(region).findByRole('list', { name: 'Reached' });
  expect(yearBadgesSpy).toHaveBeenCalledTimes(3);

  yearBadgesSpy.mockClear();
  monthDaySpy.mockClear();

  await user.click(within(region).getByRole('button', { name: 'Alpha' }));
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Close details' }));

  expect(yearBadgesSpy).not.toHaveBeenCalled();
  expect(monthDaySpy).not.toHaveBeenCalled();
});
