import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TopLists } from '../../src/components/favorites/TopLists';
import { drum } from '../../src/components/motion/countdown-sound';
import { stepMs } from '../../src/components/motion/countdown-timing';
import type {
  DashboardReport,
  Ranking,
  WeeklyFavorite,
} from '../../src/shared/types';
import { report as base } from './fixtures/report';

const artist = (n: number, extra: Partial<Ranking> = {}): Ranking => ({
  key: `artist-${n}`,
  name: `Artist ${n}`,
  count: 100 - n * 5,
  measured_ms: 3600000 * (12 - n),
  measured_events: 10,
  first_observed: '2026-01-01',
  music_artist: true,
  ...extra,
});
const ARTISTS = Array.from({ length: 11 }, (_, i) => artist(i + 1));

const make = (revision: number, extra: Partial<DashboardReport> = {}) =>
  ({
    ...base,
    filters: { ...base.filters, content: 'all' },
    coverage: { ...base.coverage, revision },
    summary: { ...base.summary, events: 400 },
    artists: ARTISTS,
    ...extra,
  }) as DashboardReport;

const wrap = (node: ReactNode) => (
  <QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>
);
const mount = (report: DashboardReport, onSection = vi.fn()) =>
  render(wrap(<TopLists report={report} onSection={onSection} />));

const kicker = () => document.querySelector('.countdown-kicker')?.textContent;
const pending = () =>
  document.querySelectorAll('.countdown-row[data-pending]').length;
/** Runs the clock one step at a time: each step's timer starts once drawn. */
const run = (steps = 40) => {
  for (let i = 0; i < steps; i++) act(() => vi.advanceTimersByTime(2400));
};
const seen = (revision: number) =>
  localStorage.setItem(
    `spotystats-moment:favorites-countdown:${revision}`,
    '1',
  );

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  for (const name of ['showModal', 'close'])
    Reflect.deleteProperty(HTMLDialogElement.prototype, name);
});

it('plays once per import, then opens finished with Replay', () => {
  vi.useFakeTimers();
  const first = mount(make(7));
  expect(
    screen.getByRole('button', { name: 'Skip to number one' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Counting down your top 11 artists. The full chart is listed below.',
  );
  run();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Number one: Artist 1, 95 listens.',
  );
  expect(
    screen.queryByRole('button', { name: 'Skip to number one' }),
  ).not.toBeInTheDocument();
  first.unmount();

  // The same import opens on number one, with Replay.
  const again = mount(make(7));
  expect(
    screen.queryByRole('button', { name: 'Skip to number one' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Replay the countdown' }),
  ).toBeInTheDocument();
  expect(kicker()).toBe('Number one, all time');
  again.unmount();

  // A new import plays it again.
  mount(make(8));
  expect(
    screen.getByRole('button', { name: 'Skip to number one' }),
  ).toBeInTheDocument();
});

it('does not replay when the archive changes while the page is open', async () => {
  const user = userEvent.setup();
  const { rerender } = mount(make(7));
  await user.click(screen.getByRole('button', { name: 'Skip to number one' }));
  rerender(wrap(<TopLists report={make(9)} />));
  expect(
    screen.queryByRole('button', { name: 'Skip to number one' }),
  ).not.toBeInTheDocument();
  expect(kicker()).toBe('Number one, all time');
  // The new revision is not taken while open: it is still unseen, so the
  // next visit plays it.
  expect(
    localStorage.getItem('spotystats-moment:favorites-countdown:9'),
  ).toBeNull();
});

it('reveals from the last entry to number one', () => {
  vi.useFakeTimers();
  mount(make(7));
  const kickers: string[] = [];
  const blurred: number[] = [];
  for (let at = 10; at >= 1; at--) {
    kickers.push(kicker()!);
    blurred.push(pending());
    act(() => vi.advanceTimersByTime(stepMs(at)));
  }
  expect(kickers).toEqual(
    Array.from({ length: 10 }, (_, i) => `At number ${11 - i}`),
  );
  // Rows the countdown has not reached are blurred, never hidden.
  expect(blurred).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  expect(screen.getAllByRole('listitem').length).toBeGreaterThanOrEqual(11);
  expect(kicker()).toBe('And at number one…');
  expect(pending()).toBe(1);
  run(2);
  expect(kicker()).toBe('Number one, all time');
  expect(pending()).toBe(0);
});

it('replays on demand, and Skip lands on number one', async () => {
  const user = userEvent.setup();
  seen(7);
  mount(make(7));
  const replay = screen.getByRole('button', { name: 'Replay the countdown' });
  await user.click(replay);
  expect(kicker()).toBe('At number 11');
  await user.click(screen.getByRole('button', { name: 'Skip to number one' }));
  expect(kicker()).toBe('Number one, all time');
  expect(
    screen.getByRole('button', { name: 'Replay the countdown' }),
  ).toHaveFocus();
});

it('opens finished without Replay under reduced motion', () => {
  localStorage.setItem('spotystats-reduced-motion', 'true');
  mount(make(7));
  expect(
    screen.queryByRole('button', { name: 'Skip to number one' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /Replay/ }),
  ).not.toBeInTheDocument();
  expect(kicker()).toBe('Number one, all time');
  expect(pending()).toBe(0);
  // Nothing was marked seen, so turning motion on later still plays it.
  expect(
    localStorage.getItem('spotystats-moment:favorites-countdown:7'),
  ).toBeNull();
});

it('switches the chart to a finished countdown of the new kind', async () => {
  const user = userEvent.setup();
  seen(7);
  mount(
    make(7, {
      tracks: [
        artist(1, { key: 'song-a', name: 'Song A', artist: 'Artist 1' }),
        artist(2, { key: 'song-b', name: 'Song B', artist: 'Artist 1' }),
      ],
    }),
  );
  const kinds = screen.getByRole('group', { name: 'Chart to count down' });
  // The Content filter is not music-only, so they are tracks.
  await user.click(within(kinds).getByRole('button', { name: 'Tracks' }));
  expect(within(kinds).getByRole('button', { name: 'Tracks' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(
    screen.getByRole('heading', { name: 'The all-time countdown' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/Your 2 most-played tracks since/),
  ).toBeInTheDocument();
  expect(document.querySelector('.countdown-name')).toHaveTextContent('Song A');
  // One artist holds both: the callout says so.
  expect(screen.getByText(/has/)).toHaveTextContent(
    'Artist 1 has 2 of these 2',
  );
  await user.click(within(kinds).getByRole('button', { name: 'Albums' }));
  expect(
    screen.getByText(/Album names aren’t available in this selection/),
  ).toBeInTheDocument();
});

it('shares a place between ties and says so', () => {
  seen(7);
  mount(
    make(7, {
      artists: [
        artist(1, { count: 100 }),
        artist(2, { count: 100 }),
        artist(3, { count: 90 }),
      ],
    }),
  );
  const rows = within(
    screen.getByRole('heading', { name: 'The full chart' }).closest('section')!,
  ).getAllByRole('listitem');
  expect(
    rows.map(
      (row) => row.querySelector('.countdown-row-rank .sr-only')!.textContent,
    ),
  ).toEqual(['Number 1', 'Number 1', 'Number 3']);
  expect(within(rows[0]).getByText('Tied')).toBeInTheDocument();
  expect(within(rows[1]).getByText('Tied')).toBeInTheDocument();
  expect(within(rows[2]).queryByText('Tied')).not.toBeInTheDocument();
  expect(kicker()).toBe('Tied at number one, all time');
  expect(document.querySelector('.countdown-chips')).toHaveTextContent(
    'Level with Artist 2',
  );
});

it('opens details from the full chart and states its shares honestly', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  );
  // jsdom has no modal dialogs; the details dialog opens with showModal.
  for (const name of ['showModal', 'close'] as const)
    Object.defineProperty(HTMLDialogElement.prototype, name, {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = name === 'showModal';
      },
    });
  seen(7);
  mount(
    make(7, {
      artists: [
        artist(1, { count: 90 }),
        artist(2, { count: 80, measured_ms: 0, measured_events: 0 }),
      ],
    }),
  );
  // The share divides by every counted event in the selection.
  expect(
    screen.getByText(/of everything in this selection/).closest('li'),
  ).toHaveTextContent('22.5% of everything in this selection');
  expect(screen.getByText(/out of all 400 counted events/)).toBeInTheDocument();
  const rows = screen.getAllByRole('button', { name: /^Number \d/ });
  expect(rows[0]).toHaveTextContent('11 h measured');
  // No measured time: left out rather than shown as zero.
  expect(rows[1]).not.toHaveTextContent('measured');
  await user.click(rows[1]);
  expect(await screen.findByRole('dialog')).toBeInTheDocument();
});

it('names the latest week at number one and opens weeks at number one', async () => {
  const user = userEvent.setup();
  const week = (start: string, title: string): WeeklyFavorite => ({
    week: start,
    key: title,
    title,
    artist: 'Leo Ieiri',
    artist_key: 'leo',
    album: null,
    music: true,
    count: 9,
    tied_tracks: 1,
    daily: [],
  });
  const onSection = vi.fn();
  seen(7);
  mount(
    make(7, {
      weekly: [
        week('2026-09-21', 'Every Single Day'),
        week('2026-09-14', 'Last Stage'),
        week('2026-08-31', 'Older'),
      ],
    }),
    onSection,
  );
  const teaser = screen.getByRole('complementary', {
    name: 'Every Single Day, Leo Ieiri',
  });
  // The week of 09-07 is missing, so the run is two weeks, not three.
  expect(teaser).toHaveTextContent(
    'Leo Ieiri has had your top song 2 weeks in a row.',
  );
  await user.click(
    within(teaser).getByRole('button', { name: 'See weeks at number one' }),
  );
  expect(onSection).toHaveBeenCalledWith('weekly');
});

it('follows the period in its words', () => {
  seen(7);
  mount(
    make(7, {
      period: { from: '2026-09-01', to: '2026-09-28' },
    }),
  );
  expect(
    screen.getByRole('heading', { name: 'The countdown' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'Your 11 most-played artists from Sep 1, 2026 to Sep 28, 2026, counted down to number one.',
    ),
  ).toBeInTheDocument();
  expect(kicker()).toBe('Number one');
});

it('replays from inside the opening moment, keeping focus on its button', async () => {
  const user = userEvent.setup();
  mount(make(7));
  // Within the first two seconds the page's moment is still playing.
  const button = screen.getByRole('button', { name: 'Skip to number one' });
  await user.click(button);
  expect(button).toHaveAccessibleName('Replay the countdown');
  expect(button).toHaveFocus();
  await user.click(button);
  expect(kicker()).toBe('At number 11');
  // One button all along: Skip again, still focused.
  expect(button).toHaveAccessibleName('Skip to number one');
  expect(button).toHaveFocus();
});

it('starts the count once on the first Replay of a finished page', async () => {
  const user = userEvent.setup();
  const tick = vi.spyOn(drum, 'tick');
  seen(7);
  mount(make(7));
  await user.click(screen.getByRole('button', { name: 'Drum roll: off' }));
  await user.click(
    screen.getByRole('button', { name: 'Replay the countdown' }),
  );
  expect(kicker()).toBe('At number 11');
  expect(tick).toHaveBeenCalledTimes(1);
  tick.mockRestore();
});

it('lands a kind switch mid-count on the new chart’s number one', async () => {
  const user = userEvent.setup();
  mount(
    make(7, {
      tracks: [
        artist(1, { key: 'song-a', name: 'Song A', artist: 'Artist 1' }),
        artist(2, { key: 'song-b', name: 'Song B', artist: '' }),
      ],
    }),
  );
  expect(kicker()).toBe('At number 11');
  const tracks = screen.getByRole('button', { name: 'Tracks' });
  await user.click(tracks);
  expect(
    screen.queryByRole('button', { name: 'Skip to number one' }),
  ).not.toBeInTheDocument();
  expect(kicker()).toBe('Number one, all time');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Number one: Song A by Artist 1, 95 listens.',
  );
  expect(screen.getByRole('button', { name: 'Tracks' })).toHaveFocus();
  // A song without an artist name says so.
  expect(screen.getByText('Unknown artist')).toBeInTheDocument();
  // An empty chart moves the switch out of the stage; focus follows it.
  await user.click(screen.getByRole('button', { name: 'Albums' }));
  expect(screen.getByRole('button', { name: 'Albums' })).toHaveFocus();
});

it('lands on number one when motion is turned off mid-count', () => {
  mount(make(7));
  expect(kicker()).toBe('At number 11');
  act(() => {
    localStorage.setItem('spotystats-reduced-motion', 'true');
    window.dispatchEvent(new Event('spotystats-motion-change'));
  });
  expect(kicker()).toBe('Number one, all time');
  expect(
    screen.queryByRole('button', { name: /Skip|Replay/ }),
  ).not.toBeInTheDocument();
});

it('says "at least" for a run that reaches the oldest of the weeks kept', () => {
  seen(7);
  const weekly: WeeklyFavorite[] = Array.from({ length: 12 }, (_, i) => ({
    week: new Date(Date.UTC(2026, 8, 21 - i * 7)).toISOString().slice(0, 10),
    key: `song-${i}`,
    title: `Song ${i}`,
    artist: 'Leo Ieiri',
    artist_key: 'leo',
    album: null,
    music: true,
    count: 9,
    tied_tracks: 1,
    daily: [],
  }));
  mount(make(7, { weekly }));
  expect(screen.getByRole('complementary')).toHaveTextContent(
    'Leo Ieiri has had your top song at least 12 weeks in a row.',
  );
});
