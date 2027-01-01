import { afterEach, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import App from '../../src/App';
import { Explore } from '../../src/components/Explore';
import { renderWithQuery } from './fixtures/app-harness';
import { report } from './fixtures/report';
import { emptyTimeline } from './fixtures/home-timeline';

function mount(element = <App />) {
  return renderWithQuery(element);
}
function mockArchive() {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(
        JSON.stringify(
          url === '/api/session'
            ? { authenticated: true }
            : url.includes('/analytics/revision')
              ? { revision: 1 }
              : url.startsWith('/api/home-timeline')
                ? emptyTimeline
                : url.startsWith('/api/explore/habits')
                  ? {
                      ...report,
                      summary: { ...report.summary, events: 0 },
                      hours: [],
                      insights: {},
                    }
                  : url.startsWith('/api/rankings')
                    ? {
                        kind: 'artists',
                        total: 0,
                        offset: 0,
                        limit: 50,
                        items: [],
                      }
                    : report,
        ),
      );
    }),
  );
  return calls;
}
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

it('opens on Home with five destinations and no report request', async () => {
  const calls = mockArchive();
  mount();
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Home' }),
  ).toBeInTheDocument();
  const nav = screen.getByRole('navigation', { name: 'Main navigation' });
  expect(
    within(nav)
      .getAllByRole('link')
      .map((b) => b.textContent),
  ).toEqual(['Home', 'Moments', 'Favorites', 'Explore', 'Your data']);
  expect(
    screen.queryByRole('button', { name: 'More sections' }),
  ).not.toBeInTheDocument();
  expect(screen.getByText('01 / 05')).toBeInTheDocument();
  await waitFor(() =>
    expect(calls.some((u) => u.startsWith('/api/home-timeline'))).toBe(true),
  );
  expect(calls.some((u) => u.startsWith('/api/report'))).toBe(false);
  expect(calls.some((u) => u.startsWith('/api/listening-stories'))).toBe(false);
});

it('canonicalizes legacy links and restores sections through history', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '/?tab=rankings&kind=artists');
  mockArchive();
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Top lists' });
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&kind=artists',
  );
  await user.click(
    await screen.findByRole('link', { name: /Weekly favorites/ }),
  );
  expect(window.location.search).toBe('?tab=favorites&section=weekly');
  await act(async () => history.back());
  await waitFor(() =>
    expect(
      within(
        screen.getByRole('navigation', { name: 'Favorites sections' }),
      ).getByRole('link', { name: /Top lists/ }),
    ).toHaveAttribute('aria-current', 'page'),
  );
  expect(document.title).toBe('Music Stats — Favorites · Top lists');
});

it('requests /api/explore/habits on Explore Habits without /api/report', async () => {
  history.replaceState(null, '', '/?tab=insights');
  const calls = mockArchive();
  mount();
  // The old Insights link lands on Explore's Habits section.
  await screen.findByRole('heading', { level: 1, name: 'Habits' });
  await waitFor(() =>
    expect(calls.some((u) => u.startsWith('/api/explore/habits?'))).toBe(true),
  );
  expect(calls.some((u) => u.startsWith('/api/report'))).toBe(false);
});

it('loads Explore tools only when selected and preserves a chapter draft across switches', async () => {
  const user = userEvent.setup();
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(
        JSON.stringify(
          url === '/api/chapters'
            ? { chapters: [] }
            : { earlier: {}, later: {}, leaders: [] },
        ),
      );
    }),
  );
  function ControlledExplore() {
    const [section, setSection] = useState('compare');
    return (
      <>
        <button type="button" onClick={() => setSection('compare')}>
          Compare eras
        </button>
        <button type="button" onClick={() => setSection('chapters')}>
          Life chapters
        </button>
        <Explore
          archive={{ first_day: '2026-09-01', last_day: '2026-09-28' }}
          query="timezone=UTC"
          section={section}
          month=""
          onSection={setSection}
        />
      </>
    );
  }
  mount(<ControlledExplore />);
  await screen.findByText('Artists that changed most');
  // Compare eras fetches /api/chapters for its preset menu, while unselected
  // Explore tools (including Life chapters' eras query) stay unloaded.
  expect(calls.some((url) => url.includes('listening-stories'))).toBe(false);
  expect(
    screen.queryByRole('button', { name: 'Add a chapter' }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Life chapters' }));
  await screen.findByText(/No chapters yet/);
  expect(calls.some((url) => url.includes('listening-stories/eras'))).toBe(
    true,
  );
  await user.click(screen.getByRole('button', { name: 'Add a chapter' }));
  await user.clear(screen.getByLabelText('Chapter name'));
  await user.type(screen.getByLabelText('Chapter name'), 'A new city');
  await user.clear(screen.getByLabelText('Private note'));
  await user.type(screen.getByLabelText('Private note'), 'Keep this draft');
  await user.click(screen.getByRole('button', { name: 'Compare eras' }));
  await user.click(screen.getByRole('button', { name: 'Life chapters' }));
  expect(screen.getByLabelText('Chapter name')).toHaveValue('A new city');
  expect(screen.getByLabelText('Private note')).toHaveValue('Keep this draft');
});

it('keeps Explore tools usable while the dashboard report is still loading', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '/?tab=explore&section=stories');
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url === '/api/session'
        ? Promise.resolve(new Response(JSON.stringify({ authenticated: true })))
        : url.includes('/analytics/revision')
          ? Promise.resolve(new Response(JSON.stringify({ revision: 1 })))
          : url === '/api/chapters'
            ? Promise.resolve(new Response(JSON.stringify({ chapters: [] })))
            : new Promise<Response>(() => {}),
    ),
  );
  mount();
  await user.click(await screen.findByRole('link', { name: /^Life chapters/ }));
  // The shelf waits for the archive; a chapter of your own does not.
  await user.click(
    await screen.findByRole('button', { name: 'Add a chapter' }),
  );
  await user.clear(await screen.findByLabelText('Chapter name'));
  await user.type(await screen.findByLabelText('Chapter name'), 'A new city');
  await user.click(screen.getByRole('link', { name: /^Stories/ }));
  await user.click(screen.getByRole('link', { name: /^Life chapters/ }));
  expect(screen.getByLabelText('Chapter name')).toHaveValue('A new city');
});

it('a span dragged on the timeline becomes the period in one request, with a way back', async () => {
  const user = userEvent.setup();
  const leaders = [
    {
      key: 'alpha',
      name: 'Alpha',
      events: 30,
      measured_ms: 0,
      share: 0.6,
      time_share: 0,
    },
  ];
  const listened = (month: string) => ({
    month,
    events: 50,
    measured_ms: 3600000,
    measured_events: 50,
    active_days: 9,
    partial: false,
    supported: true,
    leaders,
    songs: [],
    albums: [],
  });
  const timeline = {
    ...emptyTimeline,
    from: '2025-01-01',
    to: '2025-04-30',
    summary: { ...emptyTimeline.summary, events: 200, months: 4, leaders },
    months: ['2025-01', '2025-02', '2025-03', '2025-04'].map(listened),
  };
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(
        JSON.stringify(
          url === '/api/session'
            ? { authenticated: true }
            : url.includes('/analytics/revision')
              ? { revision: 1 }
              : url.startsWith('/api/home-timeline')
                ? timeline
                : report,
        ),
      );
    }),
  );
  const timelines = () =>
    calls
      .filter((url) => url.startsWith('/api/home-timeline'))
      .map((url) => new URLSearchParams(url.split('?')[1]));
  const period = () =>
    screen.getByRole('button', { name: /^Period and filters/ });
  mount();
  const months = within(
    await screen.findByRole('region', { name: 'Who led each month' }),
  ).getByRole('group');
  vi.spyOn(months, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 600,
  } as DOMRect);
  const before = timelines().length;

  await user.pointer([
    { keys: '[MouseLeft>]', target: months, coords: { clientX: 110 } },
    { coords: { clientX: 250 } },
    { keys: '[/MouseLeft]' },
  ]);
  const back = await screen.findByRole('button', {
    name: 'Back to All history',
  });
  expect(period()).toHaveTextContent('2025-02-01 – 2025-03-31');
  // Range, from and to changed together: the span is asked for once, whole.
  // (The record wall may still ask for All history beside it.)
  const asked = timelines()
    .slice(before)
    .filter((params) => params.get('range') !== 'all');
  expect(
    asked.map((params) =>
      ['range', 'from', 'to'].map((key) => params.get(key)),
    ),
  ).toEqual([['custom', '2025-02-01', '2025-03-31']]);

  await user.click(back);
  await waitFor(() => expect(period()).toHaveTextContent('All history'));
  expect(
    screen.queryByRole('button', { name: /^Back to/ }),
  ).not.toBeInTheDocument();

  // A period chosen in the control forgets the one a span replaced.
  const again = within(
    await screen.findByRole('region', { name: 'Who led each month' }),
  ).getByRole('group');
  vi.spyOn(again, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 600,
  } as DOMRect);
  await user.pointer([
    { keys: '[MouseLeft>]', target: again, coords: { clientX: 110 } },
    { coords: { clientX: 250 } },
    { keys: '[/MouseLeft]' },
  ]);
  await screen.findByRole('button', { name: 'Back to All history' });
  await user.click(period());
  await user.click(screen.getByRole('button', { name: 'Last 12 months' }));
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: /^Back to/ }),
    ).not.toBeInTheDocument(),
  );
});

it('syncs global filters to URL via replaceState, preserves them across navigation and reload, and removes defaults when reset', async () => {
  const user = userEvent.setup();
  mockArchive();
  const pushSpy = vi.spyOn(window.history, 'pushState');
  const firstMount = mount();
  await screen.findByRole('heading', { level: 1, name: 'Home' });

  // Open Period and filters and select rolling range + anchor + content + minimum_ms.
  await user.click(screen.getByRole('button', { name: /^Period and filters/ }));
  await user.click(screen.getByRole('button', { name: 'Last 12 months' }));
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  await user.selectOptions(screen.getByLabelText('Window ends'), 'today');
  await user.selectOptions(screen.getByLabelText('Content'), 'podcast');
  await user.selectOptions(screen.getByLabelText('Count'), '30000');

  expect(window.location.search).toBe(
    '?tab=home&range=12m&anchor=today&content=podcast&minimum_ms=30000',
  );
  // Filter edits use replaceState, not pushState.
  expect(pushSpy).not.toHaveBeenCalled();

  // Navigating to Favorites preserves active global filters in the URL.
  await user.click(
    within(
      screen.getByRole('navigation', { name: 'Main navigation' }),
    ).getByRole('link', { name: 'Favorites' }),
  );
  await screen.findByRole('heading', { level: 1, name: 'Top lists' });
  expect(window.location.search).toBe(
    '?tab=favorites&section=top&range=12m&anchor=today&content=podcast&minimum_ms=30000',
  );

  // Simulated full page reload restores the exact same filter selection.
  firstMount.unmount();
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Top lists' });
  expect(
    screen.getByRole('button', { name: /^Period and filters/ }),
  ).toHaveTextContent('Last 12 months · Podcasts');

  // Resetting filters back to defaults removes those parameters from the URL.
  await user.click(screen.getByRole('button', { name: /^Period and filters/ }));
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  await user.selectOptions(screen.getByLabelText('Window ends'), 'latest');
  await user.selectOptions(screen.getByLabelText('Content'), 'music');
  await user.selectOptions(screen.getByLabelText('Count'), '0');
  await user.click(screen.getByRole('button', { name: 'All history' }));

  expect(window.location.search).toBe('?tab=favorites&section=top&kind=tracks');
});

it('retains ?search= on mount for Activity deep links and populates the search input and query', async () => {
  history.replaceState(
    null,
    '',
    '/?tab=data&section=activity&search=radiohead',
  );
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url === '/api/session') return Response.json({ authenticated: true });
      if (url.includes('/analytics/revision'))
        return Response.json({ revision: 1 });
      if (url.startsWith('/api/history')) {
        return Response.json({
          total: 1,
          items: [
            {
              id: 'obs-1',
              source: 'extended',
              content_type: 'music',
              occurred_at: Date.parse('2026-09-12T12:00:00Z'),
              timestamp_kind: 'end',
              precision: 'millisecond',
              title: 'Paranoid Android',
              artist: 'Radiohead',
              album: 'OK Computer',
              uri: null,
              ms_played: 383000,
              track_duration_ms: 383000,
              skipped: 0,
              reason_end: 'trackdone',
              match_key: 'radiohead',
              identity_key: 'radiohead',
              occurrence: 1,
              raw_json: '{}',
              catalog: null,
              activity_listen_ms: 383000,
              activity_time_source: 'measured',
            },
          ],
        });
      }
      return Response.json(report);
    }),
  );

  mount();
  expect(await screen.findByLabelText('Search history')).toHaveValue(
    'radiohead',
  );
  expect(
    await screen.findByRole('button', { name: 'Paranoid Android' }),
  ).toBeInTheDocument();
  expect(window.location.search).toBe(
    '?tab=data&section=activity&search=radiohead',
  );
  expect(
    calls.some(
      (url) =>
        url.startsWith('/api/history?') && url.includes('search=radiohead'),
    ),
  ).toBe(true);
});

it('syncs Favorites ranking tabs with URL and React state without clearing ranking search and restores filters on popstate', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '/?tab=favorites&section=top&kind=tracks');
  mockArchive();
  mount();
  await screen.findByRole('heading', { name: 'Your most recorded tracks' });

  const searchInput = await screen.findByLabelText('Search these rankings');
  await user.type(searchInput, 'radiohead');
  expect(searchInput).toHaveValue('radiohead');

  // Switch ranking category to artists: URL updates, search stays intact and persisted in URL.
  await user.click(
    screen.getByRole('button', { name: 'artists', exact: true }),
  );
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=favorites&section=top&kind=artists&search=radiohead',
    ),
  );
  expect(
    screen.getByRole('heading', { name: 'Your most recorded artists' }),
  ).toBeInTheDocument();
  expect(await screen.findByLabelText('Search these rankings')).toHaveValue(
    'radiohead',
  );

  // Navigate to Weekly favorites with a filter change, then press Back to restore kind, search, and filter.
  await user.click(
    await screen.findByRole('link', { name: /Weekly favorites/ }),
  );
  expect(window.location.search).toBe('?tab=favorites&section=weekly');
  await user.click(screen.getByRole('button', { name: /^Period and filters/ }));
  await user.click(screen.getByRole('button', { name: '28 days' }));
  expect(window.location.search).toBe(
    '?tab=favorites&section=weekly&range=28d',
  );

  await act(async () => history.back());
  await waitFor(() =>
    expect(window.location.search).toBe(
      '?tab=favorites&section=top&kind=artists&search=radiohead',
    ),
  );
  expect(
    await screen.findByRole('heading', { name: 'Your most recorded artists' }),
  ).toBeInTheDocument();
  expect(await screen.findByLabelText('Search these rankings')).toHaveValue(
    'radiohead',
  );
  expect(
    screen.getByRole('button', { name: /^Period and filters/ }),
  ).toHaveTextContent('All history');
});
