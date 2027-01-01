import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { TrackGrouping } from '../../src/components/TrackGrouping';
import type { TrackGroupReview, TrackGroupSet } from '../../src/shared/types';
import { renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.unstubAllGlobals();
});
const uri = (id: string) => `spotify:track:${id.repeat(22)}`;
const group = (key: string, name = 'Fatal'): TrackGroupSet => ({
  key,
  name,
  artist: 'Pearl Jam',
  album: 'Lost Dogs',
  members: ['a', 'b'].map((id, i) => ({
    key: uri(id),
    uri: uri(id),
    name,
    artist: 'Pearl Jam',
    album: 'Lost Dogs',
    count: i ? 65 : 150,
    measured_ms: 60000,
    measured_events: 1,
    first_observed: '2026-01-01',
  })),
});
async function mount(uri?: string) {
  const user = userEvent.setup();
  const { client } = renderWithQuery(<TrackGrouping uri={uri} />, {
    defaultOptions: { mutations: { retry: false } },
  });
  await user.click(
    screen.getByRole('button', {
      name: uri ? 'Review this track’s groups' : 'Review duplicate songs',
    }),
  );
  return client;
}

it('reviews members and submits only selected groups, refreshes reports, and supports undo', async () => {
  const user = userEvent.setup();
  const first = group('fatal');
  const other = group('other', 'Other song');
  let review: TrackGroupReview = {
    revision: 1,
    suggestions: [first, other],
    groups: [],
  };
  const writes: { method: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_path: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      if (method !== 'GET') {
        writes.push({ method, body: JSON.parse(init!.body as string) });
        review =
          method === 'POST'
            ? {
                revision: 2,
                suggestions: [other],
                groups: [{ ...first, key: uri('a') }],
              }
            : { revision: 3, suggestions: [first, other], groups: [] };
        return Response.json({ updated: true });
      }
      return Response.json(review);
    }),
  );
  const client = await mount();
  client.setQueryData(['archive'], { old: true });
  client.setQueryData(['report', 'all'], { old: true });
  expect(
    await screen.findByRole('checkbox', {
      name: 'Fatal · Pearl Jam · Lost Dogs',
    }),
  ).not.toBeChecked();
  expect(
    screen.getByRole('button', { name: 'Join selected groups (0)' }),
  ).toBeDisabled();
  expect(screen.getAllByText('215 combined events')).toHaveLength(2);
  expect(
    screen.getAllByRole('link', { name: 'Open on Spotify: Fatal' })[0],
  ).toHaveAttribute('href', `https://open.spotify.com/track/${'a'.repeat(22)}`);
  await user.click(
    screen.getByRole('checkbox', { name: 'Fatal · Pearl Jam · Lost Dogs' }),
  );
  await user.click(
    screen.getByRole('button', { name: 'Join selected groups (1)' }),
  );
  expect(
    await screen.findByText(
      'Selected groups joined. Statistics now combine their IDs.',
    ),
  ).toBeInTheDocument();
  expect(writes[0]).toEqual({
    method: 'POST',
    body: {
      revision: 1,
      groups: [{ key: 'fatal', members: [uri('a'), uri('b')] }],
    },
  });
  expect(client.getQueryState(['archive'])?.isInvalidated).toBe(true);
  expect(client.getQueryState(['report', 'all'])?.isInvalidated).toBe(false);
  const undoTrigger = screen.getByRole('button', { name: 'Undo this group' });
  expect(undoTrigger).toHaveClass('is-destructive');
  await user.click(undoTrigger);
  expect(writes).toHaveLength(1);
  expect(
    screen.getByRole('group', { name: 'Undo the Fatal group?' }),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Confirm undo' }));
  expect(
    await screen.findByText(
      'Group undone. Its tracks are counted separately again.',
    ),
  ).toBeInTheDocument();
  expect(writes[1]).toEqual({
    method: 'DELETE',
    body: { revision: 2, key: uri('a') },
  });
});

it('selects the visible page only and retains explicit selections across pages/search', async () => {
  const user = userEvent.setup();
  const allSuggestions = Array.from({ length: 21 }, (_, i) =>
    group(`g${i}`, `Song ${i}`),
  );
  const fetcher = vi.fn(async (path: string) => {
    const url = new URL(path, 'http://localhost');
    const mode = url.searchParams.get('mode') ?? 'suggestions';
    const page = Number(url.searchParams.get('page') ?? 0);
    const limit = Number(url.searchParams.get('limit') ?? 20);
    const search = (url.searchParams.get('search') ?? '')
      .normalize('NFC')
      .trim()
      .toLowerCase();
    const active = mode === 'groups' ? [] : allSuggestions;
    const filtered = search
      ? active.filter((item) =>
          `${item.name} ${item.artist} ${item.album ?? ''} ${item.members.map((m) => m.uri ?? '').join(' ')}`
            .normalize('NFC')
            .toLowerCase()
            .includes(search),
        )
      : active;
    const pageItems = filtered.slice(page * limit, (page + 1) * limit);
    return Response.json({
      revision: 1,
      suggestions: mode === 'suggestions' ? pageItems : [],
      groups: mode === 'groups' ? pageItems : [],
      suggestions_total: allSuggestions.length,
      groups_total: 0,
      filtered_total: filtered.length,
      page,
      limit,
    } satisfies TrackGroupReview);
  });
  vi.stubGlobal('fetch', fetcher);
  await mount();
  await screen.findByRole('checkbox', {
    name: 'Song 0 · Pearl Jam · Lost Dogs',
  });
  expect(
    screen.getByRole('button', { name: 'Suggestions (21)' }),
  ).toBeInTheDocument();
  expect(screen.getAllByRole('checkbox')).toHaveLength(20);
  await user.click(screen.getByRole('button', { name: 'Select this page' }));
  expect(
    screen.getByRole('button', { name: 'Join selected groups (20)' }),
  ).toBeEnabled();
  const nav = screen.getByRole('navigation', { name: 'Duplicate song pages' });
  const cards = document.querySelector('.group-cards') as HTMLElement;
  // Page navigation sits between page selection and the cards.
  const selectPage = screen.getByRole('button', { name: 'Select this page' });
  expect(
    selectPage.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    nav.compareDocumentPosition(cards) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  const scrollIntoView = vi.fn();
  cards.scrollIntoView = scrollIntoView;
  expect(screen.getByText('1–20 of 21')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(
    await screen.findByRole('checkbox', {
      name: 'Song 20 · Pearl Jam · Lost Dogs',
    }),
  ).not.toBeChecked();
  await user.click(screen.getByRole('checkbox'));
  expect(
    screen.getByRole('button', { name: 'Join selected groups (21)' }),
  ).toBeEnabled();
  await user.click(screen.getByRole('button', { name: 'Previous' }));
  expect(
    await screen.findByRole('checkbox', {
      name: 'Song 0 · Pearl Jam · Lost Dogs',
    }),
  ).toBeChecked();
  expect(
    screen.getByRole('button', { name: 'Join selected groups (21)' }),
  ).toBeEnabled();
  expect(scrollIntoView).not.toHaveBeenCalled();
  const searchInput = screen.getByRole('textbox', {
    name: 'Find a song, artist or album',
  });
  await user.clear(searchInput);
  await user.type(searchInput, 'missing');
  const emptyHeading = await screen.findByRole('heading', {
    name: 'No groups match your search.',
  });
  expect(emptyHeading).toBeInTheDocument();
  expect(
    fetcher.mock.calls.some(([path]) =>
      String(path).includes('search=missing'),
    ),
  ).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Clear selection' }));
  expect(
    screen.getByRole('button', { name: 'Join selected groups (0)' }),
  ).toBeDisabled();
});

it('shows failed mutations and clears stale selection after refreshing changed suggestions', async () => {
  const user = userEvent.setup();
  let revision = 1;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_path: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        revision++;
        return Response.json(
          { error: 'The archive changed. Refresh and review again.' },
          { status: 400 },
        );
      }
      return Response.json({
        revision,
        suggestions: [group('fatal')],
        groups: [],
      });
    }),
  );
  await mount();
  await user.click(await screen.findByRole('checkbox'));
  await user.click(
    screen.getByRole('button', { name: 'Join selected groups (1)' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The archive changed.',
  );
  await waitFor(() => expect(screen.getByRole('checkbox')).not.toBeChecked());
  expect(
    screen.getByRole('button', { name: 'Join selected groups (0)' }),
  ).toBeDisabled();
  expect(
    screen.queryByText(
      'Selected groups joined. Statistics now combine their IDs.',
    ),
  ).not.toBeInTheDocument();
});

it('loads only the requested track context and separates an individual member of a larger group', async () => {
  const user = userEvent.setup();
  const joined = group(uri('a'));
  joined.members.push({ ...joined.members[0], key: uri('c'), uri: uri('c') });
  const fetcher = vi.fn(async (_path: string, init?: RequestInit) =>
    init?.method === 'DELETE'
      ? Response.json({ updated: true })
      : Response.json({ revision: 1, suggestions: [], groups: [joined] }),
  );
  vi.stubGlobal('fetch', fetcher);
  await mount(uri('b'));
  await user.click(
    await screen.findByRole('button', { name: 'Joined groups (1)' }),
  );
  const separateTrigger = screen.getAllByRole('button', {
    name: 'Separate this track',
  })[0];
  expect(separateTrigger).toHaveClass('is-destructive');
  await user.click(separateTrigger);
  expect(fetcher.mock.calls.some((call) => call[1]?.method === 'DELETE')).toBe(
    false,
  );
  expect(
    screen.getByRole('group', { name: 'Separate Fatal from this group?' }),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(
    screen.queryByRole('group', { name: 'Separate Fatal from this group?' }),
  ).not.toBeInTheDocument();
  expect(
    screen.getAllByRole('button', { name: 'Separate this track' })[0],
  ).toHaveFocus();
  expect(fetcher.mock.calls.some((call) => call[1]?.method === 'DELETE')).toBe(
    false,
  );

  await user.click(
    screen.getAllByRole('button', { name: 'Separate this track' })[0],
  );
  await user.click(screen.getByRole('button', { name: 'Separate track' }));
  await screen.findByText('Track removed from the group. Statistics updated.');
  expect(fetcher.mock.calls[0][0]).toBe(
    '/api/track-groups?mode=suggestions&page=0&limit=20&uri=' +
      encodeURIComponent(uri('b')),
  );
  const mutation = fetcher.mock.calls.find(
    (call) => call[1]?.method === 'DELETE',
  )!;
  expect(JSON.parse(mutation[1]!.body as string)).toEqual({
    revision: 1,
    key: uri('a'),
    uri: uri('a'),
  });
});

it('says one event for a song recorded once', async () => {
  const once = group('once');
  const review: TrackGroupReview = {
    revision: 1,
    suggestions: [
      {
        ...once,
        members: once.members.map((member, i) => ({
          ...member,
          count: i ? 0 : 1,
          measured_events: 0,
        })),
      },
    ],
    groups: [],
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(review)),
  );
  await mount();
  expect(await screen.findByText('1 combined event')).toBeInTheDocument();
  expect(
    screen.getByText('1 event · Unknown listening time'),
  ).toBeInTheDocument();
  expect(
    screen.getByText('0 events · Unknown listening time'),
  ).toBeInTheDocument();
});

it('keeps previous page visible while loading the next page and shows server total counts', async () => {
  const user = userEvent.setup();
  let resolvePage1: ((res: Response) => void) | undefined;
  const page0Items = Array.from({ length: 20 }, (_, i) =>
    group(`p0-${i}`, `Page Zero Song ${i}`),
  );
  const page1Items = [group('p1-0', 'Page One Song 0')];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      const url = new URL(path, 'http://localhost');
      const page = Number(url.searchParams.get('page') ?? 0);
      if (page === 1) {
        return await new Promise<Response>((resolve) => {
          resolvePage1 = resolve;
        });
      }
      return Response.json({
        revision: 1,
        suggestions: page0Items,
        groups: [],
        suggestions_total: 21,
        groups_total: 5,
        filtered_total: 21,
        page: 0,
        limit: 20,
      } satisfies TrackGroupReview);
    }),
  );
  await mount();
  expect(
    await screen.findByRole('checkbox', {
      name: 'Page Zero Song 0 · Pearl Jam · Lost Dogs',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Suggestions (21)' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Joined groups (5)' }),
  ).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Next' }));
  // Previous page stays visible while page 1 is still loading.
  expect(
    screen.getByRole('checkbox', {
      name: 'Page Zero Song 0 · Pearl Jam · Lost Dogs',
    }),
  ).toBeInTheDocument();

  resolvePage1!(
    Response.json({
      revision: 1,
      suggestions: page1Items,
      groups: [],
      suggestions_total: 21,
      groups_total: 5,
      filtered_total: 21,
      page: 1,
      limit: 20,
    } satisfies TrackGroupReview),
  );
  expect(
    await screen.findByRole('checkbox', {
      name: 'Page One Song 0 · Pearl Jam · Lost Dogs',
    }),
  ).toBeInTheDocument();
});

it('shows loading instead of the other list’s pager while switching modes', async () => {
  const user = userEvent.setup();
  let resolveGroups: ((res: Response) => void) | undefined;
  const suggestions = Array.from({ length: 20 }, (_, i) =>
    group(`s${i}`, `Suggested Song ${i}`),
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      const mode = new URL(path, 'http://localhost').searchParams.get('mode');
      if (mode === 'groups')
        return await new Promise<Response>((resolve) => {
          resolveGroups = resolve;
        });
      return Response.json({
        revision: 1,
        suggestions,
        groups: [],
        suggestions_total: 50,
        groups_total: 1,
        filtered_total: 50,
        page: 0,
        limit: 20,
      } satisfies TrackGroupReview);
    }),
  );
  await mount();
  expect(await screen.findByText('1–20 of 50')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Joined groups (1)' }));
  expect(screen.getByRole('status')).toHaveTextContent('Loading track groups…');
  expect(screen.queryByText('1–20 of 50')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('navigation', { name: 'Duplicate song pages' }),
  ).not.toBeInTheDocument();
  expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  expect(screen.queryByText('No joined groups yet.')).not.toBeInTheDocument();

  resolveGroups!(
    Response.json({
      revision: 1,
      suggestions: [],
      groups: [group('joined', 'Joined Song')],
      suggestions_total: 50,
      groups_total: 1,
      filtered_total: 1,
      page: 0,
      limit: 20,
    } satisfies TrackGroupReview),
  );
  expect(
    await screen.findByRole('button', { name: 'Undo this group' }),
  ).toBeInTheDocument();
  expect(screen.queryByText('Loading track groups…')).not.toBeInTheDocument();
  expect(screen.queryByText(/^Page \d+ of \d+$/)).not.toBeInTheDocument();
});

it('restores focus via inline Clear search, recovers zero-match search via Empty Clear search, and omits Clear search when empty without search', async () => {
  const user = userEvent.setup();
  const suggestions = [group('fatal', 'Fatal')];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      const url = new URL(path, 'http://localhost');
      const mode = url.searchParams.get('mode') ?? 'suggestions';
      const search = (url.searchParams.get('search') ?? '')
        .trim()
        .toLowerCase();
      const active = mode === 'groups' ? [] : suggestions;
      const filtered = search
        ? active.filter((item) => item.name.toLowerCase().includes(search))
        : active;
      return Response.json({
        revision: 1,
        suggestions: mode === 'suggestions' ? filtered : [],
        groups: mode === 'groups' ? filtered : [],
        suggestions_total: suggestions.length,
        groups_total: 0,
        filtered_total: filtered.length,
        page: Number(url.searchParams.get('page') ?? 0),
        limit: 20,
      } satisfies TrackGroupReview);
    }),
  );

  await mount();
  await screen.findByRole('checkbox', {
    name: 'Fatal · Pearl Jam · Lost Dogs',
  });

  // Non-search empty list in Joined groups omits Clear search.
  await user.click(screen.getByRole('button', { name: 'Joined groups (0)' }));
  expect(await screen.findByText('No joined groups yet.')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Clear search' }),
  ).not.toBeInTheDocument();

  // Switch back to Suggestions and type a zero-match query.
  await user.click(screen.getByRole('button', { name: 'Suggestions (1)' }));
  await screen.findByRole('checkbox', {
    name: 'Fatal · Pearl Jam · Lost Dogs',
  });
  const searchInput = screen.getByRole('textbox', {
    name: 'Find a song, artist or album',
  });
  expect(searchInput).not.toHaveAttribute('type', 'search');
  await user.type(searchInput, 'nomatch');

  const emptyHeading = await screen.findByRole('heading', {
    name: 'No groups match your search.',
  });
  const emptySection = emptyHeading.closest('section')!;
  const emptyClear = within(emptySection).getByRole('button', {
    name: 'Clear search',
  });
  expect(emptyClear).toHaveClass('is-primary');

  // Empty-state Clear search resets the query and restores matching results.
  await user.click(emptyClear);
  expect(searchInput).toHaveValue('');
  expect(
    await screen.findByRole('checkbox', {
      name: 'Fatal · Pearl Jam · Lost Dogs',
    }),
  ).toBeInTheDocument();

  // Inline Clear search clears the input and restores focus to it.
  await user.type(searchInput, 'fatal');
  const inlineClear = document.querySelector(
    'button.ui-search-clear',
  ) as HTMLButtonElement;
  expect(inlineClear).toHaveAccessibleName('Clear search');
  await user.click(inlineClear);
  expect(searchInput).toHaveValue('');
  expect(searchInput).toHaveFocus();
});
