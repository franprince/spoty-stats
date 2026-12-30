import { readFileSync } from 'node:fs';
import '@testing-library/jest-dom/vitest';
import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CountdownModal } from '../../src/components/favorites/TopLists';
import type { ChartKind } from '../../src/components/favorites/countdown-copy';
import { drum } from '../../src/components/motion/countdown-sound';
import { stepMs } from '../../src/components/motion/countdown-timing';
import type { DashboardReport, Ranking } from '../../src/shared/types';
import type { RankingSort } from '../../src/shared/rankings';
import { report as base } from './fixtures/report';
import { renderWithQuery } from './fixtures/query-harness';

type LeaderItem = Ranking & { artist_key?: string };

const artist = (n: number, extra: Partial<LeaderItem> = {}): LeaderItem => ({
  key: `artist-${n}`,
  name: `Artist ${n}`,
  artist: `Artist ${n}`,
  uri: null,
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

const mount = (
  report: DashboardReport,
  kind: ChartKind = 'artists',
  onClose = vi.fn(),
  sort?: RankingSort,
) => {
  const rendered = renderWithQuery(
    <CountdownModal
      leaders={report[kind] ?? []}
      kind={kind}
      sort={sort}
      period={report.period}
      archive={
        report.coverage.first && report.coverage.last
          ? { first_day: report.coverage.first, last_day: report.coverage.last }
          : undefined
      }
      filters={report.filters}
      selection={{
        events: report.summary.events,
        measured_ms: report.summary.measured_ms,
      }}
      onClose={onClose}
    />,
  );
  return { ...rendered, onClose };
};

const kicker = () => document.querySelector('.countdown-kicker')?.textContent;
/** Runs the clock one step at a time: each step's timer starts once drawn. */
const run = (steps = 40) => {
  for (let i = 0; i < steps; i++) act(() => vi.advanceTimersByTime(2400));
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('reveals from the last entry to number one when opened on demand', () => {
  vi.useFakeTimers();
  mount(make(7));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Skip to number one' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Counting down your top 11 artists.',
  );

  const kickers: string[] = [];
  for (let at = 10; at >= 1; at--) {
    kickers.push(kicker()!);
    act(() => vi.advanceTimersByTime(stepMs(at)));
  }
  expect(kickers).toEqual(
    Array.from({ length: 10 }, (_, i) => `At number ${11 - i}`),
  );
  expect(kicker()).toBe('And at number one…');
  run(2);
  expect(kicker()).toBe('Number one, all time');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Number one: Artist 1, 95 listens.',
  );
  expect(
    screen.queryByRole('button', { name: 'Skip to number one' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Replay the countdown' }),
  ).toBeInTheDocument();
});

it('supports Skip, Replay, and Drum roll controls while keeping focus on the toggle button', async () => {
  const user = userEvent.setup();
  const tick = vi.spyOn(drum, 'tick');
  mount(make(7));
  const action = screen.getByRole('button', { name: 'Skip to number one' });
  await user.click(action);
  expect(kicker()).toBe('Number one, all time');
  expect(action).toHaveAccessibleName('Replay the countdown');
  expect(action).toHaveFocus();

  const drumButton = screen.getByRole('button', { name: 'Drum roll: off' });
  expect(drumButton).toHaveAttribute('aria-pressed', 'false');
  await user.click(drumButton);
  expect(drumButton).toHaveAccessibleName('Drum roll: on');
  expect(drumButton).toHaveAttribute('aria-pressed', 'true');

  await user.click(action);
  expect(kicker()).toBe('At number 11');
  expect(action).toHaveAccessibleName('Skip to number one');
  expect(action).toHaveFocus();
  expect(tick).toHaveBeenCalledTimes(1);
  tick.mockRestore();
});

it('dismisses on Escape and close button and restores focus to the trigger', async () => {
  const user = userEvent.setup();
  const trigger = document.createElement('button');
  trigger.textContent = 'Play countdown';
  document.body.append(trigger);
  trigger.focus();

  const { onClose, unmount } = mount(make(7));
  await user.keyboard('{Escape}');
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();
  unmount();

  trigger.focus();
  const second = mount(make(7));
  await user.click(screen.getByRole('button', { name: 'Close countdown' }));
  expect(second.onClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();
  second.unmount();

  trigger.focus();
  const third = mount(make(7));
  await user.click(screen.getByRole('dialog'));
  expect(third.onClose).toHaveBeenCalledTimes(1);
  expect(trigger).toHaveFocus();
  trigger.remove();
});

it('opens finished without Skip or Replay under reduced motion', () => {
  localStorage.setItem('spotystats-reduced-motion', 'true');
  mount(make(7));
  expect(
    screen.queryByRole('button', { name: 'Skip to number one' }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /Replay/ }),
  ).not.toBeInTheDocument();
  expect(kicker()).toBe('Number one, all time');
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

it('shows tracks and albums copy, multi-entry callouts, and honest shares', async () => {
  const user = userEvent.setup();
  const first = mount(
    make(7, {
      tracks: [
        artist(1, {
          key: 'song-a',
          name: 'Song A',
          artist: 'Artist 1',
          artist_key: 'artist-group:1',
        }),
        artist(2, {
          key: 'song-b',
          name: 'Song B',
          artist: 'Artist 1 Alt',
          artist_key: 'artist-group:1',
        }),
      ],
    }),
    'tracks',
  );
  await user.click(screen.getByRole('button', { name: 'Skip to number one' }));
  expect(
    screen.getByText(/Your 2 most-played tracks since/),
  ).toBeInTheDocument();
  expect(document.querySelector('.countdown-name')).toHaveTextContent('Song A');
  expect(screen.getByText(/has/)).toHaveTextContent(
    'Artist 1 has 2 of these 2',
  );
  first.unmount();

  const second = mount(make(7, { albums: [] }), 'albums');
  expect(
    screen.getByText(/Album names aren’t available in this selection/),
  ).toBeInTheDocument();
  second.unmount();

  const third = mount(
    make(7, {
      artists: [
        artist(1, { count: 90 }),
        artist(2, { count: 80, measured_ms: 0, measured_events: 0 }),
      ],
    }),
    'artists',
  );
  await user.click(screen.getByRole('button', { name: 'Skip to number one' }));
  expect(
    screen.getByText(/of everything in this selection/).closest('li'),
  ).toHaveTextContent('22.5% of everything in this selection');
  third.unmount();

  mount(
    make(7, {
      summary: { ...base.summary, events: 400, measured_ms: 3600000 * 100 },
      artists: [
        artist(1, { count: 40, measured_ms: 3600000 * 25 }),
        artist(2, { count: 80, measured_ms: 3600000 * 10 }),
      ],
    }),
    'artists',
    vi.fn(),
    'measured_time',
  );
  await user.click(screen.getByRole('button', { name: 'Skip to number one' }));
  expect(
    screen.getByText(/of measured time in this selection/).closest('li'),
  ).toHaveTextContent('25.0% of measured time in this selection');
});

it('shares a place between ties and follows the selected period', async () => {
  const user = userEvent.setup();
  const tied = mount(
    make(7, {
      artists: [
        artist(1, { count: 100 }),
        artist(2, { count: 100 }),
        artist(3, { count: 90 }),
      ],
    }),
  );
  await user.click(screen.getByRole('button', { name: 'Skip to number one' }));
  expect(kicker()).toBe('Tied at number one, all time');
  expect(document.querySelector('.countdown-chips')).toHaveTextContent(
    'Level with Artist 2',
  );
  tied.unmount();

  mount(
    make(7, {
      period: { from: '2026-09-01', to: '2026-09-28' },
    }),
  );
  await user.click(screen.getByRole('button', { name: 'Skip to number one' }));
  expect(
    within(screen.getByRole('dialog')).getByRole('heading', {
      name: 'The countdown',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      'Your 11 most-played artists from Sep 1, 2026 to Sep 28, 2026, counted down to number one.',
    ),
  ).toBeInTheDocument();
  expect(kicker()).toBe('Number one');
});

it('lets the countdown dialog scroll so Replay and Drum roll stay reachable on short phones', () => {
  const css = readFileSync('src/components/favorites/favorites.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
  const rule = css.match(/\.countdown-dialog \{([^}]*)\}/)?.[1] ?? '';
  expect(rule).toContain('overflow-y: auto;');
  expect(rule).not.toMatch(/overflow: visible/);
});

it('keeps its own round close button floating in its row', () => {
  const { onClose } = mount(make(9));
  const close = screen.getByRole('button', { name: 'Close countdown' });
  expect(close).toHaveClass(
    'ui-dialog-close-floating',
    'countdown-dialog-close',
  );
  expect(close.parentElement).toHaveClass('ui-dialog-close-row');
  expect(close.querySelector('svg')).toHaveAttribute('width', '20');
  expect(onClose).not.toHaveBeenCalled();
  const dialogCss = readFileSync('src/components/ui/dialog.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
  const row = dialogCss.match(/\.ui-dialog-close-row \{([^}]*)\}/)?.[1] ?? '';
  expect(row).toContain('position: sticky;');
  expect(row).toContain('height: 0;');
  const css = readFileSync('src/components/favorites/favorites.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
  const button = css.match(/\.countdown-dialog-close \{([^}]*)\}/)?.[1] ?? '';
  expect(button).toContain('width: var(--control-m);');
  expect(button).toContain('height: var(--control-m);');
});
