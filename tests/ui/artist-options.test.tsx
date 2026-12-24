import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { ArtistOptions } from '../../src/components/ArtistOptions';
import type { ArtistConfiguration } from '../../src/shared/artists';
import { renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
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
