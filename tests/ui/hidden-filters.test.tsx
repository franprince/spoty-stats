import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { viewQuery } from '../../src/navigation';
import {
  defaultCoverage,
  mountApp as renderApp,
  spokenSide,
} from './fixtures/app-harness';
import { report } from './fixtures/report';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

const coverage = { ...defaultCoverage, review: 2 };

function respond(url: string): unknown {
  if (url.startsWith('/api/report')) return report;
  if (url.startsWith('/api/rankings')) {
    const kind = new URLSearchParams(url.split('?')[1]).get('kind');
    return { kind, total: 0, offset: 0, limit: 50, items: [] };
  }
  if (url === '/api/archive') return { coverage };
  if (url.startsWith('/api/explore/rediscovery'))
    return { anchor: '2026-06-15', items: [] };
  if (url.startsWith('/api/explore/journeys'))
    return { choices: [], journey: null };
  if (url.startsWith('/api/explore/coverage'))
    return {
      first: '2026-01-01',
      last: '2026-06-15',
      year: 2026,
      days: [{ day: '2026-06-15', total: 2, sources: { extended: 2 } }],
      yearSummaries: [
        {
          year: 2026,
          onTape: 166,
          recorded: 1,
          records: 2,
          monthOnTape: [31, 28, 31, 30, 31, 15, 0, 0, 0, 0, 0, 0],
          monthRecorded: [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0],
          gapCount: 1,
          longestGap: { from: '2026-01-02', to: '2026-06-14', days: 164 },
        },
      ],
    };
  if (url.startsWith('/api/explore/compare'))
    return {
      earlier: {
        from: '2025-01-01',
        to: '2025-12-31',
        events: 4,
        measured_ms: 120000,
        measured_events: 4,
        active_days: 2,
      },
      later: {
        from: '2026-01-01',
        to: '2026-06-15',
        events: 6,
        measured_ms: 180000,
        measured_events: 6,
        active_days: 3,
      },
      relationship: {
        earlier_artists: 1,
        later_artists: 1,
        shared_artists: 1,
        new_artists: 0,
      },
      leaders: [],
    };
  if (url.startsWith('/api/spoken'))
    return {
      period: { from: null, to: null },
      minimum_ms: 0,
      podcast: spokenSide('podcast', 'Deep Talks'),
      audiobook: spokenSide('audiobook', 'A Long Novel'),
    };
  return {};
}

const mountApp = (path: string) =>
  renderApp({ path, responder: respond }).calls;

/** The param names of the last request to `path`. */
async function paramsOf(calls: string[], path: string) {
  await waitFor(() =>
    expect(calls.some((url) => url.startsWith(path + '?'))).toBe(true),
  );
  const url = calls.filter((item) => item.startsWith(path + '?')).at(-1)!;
  return new URLSearchParams(url.slice(path.length + 1));
}

it('leaves out every filter dimension a view hides', () => {
  const query =
    'timezone=UTC&range=custom&anchor=latest&from=&to=&content=podcast&minimum_ms=30000';
  expect(
    viewQuery(query, {
      period: false,
      content: false,
      count: false,
      timezone: true,
    }),
  ).toBe('timezone=UTC');
  expect(
    viewQuery(query, {
      period: false,
      content: true,
      count: true,
      timezone: true,
    }),
  ).toBe('timezone=UTC&content=podcast&minimum_ms=30000');
  expect(
    viewQuery(query, {
      period: true,
      content: true,
      count: true,
      timezone: true,
    }),
  ).toBe(query);
});

it('keeps draft custom dates and malformed custom URLs from stranding views or leaking into period-free views', async () => {
  const user = userEvent.setup();
  const calls = mountApp('/?tab=favorites&section=top');

  // Top lists: clicking Custom dates enters local draft mode without unmounting
  // Favorites, mutating the URL, or sending an invalid range=custom query.
  const toggle = await screen.findByRole('button', {
    name: /^Period and filters:/,
  });
  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  await user.selectOptions(screen.getByLabelText('Count'), '30000');
  await user.selectOptions(screen.getByLabelText('Content'), 'podcast');
  const searchBeforeCustom = window.location.search;
  await user.click(screen.getByRole('button', { name: 'Custom dates' }));
  expect(
    screen.queryByText('Choose a valid start and end date.'),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('heading', { level: 1, name: 'Top lists' }),
  ).toBeInTheDocument();
  expect(window.location.search).toBe(searchBeforeCustom);
  expect(toggle).toHaveTextContent('All history · Podcasts');

  // Rediscovery hides period, content and count: none of them is sent.
  await user.click(screen.getByRole('button', { name: 'Explore' }));
  await user.click(screen.getByRole('button', { name: 'Rediscovery' }));
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Rediscovery' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('Choose a valid start and end date.'),
  ).not.toBeInTheDocument();
  const rediscovery = await paramsOf(calls, '/api/explore/rediscovery');
  expect([...rediscovery.keys()]).toEqual(['timezone']);

  // Compare eras follows content and count, but never the header's period.
  await user.click(screen.getByRole('button', { name: 'Compare eras' }));
  const compare = await paramsOf(calls, '/api/explore/compare');
  for (const key of ['range', 'from', 'to', 'anchor'])
    expect(compare.has(key)).toBe(false);
  expect(compare.get('content')).toBe('podcast');
  expect(compare.get('minimum_ms')).toBe('30000');

  // Discovery journeys follows content only.
  await user.click(screen.getByRole('button', { name: 'Discovery journeys' }));
  const journeys = await paramsOf(calls, '/api/explore/journeys');
  for (const key of ['range', 'from', 'to', 'anchor', 'minimum_ms'])
    expect(journeys.has(key)).toBe(false);
  expect(journeys.get('content')).toBe('podcast');

  // No request carried the uncommitted custom period.
  expect(calls.filter((url) => /[?&]range=custom/.test(url))).toEqual([]);
});

it('omits period params on period-free Explore views when loaded with an invalid custom URL', async () => {
  const calls = mountApp(
    '/?tab=explore&section=rediscovery&range=custom&from=2026-06-01&to=2025-01-01',
  );
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Rediscovery' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  const rediscovery = await paramsOf(calls, '/api/explore/rediscovery');
  expect([...rediscovery.keys()]).toEqual(['timezone']);
  expect(calls.filter((url) => /[?&]range=custom/.test(url))).toEqual([]);
});

it('keeps the archive coverage banner on views without the dashboard report', async () => {
  const calls = mountApp('/?tab=explore&section=rediscovery');

  expect(
    await screen.findByText(
      /2 ambiguous records are excluded pending reconciliation/,
    ),
  ).toBeInTheDocument();
  expect(screen.getByText(/Archive records span/)).toHaveTextContent(
    'Archive records span 2024-01-01 to 2026-06-15 (UTC).',
  );
  expect(screen.getByRole('button', { name: 'Manage data' })).toBeVisible();
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
});

it('lists the sources on the tape in the coverage calendar without the report', async () => {
  const calls = mountApp('/?tab=data&section=coverage');

  const list = await screen.findByRole('list', {
    name: 'Sources on the tape',
  });
  expect(within(list).getByText('Extended history')).toBeInTheDocument();
  expect(within(list).getByText('8')).toBeInTheDocument();
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
});

it('remembers the spoken kind when returning from Top lists', async () => {
  const user = userEvent.setup();
  mountApp('/?tab=favorites&section=spoken');

  const switcher = await screen.findByRole('group', {
    name: 'Spoken content type',
  });
  await user.click(
    within(switcher).getByRole('button', { name: 'Audiobooks' }),
  );
  await user.click(screen.getByRole('button', { name: 'Top lists' }));
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Top lists' }),
  ).toBeInTheDocument();
  await waitFor(() =>
    expect(
      screen.queryByRole('group', { name: 'Spoken content type' }),
    ).not.toBeInTheDocument(),
  );
  await user.click(
    screen.getByRole('button', { name: 'Podcasts & audiobooks' }),
  );
  const back = await screen.findByRole('group', {
    name: 'Spoken content type',
  });
  expect(
    within(back).getByRole('button', { name: 'Audiobooks' }),
  ).toHaveAttribute('aria-pressed', 'true');
  // Leave the module's memory as the next mount expects it.
  await user.click(within(back).getByRole('button', { name: 'Podcasts' }));
});
