import { afterEach, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { ArtistOptions } from '../../src/components/ArtistOptions';
import { searchDelayMs } from '../../src/retained-query';
import type { ArtistConfiguration } from '../../src/shared/artists';
import { renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const config: ArtistConfiguration = {
  key: 'alpha',
  name: 'Alpha',
  revision: 7,
  group: null,
  profile: null,
  members: [{ key: 'alpha', name: 'Alpha', count: 100, group_key: null }],
  candidates: ['a', 'b'].map((letter) => ({
    kind: 'artist',
    id: letter.repeat(22),
    name: 'Alpha',
    artist: 'Alpha',
    image: null,
    album: null,
    album_id: null,
    genres: [],
    release_date: null,
    source: 'spotify-api',
    recovered_at: '2026-01-01T00:00:00Z',
  })),
};
function mount(value = config) {
  const changed = vi.fn();
  renderWithQuery(<ArtistOptions config={value} changed={changed} />);
  return changed;
}
async function openGroup(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    screen.getByText(
      /^(Combine artist entries|Manage combined artist entries)$/,
    ),
  );
}

it('shows ambiguous candidates without selecting or fetching, and saves the chosen exact profile independently', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(
    async () => new Response(JSON.stringify({ key: config.key })),
  );
  vi.stubGlobal('fetch', fetcher);
  const changed = mount();
  expect(fetcher).not.toHaveBeenCalled();
  const profileDetails = screen
    .getByText('Choose metadata profile')
    .closest('details');
  expect(profileDetails).not.toHaveAttribute('open');
  await user.click(screen.getByText('Choose metadata profile'));
  expect(
    screen.getAllByRole('button', { name: 'Use this profile' }),
  ).toHaveLength(2);
  expect(screen.queryByText('a'.repeat(22))).not.toBeInTheDocument();
  // Namesake candidates still get distinct link names.
  expect(
    screen.getByRole('link', {
      name: 'Open on Spotify: Alpha (profile 1 of 2)',
    }),
  ).toHaveAttribute(
    'href',
    'https://open.spotify.com/artist/' + 'a'.repeat(22),
  );
  expect(
    screen.getByRole('link', {
      name: 'Open on Spotify: Alpha (profile 2 of 2)',
    }),
  ).toHaveAttribute(
    'href',
    'https://open.spotify.com/artist/' + 'b'.repeat(22),
  );
  await user.click(
    screen.getAllByRole('button', { name: 'Use this profile' })[1],
  );
  await waitFor(() => expect(changed).toHaveBeenCalledWith('alpha', false));
  expect(fetcher.mock.calls[0]).toEqual([
    '/api/artists/profile',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ id: 'b'.repeat(22), key: 'alpha', revision: 7 }),
    }),
  ]);
  expect(fetcher).toHaveBeenCalledOnce();
});

it('accepts an artist link and lets the owner return to automatic matching', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(
    async () => new Response(JSON.stringify({ key: config.key })),
  );
  vi.stubGlobal('fetch', fetcher);
  mount({
    ...config,
    profile: {
      artist_key: 'alpha',
      artist_id: 'a'.repeat(22),
      selected_at: '2026-01-01',
    },
  });
  await user.click(screen.getByText('Choose metadata profile'));
  const link = 'https://open.spotify.com/artist/' + 'm'.repeat(22);
  await user.clear(screen.getByLabelText('Spotify artist link, URI or ID'));
  await user.type(
    screen.getByLabelText('Spotify artist link, URI or ID'),
    link,
  );
  await user.click(
    screen.getByRole('button', { name: 'Save metadata profile' }),
  );
  await screen.findByText('Artist option saved.');
  expect(fetcher.mock.calls[0]).toEqual([
    '/api/artists/profile',
    expect.objectContaining({
      body: JSON.stringify({ id: link, key: 'alpha', revision: 7 }),
    }),
  ]);
  await user.click(
    screen.getByRole('button', { name: 'Use automatic matching' }),
  );
  await screen.findByText('Artist option removed.');
  expect(fetcher.mock.calls[1]).toEqual([
    '/api/artists/profile',
    expect.objectContaining({ method: 'DELETE' }),
  ]);
});

it('previews exact members and all-time counts, accepts a display name, and does not combine unselected or already grouped entries', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(
    async (path: string) =>
      new Response(
        JSON.stringify(
          path.startsWith('/api/artists?')
            ? {
                total: 3,
                entries: [
                  config.members[0],
                  { key: 'alias', name: 'Alias', count: 50, group_key: null },
                  {
                    key: 'other',
                    name: 'Other',
                    count: 70,
                    group_key: 'existing-group',
                  },
                ],
              }
            : { key: 'combined' },
        ),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  const changed = mount();
  await openGroup(user);
  expect(
    screen.getByRole('button', { name: 'Combine selected entries' }),
  ).toBeDisabled();
  await user.click(await screen.findByRole('button', { name: 'Add Alias' }));
  expect(
    screen.getByRole('heading', { name: 'Selected entries · 150 events' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add Other' })).toBeDisabled();
  await user.clear(screen.getByLabelText('Artist display name'));
  await user.type(screen.getByLabelText('Artist display name'), 'Chosen name');
  expect(
    fetcher.mock.calls.every(([path]) => path.startsWith('/api/artists?')),
  ).toBe(true);
  await user.click(
    screen.getByRole('button', { name: 'Combine selected entries' }),
  );
  await waitFor(() => expect(changed).toHaveBeenCalledWith('combined', false));
  expect(
    fetcher.mock.calls.filter(([path]) => path === '/api/artist-groups').at(-1),
  ).toEqual([
    '/api/artist-groups',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        name: 'Chosen name',
        members: ['alpha', 'alias'],
        key: 'alpha',
        revision: 7,
      }),
    }),
  ]);
});

it('keeps failed decisions reviewable and requires two-step confirmation before undoing a group', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(
    async (path: string, init?: RequestInit) =>
      new Response(
        JSON.stringify(
          path.startsWith('/api/artists?')
            ? { total: 0, entries: [] }
            : init?.method === 'DELETE'
              ? { key: 'alpha' }
              : {
                  error:
                    'The archive changed. Refresh and review your artist selection again.',
                },
        ),
        {
          status:
            path.startsWith('/api/artists?') || init?.method === 'DELETE'
              ? 200
              : 400,
        },
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  const changed = mount({
    ...config,
    key: 'combined',
    group: {
      key: 'combined',
      name: 'Combined',
      members: ['alpha', 'alias'],
      updated_at: '2026-01-01',
    },
    members: [
      config.members[0],
      { key: 'alias', name: 'Alias', count: 50, group_key: 'combined' },
    ],
  });
  await openGroup(user);
  expect(screen.getByText(/A group needs at least 2 entries/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Save artist group' }));
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveClass('ui-notice', 'is-error');
  expect(alert).toHaveTextContent(/The archive changed/);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(changed).not.toHaveBeenCalled();

  const callsBeforeUndo = fetcher.mock.calls.length;
  await user.click(screen.getByRole('button', { name: 'Undo artist group' }));
  expect(screen.getByText('Undo the Combined group?')).toBeInTheDocument();
  expect(
    screen.getByText(/saved group metadata profile and artist origin/),
  ).toBeInTheDocument();
  expect(fetcher.mock.calls).toHaveLength(callsBeforeUndo);

  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(
    screen.queryByText('Undo the Combined group?'),
  ).not.toBeInTheDocument();
  expect(fetcher.mock.calls).toHaveLength(callsBeforeUndo);

  await user.click(screen.getByRole('button', { name: 'Undo artist group' }));
  await user.keyboard('{Escape}');
  expect(
    screen.queryByText('Undo the Combined group?'),
  ).not.toBeInTheDocument();
  expect(fetcher.mock.calls).toHaveLength(callsBeforeUndo);

  await user.click(screen.getByRole('button', { name: 'Undo artist group' }));
  await user.click(screen.getByRole('button', { name: 'Confirm undo' }));
  await waitFor(() => expect(changed).toHaveBeenCalledWith('alpha', true));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(await screen.findByRole('status')).toHaveTextContent(
    'Artist option removed.',
  );
  expect(
    fetcher.mock.calls.filter(([path]) => path === '/api/artist-groups').at(-1),
  ).toEqual([
    '/api/artist-groups',
    expect.objectContaining({
      method: 'DELETE',
      body: JSON.stringify({ key: 'combined', revision: 7 }),
    }),
  ]);
});

it('supports removing a saved member from a 3-member group and re-adding a staged removal before saving', async () => {
  const user = userEvent.setup();
  const groupKey = 'artist-group:11111111-1111-1111-1111-111111111111';
  const savedMembers = [
    { key: 'alpha', name: 'Alpha', count: 100, group_key: groupKey },
    { key: 'alpha jp', name: 'Alpha (JP)', count: 60, group_key: groupKey },
    { key: 'alpha live', name: 'Alpha Live', count: 50, group_key: groupKey },
  ];
  const otherGrouped = {
    key: 'other',
    name: 'Other',
    count: 25,
    group_key: 'artist-group:22222222-2222-2222-2222-222222222222',
  };
  const fetcher = vi.fn(
    async (path: string) =>
      new Response(
        JSON.stringify(
          path.startsWith('/api/artists?')
            ? {
                total: 4,
                entries: [...savedMembers, otherGrouped],
              }
            : { key: groupKey },
        ),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  const changed = mount({
    ...config,
    key: groupKey,
    name: 'Combined Artist',
    group: {
      key: groupKey,
      name: 'Combined Artist',
      members: savedMembers.map((m) => m.key),
      updated_at: '2026-01-01',
    },
    members: savedMembers,
  });

  await openGroup(user);
  expect(
    screen.getByRole('heading', { name: 'Selected entries · 210 events' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Remove Alpha' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Remove Alpha (JP)' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Remove Alpha Live' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByText(/A group needs at least 2 entries/),
  ).not.toBeInTheDocument();

  // Remove one saved member -> count updates, 2-member hint appears, Remove buttons hide
  await user.click(screen.getByRole('button', { name: 'Remove Alpha Live' }));
  expect(
    screen.getByRole('heading', { name: 'Selected entries · 160 events' }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /^Remove / }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText(/A group needs at least 2 entries/),
  ).toBeInTheDocument();

  // Removed member is selectable in search results, while another group's member stays disabled
  const reAdd = await screen.findByRole('button', { name: 'Add Alpha Live' });
  expect(reAdd).toBeEnabled();
  expect(reAdd).toHaveTextContent('Add');
  const otherAdd = screen.getByRole('button', { name: 'Add Other' });
  expect(otherAdd).toBeDisabled();
  expect(otherAdd).toHaveTextContent('Already grouped');

  // Re-adding restores it to the staged list
  await user.click(reAdd);
  expect(
    screen.getByRole('heading', { name: 'Selected entries · 210 events' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Remove Alpha Live' }),
  ).toBeInTheDocument();

  // Remove again and save the updated 2-member group
  await user.click(screen.getByRole('button', { name: 'Remove Alpha Live' }));
  await user.click(screen.getByRole('button', { name: 'Save artist group' }));
  await waitFor(() => expect(changed).toHaveBeenCalledWith(groupKey, false));
  expect(
    fetcher.mock.calls.filter(([path]) => path === '/api/artist-groups').at(-1),
  ).toEqual([
    '/api/artist-groups',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({
        name: 'Combined Artist',
        members: ['alpha', 'alpha jp'],
        key: groupKey,
        revision: 7,
      }),
    }),
  ]);
});

it('says one event for an entry recorded once', async () => {
  const user = userEvent.setup();
  const once = { key: 'alpha', name: 'Alpha', count: 1, group_key: null };
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            total: 2,
            entries: [
              once,
              { key: 'alias', name: 'Alias', count: 1, group_key: null },
            ],
          }),
        ),
    ),
  );
  mount({ ...config, members: [once] });
  await openGroup(user);
  expect(
    screen.getByRole('heading', { name: 'Selected entries · 1 event' }),
  ).toBeInTheDocument();
  expect(screen.getByText('Alpha · 1 event')).toBeInTheDocument();
  expect(await screen.findByText('Alias · 1 event')).toBeInTheDocument();
});

it('uses SearchField with focus-returning inline clear and zero-match Clear search recovery in ArtistOptions', async () => {
  const user = userEvent.setup();
  const entries = [
    config.members[0],
    { key: 'alias', name: 'Alias', count: 50, group_key: null },
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      const url = new URL(path, 'http://localhost');
      const search = (url.searchParams.get('search') ?? '')
        .trim()
        .toLowerCase();
      const filtered = search
        ? entries.filter((entry) => entry.name.toLowerCase().includes(search))
        : entries;
      return new Response(
        JSON.stringify({ total: filtered.length, entries: filtered }),
      );
    }),
  );

  mount();
  await openGroup(user);
  expect(await screen.findByText('Alias · 50 events')).toBeInTheDocument();

  const searchInput = screen.getByRole('textbox', {
    name: 'Find another artist entry',
  });
  expect(searchInput).toHaveAttribute(
    'placeholder',
    'Search credited artist names',
  );

  // Zero-match search shows Empty with primary Clear search button.
  await user.type(searchInput, 'nomatch');
  const emptyHeading = await screen.findByRole('heading', {
    name: 'No artist entries match this search.',
  });
  const emptySection = emptyHeading.closest('section')!;
  const emptyClear = within(emptySection).getByRole('button', {
    name: 'Clear search',
  });
  expect(emptyClear).toHaveClass('is-primary');

  await user.click(emptyClear);
  expect(searchInput).toHaveValue('');
  expect(await screen.findByText('Alias · 50 events')).toBeInTheDocument();

  // Inline Clear search clears the input and restores focus to it.
  await user.type(searchInput, 'alias');
  const inlineClear = document.querySelector(
    'button.ui-search-clear',
  ) as HTMLButtonElement;
  expect(inlineClear).toHaveAccessibleName('Clear search');
  await user.click(inlineClear);
  expect(searchInput).toHaveValue('');
  expect(searchInput).toHaveFocus();
});

it('omits Clear search when artist archive is empty without an active search', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ total: 0, entries: [] }))),
  );

  mount();
  await openGroup(user);
  expect(
    await screen.findByText('No artist entries match this search.'),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Clear search' }),
  ).not.toBeInTheDocument();
});

it('debounces 10-character artist search to one cancellable request, retains results, and aborts superseded queries', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({
    advanceTimers: (ms) => vi.advanceTimersByTime(ms),
  });
  const pending: {
    url: string;
    signal?: AbortSignal | null;
    resolve: (res: Response) => void;
    reject: (err: unknown) => void;
  }[] = [];
  const fetcher = vi.fn((path: string, init?: RequestInit) => {
    return new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      });
      pending.push({ url: path, signal: init?.signal, resolve, reject });
    });
  });
  vi.stubGlobal('fetch', fetcher);

  mount();
  await openGroup(user);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(pending[0].url).toBe('/api/artists?search=');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Loading artist entries…',
  );

  await act(async () => {
    pending[0].resolve(
      Response.json({
        total: 2,
        entries: [
          config.members[0],
          { key: 'alias', name: 'Alias', count: 50, group_key: null },
        ],
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText('Alias · 50 events')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  const searchInput = screen.getByRole('textbox', {
    name: 'Find another artist entry',
  });
  // Typing a 10-character query fires zero requests before searchDelayMs (250 ms).
  for (const ch of 'radioheads') {
    await user.type(searchInput, ch);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
  }
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs - 21);
  });
  expect(fetcher).toHaveBeenCalledTimes(1);

  // At 250 ms, exactly one cancellable request fires while previous results stay visible without loading flash.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(pending[1].url).toBe('/api/artists?search=radioheads');
  expect(pending[1].signal).toBeInstanceOf(AbortSignal);
  expect(pending[1].signal?.aborted).toBe(false);
  expect(screen.getByText('Alias · 50 events')).toBeInTheDocument();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  // Changing the query while the previous search is in-flight aborts the superseded request without an error alert.
  await user.type(searchInput, '!');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(pending[1].signal?.aborted).toBe(true);
  expect(pending[2].url).toBe('/api/artists?search=radioheads!');
  expect(pending[2].signal?.aborted).toBe(false);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  await act(async () => {
    pending[2].resolve(
      Response.json({
        total: 1,
        entries: [
          { key: 'radio', name: 'Radiohead', count: 12, group_key: null },
        ],
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByText('Radiohead · 12 events')).toBeInTheDocument();
  expect(screen.queryByText('Alias · 50 events')).not.toBeInTheDocument();
});

it('resets immediately on clear without waiting 250ms and suppresses stale zero-match flash while reloading', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({
    advanceTimers: (ms) => vi.advanceTimersByTime(ms),
  });
  const pending: {
    url: string;
    signal?: AbortSignal | null;
    resolve: (res: Response) => void;
    reject: (err: unknown) => void;
  }[] = [];
  const fetcher = vi.fn((path: string, init?: RequestInit) => {
    return new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      });
      pending.push({ url: path, signal: init?.signal, resolve, reject });
    });
  });
  vi.stubGlobal('fetch', fetcher);

  mount();
  await openGroup(user);
  await act(async () => {
    pending[0].resolve(
      Response.json({
        total: 2,
        entries: [
          config.members[0],
          { key: 'alias', name: 'Alias', count: 50, group_key: null },
        ],
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
  });

  const searchInput = screen.getByRole('textbox', {
    name: 'Find another artist entry',
  });
  await user.type(searchInput, 'nomatch');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(pending[1].url).toBe('/api/artists?search=nomatch');
  await act(async () => {
    pending[1].resolve(Response.json({ total: 0, entries: [] }));
    await vi.advanceTimersByTimeAsync(0);
  });

  const emptyHeading = screen.getByRole('heading', {
    name: 'No artist entries match this search.',
  });
  const emptyClear = within(emptyHeading.closest('section')!).getByRole(
    'button',
    { name: 'Clear search' },
  );

  // Typing a new query from a zero-match state hides the stale empty state while placeholderData is fetching.
  await user.type(searchInput, '2');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(pending[2].url).toBe('/api/artists?search=nomatch2');
  expect(
    screen.queryByText('No artist entries match this search.'),
  ).not.toBeInTheDocument();
  await act(async () => {
    pending[2].resolve(Response.json({ total: 0, entries: [] }));
    await vi.advanceTimersByTimeAsync(0);
  });
  const emptyHeadingAfter = screen.getByRole('heading', {
    name: 'No artist entries match this search.',
  });
  const emptyClearAfter = within(
    emptyHeadingAfter.closest('section')!,
  ).getByRole('button', { name: 'Clear search' });
  expect(emptyClear).not.toBeInTheDocument();

  // Clicking Clear search bypasses the 250 ms debounce and immediately requests the unfiltered list.
  await user.click(emptyClearAfter);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(searchInput).toHaveValue('');
  expect(fetcher).toHaveBeenCalledTimes(4);
  expect(pending[3].url).toBe('/api/artists?search=');
  // Cached unfiltered entries are restored immediately without flashing the unsearched zero-match message.
  expect(
    screen.queryByText('No artist entries match this search.'),
  ).not.toBeInTheDocument();
  expect(screen.getByText('Alias · 50 events')).toBeInTheDocument();

  // Typing a new query and clicking inline clear while in-flight aborts it and resets immediately.
  await user.type(searchInput, 'beta');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(pending[4].url).toBe('/api/artists?search=beta');
  expect(pending[4].signal?.aborted).toBe(false);

  const inlineClear = document.querySelector(
    'button.ui-search-clear',
  ) as HTMLButtonElement;
  await user.click(inlineClear);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(searchInput).toHaveValue('');
  expect(searchInput).toHaveFocus();
  expect(pending[4].signal?.aborted).toBe(true);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('aborts an in-flight artist search on unmount and when closing the disclosure without an error banner', async () => {
  vi.useFakeTimers();
  const user = userEvent.setup({
    advanceTimers: (ms) => vi.advanceTimersByTime(ms),
  });
  const pending: {
    url: string;
    signal?: AbortSignal | null;
    resolve: (res: Response) => void;
    reject: (err: unknown) => void;
  }[] = [];
  const fetcher = vi.fn((path: string, init?: RequestInit) => {
    return new Promise<Response>((resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      });
      pending.push({ url: path, signal: init?.signal, resolve, reject });
    });
  });
  vi.stubGlobal('fetch', fetcher);

  const changed = vi.fn();
  const { unmount } = renderWithQuery(
    <ArtistOptions config={config} changed={changed} />,
  );
  await openGroup(user);
  await act(async () => {
    pending[0].resolve(
      Response.json({
        total: 1,
        entries: [config.members[0]],
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
  });

  const searchInput = screen.getByRole('textbox', {
    name: 'Find another artist entry',
  });
  await user.type(searchInput, 'pending');
  await act(async () => {
    await vi.advanceTimersByTimeAsync(searchDelayMs);
  });
  expect(pending[1].url).toBe('/api/artists?search=pending');
  expect(pending[1].signal?.aborted).toBe(false);

  // Closing the <details> disclosure while a search is pending aborts it without showing an error alert.
  await openGroup(user);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(pending[1].signal?.aborted).toBe(true);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  // Re-opening and unmounting while a search is pending also aborts the in-flight request.
  await openGroup(user);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  const inflightBeforeUnmount = pending.at(-1)!;
  expect(inflightBeforeUnmount.signal?.aborted).toBe(false);
  unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(inflightBeforeUnmount.signal?.aborted).toBe(true);
});

it('omits the framed search results list when zero candidates are available', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        total: 1,
        entries: [config.members[0]],
      }),
    ),
  );

  mount();
  await openGroup(user);
  await waitFor(() =>
    expect(screen.queryByRole('status')).not.toBeInTheDocument(),
  );
  expect(document.querySelector('ul.artist-search-results')).toBeNull();
  expect(document.querySelector('.artist-search-summary')).toBeNull();
});

it('shows the matching count without a scroll cue for four or fewer candidates, appends a scroll cue for five or more, and labels truncated results as shown entries while preserving the 100-match notice', async () => {
  const user = userEvent.setup();
  const makeEntries = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      key: `candidate-${index + 1}`,
      name: `Candidate ${index + 1}`,
      count: 20 - index,
      group_key: null,
    }));

  const fetcher = vi.fn(async (path: string) => {
    const search = new URL(path, 'http://localhost').searchParams.get('search');
    if (search === 'one') {
      return Response.json({ total: 1, entries: makeEntries(1) });
    }
    if (search === 'four') {
      return Response.json({ total: 4, entries: makeEntries(4) });
    }
    if (search === 'fourteen') {
      return Response.json({ total: 14, entries: makeEntries(14) });
    }
    if (search === 'many') {
      return Response.json({ total: 120, entries: makeEntries(14) });
    }
    return Response.json({ total: 0, entries: [] });
  });
  vi.stubGlobal('fetch', fetcher);

  mount();
  await openGroup(user);
  await screen.findByText('No artist entries match this search.');
  expect(document.querySelector('ul.artist-search-results')).toBeNull();
  expect(document.querySelector('.artist-search-summary')).toBeNull();

  const searchInput = screen.getByRole('textbox', {
    name: 'Find another artist entry',
  });

  await user.type(searchInput, 'one');
  expect(await screen.findByText('1 matching entry')).toHaveClass(
    'artist-search-summary',
  );
  expect(screen.queryByText(/Scroll to view more/)).not.toBeInTheDocument();

  await user.clear(searchInput);
  await user.type(searchInput, 'four');
  expect(await screen.findByText('4 matching entries')).toHaveClass(
    'artist-search-summary',
  );
  expect(screen.queryByText(/Scroll to view more/)).not.toBeInTheDocument();

  await user.clear(searchInput);
  await user.type(searchInput, 'fourteen');
  expect(
    await screen.findByText('14 matching entries · Scroll to view more'),
  ).toHaveClass('artist-search-summary');
  expect(
    screen.queryByText(
      'Showing the first 100 matches. Refine your search to find another entry.',
    ),
  ).not.toBeInTheDocument();

  await user.clear(searchInput);
  await user.type(searchInput, 'many');
  expect(
    await screen.findByText('14 entries shown · Scroll to view more'),
  ).toHaveClass('artist-search-summary');
  expect(screen.queryByText(/14 matching entries/)).not.toBeInTheDocument();
  expect(
    screen.getByText(
      'Showing the first 100 matches. Refine your search to find another entry.',
    ),
  ).toBeInTheDocument();
  expect(document.querySelectorAll('ul.artist-search-results li')).toHaveLength(
    14,
  );
});
