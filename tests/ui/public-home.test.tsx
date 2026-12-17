import { StrictMode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { PublicHome } from '../../src/components/public/PublicHome';
import { createPublicClient } from '../../src/components/public/public-client';
import { renderPublicHome } from '../../src/entry-server';
import type { HomeMonth } from '../../src/shared/home-timeline';
import type { PublicHomeBootstrap } from '../../src/shared/public-page';
import { oneMonthTimeline } from './fixtures/home-panels';

const timezone = 'America/Argentina/Buenos_Aires';
const leader = (key: string, name: string, events: number, share: number) => ({
  key,
  name,
  events,
  measured_ms: 3600000,
  share,
  time_share: share,
});
const month = (m: string, key: string, name: string): HomeMonth => ({
  month: m,
  events: 50,
  measured_ms: 3600000,
  measured_events: 50,
  active_days: 9,
  partial: false,
  supported: true,
  leaders: [leader(key, name, 30, 0.6), leader('other', 'Other Act', 20, 0.4)],
  songs: [
    {
      key: 'song',
      name: 'A Song',
      artist: name,
      events: 12,
      measured_ms: 0,
      share: 0.2,
      time_share: 0,
    },
  ],
  albums: [],
});
const base = Object.fromEntries(
  Object.entries(oneMonthTimeline).filter(([key]) => key !== 'revision'),
) as Omit<typeof oneMonthTimeline, 'revision'>;
const initial: PublicHomeBootstrap = {
  timezone,
  built_at: '2026-12-15T06:30:00.000Z',
  timeline: {
    ...base,
    from: '2025-01-01',
    to: '2025-03-28',
    summary: {
      ...base.summary,
      events: 150,
      months: 3,
      leaders: [
        leader('alpha', 'Alpha Band', 60, 0.4),
        leader('beta', 'Beta Duo', 50, 0.33),
      ],
    },
    months: [
      month('2025-01', 'alpha', 'Alpha Band'),
      month('2025-02', 'beta', 'Beta Duo'),
      month('2025-03', 'gamma', 'Gamma Trio'),
    ],
  },
  frames: {
    frames: {
      'artist:alpha': { style: 'Bare', mat: 'Ivory', size: 28, pad: 7 },
    },
  },
};

const fetchSpy = vi.fn(() => {
  throw new Error('The public page made a request.');
});
beforeEach(() => {
  vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  fetchSpy.mockClear();
  localStorage.clear();
  sessionStorage.setItem('spotystats-moment:home', '1');
  delete document.documentElement.dataset.theme;
});

function mount(data = initial) {
  const client = createPublicClient(data);
  const view = render(
    <QueryClientProvider client={client}>
      <PublicHome initial={data} />
    </QueryClientProvider>,
  );
  return { client, ...view };
}
const deck = () => document.querySelector<HTMLElement>('.home-deck')!;
const findWall = () =>
  screen.findByRole('region', { name: /^Every month since/ });

it('renders the deck, the waveform and the record wall from the embedded copy with no request', async () => {
  mount();
  expect(deck()).toHaveTextContent('Alpha Band');
  expect(document.querySelector('.home-wave')).not.toBeNull();
  const wall = await findWall();
  expect(
    within(wall).getByRole('button', { name: /^March 2025/ }),
  ).toBeInTheDocument();
  expect(fetchSpy).not.toHaveBeenCalled();
});

it('a visitor steps to an earlier month and back', async () => {
  const user = userEvent.setup();
  mount();
  await user.click(
    within(deck()).getByRole('button', { name: 'Latest month' }),
  );
  expect(deck()).toHaveTextContent('Gamma Trio');
  await user.click(
    within(deck()).getByRole('button', { name: 'Earlier month' }),
  );
  expect(deck()).toHaveTextContent('Beta Duo');
  await user.click(within(deck()).getByRole('button', { name: 'Later month' }));
  expect(deck()).toHaveTextContent('Gamma Trio');
  await user.click(
    within(deck()).getByRole('button', { name: /^Back to All history/ }),
  );
  expect(deck()).toHaveTextContent('Alpha Band');
  expect(fetchSpy).not.toHaveBeenCalled();
});

it('a visitor opens a month from the record wall', async () => {
  const user = userEvent.setup();
  mount();
  const wall = await findWall();
  await user.click(
    within(wall).getByRole('button', { name: /^February 2025/ }),
  );
  expect(
    screen.getByRole('heading', { name: /On the deck · February 2025/ }),
  ).toBeInTheDocument();
  expect(deck()).toHaveTextContent('Beta Duo');
  expect(fetchSpy).not.toHaveBeenCalled();
});

it('a visitor pauses motion', async () => {
  const user = userEvent.setup();
  mount();
  const home = document.querySelector<HTMLElement>('.home')!;
  const pause = within(deck()).getByRole('button', { name: 'Pause motion' });
  await user.click(pause);
  expect(home).toHaveAttribute('data-paused');
  expect(pause).toHaveAccessibleName('Play motion');
  expect(fetchSpy).not.toHaveBeenCalled();
});

it('the theme switch changes the theme and stores it in this browser only', async () => {
  const user = userEvent.setup();
  mount();
  const toggle = screen.getByRole('switch', { name: 'Dark mode' });
  expect(document.documentElement.dataset.theme).toBe('dark');
  await user.click(toggle);
  expect(document.documentElement.dataset.theme).toBe('light');
  expect(localStorage.getItem('spotystats-theme')).toBe('light');
  expect(fetchSpy).not.toHaveBeenCalled();
});

it('no private control is present', async () => {
  const user = userEvent.setup();
  mount();
  await findWall();
  await user.click(
    within(deck()).getByRole('button', { name: 'Latest month' }),
  );
  expect(screen.queryByRole('button', { name: 'Play as story' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Save card' })).toBeInTheDocument();
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(document.querySelectorAll('a[href^="/"]')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: /period|range/i })).toBeNull();
  expect(
    screen.queryByRole('button', { name: /sign in|sign out/i }),
  ).toBeNull();
  expect(document.querySelector('form, input[type="password"]')).toBeNull();
  expect(screen.queryByRole('button', { name: /Frame art|Cancel/ })).toBeNull();
  expect(screen.queryByText('Open your data')).toBeNull();
  expect(screen.queryByText(/week’s favorite|on repeat/i)).toBeNull();
  expect(
    screen.queryByRole('region', { name: 'Your life chapters' }),
  ).toBeNull();
  expect(screen.queryByRole('button', { name: /View artist/ })).toBeNull();
  expect(document.querySelector('dialog')).toBeNull();
  expect(fetchSpy).not.toHaveBeenCalled();
});

it('names that open details on the owner’s Home are plain text', () => {
  mount();
  const name = deck().querySelector('.home-deck-name')!;
  expect(name).toHaveTextContent('Alpha Band');
  expect(name.closest('button')).toBeNull();
  const queued = screen.getByText('Beta Duo', { selector: '.home-card-title' });
  expect(queued.closest('button')).toBeNull();
  expect(
    document.querySelectorAll('.home-queue button, .home-songs button'),
  ).toHaveLength(0);
});

it('shows "Updated" with the build date', () => {
  mount();
  expect(screen.getByText(/^Updated/)).toHaveTextContent(
    'Updated December 15, 2026',
  );
});

it('an owner frame from the copy is applied to the leader’s picture', () => {
  mount();
  expect(deck().querySelector('.artist-art')).toHaveAttribute(
    'data-finish',
    'Bare',
  );
  expect(fetchSpy).not.toHaveBeenCalled();
});

it('server and client markup agree', () => {
  const container = document.body.appendChild(document.createElement('div'));
  container.innerHTML = renderPublicHome(initial);
  const server = container.querySelector('.home-deck');
  expect(server).toHaveTextContent('Alpha Band');
  const client = createPublicClient(initial);
  const onRecoverableError = vi.fn();
  const error = vi.spyOn(console, 'error');
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <PublicHome initial={initial} />
      </QueryClientProvider>
    </StrictMode>,
    { container, hydrate: true, onRecoverableError },
  );
  expect(container.querySelector('.home-deck')).toBe(server);
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
  client.clear();
});

it('never opens the device frame store', async () => {
  const open = vi.fn();
  vi.stubGlobal('indexedDB', { open });
  try {
    mount();
    await findWall();
    expect(open).not.toHaveBeenCalled();
    expect(deck().querySelector('.artist-art')).toHaveAttribute(
      'data-finish',
      'Bare',
    );
  } finally {
    vi.unstubAllGlobals();
  }
});

it('a drag on the public timeline browses months and never picks a period', async () => {
  const user = userEvent.setup();
  mount();
  const months = within(
    screen.getByRole('region', { name: 'Who led each month' }),
  ).getByRole('group');
  vi.spyOn(months, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 400,
  } as DOMRect);
  await user.pointer([
    { keys: '[MouseLeft>]', target: months, coords: { clientX: 390 } },
    { coords: { clientX: 10 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(deck()).toHaveTextContent('January 2025');
  expect(document.querySelector('.kit-wave-span')).toBeNull();
  expect(document.body).not.toHaveTextContent(/Drag across months/);
  expect(
    screen.queryByRole('button', { name: /^Back to (?!All history)/ }),
  ).not.toBeInTheDocument();
  expect(fetchSpy).not.toHaveBeenCalled();
});

it('renders a skip link and a single top-level h1 before h2 headings', async () => {
  mount();
  await findWall();
  const skip = screen.getByRole('link', { name: 'Skip to content' });
  expect(skip).toHaveClass('skip-link');
  expect(skip).toHaveAttribute('href', '#main-content');
  expect(document.getElementById('main-content')).not.toBeNull();

  const h1s = screen.getAllByRole('heading', { level: 1 });
  expect(h1s).toHaveLength(1);
  expect(h1s[0]).toHaveTextContent('Shared listening history');

  const h2s = screen.getAllByRole('heading', { level: 2 });
  expect(h2s.length).toBeGreaterThanOrEqual(2);
  for (const h2 of h2s) {
    expect(
      h1s[0].compareDocumentPosition(h2) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
});

it('uses neutral snapshot copy with no second-person "your" phrasing', async () => {
  mount();
  await findWall();
  expect(deck()).toHaveTextContent(
    'Leading artist, 10 listens ahead of Beta Duo.',
  );
  expect(deck()).toHaveTextContent('of 150 counted listens');
  expect(document.body).toHaveTextContent(
    'This wall always shows the whole shared history.',
  );
  expect(document.body).toHaveTextContent(
    'The records behind the whole shared history',
  );
  expect(document.body).toHaveTextContent('at the pace of the last 3 months');
  expect(document.body).toHaveTextContent(
    'The pace is the average of the last 3 complete months with listening',
  );
  expect(document.body.textContent ?? '').not.toMatch(/\byour\b/i);
});
