import { afterEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { Brand } from '../../src/components/Brand';
import { defaultSection, navigation } from '../../src/navigation';
import { ReadOnlyContext } from '../../src/read-only';
import type { HomeMonth, HomeTimeline } from '../../src/shared/home-timeline';
import { mountApp } from './fixtures/app-harness';
import { homeReply } from './fixtures/home-panels';
import {
  leader,
  month as baseMonth,
  summary as baseSummary,
  timeline as makeTimeline,
} from './fixtures/home-timeline';
import { report } from './fixtures/report';

const monthEntry = (m: string, extra: Partial<HomeMonth> = {}): HomeMonth =>
  baseMonth(m, {
    songs: [
      {
        key: 's1',
        name: 'Song one',
        artist: 'ALPHA',
        events: 7,
        measured_ms: 0,
      },
    ],
    ...extra,
  });

const fullTimeline: HomeTimeline = makeTimeline(
  [
    monthEntry('2024-11', { partial: true }),
    monthEntry('2024-12', {
      events: 0,
      leaders: [],
      songs: [],
      active_days: 0,
      supported: false,
    }),
    monthEntry('2025-01', { supported: false, events: 12 }),
    monthEntry('2025-02', {
      partial: true,
      leaders: [leader('gamma', 9, 0.6)],
    }),
  ],
  {
    from: '2024-11-03',
    to: '2025-02-14',
    summary: baseSummary({
      events: 112,
      measured_ms: 7200000,
      measured_events: 112,
      active_days: 18,
      months: 3,
      leaders: [leader('alpha', 40, 40 / 112), leader('beta', 30, 30 / 112)],
      songs: [
        {
          key: 's1',
          name: 'Song one',
          artist: 'ALPHA',
          events: 14,
          measured_ms: 0,
        },
      ],
    }),
  },
);

const timeline2024: HomeTimeline = {
  ...fullTimeline,
  period: { from: '2024-01-01', to: '2024-12-31' },
  from: '2024-11-03',
  to: '2024-11-30',
  summary: {
    ...fullTimeline.summary,
    events: 50,
    months: 1,
  },
  months: [
    monthEntry('2024-11', { partial: true }),
    monthEntry('2024-12', {
      events: 0,
      leaders: [],
      songs: [],
      active_days: 0,
      supported: false,
    }),
  ],
};

function mockWorkspaceApi() {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url === '/api/session')
        return new Response(JSON.stringify({ authenticated: true }));
      if (url.includes('/analytics/revision'))
        return new Response(
          JSON.stringify({
            revision: 1,
            first_day: '2024-11-03',
            last_day: '2025-02-14',
          }),
        );
      if (url.startsWith('/api/home-timeline')) {
        const params = new URLSearchParams(url.split('?')[1]);
        const body =
          params.get('range') === 'custom' &&
          params.get('from') === '2024-01-01' &&
          params.get('to') === '2024-12-31'
            ? timeline2024
            : fullTimeline;
        return new Response(JSON.stringify(body));
      }
      if (url.startsWith('/api/listening-stories'))
        return new Response(
          JSON.stringify({
            revision: '1:1',
            period: { from: null, to: null },
            months: [
              {
                month: '2025-02',
                events: 50,
                measured_ms: 3600000,
                measured_events: 50,
                active_days: 9,
                top_artists: [],
                top_tracks: [],
                top_albums: [],
              },
            ],
            media: {},
          }),
        );
      if (url.startsWith('/api/rankings'))
        return new Response(
          JSON.stringify({
            kind: 'tracks',
            total: 0,
            offset: 0,
            limit: 50,
            items: [],
          }),
        );
      if (url.startsWith('/api/report'))
        return new Response(JSON.stringify(report));
      return homeReply(url, { timeline: fullTimeline });
    }),
  );
  return calls;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

/**
 * Records whether each click reaching the document was already handled, then
 * cancels it so jsdom does not try to follow the link.
 */
function watchClicks() {
  const handled: boolean[] = [];
  const watch = (event: MouseEvent) => {
    handled.push(event.defaultPrevented);
    event.preventDefault();
  };
  document.addEventListener('click', watch);
  return {
    handled,
    stop: () => document.removeEventListener('click', watch),
  };
}

it('intercepts unmodified primary clicks on Brand and bypasses modified or non-primary clicks', async () => {
  const user = userEvent.setup();
  const onNavigate = vi.fn();
  render(<Brand onNavigate={onNavigate} />);
  const link = screen.getByRole('link', { name: 'Music Stats' });
  expect(link).toHaveAttribute('href', '/');
  const clicks = watchClicks();

  // Unmodified primary click is handled by SPA navigation.
  await user.click(link);
  expect(clicks.handled).toEqual([true]);
  expect(onNavigate).toHaveBeenCalledTimes(1);

  // Modifier keys leave the click to the browser (new tab, window, download).
  for (const key of ['Control', 'Meta', 'Shift', 'Alt']) {
    await user.keyboard(`{${key}>}`);
    await user.click(link);
    await user.keyboard(`{/${key}}`);
  }
  expect(clicks.handled).toEqual([true, false, false, false, false]);

  // A middle click is the browser's own (auxclick, not click): Brand never
  // sees it as navigation.
  await user.pointer({ keys: '[MouseMiddle]', target: link });
  expect(onNavigate).toHaveBeenCalledTimes(1);
  clicks.stop();
});

it('preserves native anchor behavior when Brand has no handler and renders a span in read-only mode', async () => {
  const user = userEvent.setup();
  const { rerender } = render(<Brand />);
  const link = screen.getByRole('link', { name: 'Music Stats' });
  const clicks = watchClicks();
  await user.click(link);
  expect(clicks.handled).toEqual([false]);
  clicks.stop();

  rerender(
    <ReadOnlyContext value={{}}>
      <Brand onNavigate={vi.fn()} />
    </ReadOnlyContext>,
  );
  expect(screen.queryByRole('link', { name: 'Music Stats' })).toBeNull();
  const mark = screen.getByText('Music Stats');
  expect(mark.tagName).toBe('SPAN');
});

it('routes Brand clicks from Favorites back to Home without reloading, keeping filters and cached timeline data', async () => {
  const user = userEvent.setup();
  const calls = mockWorkspaceApi();
  mountApp();

  // Wait for Home to load and cache its timeline.
  await screen.findByRole('region', { name: 'All history' });
  const initialTimelineCalls = calls.filter((u) =>
    u.startsWith('/api/home-timeline'),
  ).length;
  expect(initialTimelineCalls).toBe(1);

  // Switch to Favorites and apply period, content, and count filters.
  const nav = screen.getByRole('navigation', { name: 'Main navigation' });
  await user.click(within(nav).getByRole('link', { name: 'Favorites' }));
  expect(window.location.search).toBe('?tab=favorites&section=top');

  const toggle = screen.getByRole('button', { name: /^Period and filters/ });
  await user.click(toggle);
  const yearSelect = screen.getByRole('combobox', { name: 'Calendar year' });
  await waitFor(() => expect(yearSelect).toBeEnabled());
  await user.selectOptions(yearSelect, '2024');
  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Content' }),
    'all',
  );
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Count' }),
    '30000',
  );

  await waitFor(() =>
    expect(
      calls.some(
        (u) =>
          u.startsWith('/api/rankings?') &&
          u.includes('from=2024-01-01') &&
          u.includes('content=all') &&
          u.includes('minimum_ms=30000'),
      ),
    ).toBe(true),
  );

  // Click the Music Stats brand link to return to Home via SPA navigation.
  const pushSpy = vi.spyOn(history, 'pushState');
  const brand = screen.getByRole('link', { name: 'Music Stats' });
  await user.click(brand);

  expect(pushSpy).toHaveBeenCalledWith(
    null,
    '',
    '?tab=home&range=custom&from=2024-01-01&to=2024-12-31&content=all&minimum_ms=30000',
  );
  expect(window.location.search).toBe(
    '?tab=home&range=custom&from=2024-01-01&to=2024-12-31&content=all&minimum_ms=30000',
  );

  // Active period, content, and count filters stay intact on Home.
  await screen.findByRole('heading', { name: 'Now playing · 2024' });
  expect(
    calls.some(
      (u) =>
        u.startsWith('/api/home-timeline?') &&
        u.includes('from=2024-01-01') &&
        u.includes('content=all') &&
        u.includes('minimum_ms=30000'),
    ),
  ).toBe(true);

  // Switching to Favorites and back via Brand reuses the cached filtered timeline query.
  const filteredTimelineCalls = () =>
    calls.filter(
      (u) =>
        u.startsWith('/api/home-timeline?') &&
        u.includes('range=custom') &&
        u.includes('from=2024-01-01') &&
        u.includes('content=all') &&
        u.includes('minimum_ms=30000'),
    ).length;
  expect(filteredTimelineCalls()).toBe(1);
  await user.click(within(nav).getByRole('link', { name: 'Favorites' }));
  await user.click(screen.getByRole('link', { name: 'Music Stats' }));
  await screen.findByRole('heading', { name: 'Now playing · 2024' });
  expect(filteredTimelineCalls()).toBe(1);
});

it('syncs selected month to URL with replaceState and restores it on browser Back from Stories', async () => {
  const user = userEvent.setup();
  mockWorkspaceApi();
  mountApp();

  await screen.findByRole('region', { name: 'All history' });
  const strip = () =>
    screen.getByRole('region', { name: 'Who led each month' });

  const pushSpy = vi.spyOn(history, 'pushState');
  const replaceSpy = vi.spyOn(history, 'replaceState');

  // Scrubbing across multiple months replaces the current entry instead of pushing.
  await user.click(
    within(strip()).getByRole('button', { name: /November 2024: ALPHA/ }),
  );
  expect(window.location.search).toBe('?tab=home&month=2024-11');

  await user.click(
    within(strip()).getByRole('button', { name: /February 2025: GAMMA/ }),
  );
  expect(window.location.search).toBe('?tab=home&month=2025-02');
  expect(pushSpy).not.toHaveBeenCalled();
  expect(replaceSpy).toHaveBeenCalledWith(null, '', '?tab=home&month=2024-11');
  expect(replaceSpy).toHaveBeenCalledWith(null, '', '?tab=home&month=2025-02');

  // Opening Stories pushes a new history entry.
  const detail = screen.getByRole('region', { name: 'February 2025' });
  await user.click(
    within(detail).getByRole('button', { name: /Play as story/ }),
  );
  expect(pushSpy).toHaveBeenCalledWith(
    null,
    '',
    '?tab=explore&section=stories&month=2025-02',
  );
  expect(window.location.search).toBe(
    '?tab=explore&section=stories&month=2025-02',
  );

  // Browser Back restores Home with February 2025 selected on deck and detail.
  await act(async () => history.back());
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=home&month=2025-02'),
  );
  expect(
    await screen.findByRole('region', { name: 'February 2025' }),
  ).toBeInTheDocument();
  expect(
    within(strip()).getByRole('button', { name: /February 2025: GAMMA/ }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Returning to the full summary clears ?month via replaceState.
  await user.click(screen.getByRole('button', { name: 'Back to All history' }));
  expect(window.location.search).toBe('?tab=home');
  expect(
    screen.getByRole('region', { name: 'All history' }),
  ).toBeInTheDocument();
});

it('clears stale ?month on period filter change unless a record-wall switch is pending', async () => {
  const user = userEvent.setup();
  mockWorkspaceApi();
  mountApp();

  await screen.findByRole('region', { name: 'All history' });
  const strip = screen.getByRole('region', { name: 'Who led each month' });
  await user.click(
    within(strip).getByRole('button', { name: /February 2025: GAMMA/ }),
  );
  expect(window.location.search).toBe('?tab=home&month=2025-02');

  // Changing the period filter clears the stale month parameter.
  await user.click(screen.getByRole('button', { name: /^Period and filters/ }));
  const yearSelect = screen.getByRole('combobox', { name: 'Calendar year' });
  await waitFor(() => expect(yearSelect).toBeEnabled());
  await user.selectOptions(yearSelect, '2024');

  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=home&range=custom&from=2024-01-01&to=2024-12-31',
    ),
  );
  expect(
    await screen.findByRole('heading', { name: 'Now playing · 2024' }),
  ).toBeInTheDocument();

  // Choosing an out-of-window month on the record wall switches to All history
  // and updates ?month to the chosen month.
  await screen.findByText(/^Every month since/, { selector: 'h2' });
  const wallRegion = screen.getByRole('region', {
    name: /^Every month since/,
  });
  const wallButton = within(wallRegion).getByRole('button', {
    name: /February 2025/,
  });
  await user.click(wallButton);

  await waitFor(() =>
    expect(window.location.search).toBe('?tab=home&month=2025-02'),
  );
  expect(
    await screen.findByRole('region', { name: 'February 2025' }),
  ).toBeInTheDocument();
});

it.each([
  ['/?tab=home&month=1999-01', 'out-of-range'],
  ['/?tab=home&month=2024-12', 'zero-event'],
  ['/?tab=home&month=not-a-month', 'malformed'],
])('falls back cleanly to Home summary for %s (%s month)', async (url) => {
  history.replaceState(null, '', url);
  mockWorkspaceApi();
  mountApp();

  expect(
    await screen.findByRole('region', { name: 'All history' }),
  ).toBeInTheDocument();
  await waitFor(() => expect(window.location.search).toBe('?tab=home'));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Music Stats' })).toBeInTheDocument();
});

it('renders Main navigation and SectionRail as canonical filtered anchors and bypasses modified or middle clicks', async () => {
  const user = userEvent.setup();
  history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&range=6m&content=podcast&minimum_ms=30000',
  );
  mockWorkspaceApi();
  mountApp();

  await screen.findByRole('heading', { level: 1, name: 'Top lists' });

  const filterSuffix = '&range=6m&content=podcast&minimum_ms=30000';
  const nav = screen.getByRole('navigation', { name: 'Main navigation' });
  const navLinks = within(nav).getAllByRole('link');
  expect(navLinks).toHaveLength(navigation.length);

  for (const dest of navigation) {
    const link = within(nav).getByRole('link', { name: dest.label });
    const expectedSection = defaultSection[dest.id]
      ? `&section=${defaultSection[dest.id]}`
      : '';
    expect(link).toHaveClass('ui-tab', 'app-nav-item');
    expect(link).toHaveAttribute(
      'href',
      `?tab=${dest.id}${expectedSection}${filterSuffix}`,
    );
    if (dest.id === 'favorites') {
      expect(link).toHaveAttribute('aria-current', 'page');
    } else {
      expect(link).not.toHaveAttribute('aria-current');
    }
  }

  // Modified and middle clicks on Main navigation links bypass preventDefault and leave route unchanged.
  const searchBeforeModifiedClicks = window.location.search;
  const exploreLink = within(nav).getByRole('link', { name: 'Explore' });
  const pushSpy = vi.spyOn(history, 'pushState');
  const clicks = watchClicks();
  for (const key of ['Control', 'Meta', 'Shift', 'Alt']) {
    await user.keyboard(`{${key}>}`);
    await user.click(exploreLink);
    await user.keyboard(`{/${key}}`);
  }
  await user.pointer({ keys: '[MouseMiddle]', target: exploreLink });
  expect(clicks.handled).toEqual([false, false, false, false]);
  expect(pushSpy).not.toHaveBeenCalled();
  expect(window.location.search).toBe(searchBeforeModifiedClicks);
  clicks.stop();

  // Verify every nested section across all destinations renders an anchor with filters encoded.
  let totalSections = 0;
  for (const dest of navigation) {
    if (dest.sections.length === 0) continue;
    await user.click(within(nav).getByRole('link', { name: dest.label }));
    const rail = await screen.findByRole('navigation', {
      name: `${dest.label} sections`,
    });
    const sectionLinks = within(rail).getAllByRole('link');
    expect(sectionLinks).toHaveLength(dest.sections.length);
    for (const sec of dest.sections) {
      const link = within(rail).getByRole('link', { name: sec.label });
      expect(link).toHaveClass('app-section');
      expect(link).toHaveAttribute(
        'href',
        `?tab=${dest.id}&section=${sec.id}${filterSuffix}`,
      );
      totalSections += 1;
    }
  }
  expect(totalSections).toBe(21);
});
