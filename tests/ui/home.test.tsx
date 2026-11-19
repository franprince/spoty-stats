import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Home } from '../../src/components/home/Home';
import { monthQuery } from '../../src/components/home/month-query';
import type { HomeMonth, HomeTimeline } from '../../src/shared/home-timeline';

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
  leaders: [leader('alpha', 20, 0.4), leader('beta', 10, 0.2)],
  songs: [
    { key: 's1', name: 'Song one', artist: 'ALPHA', events: 7, measured_ms: 0 },
  ],
  albums: [],
  ...extra,
});
const timeline: HomeTimeline = {
  revision: '1:1',
  period: { from: null, to: null },
  from: '2024-11-03',
  to: '2025-02-14',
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
      songs: [],
      active_days: 0,
      supported: false,
    }),
    month('2025-01', { supported: false, events: 12 }),
    month('2025-02', { partial: true, leaders: [leader('gamma', 9, 0.6)] }),
  ],
  media: {},
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function mount(onPlayStory = vi.fn(), body: HomeTimeline = timeline) {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(JSON.stringify(body));
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Home
        query="range=all&timezone=UTC"
        timezone="UTC"
        onPlayStory={onPlayStory}
      />
    </QueryClientProvider>,
  );
  return calls;
}

it('selects the latest month, groups by year and loads only the timeline', async () => {
  const calls = mount();
  const latest = await screen.findByRole('button', {
    name: /February 2025: GAMMA 60%/,
  });
  expect(latest).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('heading', { name: '2025' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: '2024' })).toBeInTheDocument();
  // The panels above the timeline, life chapters and era names ask for their
  // own data once it has answered.
  expect(calls[0]).toBe('/api/home-timeline?range=all&timezone=UTC');
  expect(
    calls.filter(
      (url) =>
        !/^\/api\/(on-this-day|milestones)\?/.test(url) &&
        !['/api/chapters', '/api/listening-era-names'].includes(url),
    ),
  ).toEqual(['/api/home-timeline?range=all&timezone=UTC']);
});

it('labels gaps, partial and low-evidence months', async () => {
  mount();
  expect(
    await screen.findByRole('button', {
      name: 'December 2024: no recorded listening',
    }),
  ).toBeDisabled();
  expect(
    screen.getByRole('button', { name: /November 2024: .*partial month/ }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: /January 2025: .*few listens/ }),
  ).toBeInTheDocument();
});

it('shows month detail, moves with arrow keys and plays the story at that month', async () => {
  const user = userEvent.setup();
  const onPlayStory = vi.fn();
  mount(onPlayStory);
  const latest = await screen.findByRole('button', { name: /February 2025/ });
  await user.click(latest);
  await user.keyboard('{ArrowLeft}');
  const detail = screen.getByRole('region', { name: 'January 2025' });
  expect(within(detail).getByText(/12 counted listens/)).toBeInTheDocument();
  expect(within(detail).getByText(/Fewer than 40 listens/)).toBeInTheDocument();
  expect(
    within(detail).getByRole('button', { name: 'ALPHA' }),
  ).toBeInTheDocument();
  expect(within(detail).getByText('40.0%')).toBeInTheDocument();
  expect(
    within(detail).getByRole('button', { name: 'Song one' }),
  ).toBeInTheDocument();
  await user.click(
    within(detail).getByRole('button', { name: 'Play as story' }),
  );
  expect(onPlayStory).toHaveBeenCalledWith('2025-01');
});

it('month queries intersect the month with the selected period', () => {
  expect(
    monthQuery('range=all&timezone=UTC', '2025-02', { from: null, to: null }),
  ).toBe('range=custom&timezone=UTC&from=2025-02-01&to=2025-02-28');
  expect(
    monthQuery('range=6m&anchor=latest&timezone=UTC', '2024-09', {
      from: '2024-09-14',
      to: '2025-03-14',
    }),
  ).toBe('range=custom&timezone=UTC&from=2024-09-14&to=2024-09-30');
});

it('skips recording gaps with arrow keys and jumps with Home and End', async () => {
  const user = userEvent.setup();
  mount();
  const latest = await screen.findByRole('button', { name: /February 2025/ });
  await user.click(latest);
  await user.keyboard('{Home}');
  const first = screen.getByRole('button', { name: /November 2024/ });
  expect(first).toHaveAttribute('aria-pressed', 'true');
  expect(first).toHaveFocus();
  expect(
    screen.getByRole('region', { name: 'November 2024' }),
  ).toHaveTextContent(/Partial month/);
  await user.keyboard('{ArrowRight}');
  expect(screen.getByRole('button', { name: /January 2025/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await user.keyboard('{End}');
  expect(screen.getByRole('button', { name: /February 2025/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(
    screen.getByRole('region', { name: 'February 2025' }),
  ).toHaveTextContent(/Partial month: the selection/);
});

it('reports truncation, unknown measured time and empty selections', async () => {
  mount(vi.fn(), {
    ...timeline,
    truncated: true,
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
    months: [month('2025-03', { measured_events: 0, measured_ms: 0 })],
  });
  expect(
    await screen.findByText('Showing the latest 240 months.'),
  ).toBeInTheDocument();
  expect(screen.getByText(/measured time unknown/)).toBeInTheDocument();
  cleanup();
  mount(vi.fn(), { ...timeline, months: [] });
  expect(
    await screen.findByText('No listening in this selection.'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: '2025' }),
  ).not.toBeInTheDocument();
});

it('names each run of months under the timeline, without text on the pictures', async () => {
  mount();
  expect(
    await screen.findByRole('heading', { name: 'Who led each month' }),
  ).toBeInTheDocument();
  const year = (name: string) =>
    screen.getByRole('heading', { name }).closest('section')!;
  const bands = (name: string) =>
    [...year(name).querySelectorAll<HTMLElement>('.home-reign')].map((band) => [
      band.textContent,
      band.style.gridColumn,
    ]);
  // The recorded gap in December ends the run: January starts a new band.
  expect(bands('2024')).toEqual([['ALPHA', '11 / span 1']]);
  expect(bands('2025')).toEqual([
    ['ALPHA', '1 / span 1'],
    ['GAMMA', '2 / span 1'],
  ]);
  // Month and share sit in their own line under the picture.
  const tile = screen.getByRole('button', { name: /^February 2025/ });
  expect(tile.querySelector('.home-tile-frame')!.textContent).toBe('GA');
  expect(tile.querySelector('.home-tile-edge')).toHaveTextContent('Feb60%');
});
