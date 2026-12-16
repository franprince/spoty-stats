import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';

const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

const json = (value: unknown) =>
  new Response(JSON.stringify(value), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

function mountApp(responder: (url: string) => unknown, path: string) {
  history.replaceState(null, '', path);
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      calls.push(input);
      if (input === '/api/session')
        return json({ authenticated: true, password_required: false });
      if (input.startsWith('/api/analytics/revision'))
        return json({
          revision: 3,
          catalog_revision: 1,
          version: 'test',
          instance: 'test',
          day: '2026-06-15',
          first_day: '2024-01-01',
          last_day: '2026-06-15',
        });
      return json(responder(input));
    }),
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
  return calls;
}

it('opens Compare eras and Discovery journeys without PeriodPicker or dashboard report', async () => {
  const user = userEvent.setup();
  const calls = mountApp((url) => {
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
    if (url.startsWith('/api/explore/journeys'))
      return { choices: [], journey: null };
    return {};
  }, '/?tab=explore&section=compare');

  const toggle = await screen.findByRole('button', { name: /^Filters:/ });
  expect(toggle).toHaveTextContent('Music');
  expect(toggle).not.toHaveTextContent('All history');
  expect(
    await screen.findByRole('group', { name: 'Earlier era' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText('No listening events in this selection'),
  ).not.toBeInTheDocument();
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);

  await user.click(toggle);
  expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
  expect(screen.getByLabelText('Content')).toBeVisible();
  expect(screen.getByLabelText('Count')).toBeVisible();
  expect(screen.getByLabelText('Timezone')).toBeVisible();

  await user.click(screen.getByRole('button', { name: 'Discovery journeys' }));
  expect(
    await screen.findByRole('heading', {
      level: 1,
      name: 'Discovery journeys',
    }),
  ).toBeInTheDocument();
  // Clicking the section tab outside the popover dismissed it; reopen to inspect.
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await user.click(toggle);
  expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
  expect(screen.getByLabelText('Content')).toBeVisible();
  expect(screen.queryByLabelText('Count')).toBeNull();
  expect(screen.getByLabelText('Timezone')).toBeVisible();
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
});

it('hides Content on Podcasts & audiobooks and preserves Audiobooks tab across filter changes', async () => {
  const user = userEvent.setup();
  const side = (kind: 'podcast' | 'audiobook', name: string) => ({
    kind,
    events: 2,
    measured_ms: 3600000,
    measured_events: 2,
    days: 1,
    first_day: '2025-01-01',
    last_day: '2025-01-01',
    episodes: 1,
    shows_total: 1,
    shows: [
      {
        key: name.toLowerCase(),
        name,
        events: 2,
        measured_ms: 3600000,
        measured_events: 2,
        episodes: 1,
        days: 1,
        first_day: '2025-01-01',
        last_day: '2025-01-01',
      },
    ],
    months: [],
    recent: [],
  });
  const calls = mountApp((url) => {
    if (url.startsWith('/api/spoken'))
      return {
        period: { from: null, to: null },
        minimum_ms: 0,
        podcast: side('podcast', 'Deep Talks'),
        audiobook: side('audiobook', 'A Long Novel'),
      };
    return {};
  }, '/?tab=favorites&section=spoken');

  const toggle = await screen.findByRole('button', {
    name: /^Period and filters:/,
  });
  expect(toggle).toHaveTextContent('All history');
  expect(toggle).not.toHaveTextContent('Music');
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);

  const switcher = await screen.findByRole('group', {
    name: 'Spoken content type',
  });
  await user.click(
    within(switcher).getByRole('button', { name: 'Audiobooks' }),
  );
  expect(
    within(switcher).getByRole('button', { name: 'Audiobooks' }),
  ).toHaveAttribute('aria-pressed', 'true');

  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  expect(screen.queryByLabelText('Content')).toBeNull();
  expect(screen.getByLabelText('Count')).toBeVisible();

  await user.click(screen.getByRole('button', { name: '6 months' }));
  expect(toggle).toHaveTextContent('6 months');
  expect(toggle).not.toHaveTextContent('Music');
  // Audiobooks stays active: a filter change does not remount Favorites.
  expect(
    within(
      screen.getByRole('group', { name: 'Spoken content type' }),
    ).getByRole('button', { name: 'Audiobooks' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

it('hides PeriodControl on Soundtrack video and preserves unsaved settings across tab switches and filter changes', async () => {
  const user = userEvent.setup();
  const calls = mountApp((url) => {
    if (url.startsWith('/api/soundtrack/jobs')) return { jobs: [] };
    if (url.startsWith('/api/soundtrack'))
      return {
        from: '2024-01-01',
        to: '2026-06-15',
        revision: 3,
        genres: [],
        artists: [],
      };
    if (url.startsWith('/api/spoken'))
      return {
        period: { from: null, to: null },
        minimum_ms: 0,
        podcast: {
          kind: 'podcast',
          events: 0,
          measured_ms: 0,
          measured_events: 0,
          days: 0,
          first_day: null,
          last_day: null,
          episodes: 0,
          shows_total: 0,
          shows: [],
          months: [],
          recent: [],
        },
        audiobook: {
          kind: 'audiobook',
          events: 0,
          measured_ms: 0,
          measured_events: 0,
          days: 0,
          first_day: null,
          last_day: null,
          episodes: 0,
          shows_total: 0,
          shows: [],
          months: [],
          recent: [],
        },
      };
    return {};
  }, '/?tab=favorites&section=video');

  expect(
    await screen.findByRole('heading', { level: 1, name: 'Soundtrack video' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /^(Period and )?Filters:/i }),
  ).toBeNull();
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);

  const titleInput = await screen.findByLabelText('Video title');
  await user.clear(titleInput);
  await user.type(titleInput, 'My custom soundtrack');
  expect(titleInput).toHaveValue('My custom soundtrack');

  // Switch to Podcasts & audiobooks, change header period, and return to Soundtrack video.
  await user.click(
    screen.getByRole('button', { name: 'Podcasts & audiobooks' }),
  );
  const toggle = await screen.findByRole('button', {
    name: /^Period and filters:/,
  });
  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: '28 days' }));
  await user.click(screen.getByRole('button', { name: 'Soundtrack video' }));

  expect(
    screen.queryByRole('button', { name: /^(Period and )?Filters:/i }),
  ).toBeNull();
  expect(await screen.findByLabelText('Video title')).toHaveValue(
    'My custom soundtrack',
  );
});

it('shows only Timezone on Rediscovery and Coverage calendar without requesting dashboard report', async () => {
  const user = userEvent.setup();
  const calls = mountApp((url) => {
    if (url.startsWith('/api/explore/rediscovery'))
      return { anchor: '2026-06-15', items: [] };
    if (url.startsWith('/api/explore/coverage'))
      return {
        first: '2026-01-01',
        last: '2026-06-15',
        years: {
          '2026': [{ day: '2026-06-15', total: 2, sources: { extended: 2 } }],
        },
      };
    if (url === '/api/archive')
      return {
        coverage: {
          observations: 10,
          effective: 8,
          reconciled: 2,
          review: 0,
          rejected: 0,
          revision: 3,
          first: '2024-01-01T00:00:00Z',
          last: '2026-06-15T00:00:00Z',
          sources: [],
        },
      };
    return {};
  }, '/?tab=explore&section=rediscovery');

  const toggle = await screen.findByRole('button', { name: /^Filters:/ });
  expect(toggle).not.toHaveTextContent('All history');
  expect(toggle).not.toHaveTextContent('Music');
  await user.click(toggle);
  expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
  expect(screen.queryByLabelText('Content')).toBeNull();
  expect(screen.queryByLabelText('Count')).toBeNull();
  expect(screen.getByLabelText('Timezone')).toBeVisible();
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);

  await user.click(screen.getByRole('button', { name: 'Your data' }));
  await user.click(
    await screen.findByRole('button', { name: 'Coverage calendar' }),
  );
  await waitFor(() =>
    expect(calls.some((url) => url.startsWith('/api/explore/coverage'))).toBe(
      true,
    ),
  );
  expect(
    await screen.findByRole('heading', { name: 'Archive coverage' }),
  ).toBeInTheDocument();
  expect(calls.some((url) => url.startsWith('/api/report'))).toBe(false);
  expect(screen.queryByRole('group', { name: 'Period' })).toBeNull();
  expect(screen.getByLabelText('Timezone')).toBeInTheDocument();
});
