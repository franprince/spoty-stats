import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';
import { CoverageCalendar } from '../../src/components/explore/CoverageCalendar';
import type { Report } from '../../src/shared/types';
import { createQueryClient, json } from './fixtures/app-harness';
import { emptyTimeline } from './fixtures/home-timeline';

vi.mock('../../src/components/favorites/Favorites', () => ({
  Favorites: ({ report }: { report: Report }) => {
    const [selection, setSelection] = useState('events');
    return (
      <section>
        <h2>{report.summary.events} recorded events</h2>
        <label>
          Chart measure
          <select
            value={selection}
            onChange={(e) => setSelection(e.target.value)}
          >
            <option value="events">Events</option>
            <option value="time">Time</option>
          </select>
        </label>
      </section>
    );
  },
}));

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
    hours: [],
  }) as Report;
const client = () =>
  createQueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
function mount(fetchReport: (url: string) => Promise<Response>) {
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
                  revision: 1,
                  catalog_revision: 0,
                  version: 'redis-v1',
                  instance: 'test',
                  day: '2026-09-28',
                }),
              )
            : fetchReport(url),
    ),
  );
  const cache = client();
  render(
    <QueryClientProvider client={cache}>
      <App />
    </QueryClientProvider>,
  );
  return cache;
}

it('uses a skeleton for a cold report and retains mounted results through refresh, failure and retry', async () => {
  const user = userEvent.setup();
  let request = deferred();
  const cache = mount(() => request.promise);
  await screen.findByText('Calculating your listening statistics…');
  expect(document.querySelector('.analytics-skeleton')).toBeInTheDocument();
  await act(async () => {
    request.resolve(json(report()));
  });
  // The first render also loads the lazy Favorites module during parallel suites.
  const heading = await screen.findByRole(
    'heading',
    { name: '10 recorded events' },
    { timeout: 3000 },
  );
  await user.selectOptions(screen.getByLabelText('Chart measure'), 'time');
  request = deferred();
  act(() => {
    void cache.invalidateQueries({ queryKey: ['report'] });
  });
  await screen.findByText('Updating your listening data…');
  expect(heading).toBeInTheDocument();
  expect(document.querySelector('.analytics-skeleton')).not.toBeInTheDocument();
  await act(async () => {
    // Gateway failures now retry automatically; use a terminal error here.
    request.resolve(json({ error: 'Invalid selection' }, 400));
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't update. Showing previous results.",
  );
  expect(heading).toBeInTheDocument();
  expect(screen.getByLabelText('Chart measure')).toHaveValue('time');
  request = deferred();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Updating your listening data…');
  await act(async () => {
    request.resolve(json(report(12, 2)));
  });
  expect(
    await screen.findByRole('heading', { name: '12 recorded events' }),
  ).toBe(heading);
  expect(screen.getByLabelText('Chart measure')).toHaveValue('time');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(
    screen.queryByText('Updating your listening data…'),
  ).not.toBeInTheDocument();
});

it('never shows another filter result or a late old-filter response as the current selection', async () => {
  const user = userEvent.setup();
  const initial = deferred();
  const oldRefresh = deferred();
  const newFilter = deferred();
  let allCalls = 0;
  const cache = mount((url) =>
    url.includes('range=28d')
      ? newFilter.promise
      : ++allCalls === 1
        ? initial.promise
        : oldRefresh.promise,
  );
  await act(async () => {
    initial.resolve(json(report()));
  });
  await screen.findByRole('heading', { name: '10 recorded events' });
  act(() => {
    void cache.invalidateQueries({ queryKey: ['report'] });
  });
  await screen.findByText('Updating your listening data…');
  // The period and filters sit behind one control in the top bar.
  await user.click(screen.getByRole('button', { name: /^Period and filters/ }));
  await user.click(screen.getByRole('button', { name: '28 days' }));
  await screen.findByText('Calculating your listening statistics…');
  expect(
    screen.queryByRole('heading', { name: '10 recorded events' }),
  ).not.toBeInTheDocument();
  await act(async () => {
    oldRefresh.resolve(json(report(11, 2)));
  });
  expect(
    screen.queryByRole('heading', { name: '11 recorded events' }),
  ).not.toBeInTheDocument();
  await act(async () => {
    newFilter.resolve(json(report(3, 2)));
  });
  await screen.findByRole('heading', { name: '3 recorded events' });
});

it('retries an initial error without presenting missing data as an empty archive', async () => {
  const user = userEvent.setup();
  let request = deferred();
  mount(() => request.promise);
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
  await screen.findByText('Calculating your listening statistics…');
  await act(async () => {
    request.resolve(json(report()));
  });
  await screen.findByRole('heading', { name: '10 recorded events' });
});

it('invalidates cached Stories and Explore when a report discovers an archive revision', async () => {
  let current = report();
  const cache = mount(async () => json(current));
  await screen.findByRole('heading', { name: '10 recorded events' });
  for (const key of [
    'listening-stories',
    'explore-context',
    'explore-coverage',
    'chapter-report',
  ])
    cache.setQueryData([key, 'same-filter'], { cached: true });
  current = report(15, 2);
  await act(async () => {
    await cache.invalidateQueries({ queryKey: ['report'] });
  });
  await screen.findByRole('heading', { name: '15 recorded events' });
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
  const cache = client();
  render(
    <QueryClientProvider client={cache}>
      <CoverageCalendar active report={report()} />
    </QueryClientProvider>,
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
      screen.getByRole('button', { name: 'Favorites', exact: true }),
    );
    await waitFor(() =>
      expect(calls.some((url) => url.startsWith('/api/report'))).toBe(true),
    );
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
    return json({ ...report(), insights: {} });
  });
  await screen.findByRole('heading', { name: '10 recorded events' });
  expect(new URL(calls[0], 'http://local').searchParams.get('insights')).toBe(
    '0',
  );
  await user.click(
    screen.getByRole('button', { name: 'Explore', exact: true }),
  );
  await user.click(await screen.findByRole('button', { name: /Habits/ }));
  await screen.findByRole('heading', { name: 'Insights loaded' });
  const reports = calls.filter((url) => url.startsWith('/api/report'));
  const habits = calls.filter((url) => url.startsWith('/api/explore/habits'));
  // Favorites fetched /api/report?insights=0 once; Habits uses /api/explore/habits.
  expect(reports).toHaveLength(1);
  expect(habits).toHaveLength(1);
  await user.click(
    screen.getByRole('button', { name: 'Favorites', exact: true }),
  );
  await screen.findByRole('heading', { name: '10 recorded events' });
  expect(calls.filter((url) => url.startsWith('/api/report'))).toHaveLength(1);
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
        insights: {},
      });
    return json({});
  });
  await screen.findByRole('heading', { name: 'Insights loaded' });
  expect(document.querySelector('.coverage-banner')).toHaveTextContent(
    'Archive records span 2025-01-01 to 2026-06-01 (UTC). Selected window: 2026-01-01 through 2026-03-31. Coverage may contain gaps.',
  );
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
  expect(
    calls.filter((url) => url.startsWith('/api/explore/habits')),
  ).toHaveLength(1);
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
