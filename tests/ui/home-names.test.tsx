import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Home } from '../../src/components/home/Home';
import { TimelineChapters } from '../../src/components/home/ChapterMarks';
import { LifeChapters } from '../../src/components/explore/LifeChapters';
import {
  chapterRange,
  chaptersInMonth,
  eraNames,
  homeChapters,
} from '../../src/components/home/names-data';
import type { LifeChapter } from '../../src/shared/explore';
import type { HomeMonth, HomeTimeline } from '../../src/shared/home-timeline';
import type { EraName } from '../../src/shared/listening-stories';
import { homeReply } from './fixtures/home-panels';

vi.mock('../../src/components/home/record-wall-loader', () => ({
  useRecordWall: () => null,
}));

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
const timeline: HomeTimeline = {
  revision: '1:1',
  period: { from: null, to: null },
  from: '2024-11-03',
  to: '2025-03-31',
  truncated: false,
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
  months: [
    month('2024-11', { partial: true }),
    month('2024-12', {
      events: 0,
      leaders: [],
      active_days: 0,
      supported: false,
    }),
    month('2025-01'),
    month('2025-02'),
    month('2025-03'),
  ],
  media: {},
};
const chapter = (
  id: string,
  title: string,
  from_day: string,
  to_day: string,
): LifeChapter => ({
  id,
  title,
  note: `PRIVATE NOTE ${id}`,
  from_day,
  to_day,
  created_at: '2025-04-01T00:00:00.000Z',
  updated_at: '2025-04-01T00:00:00.000Z',
});
const chapters = [
  // Newest first, as the server lists them.
  chapter('d', 'Marathon training', '2025-02-15', '2025-03-01'),
  chapter('c', 'New job', '2025-02-01', '2025-02-28'),
  chapter('b', 'Berlin', '2025-01-31', '2025-02-10'),
  chapter('a', 'University', '2024-09-01', '2024-11-01'),
  chapter('e', 'Old flat', '2023-01-01', '2024-10-31'),
];
const eras: EraName[] = [
  {
    month: '2025-02',
    name: 'Post-rock winter',
    updated_at: '2025-04-01T00:00:00.000Z',
  },
];
type Reply = (url: string, init?: RequestInit) => Response | Promise<Response>;
const fail = () =>
  new Response(JSON.stringify({ error: 'Broken.' }), { status: 500 });

function mount(
  reply: Reply = (url) =>
    homeReply(url, { timeline, chapters, eraNames: eras }),
  extra?: React.ReactNode,
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(url);
      return reply(url, init);
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const onOpenChapters = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <Home
        query="range=all&timezone=UTC"
        timezone="UTC"
        onPlayStory={vi.fn()}
        onOpenChapters={onOpenChapters}
      />
      {extra}
    </QueryClientProvider>,
  );
  return { calls, client, onOpenChapters };
}
const tile = (name: RegExp | string) => screen.getByRole('button', { name });
/** Home opens on the selection's summary: open a month from the strip. */
async function openMonth(name: string) {
  await userEvent.click(
    await screen.findByRole('button', { name: new RegExp(`^${name}`) }),
  );
  return screen.getByRole('region', { name });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('a chapter covers every month that holds one of its days, edges included', () => {
  const list = homeChapters({ chapters });
  const titles = (m: string) => chaptersInMonth(list, m).map((c) => c.title);
  // Ends on the 1st: that month counts. Ends on the 31st: the next does not.
  expect(titles('2024-11')).toEqual(['University']);
  expect(titles('2024-10')).toEqual(['Old flat', 'University']);
  expect(titles('2024-12')).toEqual([]);
  // Starts on the last day of January.
  expect(titles('2025-01')).toEqual(['Berlin']);
  expect(titles('2025-02')).toEqual(['Berlin', 'New job', 'Marathon training']);
  expect(titles('2025-03')).toEqual(['Marathon training']);
  expect(titles('2025-04')).toEqual([]);
  const single = homeChapters({
    chapters: [chapter('s', 'One day', '2024-02-29', '2024-02-29')],
  });
  expect(chaptersInMonth(single, '2024-02')).toHaveLength(1);
  expect(chaptersInMonth(single, '2024-03')).toHaveLength(0);
  expect(chapterRange(single[0])).toBe('Feb 29, 2024');
  expect(chapterRange(list[2])).toBe('Jan 31, 2025 – Feb 10, 2025');
  // Numbered oldest first, and the private note never leaves the reader.
  expect(list.map((c) => [c.number, c.title])).toEqual([
    [1, 'Old flat'],
    [2, 'University'],
    [3, 'Berlin'],
    [4, 'New job'],
    [5, 'Marathon training'],
  ]);
  expect(JSON.stringify(list)).not.toContain('PRIVATE NOTE');
});

it('ignores malformed chapter and era responses instead of failing', () => {
  expect(homeChapters(undefined)).toEqual([]);
  expect(homeChapters({ months: [] })).toEqual([]);
  expect(
    homeChapters({
      chapters: [
        null,
        { id: 'x', title: '', from_day: '2025-01-01', to_day: '2025-01-02' },
        {
          id: 'y',
          title: 'Backwards',
          from_day: '2025-02-01',
          to_day: '2025-01-01',
        },
        { id: 'z', title: 'No days' },
      ],
    }),
  ).toEqual([]);
  expect(eraNames(null)).toEqual({});
  expect(
    eraNames({
      era_names: [null, { month: '2025-13x', name: 'Bad' }, eras[0]],
    }),
  ).toEqual({ '2025-02': 'Post-rock winter' });
});

it('marks the right months, caps overlapping chapters and names them beside the year', async () => {
  mount();
  expect(
    await screen.findByRole('button', {
      name: /^March 2025: ALPHA 40%, 50 listens, chapter: Marathon training$/,
    }),
  ).toBeInTheDocument();
  expect(
    tile(/^November 2024: .*partial month, chapter: University$/),
  ).toBeInTheDocument();
  // A recording gap inside no chapter keeps its plain label.
  expect(tile('December 2024: no recorded listening')).toBeDisabled();
  expect(tile(/^January 2025: .*chapter: Berlin$/)).toBeInTheDocument();
  expect(
    tile(/^February 2025: .*chapters: Berlin, New job and 1 more$/),
  ).toBeInTheDocument();
  const year2025 = screen.getByRole('list', { name: 'Life chapters in 2025' });
  // The years' chapters arrive late, so they come after the summary and
  // never move it; the timeline's tile holds none of them.
  const block = screen.getByRole('region', { name: 'Your life chapters' });
  expect(block).toContainElement(year2025);
  expect(
    screen.getByRole('region', { name: 'Who led each month' }),
  ).not.toContainElement(year2025);
  expect(
    screen
      .getByRole('region', { name: 'All history' })
      .compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  // Each year's list is headed by its year, so a chapter under two years
  // never reads as a repeat.
  expect(
    within(block)
      .getAllByRole('heading', { level: 3 })
      .map((heading) => [
        heading.textContent,
        heading.nextElementSibling?.getAttribute('aria-label'),
      ]),
  ).toEqual([
    ['2024', 'Life chapters in 2024'],
    ['2025', 'Life chapters in 2025'],
  ]);
  const color = (root: Element, number: string) =>
    [...root.querySelectorAll<HTMLElement>('.home-chapter-mark')].find(
      (mark) => mark.textContent === number,
    )!.style.borderBottomColor;
  expect(color(year2025, '3')).toBeTruthy();
  expect(
    within(year2025)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual(['3Berlin', '4New job', '5Marathon training']);
  // Only chapters that reach a month shown in that year.
  const year2024 = screen.getByRole('list', { name: 'Life chapters in 2024' });
  expect(within(year2024).getAllByRole('listitem')).toHaveLength(1);
  expect(within(year2024).getByText('University')).toBeInTheDocument();
  expect(screen.queryByText('Old flat')).not.toBeInTheDocument();
});

it('says "+N more" beside a year covered by many chapters', async () => {
  const many = Array.from({ length: 8 }, (_, index) =>
    chapter(
      `m${index}`,
      `Chapter ${index + 1}`,
      `2025-03-0${index + 1}`,
      '2025-03-20',
    ),
  );
  mount((url) => homeReply(url, { timeline, chapters: many }));
  const year = await screen.findByRole('list', {
    name: 'Life chapters in 2025',
  });
  expect(within(year).getAllByRole('listitem')).toHaveLength(7);
  expect(within(year).getByText('+2 more')).toBeInTheDocument();
  expect(
    tile(/^March 2025: .*chapters: Chapter 1, Chapter 2 and 6 more$/),
  ).toBeInTheDocument();
});

it('lists the month’s era name and chapters in the detail, each labelled, with a link to Life chapters', async () => {
  const user = userEvent.setup();
  const { onOpenChapters } = mount();
  await user.click(
    await screen.findByRole('button', { name: /^February 2025/ }),
  );
  const detail = screen.getByRole('region', { name: 'February 2025' });
  const names = within(detail).getByRole('list', {
    name: 'Your names for February 2025',
  });
  expect(
    within(names)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([
    'Era namePost-rock winter',
    'Chapter3BerlinJan 31, 2025 – Feb 10, 2025',
    'Chapter4New jobFeb 1, 2025 – Feb 28, 2025',
    'Chapter5Marathon trainingFeb 15, 2025 – Mar 1, 2025',
  ]);
  const link = within(detail).getByRole('link', {
    name: 'Open Life chapters in Explore',
  });
  expect(link).toHaveAttribute('href', '?tab=explore&section=chapters');
  await user.click(link);
  expect(onOpenChapters).toHaveBeenCalledOnce();
  // The link is reachable from the keyboard too.
  link.focus();
  await user.keyboard('{Enter}');
  expect(onOpenChapters).toHaveBeenCalledTimes(2);
  // A month with a chapter but no era name, then one with neither.
  await user.click(screen.getByRole('button', { name: /^March 2025/ }));
  const march = screen.getByRole('region', { name: 'March 2025' });
  expect(within(march).queryByText('Era name')).not.toBeInTheDocument();
  expect(within(march).getAllByText('Chapter')).toHaveLength(1);
});

it('shows no names block for a month without an era name or chapter', async () => {
  mount((url) => homeReply(url, { timeline, chapters: [chapters[4]] }));
  const detail = await openMonth('March 2025');
  // Let the two small requests settle.
  await vi.waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      '/api/listening-era-names',
      expect.anything(),
    ),
  );
  expect(within(detail).queryByRole('list', { name: /Your names/ })).toBeNull();
  expect(within(detail).queryByRole('link')).toBeNull();
  expect(within(detail).queryByRole('note')).toBeNull();
  // No chapter reaches a month shown: no chapters block at all.
  expect(
    screen.queryByRole('region', { name: 'Your life chapters' }),
  ).toBeNull();
});

it('draws no chapters block when no chapter reaches the months shown', () => {
  const none = render(
    <TimelineChapters
      names={{ chapters: [], eras: {}, problems: [] }}
      months={['2024-12', '2025-01']}
    />,
  );
  expect(none.container).toBeEmptyDOMElement();
  none.unmount();
  const outside = render(
    <TimelineChapters
      names={{ chapters: homeChapters({ chapters }), eras: {}, problems: [] }}
      months={['2026-01']}
    />,
  );
  expect(outside.container).toBeEmptyDOMElement();
  outside.unmount();
  render(
    <TimelineChapters
      names={{ chapters: homeChapters({ chapters }), eras: {}, problems: [] }}
      months={['2024-12', '2025-01']}
    />,
  );
  expect(
    screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => heading.textContent),
  ).toEqual(['2025']);
  expect(
    within(
      screen.getByRole('list', { name: 'Life chapters in 2025' }),
    ).getByText('Berlin'),
  ).toBeInTheDocument();
});

it('never renders a private note on Home and keeps names off the share card', async () => {
  const user = userEvent.setup();
  mount();
  await user.click(
    await screen.findByRole('button', { name: /^February 2025.*Berlin/ }),
  );
  const detail = screen.getByRole('region', { name: 'February 2025' });
  expect(within(detail).getByText('Berlin')).toBeInTheDocument();
  expect(document.body.textContent).not.toContain('PRIVATE NOTE');
  expect(document.body.innerHTML).not.toContain('PRIVATE NOTE');
  await user.click(within(detail).getByRole('button', { name: 'Save card' }));
  const card = await screen.findByRole('region', {
    name: 'Share card for February 2025',
  });
  expect(within(card).getByText('MY MONTH IN MUSIC')).toBeInTheDocument();
  for (const text of [
    'PRIVATE NOTE',
    'Berlin',
    'New job',
    'Marathon training',
    'Post-rock winter',
  ])
    expect(card.innerHTML).not.toContain(text);
  expect(document.body.innerHTML).not.toContain('PRIVATE NOTE');
});

it('asks for chapters and era names only after the timeline, and never for the stories', async () => {
  let release!: (response: Response) => void;
  const { calls } = mount((url) =>
    url.startsWith('/api/home-timeline')
      ? new Promise<Response>((resolve) => {
          release = resolve;
        })
      : homeReply(url, { timeline, chapters, eraNames: eras }),
  );
  await vi.waitFor(() => expect(calls).toHaveLength(1));
  expect(calls).toEqual(['/api/home-timeline?range=all&timezone=UTC']);
  release(new Response(JSON.stringify(timeline)));
  await screen.findByRole('button', { name: /^January 2025: .*Berlin$/ });
  expect(calls[0]).toBe('/api/home-timeline?range=all&timezone=UTC');
  expect(calls.filter((url) => url === '/api/chapters')).toHaveLength(1);
  expect(
    calls.filter((url) => url === '/api/listening-era-names'),
  ).toHaveLength(1);
  expect(calls.some((url) => url.startsWith('/api/listening-stories'))).toBe(
    false,
  );
});

it('keeps the timeline and month detail working when both requests fail', async () => {
  const user = userEvent.setup();
  mount((url) =>
    url === '/api/chapters' || url === '/api/listening-era-names'
      ? fail()
      : homeReply(url, { timeline }),
  );
  const march = await screen.findByRole('button', {
    name: 'March 2025: ALPHA 40%, 50 listens',
  });
  await user.click(march);
  const detail = screen.getByRole('region', { name: 'March 2025' });
  expect(
    await within(detail).findByText(
      /Life chapters and Era names couldn’t be loaded\. The rest of Home is unaffected\./,
    ),
  ).toHaveRole('note');
  expect(screen.queryByRole('list', { name: /Life chapters in/ })).toBeNull();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  await user.keyboard('{ArrowLeft}');
  expect(
    screen.getByRole('button', { name: /^February 2025/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  expect(
    within(screen.getByRole('region', { name: 'February 2025' })).getByText(
      'counted listens that month',
    ).parentElement,
  ).toHaveTextContent(/^counted listens that month50$/);
});

it('shows whichever of the two answered when the other fails', async () => {
  mount((url) =>
    url === '/api/chapters'
      ? fail()
      : homeReply(url, {
          timeline,
          eraNames: [{ ...eras[0], month: '2025-03', name: 'Spring' }],
        }),
  );
  const detail = await openMonth('March 2025');
  expect(await within(detail).findByText('Spring')).toBeInTheDocument();
  expect(
    await within(detail).findByText(/^Life chapters couldn’t be loaded\./),
  ).toBeInTheDocument();
  cleanup();
  mount((url) =>
    url === '/api/listening-era-names'
      ? fail()
      : homeReply(url, { timeline, chapters }),
  );
  const again = await openMonth('March 2025');
  expect(
    await within(again).findByText('Marathon training'),
  ).toBeInTheDocument();
  expect(
    await within(again).findByText(/^Era names couldn’t be loaded\./),
  ).toBeInTheDocument();
});

it('refreshes its markers when a chapter is added in Explore', async () => {
  const user = userEvent.setup();
  const stored = [chapters[2]];
  mount(
    async (url, init) => {
      if (url === '/api/chapters' && init?.method === 'POST') {
        const saved = {
          ...chapter('f', '', '', ''),
          ...JSON.parse(String(init.body)),
          id: 'f',
        };
        stored.unshift(saved);
        return new Response(JSON.stringify(saved));
      }
      return homeReply(url, { timeline, chapters: [...stored] });
    },
    <LifeChapters active query="range=all&timezone=UTC" />,
  );
  await screen.findByRole('button', {
    name: /^January 2025: .*chapter: Berlin$/,
  });
  expect(
    screen.getByRole('button', { name: 'March 2025: ALPHA 40%, 50 listens' }),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Add a chapter' }));
  await user.type(screen.getByLabelText(/Chapter name/), 'Spring tour');
  await user.type(screen.getByLabelText(/^From/), '2025-03-10');
  await user.type(screen.getByLabelText(/^Through/), '2025-03-20');
  await user.type(screen.getByLabelText(/Private note/), 'PRIVATE NOTE typed');
  await user.click(screen.getByRole('button', { name: 'Add chapter' }));
  await user.click(
    await screen.findByRole('button', {
      name: 'March 2025: ALPHA 40%, 50 listens, chapter: Spring tour',
    }),
  );
  const home = screen.getByRole('region', { name: 'March 2025' });
  expect(await within(home).findByText('Spring tour')).toBeInTheDocument();
  expect(
    within(home).getByText('Mar 10, 2025 – Mar 20, 2025'),
  ).toBeInTheDocument();
  expect(home.closest('.home')!.innerHTML).not.toContain('PRIVATE NOTE');
});

it('refreshes the era name when its query is invalidated after an edit in Stories', async () => {
  let name = 'Post-rock winter';
  const { client } = mount((url) =>
    homeReply(url, {
      timeline,
      eraNames: [{ ...eras[0], month: '2025-03', name }],
    }),
  );
  const detail = await openMonth('March 2025');
  expect(
    await within(detail).findByText('Post-rock winter'),
  ).toBeInTheDocument();
  name = 'Thaw';
  await client.invalidateQueries({ queryKey: ['era-names'] });
  expect(await within(detail).findByText('Thaw')).toBeInTheDocument();
  expect(
    within(detail).queryByText('Post-rock winter'),
  ).not.toBeInTheDocument();
});
