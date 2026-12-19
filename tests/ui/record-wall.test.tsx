import { readFileSync } from 'node:fs';
import { useState, type ComponentProps } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as format from '../../src/components/home/format';
import { RecordWall } from '../../src/components/home/RecordWall';
import type { TimelineNames } from '../../src/components/home/names-types';
import * as wallData from '../../src/components/home/wall-data';
import { identityColor } from '../../src/components/motion/identityColor';
import type { HomeTimeline } from '../../src/shared/home-timeline';
import { leader, month, silent, timeline } from './fixtures/home-timeline';
import { stubObserver } from './fixtures/observer';
/** Two years: every state, a gap with no listening and three leaders. */
const archive = timeline([
  month('2024-10', { partial: true }),
  month('2024-11', { leaders: [leader('beta', 15, 0.3)] }),
  month('2024-12', { events: 5, leaders: [] }),
  silent('2025-01'),
  month('2025-02', { leaders: [leader('gamma', 30, 0.6)] }),
  month('2025-03', {
    supported: false,
    events: 12,
    leaders: [leader('alpha', 6, 0.5)],
  }),
  month('2025-04', { leaders: [leader('alpha', 18, 0.45)] }),
]);
const QUERY = 'range=all&timezone=UTC';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

type WallProps = ComponentProps<typeof RecordWall>;
/** Renders the wall over a stubbed timeline; `'error'` answers 500. */
function mountWall(
  props: Partial<WallProps> = {},
  body: HomeTimeline | 'error' = archive,
) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return body === 'error'
        ? new Response(JSON.stringify({ error: 'The archive is busy.' }), {
            status: 500,
          })
        : new Response(JSON.stringify(body));
    }),
  );
  const onChoose = vi.fn();
  const onOpen = vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wall = (next: Partial<WallProps>) => (
    <QueryClientProvider client={client}>
      <RecordWall
        query={QUERY}
        shared
        deck={null}
        period={null}
        selected={null}
        opened={false}
        onOpen={onOpen}
        onChoose={onChoose}
        {...next}
      />
    </QueryClientProvider>
  );
  const view = render(wall(props));
  return {
    calls,
    onChoose,
    onOpen,
    container: view.container,
    rerender: (next: Partial<WallProps>) =>
      view.rerender(wall({ ...props, ...next })),
  };
}
const wall = () =>
  screen.getByRole('region', { name: /^Every month since \d{4}$/ });
const findWall = () =>
  screen.findByRole('region', { name: /^Every month since \d{4}$/ });
const tile = (name: RegExp | string) =>
  within(wall()).getByRole('button', { name });
const yearOf = (year: string) =>
  within(wall()).getByRole('region', { name: year });
const yearHeadings = () =>
  within(wall())
    .getAllByRole('heading', { level: 3 })
    .map((heading) => heading.textContent);
const slotOf = (element: HTMLElement) =>
  element.closest<HTMLElement>('.home-wall-slot')!;
/** The month a slot holds, as its tile's label opens. */
const slotMonth = (slot: Element) =>
  slot
    .querySelector('.home-wall-tile')!
    .getAttribute('aria-label')!
    .split(':')[0];

it('lists every month under its year, newest first, with the copy', async () => {
  mountWall();
  const region = await screen.findByRole('region', {
    name: 'Every month since 2024',
  });
  expect(yearHeadings()).toEqual(['2025', '2024']);
  expect(
    within(yearOf('2025'))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label')),
  ).toEqual([
    'February 2025: GAMMA 60%, 50 listens',
    'March 2025: ALPHA 50%, 12 listens, few listens',
    'April 2025: ALPHA 45%, 50 listens',
  ]);
  expect(
    within(yearOf('2025')).getByRole('img', {
      name: 'January 2025: no recorded listening',
    }),
  ).toBeInTheDocument();
  expect(
    within(yearOf('2024'))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label')),
  ).toEqual([
    'October 2024: ALPHA 40%, 50 listens, partial month',
    'November 2024: BETA 30%, 50 listens',
    'December 2024: artist unknown, 5 listens',
  ]);
  expect(within(region).getByText(/^The artist who led/)).toHaveTextContent(
    "The artist who led each month. The record stands out of its sleeve by their share of that month's listens, so a taller record is a bigger lead. This wall always shows your whole history.",
  );
  const key = within(region).getByRole('list', { name: 'Wall key' });
  expect(
    within(key)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toEqual([
    'Dashed: partial month',
    'Faded: few listens, shares can swing',
    'Hatched: no listening recorded',
  ]);
  expect(within(region).queryByText(/^Shaded/)).toBeNull();
  expect(within(region).queryByText(/latest 240 months/)).toBeNull();
});

it('stands each record by its share and reserves the tallest', async () => {
  mountWall(
    {},
    timeline([
      month('2024-12', { leaders: [leader('alpha', 1, 0.004)] }),
      month('2025-01', { leaders: [leader('alpha', 32, 0.64)] }),
      month('2025-02', { leaders: [leader('beta', 50, 1)] }),
    ]),
  );
  await findWall();
  const sleeves = [...wall().querySelectorAll<HTMLElement>('.kit-sleeve')];
  expect(sleeves.map((s) => s.dataset.record)).toEqual(['up', 'up', 'up']);
  expect(sleeves.map((s) => s.style.getPropertyValue('--sleeve-rise'))).toEqual(
    ['0.64', '1', '0.004'],
  );
  // The year keeps room for its tallest record only.
  expect(yearOf('2025').style.getPropertyValue('--wall-tallest')).toBe('1');
  expect(yearOf('2024').style.getPropertyValue('--wall-tallest')).toBe('0.004');
  // Every record is pressed in its leader's colour.
  const records = [
    ...wall().querySelectorAll<HTMLElement>('.kit-sleeve-record > .kit-vinyl'),
  ];
  expect(records).toHaveLength(3);
  for (const record of records) expect(record).toHaveAttribute('data-pressing');
  expect(
    records.map((r) => r.style.getPropertyValue('--vinyl-pressing')),
  ).toEqual([
    identityColor('alpha'),
    identityColor('beta'),
    identityColor('alpha'),
  ]);
});

it('shows partial, few, empty and unknown months as the key says', async () => {
  mountWall();
  await findWall();
  const full = tile(/^February 2025:/);
  expect(full).toHaveAttribute('data-state', 'full');
  expect(within(full).getByText('Feb')).toBeInTheDocument();
  expect(within(full).getByText('60%')).toBeInTheDocument();
  expect(tile(/^October 2024:/)).toHaveAttribute('data-state', 'partial');
  expect(tile(/^March 2025:/)).toHaveAttribute('data-state', 'few');
  const empty = within(wall()).getByRole('img', {
    name: 'January 2025: no recorded listening',
  });
  expect(empty).toHaveAttribute('data-state', 'none');
  expect(empty.closest('button')).toBeNull();
  expect(
    within(wall()).queryByRole('button', { name: /^January 2025/ }),
  ).toBeNull();
  expect(within(empty).getByText('–')).toBeInTheDocument();
  expect(empty.querySelector('.kit-sleeve')).toBeNull();
  const unknown = tile('December 2024: artist unknown, 5 listens');
  expect(unknown).toHaveAttribute('data-state', 'unknown');
  expect(within(unknown).getByText('?')).toBeInTheDocument();
  expect(unknown.querySelector('.kit-sleeve')).toBeNull();
});

it('falls back to initials when a leader has no saved picture', async () => {
  mountWall({}, { ...archive, media: {} });
  await findWall();
  expect(
    within(wall()).getAllByRole('img', { name: /No saved artwork for/ }),
  ).not.toHaveLength(0);
  expect(
    within(tile(/^February 2025:/)).getByRole('img', {
      name: 'No saved artwork for GAMMA',
    }),
  ).toBeInTheDocument();
  expect(
    tile(/^February 2025:/).querySelector('.kit-sleeve-record'),
  ).not.toBeNull();
});

it("names the year's leader and bands each run", async () => {
  mountWall();
  await findWall();
  const sentence = (year: string) =>
    yearOf(year).querySelector<HTMLElement>('.home-wall-head p')!;
  expect(sentence('2025')).toHaveTextContent(/^ALPHA led 2 of 3 months$/);
  expect(within(sentence('2025')).getByText('ALPHA').tagName).toBe('B');
  // A tie on months goes to the one with more counted listens.
  expect(sentence('2024')).toHaveTextContent(/^ALPHA led 1 of 3 months$/);
  expect(yearOf('2025').style.getPropertyValue('--wall-light')).toBe(
    identityColor('alpha'),
  );
  const bands = [...wall().querySelectorAll<HTMLElement>('.home-wall-band')];
  expect(bands.map((band) => band.textContent)).toEqual([
    'GAMMA',
    'ALPHA',
    'ALPHA',
    'BETA',
  ]);
  for (const band of bands) expect(band).toHaveAttribute('aria-hidden', 'true');

  // A year nobody led has no sentence and no light.
  cleanup();
  mountWall(
    {},
    timeline([month('2024-12', { events: 5, leaders: [] }), month('2025-01')]),
  );
  await findWall();
  expect(yearOf('2024').querySelector('p')).toBeNull();
  expect(yearOf('2024').style.getPropertyValue('--wall-light')).toBe('');
  expect(yearOf('2025').querySelector('p')).toHaveTextContent(
    /^ALPHA led 1 of 1 month$/,
  );
});

it('places each month and band for the six-wide phone layout', async () => {
  // One run, May to August, that carries on past June.
  mountWall(
    {},
    timeline([
      month('2025-05'),
      month('2025-06'),
      month('2025-07'),
      month('2025-08'),
    ]),
  );
  await findWall();
  const place = (element: HTMLElement, names: string[]) =>
    names.map((name) => element.style.getPropertyValue(name));
  const SLOT = ['--wall-column', '--wall-column-6', '--wall-row-6'];
  // July opens the second row of six, under January.
  expect(place(slotOf(tile(/^July 2025:/)), SLOT)).toEqual(['7', '1', '3']);
  expect(place(slotOf(tile(/^May 2025:/)), SLOT)).toEqual(['5', '5', '1']);
  // The run is drawn in each half, each under its own row of months; the
  // second half is marked as joining the first.
  const BAND = [
    '--wall-start',
    '--wall-start-6',
    '--wall-span',
    '--wall-row-6',
  ];
  const [first, second] = [
    ...wall().querySelectorAll<HTMLElement>('.home-wall-band'),
  ];
  expect(place(first, BAND)).toEqual(['5', '5', '2', '2']);
  expect(first).not.toHaveAttribute('data-joins');
  expect(place(second, BAND)).toEqual(['7', '1', '2', '4']);
  expect(second).toHaveAttribute('data-joins');
  expect(second).toHaveTextContent('ALPHA');
});

it('shades the picked period and names it', async () => {
  const { rerender } = mountWall({
    period: 'Last 6 months',
    deck: [month('2025-03'), month('2025-04')],
  });
  await findWall();
  const lane = () => [...wall().querySelectorAll('.home-wall-slot[data-lane]')];
  expect(lane().map(slotMonth)).toEqual(['March 2025', 'April 2025']);
  // The run's two ends are marked, so its outer corners can be rounded.
  const march = slotOf(tile(/^March 2025:/));
  const april = slotOf(tile(/^April 2025:/));
  expect(march).toHaveAttribute('data-lane-start');
  expect(march).not.toHaveAttribute('data-lane-end');
  expect(april).toHaveAttribute('data-lane-end');
  expect(april).not.toHaveAttribute('data-lane-start');
  const key = within(wall()).getByRole('list', { name: 'Wall key' });
  expect(within(key).getAllByRole('listitem')[0]).toHaveTextContent(
    /^Shaded: Last 6 months, the period on the deck$/,
  );

  rerender({ period: null });
  expect(lane()).toEqual([]);
  expect(within(wall()).queryByText(/^Shaded/)).toBeNull();

  // A period none of whose months is drawn has no lane, so the key is silent.
  rerender({ period: '2019', deck: [month('2019-05')] });
  expect(lane()).toEqual([]);
  expect(within(wall()).queryByText(/^Shaded/)).toBeNull();
});

it('chooses with a click, Enter or Space, and says whether the period covers the month', async () => {
  const user = userEvent.setup();
  const { onChoose, rerender } = mountWall({
    period: '2025',
    deck: [month('2025-02', { leaders: [leader('gamma', 30, 0.6)] })],
  });
  await findWall();
  await user.click(tile(/^February 2025:/));
  expect(onChoose).toHaveBeenLastCalledWith('2025-02', true);

  rerender({ deck: [month('2025-02', { events: 40 })] });
  expect(tile(/^February 2025:/)).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(onChoose).toHaveBeenLastCalledWith('2025-02', false);

  await user.keyboard('{ArrowLeft}{ArrowLeft}');
  expect(tile(/^November 2024:/)).toHaveFocus();
  await user.keyboard(' ');
  expect(onChoose).toHaveBeenLastCalledWith('2024-11', false);
  expect(onChoose).toHaveBeenCalledTimes(3);
});

it('is one tab stop and moves with the arrow keys without choosing', async () => {
  const user = userEvent.setup();
  const { onChoose, rerender } = mountWall();
  await findWall();
  // The years are one group, described by how to move through it; the hint
  // is for screen readers only.
  const hint =
    'Use the arrow keys to move between months. Enter opens a month on the deck.';
  const group = within(wall()).getByRole('group', {
    name: 'Months by year, newest first',
  });
  expect(group).toHaveAccessibleDescription(hint);
  expect(within(wall()).getByText(hint)).toHaveClass('sr-only');
  expect(within(group).getAllByRole('heading', { level: 3 })).toHaveLength(2);
  const stops = () =>
    within(wall())
      .getAllByRole('button')
      .filter((button) => button.tabIndex === 0);
  expect(stops()).toEqual([tile(/^April 2025:/)]);
  await user.tab();
  expect(tile(/^April 2025:/)).toHaveFocus();
  // Time order across years; a month with no listening is not a stop.
  await user.keyboard('{ArrowLeft}{ArrowLeft}{ArrowLeft}');
  expect(tile(/^December 2024:/)).toHaveFocus();
  expect(stops()).toEqual([tile(/^December 2024:/)]);
  await user.keyboard('{Home}');
  expect(tile(/^October 2024:/)).toHaveFocus();
  await user.keyboard('{ArrowLeft}');
  expect(tile(/^October 2024:/)).toHaveFocus();
  await user.keyboard('{End}');
  expect(tile(/^April 2025:/)).toHaveFocus();
  await user.keyboard('{ArrowRight}');
  expect(tile(/^April 2025:/)).toHaveFocus();
  expect(onChoose).not.toHaveBeenCalled();

  // Away from the wall, the stop rests on the month on the deck.
  await user.tab();
  expect(wall()).not.toContainElement(document.activeElement as HTMLElement);
  rerender({ selected: '2025-02' });
  expect(stops()).toEqual([tile(/^February 2025:/)]);
  expect(tile(/^February 2025:/)).toHaveAttribute('aria-pressed', 'true');
  await user.tab();
  expect(tile(/^February 2025:/)).toHaveFocus();
  expect(onChoose).not.toHaveBeenCalled();
});

it('leaves the keys to the browser while a modifier is held', async () => {
  const user = userEvent.setup();
  mountWall();
  await findWall();
  await user.tab();
  const april = tile(/^April 2025:/);
  expect(april).toHaveFocus();
  // Whether each move key reached the page with its default action intact.
  const kept: [string, boolean][] = [];
  const watch = (event: KeyboardEvent) => {
    if (/^(Arrow|Home$|End$)/.test(event.key))
      kept.push([event.key, !event.defaultPrevented]);
  };
  document.addEventListener('keydown', watch);
  await user.keyboard(
    '{Alt>}{ArrowLeft}{/Alt}{Meta>}{ArrowLeft}{/Meta}{Control>}{Home}{/Control}',
  );
  expect(april).toHaveFocus();
  await user.keyboard('{ArrowLeft}');
  document.removeEventListener('keydown', watch);
  expect(tile(/^March 2025:/)).toHaveFocus();
  expect(kept).toEqual([
    ['ArrowLeft', true],
    ['ArrowLeft', true],
    ['Home', true],
    ['ArrowLeft', false],
  ]);
});

it("adds a month's chapters to its label", async () => {
  const names = {
    label: (m: string) =>
      ['2025-01', '2025-02'].includes(m) ? ', chapter: Winter move' : '',
  } as TimelineNames;
  mountWall({ names });
  await findWall();
  expect(tile(/^February 2025:/)).toHaveAccessibleName(
    'February 2025: GAMMA 60%, 50 listens, chapter: Winter move',
  );
  expect(
    within(wall()).getByRole('img', {
      name: 'January 2025: no recorded listening, chapter: Winter move',
    }),
  ).toBeInTheDocument();
  expect(tile(/^April 2025:/)).toHaveAccessibleName(
    'April 2025: ALPHA 45%, 50 listens',
  );
});

it('opens on six years and shows the rest on request', async () => {
  const user = userEvent.setup();
  const years = (count: number) =>
    timeline(
      Array.from({ length: count }, (_, at) => month(`${2025 - at}-01`)),
    );
  const { onOpen, rerender } = mountWall({}, years(8));
  await screen.findByRole('region', { name: 'Every month since 2018' });
  expect(yearHeadings()).toEqual([
    '2025',
    '2024',
    '2023',
    '2022',
    '2021',
    '2020',
  ]);
  await user.click(screen.getByRole('button', { name: 'Show all 8 years' }));
  expect(onOpen).toHaveBeenCalledOnce();
  rerender({ opened: true });
  expect(yearHeadings()).toHaveLength(8);
  expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();

  cleanup();
  mountWall({}, years(6));
  await findWall();
  expect(yearHeadings()).toHaveLength(6);
  expect(screen.queryByRole('button', { name: /^Show all/ })).toBeNull();

  cleanup();
  mountWall({}, timeline([month('2025-03')]));
  await screen.findByRole('region', { name: 'Every month since 2025' });
  expect(yearHeadings()).toEqual(['2025']);
  expect(within(wall()).getAllByRole('button')).toEqual([tile(/^March 2025:/)]);
});

it('moves focus to the first month the button brings in', async () => {
  const user = userEvent.setup();
  // Six years with a month each, then 2019 (opening on a silent January)
  // and 2018 behind the button.
  const eight = timeline([
    month('2018-05'),
    silent('2019-01'),
    month('2019-03'),
    month('2019-08'),
    ...Array.from({ length: 6 }, (_, at) => month(`${2020 + at}-06`)),
  ]);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(eight))),
  );
  /** Holds `opened` as Home does. */
  function Parent({ start }: { start: boolean }) {
    const [opened, setOpened] = useState(start);
    return (
      <RecordWall
        query={QUERY}
        shared
        deck={null}
        period={null}
        selected={null}
        opened={opened}
        onOpen={() => setOpened(true)}
        onChoose={vi.fn()}
      />
    );
  }
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <Parent start={false} />
    </QueryClientProvider>,
  );
  await findWall();
  await user.click(screen.getByRole('button', { name: 'Show all 8 years' }));
  expect(yearHeadings()).toHaveLength(8);
  expect(tile(/^March 2019:/)).toHaveFocus();
  expect(tile(/^March 2019:/)).toHaveAttribute('tabindex', '0');

  // A wall drawn with its years already open leaves focus where it is.
  view.unmount();
  render(
    <QueryClientProvider client={client}>
      <Parent start />
    </QueryClientProvider>,
  );
  await findWall();
  expect(yearHeadings()).toHaveLength(8);
  expect(document.body).toHaveFocus();
});

it('asks once it nears the screen, or at once when the deck shares its answer', async () => {
  const io = stubObserver();
  const query = 'range=all&timezone=UTC&content=music';
  const { calls } = mountWall({ shared: false, query });
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(calls).toEqual([]);
  expect(screen.getByRole('status')).toHaveTextContent(
    'Hanging the record wall…',
  );
  const root = document.querySelector<HTMLElement>('.home-wall')!;
  expect(root).toHaveAttribute('data-waiting');
  expect(io.observe).toHaveBeenCalledWith(root);
  act(() =>
    io.callback(
      [{ target: root, isIntersecting: true }] as IntersectionObserverEntry[],
      {} as IntersectionObserver,
    ),
  );
  await findWall();
  expect(calls).toEqual(['/api/home-timeline?' + query]);

  cleanup();
  const shared = mountWall({ shared: true });
  await waitFor(() =>
    expect(shared.calls).toEqual(['/api/home-timeline?' + QUERY]),
  );
  // The deck's own loading state speaks for the shared answer: the wall adds
  // none of its own.
  expect(shared.container).toBeEmptyDOMElement();
  await findWall();
  expect(shared.calls).toHaveLength(1);
});

it('shows the shared error and retries', async () => {
  const user = userEvent.setup();
  const { calls } = mountWall({ shared: false }, 'error');
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent("Couldn't load these results.");
  expect(alert).toHaveTextContent('The archive is busy.');
  expect(calls).toHaveLength(1);
  await user.click(within(alert).getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(calls).toHaveLength(2));

  // On the deck's own answer, the deck's alert is the only one.
  cleanup();
  const shared = mountWall({ shared: true }, 'error');
  await waitFor(() => expect(shared.calls).toHaveLength(1));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(screen.queryByRole('alert')).toBeNull();
  expect(shared.container).toBeEmptyDOMElement();
});

it('draws nothing for an archive with no listening', async () => {
  const { calls, container } = mountWall(
    {},
    timeline([silent('2025-01'), silent('2025-02')]),
  );
  await waitFor(() => expect(container).toBeEmptyDOMElement());
  expect(calls).toHaveLength(1);
});

it('says when the timeline is cut', async () => {
  mountWall({}, { ...archive, truncated: true });
  await findWall();
  expect(
    within(wall()).getByText('The wall shows the latest 240 months.'),
  ).toBeInTheDocument();
});

it('skips wallYears, tileLabel, and unchanged WallSlot renders on arrow-key focus moves', async () => {
  const user = userEvent.setup();
  const wallYearsSpy = vi.spyOn(wallData, 'wallYears');
  const tileLabelSpy = vi.spyOn(format, 'tileLabel');
  const monthShortSpy = vi.spyOn(format, 'monthShort');
  const { rerender } = mountWall();
  await findWall();

  expect(wallYearsSpy).toHaveBeenCalledTimes(1);
  expect(tileLabelSpy).toHaveBeenCalledTimes(archive.months.length);
  expect(monthShortSpy).toHaveBeenCalledTimes(archive.months.length);

  wallYearsSpy.mockClear();
  tileLabelSpy.mockClear();
  monthShortSpy.mockClear();

  await user.tab();
  expect(tile(/^April 2025:/)).toHaveFocus();
  expect(tile(/^April 2025:/)).toHaveAttribute('tabindex', '0');

  await user.keyboard('{ArrowLeft}');
  expect(tile(/^March 2025:/)).toHaveFocus();
  expect(tile(/^March 2025:/)).toHaveAttribute('tabindex', '0');
  expect(tile(/^April 2025:/)).toHaveAttribute('tabindex', '-1');
  // Only the two tiles whose tabbable prop flipped should re-render.
  expect(monthShortSpy).toHaveBeenCalledTimes(2);

  await user.keyboard('{ArrowLeft}{ArrowLeft}');
  expect(tile(/^December 2024:/)).toHaveFocus();
  expect(tile(/^December 2024:/)).toHaveAttribute('tabindex', '0');
  expect(tile(/^March 2025:/)).toHaveAttribute('tabindex', '-1');

  expect(wallYearsSpy).not.toHaveBeenCalled();
  expect(tileLabelSpy).not.toHaveBeenCalled();
  // Two additional moves (March->Feb, Feb->Dec), 2 WallSlot renders each.
  expect(monthShortSpy).toHaveBeenCalledTimes(6);

  // Async chapter names still update tile labels when they arrive.
  const names = {
    label: (m: string) => (m === '2024-12' ? ', chapter: Year end' : ''),
  } as TimelineNames;
  rerender({ names });
  expect(tile(/^December 2024:/)).toHaveAccessibleName(
    'December 2024: artist unknown, 5 listens, chapter: Year end',
  );
  expect(wallYearsSpy).not.toHaveBeenCalled();
});

it('holds the layout rules the spec fixes', () => {
  const css = readFileSync('src/components/home/record-wall.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  // Only the two container widths the spec names, on Home's container.
  const containers = [...css.matchAll(/@container[^{]*\{/g)].map((m) =>
    m[0].replace(/\s*\{$/, ''),
  );
  expect(new Set(containers)).toEqual(
    new Set([
      '@container home (max-width: 800px)',
      '@container home (max-width: 640px)',
    ]),
  );
  // Twelve columns, six on phones, and room for the year's tallest record.
  expect(css).toMatch(/grid-template-columns: repeat\(12, minmax\(0, 1fr\)\)/);
  expect(css).toMatch(
    /@container home \(max-width: 640px\) \{[^@]*grid-template-columns: repeat\(6, minmax\(0, 1fr\)\)/,
  );
  expect(css).toMatch(/padding: calc\(var\(--wall-tallest\) \* 92%\) 0 0;/);
  // An empty case keeps its edge on the shaded lane, which shares its fill.
  expect(css).toMatch(
    /^\s*\.home-wall-blank \{[^}]*border: 1px solid var\(--line\);/m,
  );
  // The lift, and both ways of turning its transition off.
  expect(css).toMatch(
    /\.home-wall-case \{[^}]*transition: translate var\(--motion-quick\) ease;/,
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{\s*\.home-wall-case \{\s*transition: none;\s*\}/,
  );
  expect(css).toMatch(
    /:root\[data-reduce-motion\] \.home-wall-case \{\s*transition: none;\s*\}/,
  );
});
