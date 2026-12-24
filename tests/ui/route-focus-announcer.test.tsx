import '@testing-library/jest-dom/vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultCoverage, mountApp as renderApp } from './fixtures/app-harness';
import { threeYearCoverage } from './fixtures/explore';
import { homeReply } from './fixtures/home-panels';
import {
  leader,
  month as baseMonth,
  summary as baseSummary,
  timeline as makeTimeline,
} from './fixtures/home-timeline';
import { report } from './fixtures/report';

const sampleTimeline = makeTimeline(
  [
    baseMonth('2025-01', {
      leaders: [leader('alpha', 12, 0.7)],
      songs: [
        {
          key: 's1',
          name: 'Song one',
          artist: 'ALPHA',
          events: 7,
          measured_ms: 0,
        },
      ],
    }),
  ],
  {
    from: '2025-01-01',
    to: '2025-01-31',
    summary: baseSummary({
      events: 12,
      measured_ms: 3600000,
      measured_events: 12,
      active_days: 5,
      months: 1,
      leaders: [leader('alpha', 12, 0.7)],
    }),
  },
);

function mountShell(path = '/') {
  return renderApp({
    path,
    responder: (input) => {
      if (input === '/api/archive') return { coverage: defaultCoverage };
      if (input.startsWith('/api/report'))
        return {
          ...report,
          coverage: { ...report.coverage, ...defaultCoverage },
        };
      if (input.startsWith('/api/rankings'))
        return {
          kind:
            new URLSearchParams(input.split('?')[1]).get('kind') ?? 'tracks',
          total: 0,
          offset: 0,
          limit: 50,
          items: [],
        };
      if (input.startsWith('/api/chapters')) return { chapters: [] };
      if (input.startsWith('/api/explore/coverage')) return threeYearCoverage();
      if (input.startsWith('/api/home-timeline')) return sampleTimeline;
      if (input.startsWith('/api/on-this-day'))
        return {
          day: '06-15',
          years: [],
          total_events: 0,
          measured_ms: 0,
          measured_events: 0,
        };
      if (input.startsWith('/api/milestones'))
        return { milestones: [], upcoming: [], counts: {} };
      if (input.startsWith('/api/compare'))
        return {
          earlier: {
            period: { from: '2024-01-01', to: '2024-12-31' },
            events: 0,
            measured_ms: 0,
            measured_events: 0,
            artists: 0,
            tracks: 0,
            top_artists: [],
            top_tracks: [],
          },
          later: {
            period: { from: '2025-01-01', to: '2025-12-31' },
            events: 0,
            measured_ms: 0,
            measured_events: 0,
            artists: 0,
            tracks: 0,
            top_artists: [],
            top_tracks: [],
          },
          shared_artists: [],
          new_artists: [],
          faded_artists: [],
        };
      if (input.startsWith('/api/habits'))
        return {
          period: { from: '2024-01-01', to: '2026-06-15' },
          by_hour: [],
          by_weekday: [],
          by_hour_weekday: [],
          sessions: { count: 0, median_ms: 0, longest_ms: 0 },
          streaks: { longest_days: 0, current_days: 0 },
        };
      if (input.startsWith('/api/listening-context'))
        return {
          period: { from: '2024-01-01', to: '2026-06-15' },
          total_events: 0,
          platforms: [],
          countries: [],
          reason_start: [],
          reason_end: [],
          shuffle: { on: 0, off: 0, unknown: 0 },
          offline: { on: 0, off: 0, unknown: 0 },
          skipped: { yes: 0, no: 0, unknown: 0 },
        };
      return homeReply(input, { timeline: sampleTimeline });
    },
  });
}

function getRouteAnnouncer(container: HTMLElement): HTMLElement {
  const el = container.querySelector(
    '.app-shell > [role="status"][aria-live="polite"][aria-atomic="true"].sr-only',
  );
  expect(el).not.toBeNull();
  return el as HTMLElement;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});

describe('app shell route focus and live announcer', () => {
  it('leaves focus intact and the route live region empty on initial load', async () => {
    const { container } = mountShell('/?tab=favorites&section=top');
    await screen.findByRole('heading', { level: 1, name: 'Top lists' });

    const main = container.querySelector('#main-content') as HTMLElement;
    expect(main).not.toBeNull();
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).not.toBe(main);

    const announcer = getRouteAnnouncer(container);
    expect(announcer).toBeEmptyDOMElement();
  });

  it('moves focus to #main-content with preventScroll and announces each of the five destinations', async () => {
    const user = userEvent.setup();
    const { container } = mountShell('/');
    await screen.findByRole('heading', { level: 1, name: 'Home' });

    const main = container.querySelector('#main-content') as HTMLElement;
    const announcer = getRouteAnnouncer(container);
    expect(announcer).toBeEmptyDOMElement();

    const focusSpy = vi.spyOn(main, 'focus');
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });

    const expected: Array<[string, string]> = [
      ['Moments', 'Moments · On this day'],
      ['Favorites', 'Favorites · Top lists'],
      ['Explore', 'Explore · Compare eras'],
      ['Your data', 'Your data · Import & backup'],
      ['Home', 'Home'],
    ];

    for (const [linkName, announcement] of expected) {
      focusSpy.mockClear();
      await user.click(within(nav).getByRole('link', { name: linkName }));
      expect(document.activeElement).toBe(main);
      expect(focusSpy).toHaveBeenCalledTimes(1);
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
      expect(announcer).toHaveTextContent(announcement);
    }
  });

  it('moves focus to #main-content instead of the mobile toggle on SectionRail selection, while keeping Escape focus return', async () => {
    const user = userEvent.setup();
    const { container } = mountShell('/?tab=explore&section=chapters');
    await screen.findByRole('heading', { level: 1, name: 'Life chapters' });

    const main = container.querySelector('#main-content') as HTMLElement;
    const announcer = getRouteAnnouncer(container);
    const toggle = screen.getByRole('button', {
      name: 'Explore sections: Life chapters',
    });
    const rail = screen.getByRole('navigation', { name: 'Explore sections' });

    // Open mobile drawer and press Escape: closes drawer and returns focus to toggle without announcing.
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(rail).toHaveAttribute('data-open', 'true');

    await user.keyboard('{Escape}');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(rail).toHaveAttribute('data-open', 'false');
    expect(toggle).toHaveFocus();
    expect(announcer).toBeEmptyDOMElement();

    // Open mobile drawer and re-select the already-active section: closes drawer,
    // returns focus to toggle (so focus is not lost on the hidden link), and emits no announcement.
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(rail).toHaveAttribute('data-open', 'true');
    await user.click(within(rail).getByRole('link', { name: 'Life chapters' }));

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(rail).toHaveAttribute('data-open', 'false');
    expect(toggle).toHaveFocus();
    expect(announcer).toBeEmptyDOMElement();

    // Open mobile drawer and select Habits: closes drawer, focuses #main-content (not toggle), and announces.
    await user.click(toggle);
    expect(rail).toHaveAttribute('data-open', 'true');
    await user.click(within(rail).getByRole('link', { name: 'Habits' }));

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(rail).toHaveAttribute('data-open', 'false');
    expect(document.activeElement).not.toBe(toggle);
    expect(document.activeElement).toBe(main);
    expect(announcer).toHaveTextContent('Explore · Habits');
  });

  it('moves focus and announces on cross-route popstate, but skips same-view popstate', async () => {
    const user = userEvent.setup();
    const { container } = mountShell('/?tab=explore&section=chapters');
    await screen.findByRole('heading', { level: 1, name: 'Life chapters' });

    const main = container.querySelector('#main-content') as HTMLElement;
    const announcer = getRouteAnnouncer(container);
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });

    // Navigate to Favorites -> Top lists.
    await user.click(within(nav).getByRole('link', { name: 'Favorites' }));
    expect(document.activeElement).toBe(main);
    expect(announcer).toHaveTextContent('Favorites · Top lists');

    // Move focus away before simulating browser Back to Explore -> Life chapters.
    const exploreLink = within(nav).getByRole('link', { name: 'Explore' });
    exploreLink.focus();
    expect(document.activeElement).toBe(exploreLink);

    await act(async () => {
      history.back();
    });
    await waitFor(() =>
      expect(window.location.search).toBe('?tab=explore&section=chapters'),
    );
    expect(document.activeElement).toBe(main);
    expect(announcer).toHaveTextContent('Explore · Life chapters');

    // Simulate a same-view popstate (same tab and section, different query param):
    // should not steal focus or change the route announcement.
    const brand = screen.getByRole('link', { name: 'Music Stats' });
    brand.focus();
    const focusSpy = vi.spyOn(main, 'focus');
    await act(async () => {
      history.replaceState(
        null,
        '',
        '/?tab=explore&section=chapters&range=12m',
      );
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(brand);
    expect(announcer).toHaveTextContent('Explore · Life chapters');
  });

  it('moves focus and announces on cross-view in-app jumps like Manage data', async () => {
    const user = userEvent.setup();
    const { container } = mountShell('/?tab=explore&section=chapters');
    const manageButton = await screen.findByRole('button', {
      name: 'Manage data',
    });

    const main = container.querySelector('#main-content') as HTMLElement;
    const announcer = getRouteAnnouncer(container);

    await user.click(manageButton);
    expect(window.location.search).toBe('?tab=data&section=import');
    expect(document.activeElement).toBe(main);
    expect(announcer).toHaveTextContent('Your data · Import & backup');
  });

  it('does not move focus or announce on header filter or ranking kind updates', async () => {
    const user = userEvent.setup();
    const { container } = mountShell('/?tab=favorites&section=top');
    await screen.findByRole('heading', { level: 1, name: 'Top lists' });

    const main = container.querySelector('#main-content') as HTMLElement;
    const announcer = getRouteAnnouncer(container);
    const focusSpy = vi.spyOn(main, 'focus');

    // Change header period and content filters.
    await user.click(
      screen.getByRole('button', { name: /^Period and filters/ }),
    );
    await user.click(screen.getByRole('button', { name: /More filters/ }));
    const contentSelect = screen.getByRole('combobox', { name: 'Content' });
    await user.selectOptions(contentSelect, 'all');

    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(main);
    expect(announcer).toBeEmptyDOMElement();

    // Change ranking kind within Favorites -> Top lists.
    const categoryGroup = await screen.findByRole('group', {
      name: 'Ranking category',
    });
    const artistsButton = within(categoryGroup).getByRole('button', {
      name: 'artists',
    });
    await user.click(artistsButton);
    await waitFor(() =>
      expect(window.location.search).toContain('kind=artists'),
    );

    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(main);
    expect(announcer).toBeEmptyDOMElement();
  });
});
