import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ArtistOptions } from '../../src/components/ArtistOptions';
import type { ArtistConfiguration } from '../../src/shared/artists';

afterEach(() => {
  cleanup();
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
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ArtistOptions config={value} changed={changed} />
    </QueryClientProvider>,
  );
  return changed;
}
function openGroup() {
  const summary = screen.getByText(
    /^(Combine artist entries|Manage combined artist entries)$/,
  );
  const details = summary.closest('details')!;
  details.open = true;
  fireEvent(details, new Event('toggle'));
}

it('shows ambiguous candidates without selecting or fetching, and saves the chosen exact profile independently', async () => {
  const fetcher = vi.fn(
    async () => new Response(JSON.stringify({ key: config.key })),
  );
  vi.stubGlobal('fetch', fetcher);
  const changed = mount();
  expect(fetcher).not.toHaveBeenCalled();
  expect(
    screen.getAllByRole('button', { name: 'Use this profile' }),
  ).toHaveLength(2);
  expect(screen.getByText('a'.repeat(22))).toBeInTheDocument();
  fireEvent.click(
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
  const link = 'https://open.spotify.com/artist/' + 'm'.repeat(22);
  fireEvent.change(screen.getByLabelText('Spotify artist link, URI or ID'), {
    target: { value: link },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Save metadata profile' }),
  );
  await screen.findByText('Artist option saved.');
  expect(fetcher.mock.calls[0]).toEqual([
    '/api/artists/profile',
    expect.objectContaining({
      body: JSON.stringify({ id: link, key: 'alpha', revision: 7 }),
    }),
  ]);
  fireEvent.click(
    screen.getByRole('button', { name: 'Use automatic matching' }),
  );
  await screen.findByText('Artist option removed.');
  expect(fetcher.mock.calls[1]).toEqual([
    '/api/artists/profile',
    expect.objectContaining({ method: 'DELETE' }),
  ]);
});

it('previews exact members and all-time counts, accepts a display name, and does not combine unselected or already grouped entries', async () => {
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
  openGroup();
  expect(
    screen.getByRole('button', { name: 'Combine selected entries' }),
  ).toBeDisabled();
  fireEvent.click(await screen.findByRole('button', { name: 'Add Alias' }));
  expect(
    screen.getByRole('heading', { name: 'Selected entries · 150 events' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add Other' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Artist display name'), {
    target: { value: 'Chosen name' },
  });
  expect(
    fetcher.mock.calls.every(([path]) => path.startsWith('/api/artists?')),
  ).toBe(true);
  fireEvent.click(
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

it('keeps failed decisions reviewable and supports undo of the configured group', async () => {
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
  openGroup();
  fireEvent.click(screen.getByRole('button', { name: 'Save artist group' }));
  expect(await screen.findByText(/The archive changed/)).toBeInTheDocument();
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Undo artist group' }));
  await waitFor(() => expect(changed).toHaveBeenCalledWith('alpha', true));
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
