import type { ComponentProps, ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { EntityDetailsDialog } from '../../src/components/EntityDetailsDialog';
import type { HomeMonth, HomeTimeline } from '../../src/shared/home-timeline';
import { mountApp } from './fixtures/app-harness';
import { homeReply } from './fixtures/home-panels';
import {
  leader,
  month as baseMonth,
  summary as baseSummary,
  timeline as makeTimeline,
} from './fixtures/home-timeline';

const {
  brandRenderSpy,
  periodControlRenderSpy,
  pageHeadingRenderSpy,
  entityDetailsDialogRenderSpy,
} = vi.hoisted(() => ({
  brandRenderSpy: vi.fn(),
  periodControlRenderSpy: vi.fn(),
  pageHeadingRenderSpy: vi.fn(),
  entityDetailsDialogRenderSpy: vi.fn(),
}));

vi.mock('../../src/components/Brand', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/components/Brand')>();
  return {
    ...actual,
    Brand: (props: Parameters<typeof actual.Brand>[0]) => {
      brandRenderSpy();
      return actual.Brand(props);
    },
  };
});

vi.mock(
  '../../src/components/filters/PeriodControl',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/components/filters/PeriodControl')
      >();
    return {
      ...actual,
      PeriodControl: (props: Parameters<typeof actual.PeriodControl>[0]) => {
        periodControlRenderSpy();
        return actual.PeriodControl(props);
      },
    };
  },
);

vi.mock('../../src/components/ui', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../../src/components/ui')>();
  return {
    ...actual,
    PageHeading: (props: Parameters<typeof actual.PageHeading>[0]) => {
      pageHeadingRenderSpy();
      return actual.PageHeading(props);
    },
  };
});

vi.mock('../../src/components/EntityDetailsDialog', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/EntityDetailsDialog')
    >();
  const ActualDialog = actual.EntityDetailsDialog;
  type DialogProps = ComponentProps<typeof ActualDialog>;

  // Instrument the real component without adding another React.memo wrapper:
  // if production exports a memoized component, wrap its inner `type` while
  // keeping its exact comparator; if memoization is removed, wrap the plain
  // function directly so closed-dialog re-renders are immediately detected.
  if (
    typeof ActualDialog === 'object' &&
    ActualDialog !== null &&
    'type' in ActualDialog &&
    typeof ActualDialog.type === 'function'
  ) {
    const ActualImpl = ActualDialog.type as (props: DialogProps) => ReactNode;
    return {
      ...actual,
      EntityDetailsDialog: {
        ...ActualDialog,
        type: function InstrumentedEntityDetailsDialog(props: DialogProps) {
          entityDetailsDialogRenderSpy(props.detail);
          return ActualImpl(props);
        },
      },
    };
  }

  const ActualFn = ActualDialog as unknown as (props: DialogProps) => ReactNode;
  return {
    ...actual,
    EntityDetailsDialog: function InstrumentedEntityDetailsDialog(
      props: DialogProps,
    ) {
      entityDetailsDialogRenderSpy(props.detail);
      return ActualFn(props);
    },
  };
});

function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (let [y, m] = from.split('-').map(Number); ; m++) {
    if (m > 12) [y, m] = [y + 1, 1];
    const next = `${y}-${String(m).padStart(2, '0')}`;
    if (next > to) return months;
    months.push(next);
  }
}

const ARTISTS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'] as const;

const ARCHIVE_240: HomeTimeline = (() => {
  const monthKeys = monthsBetween('2006-01', '2025-12');
  const months: HomeMonth[] = monthKeys.map((m, idx) => {
    const artist = ARTISTS[idx % ARTISTS.length];
    const events = 25 + (idx % 12) * 4;
    return baseMonth(m, {
      events,
      measured_ms: events * 180000,
      measured_events: events,
      leaders: [leader(artist, Math.round(events * 0.5), 0.5)],
      songs: [
        {
          key: `song-${artist}`,
          name: `Song by ${artist.toUpperCase()}`,
          artist: artist.toUpperCase(),
          events: 8,
          measured_ms: 8 * 180000,
        },
      ],
    });
  });
  const totalEvents = months.reduce((sum, m) => sum + m.events, 0);
  return makeTimeline(months, {
    from: '2006-01-01',
    to: '2025-12-28',
    summary: baseSummary({
      events: totalEvents,
      measured_ms: totalEvents * 180000,
      measured_events: totalEvents,
      active_days: 3000,
      months: months.length,
      leaders: [
        leader('alpha', Math.round(totalEvents / 4), 0.25),
        leader('beta', Math.round(totalEvents / 5), 0.2),
      ],
    }),
  });
})();

function mockApi(timeline: HomeTimeline) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/session')
        return new Response(JSON.stringify({ authenticated: true }));
      if (url.includes('/analytics/revision'))
        return new Response(
          JSON.stringify({
            revision: 1,
            first_day: timeline.from,
            last_day: timeline.to,
          }),
        );
      if (url.startsWith('/api/home-timeline'))
        return new Response(JSON.stringify(timeline));
      if (url.startsWith('/api/entity-details'))
        return new Response(
          JSON.stringify({
            kind: 'artist',
            key: 'alpha',
            name: 'ALPHA',
            summary: {
              events: 100,
              measured_ms: 18000000,
              measured_events: 100,
              first: '2006-01-01T00:00:00Z',
              last: '2025-12-28T00:00:00Z',
            },
            timeline: [],
            top_tracks: [],
            top_albums: [],
            recent: [],
          }),
        );
      if (url.startsWith('/api/journeys'))
        return new Response(
          JSON.stringify({
            artists: [{ key: 'alpha', name: 'ALPHA', events: 100 }],
            selected: {
              key: 'alpha',
              name: 'ALPHA',
              first: '2006-01-01',
              last: '2025-12-28',
              events: 100,
              measured_ms: 18000000,
              measured_events: 100,
              active_months: 40,
              peak_month: '2025-12',
              peak_events: 40,
              months: [],
              top_tracks: [],
              top_albums: [],
              milestones: [],
            },
          }),
        );
      return homeReply(url, { timeline });
    }),
  );
}

function clearRenderSpies() {
  brandRenderSpy.mockClear();
  periodControlRenderSpy.mockClear();
  pageHeadingRenderSpy.mockClear();
  entityDetailsDialogRenderSpy.mockClear();
}

afterEach(() => {
  cleanup();
  clearRenderSpies();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
  // @ts-expect-error jsdom has no scrollIntoView of its own to restore.
  delete Element.prototype.scrollIntoView;
});

it('scrubs a 240-month Home archive with zero shell, header, or closed dialog re-renders', async () => {
  mockApi(ARCHIVE_240);
  const { client } = mountApp();

  await screen.findByRole('region', { name: 'All history' });
  await screen.findByText(/^Every month since 2006/, { selector: 'h2' });
  await waitFor(() => expect(client.isFetching()).toBe(0));

  const pushSpy = vi.spyOn(history, 'pushState');
  const replaceSpy = vi.spyOn(history, 'replaceState');
  clearRenderSpies();

  const scrubber = screen.getByRole('region', { name: 'Who led each month' });
  const wall = screen.getByRole('region', { name: /^Every month since 2006/ });

  // 1. Click a timeline bar.
  const decBar = within(scrubber).getByRole('button', {
    name: /December 2025/,
  });
  fireEvent.click(decBar);
  expect(window.location.search).toBe('?tab=home&month=2025-12');

  // 2. Keyboard arrow step.
  fireEvent.keyDown(decBar, { key: 'ArrowLeft' });
  expect(window.location.search).toBe('?tab=home&month=2025-11');

  // 3. Deck transport button ("Earlier month").
  fireEvent.click(screen.getByRole('button', { name: 'Earlier month' }));
  expect(window.location.search).toBe('?tab=home&month=2025-10');

  // 4. Record wall tile click.
  fireEvent.click(within(wall).getByRole('button', { name: /August 2025/ }));
  expect(window.location.search).toBe('?tab=home&month=2025-08');

  // 5. Reset to All history.
  fireEvent.click(screen.getByRole('button', { name: 'Back to All history' }));
  expect(window.location.search).toBe('?tab=home');

  // Zero shell, nav/header, period selector, page heading, or closed dialog re-renders.
  expect(brandRenderSpy).not.toHaveBeenCalled();
  expect(periodControlRenderSpy).not.toHaveBeenCalled();
  expect(pageHeadingRenderSpy).not.toHaveBeenCalled();
  expect(entityDetailsDialogRenderSpy).not.toHaveBeenCalled();

  // All updates replaced the current history entry without pushing.
  expect(pushSpy).not.toHaveBeenCalled();
  expect(replaceSpy).toHaveBeenCalledWith(null, '', '?tab=home&month=2025-12');
  expect(replaceSpy).toHaveBeenCalledWith(null, '', '?tab=home&month=2025-11');
  expect(replaceSpy).toHaveBeenCalledWith(null, '', '?tab=home&month=2025-10');
  expect(replaceSpy).toHaveBeenCalledWith(null, '', '?tab=home&month=2025-08');
  expect(replaceSpy).toHaveBeenCalledWith(null, '', '?tab=home');
});

it('resets Home to All history when clicking Home nav or Brand after scrubbing and restores on Back', async () => {
  const user = userEvent.setup();
  mockApi(ARCHIVE_240);
  const { client } = mountApp();

  await screen.findByRole('region', { name: 'All history' });
  await waitFor(() => expect(client.isFetching()).toBe(0));

  const scrubber = screen.getByRole('region', { name: 'Who led each month' });
  await user.click(
    within(scrubber).getByRole('button', { name: /December 2025/ }),
  );
  expect(window.location.search).toBe('?tab=home&month=2025-12');
  expect(
    screen.getByRole('region', { name: 'December 2025' }),
  ).toBeInTheDocument();

  // Clicking the top-level Home nav button returns to All history and pushes '?tab=home'.
  const nav = screen.getByRole('navigation', { name: 'Main navigation' });
  await user.click(within(nav).getByRole('button', { name: 'Home' }));
  expect(window.location.search).toBe('?tab=home');
  expect(
    screen.getByRole('region', { name: 'All history' }),
  ).toBeInTheDocument();

  // Browser Back restores the scrubbed month.
  await act(async () => history.back());
  await waitFor(() =>
    expect(window.location.search).toBe('?tab=home&month=2025-12'),
  );
  expect(
    await screen.findByRole('region', { name: 'December 2025' }),
  ).toBeInTheDocument();
});

it('starts a Discovery Journey from an artist details dialog on Home and returns cleanly to Home', async () => {
  const user = userEvent.setup();
  mockApi(ARCHIVE_240);
  const { client } = mountApp();

  await screen.findByRole('region', { name: 'All history' });
  await waitFor(() => expect(client.isFetching()).toBe(0));

  // Open artist details from the Home deck leader.
  const deck = screen.getByRole('region', { name: 'All history' });
  await user.click(within(deck).getByRole('button', { name: 'ALPHA' }));

  const dialog = await screen.findByRole('dialog', { name: 'ALPHA' });
  await user.click(
    within(dialog).getByRole('button', { name: 'Discovery journey' }),
  );

  // Navigates to Explore -> Discovery journeys with a working return control to Home.
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=explore&section=journeys&artist=alpha',
    ),
  );
  const backToHome = await screen.findByRole('button', {
    name: /Back to Home/,
  });
  await user.click(backToHome);

  await waitFor(() => expect(window.location.search).toBe('?tab=home'));
  expect(
    await screen.findByRole('region', { name: 'All history' }),
  ).toBeInTheDocument();
});

it('preserves the scrubbed month across session expiration and sign-in, then clears it on period change', async () => {
  const user = userEvent.setup();
  let authenticated = true;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session') {
        if (init?.method === 'POST') {
          authenticated = true;
          return new Response(
            JSON.stringify({ authenticated: true, password_required: true }),
          );
        }
        return new Response(
          JSON.stringify({ authenticated, password_required: true }),
        );
      }
      if (!authenticated) {
        return new Response(
          JSON.stringify({ error: 'Sign in to your archive.' }),
          { status: 401 },
        );
      }
      if (url.includes('/analytics/revision'))
        return new Response(
          JSON.stringify({
            revision: 1,
            first_day: ARCHIVE_240.from,
            last_day: ARCHIVE_240.to,
          }),
        );
      if (url.startsWith('/api/home-timeline'))
        return new Response(JSON.stringify(ARCHIVE_240));
      return homeReply(url, { timeline: ARCHIVE_240 });
    }),
  );

  const { client } = mountApp();
  await screen.findByRole('region', { name: 'All history' });
  await waitFor(() => expect(client.isFetching()).toBe(0));

  // Scrub to December 2025 without re-rendering the app shell.
  clearRenderSpies();
  const scrubber = screen.getByRole('region', { name: 'Who led each month' });
  await user.click(
    within(scrubber).getByRole('button', { name: /December 2025/ }),
  );
  expect(window.location.search).toBe('?tab=home&month=2025-12');
  expect(
    screen.getByRole('region', { name: 'December 2025' }),
  ).toBeInTheDocument();
  expect(brandRenderSpy).not.toHaveBeenCalled();
  expect(periodControlRenderSpy).not.toHaveBeenCalled();
  expect(pageHeadingRenderSpy).not.toHaveBeenCalled();

  // Expire the session so Workspace unmounts Home and renders SignIn.
  authenticated = false;
  await act(async () => {
    await client.refetchQueries({ queryKey: ['session'] });
  });
  await screen.findByLabelText('Archive password');
  expect(window.location.search).toBe('?tab=home&month=2025-12');

  // Sign back in so Home remounts without any navigate() or popstate event.
  await user.type(
    screen.getByLabelText('Archive password'),
    'correct-password',
  );
  await user.click(screen.getByRole('button', { name: 'Open archive' }));

  // Remounted Home must read the active month from the URL and match it.
  expect(
    await screen.findByRole('region', { name: 'December 2025' }),
  ).toBeInTheDocument();
  expect(window.location.search).toBe('?tab=home&month=2025-12');

  // Changing the period afterwards must switch to the new period summary and clear ?month=.
  clearRenderSpies();
  await user.click(screen.getByRole('button', { name: /^Period and filters/ }));
  await user.click(screen.getByRole('button', { name: 'Last 12 months' }));

  await waitFor(() =>
    expect(window.location.search).toBe('?tab=home&range=12m'),
  );
  expect(
    await screen.findByRole('region', { name: 'Last 12 months' }),
  ).toBeInTheDocument();
  // Even though Workspace and EntityDetailsProvider re-rendered with the new
  // query, the closed EntityDetailsDialog must skip re-rendering.
  expect(entityDetailsDialogRenderSpy).not.toHaveBeenCalled();
});

it('skips re-rendering a closed EntityDetailsDialog when parent props change', () => {
  const { rerender } = render(
    <EntityDetailsDialog
      detail={null}
      query="timezone=UTC&range=all&content=music&minimum_ms=0"
      timezone="UTC"
      onClose={() => {}}
      onOpenJourney={() => {}}
    />,
  );
  expect(entityDetailsDialogRenderSpy).toHaveBeenCalledTimes(1);

  entityDetailsDialogRenderSpy.mockClear();
  rerender(
    <EntityDetailsDialog
      detail={null}
      query="timezone=UTC&range=12m&content=music&minimum_ms=0"
      timezone="America/New_York"
      onClose={() => {}}
      onOpenJourney={() => {}}
    />,
  );
  expect(entityDetailsDialogRenderSpy).not.toHaveBeenCalled();
});
