import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import App from '../../src/App';
import { CoverageCalendar } from '../../src/components/explore/CoverageCalendar';
import type { RankingPage } from '../../src/shared/rankings';
import type { DashboardReport } from '../../src/shared/types';
import { json, renderWithQuery } from './fixtures/app-harness';
import { emptyTimeline } from './fixtures/home-timeline';
import { report as baseReport } from './fixtures/report';

vi.mock('../../src/components/Insights', () => ({
  Insights: () => <h2>Insights loaded</h2>,
}));
vi.mock('../../src/components/explore/CompareEras', () => ({
  CompareEras: () => null,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});
beforeEach(() => history.replaceState(null, '', '/?tab=favorites'));
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const report = (events = 10, revision = 1) =>
  ({
    coverage: { first: '2025-01-01', last: '2026-06-01', review: 0, revision },
    period: { from: null, to: null },
    summary: { events },
    filters: { timezone: 'UTC' },
  }) as DashboardReport;
const rankingPage = (
  events = 10,
  name = 'Song One',
  total = 1,
): RankingPage => ({
  kind: 'tracks',
  total,
  offset: 0,
  limit: 50,
  period: { from: null, to: null },
  selection: { events, measured_ms: events * 180_000 },
  items: [{ ...baseReport.tracks[0], rank: 1, name, count: events }],
});
const cacheOptions = { defaultOptions: { queries: { staleTime: Infinity } } };
function mount(
  fetchReport: (url: string) => Promise<Response>,
  getRevision = () => 1,
) {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      url === '/api/session'
        ? Promise.resolve(
            json({ authenticated: true, password_required: false }),
          )
        : url.startsWith('/api/home-timeline')
          ? Promise.resolve(json(emptyTimeline))
          : url.startsWith('/api/analytics/revision')
            ? Promise.resolve(
                json({
                  revision: getRevision(),
                  catalog_revision: 0,
                  version: 'redis-v1',
                  instance: 'test',
                  day: '2026-09-28',
                }),
              )
            : fetchReport(url),
    ),
  );
  return renderWithQuery(<App />, cacheOptions).client;
}

it('uses a skeleton for a cold ranking and retains mounted results through refresh, failure and retry', async () => {
  const user = userEvent.setup();
  let request = deferred();
  const calls: string[] = [];
  let lastRankingUrl = '';
  const cache = mount((url) => {
    calls.push(url);
    if (!url.startsWith('/api/rankings')) return Promise.resolve(json({}));
    lastRankingUrl = url;
    return request.promise;
  });
  const resolve = (res: Response) => act(async () => request.resolve(res));
  const checkMeasured = () => {
    expect(
      screen.getByRole('button', { name: 'Measured time' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('columnheader', { name: 'Time listened' }),
    ).toHaveAttribute('aria-sort', 'descending');
  };
  await screen.findByText('Loading rankings…');
  expect(document.querySelector('.analytics-skeleton')).toBeInTheDocument();
  await resolve(json(rankingPage(10, 'Song One')));
  // The first render also loads the lazy Favorites module during parallel suites.
  await screen.findByRole('cell', { name: /Song One/ }, { timeout: 3000 });
  request = deferred();
  await user.click(screen.getByRole('button', { name: 'Measured time' }));
  expect(lastRankingUrl).toContain('sort=measured_time');
  await resolve(json(rankingPage(10, 'Song One')));
  const cell = await screen.findByRole('cell', { name: /Song One/ });
  expect(screen.getByRole('cell', { name: '10' })).toBeInTheDocument();
  checkMeasured();
  const table = screen.getByRole('table');
  request = deferred();
  act(() => void cache.invalidateQueries({ queryKey: ['rankings'] }));
  await screen.findByText('Updating your listening data…');
  expect(lastRankingUrl).toContain('sort=measured_time');
  expect(cell).toBeInTheDocument();
  expect(document.querySelector('.analytics-skeleton')).not.toBeInTheDocument();
  await resolve(json({ error: 'Invalid selection' }, 400));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't update. Showing previous results.",
  );
  expect(cell).toBeInTheDocument();
  expect(screen.getByRole('table')).toBe(table);
  checkMeasured();
  request = deferred();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Updating your listening data…');
  expect(lastRankingUrl).toContain('sort=measured_time');
  await resolve(json(rankingPage(12, 'Song Two')));
  expect(
    await screen.findByRole('cell', { name: /Song Two/ }),
  ).toBeInTheDocument();
  expect(screen.getByRole('cell', { name: '12' })).toBeInTheDocument();
  expect(screen.getByRole('table')).toBe(table);
  checkMeasured();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(
    screen.queryByText('Updating your listening data…'),
  ).not.toBeInTheDocument();
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
});

it('never shows another filter result or a late old-filter response as the current selection', async () => {
  const user = userEvent.setup();
  const initial = deferred();
  const oldRefresh = deferred();
  const newFilter = deferred();
  let allCalls = 0;
  const cache = mount((url) =>
    !url.startsWith('/api/rankings')
      ? Promise.resolve(json({}))
      : url.includes('range=28d')
        ? newFilter.promise
        : ++allCalls === 1
          ? initial.promise
          : oldRefresh.promise,
  );
  await act(async () => {
    initial.resolve(json(rankingPage(10, 'All History Song', 10)));
  });
  await screen.findByRole('cell', { name: /All History Song/ });
  expect(screen.getByText('10 results')).toBeInTheDocument();
  act(() => {
    void cache.invalidateQueries({ queryKey: ['rankings'] });
  });
  await screen.findByText('Updating your listening data…');
  // The period and filters sit behind one control in the top bar.
  await user.click(screen.getByRole('button', { name: /^Period and filters/ }));
  await user.click(screen.getByRole('button', { name: '28 days' }));
  await screen.findByText('Loading rankings…');
  expect(screen.queryByText(/All History Song/)).not.toBeInTheDocument();
  expect(screen.queryByText('10 results')).not.toBeInTheDocument();
  await act(async () => {
    oldRefresh.resolve(json(rankingPage(11, 'Late Old Song', 11)));
  });
  expect(screen.queryByText(/Late Old Song/)).not.toBeInTheDocument();
  expect(screen.queryByText('11 results')).not.toBeInTheDocument();
  await act(async () => {
    newFilter.resolve(json(rankingPage(3, 'Recent 28d Song', 3)));
  });
  await screen.findByRole('cell', { name: /Recent 28d Song/ });
  expect(screen.getByText('3 results')).toBeInTheDocument();
});

it('retries an initial error without presenting missing data as an empty archive', async () => {
  const user = userEvent.setup();
  let request = deferred();
  mount((url) =>
    url.startsWith('/api/rankings')
      ? request.promise
      : Promise.resolve(json({})),
  );
  await act(async () => {
    // Exercise manual recovery after a non-retryable failure.
    request.resolve(json({ error: 'Invalid selection' }, 400));
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't load these results.",
  );
  expect(
    screen.queryByText('No listening events in this selection'),
  ).not.toBeInTheDocument();
  request = deferred();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Loading rankings…');
  await act(async () => {
    request.resolve(json(rankingPage(10, 'Recovered Song')));
  });
  await screen.findByRole('cell', { name: /Recovered Song/ });
});

it('invalidates cached Stories and Explore when analytics freshness discovers an archive revision', async () => {
  let revision = 1;
  let current = rankingPage(10, 'Song One');
  const cache = mount(
    async (url) => (url.startsWith('/api/rankings') ? json(current) : json({})),
    () => revision,
  );
  await screen.findByRole('cell', { name: /Song One/ });
  for (const key of [
    'listening-stories',
    'explore-context',
    'explore-coverage',
    'chapter-report',
  ])
    cache.setQueryData([key, 'same-filter'], { cached: true });
  revision = 2;
  current = rankingPage(15, 'Song Two');
  await act(async () => {
    await cache.invalidateQueries({ queryKey: ['analytics-revision'] });
  });
  await screen.findByRole('cell', { name: /Song Two/ });
  for (const key of [
    'listening-stories',
    'explore-context',
    'explore-coverage',
    'chapter-report',
  ])
    expect(cache.getQueryState([key, 'same-filter'])?.isInvalidated).toBe(true);
});

it('keeps the selected coverage day during refresh', async () => {
  const user = userEvent.setup();
  let request = deferred();
  // One answer serves every year of the archive, each its own copy.
  vi.stubGlobal(
    'fetch',
    vi.fn(() => request.promise.then((response) => response.clone())),
  );
  const { client: cache } = renderWithQuery(
    <CoverageCalendar active report={report()} />,
    cacheOptions,
  );
  expect(
    screen.queryByRole('button', { name: '1', exact: true }),
  ).not.toBeInTheDocument();
  const coverage = {
    first: '2026-01-01',
    last: '2026-01-01',
    year: 2026,
    days: [{ day: '2026-01-01', total: 2, sources: { extended: 2 } }],
    yearSummaries: [
      {
        year: 2026,
        onTape: 1,
        recorded: 1,
        records: 2,
        monthOnTape: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        monthRecorded: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        gapCount: 0,
        longestGap: null,
      },
    ],
  };
  await act(async () => {
    request.resolve(json(coverage));
  });
  await user.click(await screen.findByTitle('2026-01-01: 2 records'));
  request = deferred();
  act(() => {
    void cache.invalidateQueries({ queryKey: ['explore-coverage'] });
  });
  await screen.findByText('Updating your listening data…');
  expect(screen.getByTitle('2026-01-01: 2 records')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await act(async () => {
    request.resolve(
      json({
        ...coverage,
        days: [{ ...coverage.days[0], total: 3 }],
        yearSummaries: [{ ...coverage.yearSummaries[0], records: 3 }],
      }),
    );
  });
  expect(await screen.findByTitle('2026-01-01: 3 records')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // A year still being read is never drawn as empty: the tower waits for
  // every year (pinned in coverage-tape.test.tsx).
});

it.each([
  ['stories', '/api/listening-stories'],
  ['activity', '/api/history'],
])(
  'starts %s without requesting or waiting for the dashboard',
  async (tab, endpoint) => {
    const user = userEvent.setup();
    history.replaceState(null, '', '/?tab=' + tab);
    const calls: string[] = [];
    const pending = deferred();
    mount((url) => {
      calls.push(url);
      return pending.promise;
    });
    await waitFor(
      () => expect(calls.some((url) => url.startsWith(endpoint))).toBe(true),
      { timeout: 3000 },
    );
    expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
    expect(
      screen.queryByText('Calculating your listening statistics…'),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('link', { name: 'Favorites', exact: true }),
    );
    await waitFor(() =>
      expect(calls.some((url) => url.startsWith('/api/rankings'))).toBe(true),
    );
    expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
  },
);

it('does not calculate a dashboard while managing data', async () => {
  history.replaceState(null, '', '/?tab=data&section=import');
  const calls: string[] = [];
  const pending = deferred();
  mount((url) => {
    calls.push(url);
    return pending.promise;
  });
  await screen.findByRole('heading', { level: 1, name: 'Import & backup' });
  await waitFor(() => expect(calls.length).toBeGreaterThan(0));
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
});

it('loads Explore Habits from /api/explore/habits without a second /api/report and reuses Favorites on return', async () => {
  const user = userEvent.setup();
  const calls: string[] = [];
  mount(async (url) => {
    calls.push(url);
    return json(
      url.startsWith('/api/explore/habits')
        ? { ...report(), hours: [], insights: {} }
        : rankingPage(10, 'Song One'),
    );
  });
  await screen.findByRole('cell', { name: /Song One/ });
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
  await user.click(screen.getByRole('link', { name: 'Explore', exact: true }));
  await user.click(await screen.findByRole('link', { name: /Habits/ }));
  await screen.findByRole('heading', { name: 'Insights loaded' });
  const count = (p: string) => calls.filter((u) => u.startsWith(p)).length;
  expect([
    count('/api/report'),
    count('/api/rankings'),
    count('/api/explore/habits'),
  ]).toEqual([0, 1, 1]);
  await user.click(
    screen.getByRole('link', { name: 'Favorites', exact: true }),
  );
  await screen.findByRole('cell', { name: /Song One/ });
  expect([count('/api/rankings'), count('/api/report')]).toEqual([1, 0]);
});

it.each([
  ['habits', '/api/explore/habits'],
  ['chapters', '/api/chapters'],
  ['rediscovery', '/api/explore/rediscovery'],
  ['journeys', '/api/explore/journeys'],
  ['context', '/api/explore/context'],
  ['sessions', '/api/explore/sessions'],
])(
  'opens independent Explore section %s with zero /api/report requests',
  async (section, endpoint) => {
    history.replaceState(null, '', `/?tab=explore&section=${section}`);
    const calls: string[] = [];
    const pending = deferred();
    mount((url) => {
      calls.push(url);
      return pending.promise;
    });
    await waitFor(
      () => expect(calls.some((url) => url.startsWith(endpoint))).toBe(true),
      { timeout: 3000 },
    );
    expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
  },
);

it('shows the Habits window in the coverage banner without the report', async () => {
  history.replaceState(
    null,
    '',
    '/?tab=explore&section=habits&range=custom&from=2026-01-01&to=2026-03-31',
  );
  const calls: string[] = [];
  mount(async (url) => {
    calls.push(url);
    if (url === '/api/archive')
      return json({ coverage: report().coverage, spotify_attempts: [] });
    if (url.startsWith('/api/explore/habits'))
      return json({
        ...report(),
        period: { from: '2026-01-01', to: '2026-03-31' },
        hours: [],
        insights: {},
      });
    return json({});
  });
  await screen.findByRole('heading', { name: 'Insights loaded' });
  expect(document.querySelector('.coverage-banner')).toHaveTextContent(
    'Archive records span Jan 1, 2025 to Jun 1, 2026 (UTC). Selected window: Jan 1, 2026 through Mar 31, 2026. Coverage may contain gaps.',
  );
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
  expect(
    calls.filter((url) => url.startsWith('/api/explore/habits')),
  ).toHaveLength(1);
});

it('shows the Top lists 28-day window in the coverage banner without the report', async () => {
  history.replaceState(null, '', '/?tab=favorites&section=top&range=28d');
  const calls: string[] = [];
  mount(async (url) => {
    calls.push(url);
    return json(
      url === '/api/archive'
        ? { coverage: report().coverage, spotify_attempts: [] }
        : url.startsWith('/api/rankings')
          ? {
              ...rankingPage(10, 'Recent Song'),
              period: { from: '2026-05-05', to: '2026-06-01' },
            }
          : {},
    );
  });
  await screen.findByRole('cell', { name: /Recent Song/ });
  expect(document.querySelector('.coverage-banner')).toHaveTextContent(
    'Archive records span Jan 1, 2025 to Jun 1, 2026 (UTC). Selected window: May 5, 2026 through Jun 1, 2026. Coverage may contain gaps.',
  );
  expect(calls.some((u) => u.startsWith('/api/report'))).toBe(false);
  expect(calls.filter((u) => u.startsWith('/api/rankings'))).toHaveLength(1);
});

it('shows the 28-day window in the coverage banner on a direct link to genres', async () => {
  history.replaceState(
    null,
    '',
    '/?tab=favorites&section=top&kind=genres&range=28d',
  );
  const calls: string[] = [];
  mount(async (url) => {
    calls.push(url);
    return json(
      url === '/api/archive'
        ? { coverage: report().coverage, spotify_attempts: [] }
        : url.startsWith('/api/rankings')
          ? {
              kind: 'genres',
              total: 1,
              offset: 0,
              limit: 50,
              period: { from: '2026-05-05', to: '2026-06-01' },
              coverage: {
                music_events: 10,
                known_events: 10,
                unknown_events: 0,
                measured_ms: 1_800_000,
                unknown_measured_ms: 0,
              },
              items: [
                {
                  rank: 1,
                  key: 'genre:shoegaze',
                  name: 'shoegaze',
                  count: 10,
                  measured_ms: 1_800_000,
                  measured_events: 10,
                  estimated_ms: 0,
                  estimated_events: 0,
                  share: 1,
                  artist_count: 1,
                  artists: [],
                },
              ],
            }
          : {},
    );
  });
  await screen.findByRole('button', { name: 'shoegaze' }, { timeout: 3000 });
  expect(document.querySelector('.coverage-banner')).toHaveTextContent(
    'Selected window: May 5, 2026 through Jun 1, 2026.',
  );
  expect(calls.some((u) => u.startsWith('/api/report'))).toBe(false);
  expect(
    calls.filter(
      (u) => u.startsWith('/api/rankings') && u.includes('kind=genres'),
    ),
  ).toHaveLength(1);
});

it('updates the coverage banner window when the active list refreshes while an inactive list stays cached', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '/?tab=favorites&section=top&range=28d');
  let revision = 1;
  let period = { from: '2026-05-05', to: '2026-06-01' };
  const cache = mount(
    async (url) => {
      if (url === '/api/archive')
        return json({ coverage: report().coverage, spotify_attempts: [] });
      if (!url.startsWith('/api/rankings')) return json({});
      const kind = new URL(url, 'http://local').searchParams.get('kind');
      return json({
        ...rankingPage(
          10,
          kind === 'artists'
            ? `Artist rev ${revision}`
            : `Song rev ${revision}`,
        ),
        kind: kind === 'artists' ? 'artists' : 'tracks',
        period,
      });
    },
    () => revision,
  );
  await screen.findByRole('cell', { name: /Song rev 1/ });
  expect(document.querySelector('.coverage-banner')).toHaveTextContent(
    'Selected window: May 5, 2026 through Jun 1, 2026.',
  );
  await user.click(screen.getByRole('button', { name: 'artists' }));
  await screen.findByRole('cell', { name: /Artist rev 1/ });
  revision = 2;
  period = { from: '2026-05-06', to: '2026-06-02' };
  await act(async () => {
    await cache.invalidateQueries({ queryKey: ['analytics-revision'] });
  });
  await screen.findByRole('cell', { name: /Artist rev 2/ });
  expect(document.querySelector('.coverage-banner')).toHaveTextContent(
    'Selected window: May 6, 2026 through Jun 2, 2026.',
  );
});

it.each([['Habits', '/?tab=explore&section=habits', '/api/explore/habits']])(
  'renders one error banner and zero AnalyticsSkeleton elements when %s fails',
  async (_label, path, endpoint) => {
    history.replaceState(null, '', path);
    mount(async (url) => {
      if (url.startsWith(endpoint))
        return json({ error: 'Report unavailable' }, 400);
      return json({});
    });
    const alerts = await screen.findAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent("Couldn't load these results.");
    expect(alerts[0]).toHaveTextContent('Report unavailable');
    expect(
      screen.getByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('.analytics-skeleton')).toHaveLength(0);
  },
);
