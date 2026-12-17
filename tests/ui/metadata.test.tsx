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
import { MetadataControls } from '../../src/components/MetadataControls';
import { MetadataPanel } from '../../src/components/MetadataPanel';
import { EditionChooser } from '../../src/components/EditionChooser';
import type { CatalogItem } from '../../src/shared/types';
import { SpotifyLink } from '../../src/components/Artwork';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const id = '1M9TBUjYiUhtjJWAZtlddn';
function mount(element: React.ReactNode) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {element}
    </QueryClientProvider>,
  );
}
it('loads artwork only on explicit action and constructs the exact-ID player instead of using returned HTML or URLs', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          job: { status: 'done', error: null },
          embed_url: 'https://evil.test',
        }),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  mount(<MetadataControls kind="track" id={id} />);
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.queryByTitle('Spotify player')).not.toBeInTheDocument();
  await user.click(
    screen.getByRole('button', { name: 'Load artwork / Spotify player' }),
  );
  expect(await screen.findByTitle('Spotify player')).toHaveAttribute(
    'src',
    'https://open.spotify.com/embed/track/' + id,
  );
  expect(screen.getByTitle('Spotify player')).not.toHaveAttribute(
    'allow',
    'autoplay',
  );
  await user.click(screen.getByRole('button', { name: 'Hide Spotify player' }));
  await waitFor(() =>
    expect(screen.queryByTitle('Spotify player')).not.toBeInTheDocument(),
  );
});
it('shows connection or quota failures without pretending metadata was completed', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            job: {
              status: 'blocked',
              error: 'Connect Spotify to fetch catalog details.',
            },
          }),
        ),
    ),
  );
  mount(<MetadataControls kind="track" id={id} />);
  await user.click(
    screen.getByRole('button', { name: 'Fetch missing details' }),
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveClass('error');
  expect(alert).toHaveTextContent('Connect Spotify to fetch catalog details.');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.queryByTitle('Spotify player')).not.toBeInTheDocument();
});
it.each([
  ['queued', 'Provider cooldown is active.'],
  ['unavailable', 'Spotify has no page for this ID.'],
])(
  'reports a %s metadata job as plain status, not an error',
  async (status, error) => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ job: { status, error }, embed_url: null }),
          ),
      ),
    );
    mount(<MetadataControls kind="track" id={id} />);
    await user.click(
      screen.getByRole('button', { name: 'Fetch missing details' }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent(error);
    expect(screen.getByRole('status')).not.toHaveClass('error');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.querySelector('.error')).toBeNull();
  },
);
it('keeps a Spotify link available from a known URI without a catalog row', () => {
  render(<SpotifyLink uri={'spotify:track:' + id} />);
  const link = screen.getByRole('link', { name: 'Open on Spotify' });
  expect(link).toHaveAttribute('href', 'https://open.spotify.com/track/' + id);
  expect(link).not.toHaveAttribute('aria-label');
});
it('derives entity-specific Spotify link names from name or catalog item and falls back for blank names', () => {
  const { rerender } = render(
    <SpotifyLink uri={'spotify:track:' + id} name="  Blue Hour  " />,
  );
  expect(
    screen.getByRole('link', { name: 'Open on Spotify: Blue Hour' }),
  ).toHaveAttribute('href', 'https://open.spotify.com/track/' + id);

  const catalogItem: CatalogItem = {
    kind: 'track',
    id,
    name: 'Catalog Song',
    artist: 'Artist A',
    album: null,
    album_id: null,
    image: null,
    genres: [],
    release_date: null,
    source: 'spotify-api',
    recovered_at: '2026-01-01T00:00:00Z',
  };
  rerender(<SpotifyLink item={catalogItem} />);
  expect(
    screen.getByRole('link', { name: 'Open on Spotify: Catalog Song' }),
  ).toHaveAttribute('href', 'https://open.spotify.com/track/' + id);

  rerender(<SpotifyLink uri={'spotify:track:' + id} name="   " />);
  const fallback = screen.getByRole('link', { name: 'Open on Spotify' });
  expect(fallback).not.toHaveAttribute('aria-label');
});
it('shows background limits and sends no completion request until explicitly started', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn(
    async (url: string) =>
      new Response(
        JSON.stringify(
          url === '/api/metadata'
            ? {
                enabled: false,
                connected: true,
                running: false,
                pause_reason: null,
                cooldown_until: 0,
                budget: { used: 4, limit: 50 },
                jobs: [],
                recent: [],
                coverage: {
                  tracks: 100,
                  events: 1000,
                  tracks_with_artwork: 50,
                  events_with_artwork: 700,
                },
              }
            : { selected: 100 },
        ),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  mount(<MetadataPanel />);
  expect(
    await screen.findByText(/4 \/ 50 catalog requests/),
  ).toBeInTheDocument();
  expect(fetcher.mock.calls.every(([url]) => url === '/api/metadata')).toBe(
    true,
  );
  await user.click(
    screen.getByRole('button', { name: 'Queue next 100 tracks' }),
  );
  expect(await screen.findByText(/100 tracks selected/)).toBeInTheDocument();
  expect(
    fetcher.mock.calls.some(([url]) => url === '/api/metadata/backlog'),
  ).toBe(true);
});

it('shows album candidates without making a request and saves only an explicit edition choice', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn<
    (url: string, options: RequestInit) => Promise<Response>
  >(async () => new Response(JSON.stringify({ updated: true })));
  vi.stubGlobal('fetch', fetcher);
  const candidate: CatalogItem = {
    kind: 'track',
    id,
    name: "WHAT's",
    artist: '植田真梨恵',
    album: 'ハートブレイカー',
    album_id: null,
    image: null,
    genres: [],
    release_date: null,
    source: 'legacy-cache',
    recovered_at: '2026-09-09',
  };
  mount(
    <EditionChooser
      name={candidate.name}
      artist={candidate.artist}
      candidates={[
        candidate,
        { ...candidate, id: 'z'.repeat(22), album: "WHAT's" },
      ]}
    />,
  );
  expect(fetcher).not.toHaveBeenCalled();
  expect(screen.getByText('ハートブレイカー')).toBeInTheDocument();
  await user.click(
    screen.getAllByRole('button', { name: 'Use this edition' })[0],
  );
  expect(
    await screen.findByText(
      'Display edition saved. Listening history is unchanged.',
    ),
  ).toBeInTheDocument();
  expect(JSON.parse(fetcher.mock.calls[0]![1].body as string)).toEqual({
    name: "WHAT's",
    artist: '植田真梨恵',
    id,
  });
});

it('lets the owner remove a saved association', async () => {
  const user = userEvent.setup();
  const fetcher = vi.fn<
    (url: string, options: RequestInit) => Promise<Response>
  >(async () => new Response(JSON.stringify({ updated: true })));
  vi.stubGlobal('fetch', fetcher);
  mount(
    <EditionChooser
      name="Song"
      artist="Artist"
      candidates={[]}
      selected={id}
    />,
  );
  await user.click(
    screen.getByRole('button', { name: 'Remove display association' }),
  );
  expect(
    await screen.findByText('Display association removed.'),
  ).toBeInTheDocument();
  expect(fetcher.mock.calls[0]![1].method).toBe('DELETE');
});

it('explains why a name-only entry has no local edition candidates', () => {
  mount(
    <EditionChooser name="Uncached song" artist="Artist" candidates={[]} />,
  );
  expect(screen.getByText(/No matching edition is saved/)).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Use this edition' }),
  ).not.toBeInTheDocument();
});

it('says a pending edition save on its button and renders save errors as alerts', async () => {
  const user = userEvent.setup();
  let resolveRequest!: (response: Response) => void;
  const fetcher = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetcher);
  const candidate: CatalogItem = {
    kind: 'track',
    id,
    name: 'Song',
    artist: 'Artist',
    album: 'Album',
    album_id: null,
    image: null,
    genres: [],
    release_date: null,
    source: 'legacy-cache',
    recovered_at: '2026-09-09',
  };
  mount(
    <EditionChooser name="Song" artist="Artist" candidates={[candidate]} />,
  );
  const chooseButton = screen.getByRole('button', { name: 'Use this edition' });
  await user.click(chooseButton);
  // The pending save is said on the button itself: no line appears below.
  expect(chooseButton).toBeDisabled();
  expect(chooseButton).toHaveAccessibleName('Saving…');
  expect(chooseButton).toHaveAttribute('aria-busy', 'true');
  expect(chooseButton.closest('section')).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  resolveRequest(
    new Response(JSON.stringify({ error: 'Edition could not be saved.' }), {
      status: 500,
    }),
  );
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveClass('error');
  expect(alert).toHaveTextContent('Edition could not be saved.');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(chooseButton).toBeEnabled();
  expect(chooseButton).toHaveAccessibleName('Use this edition');
  expect(chooseButton).toHaveAttribute('aria-busy', 'false');
});

it('shows retryable query errors and separates mutation failures into role=alert in MetadataPanel', async () => {
  const user = userEvent.setup();
  let failQuery = true;
  let failMutation = true;
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/metadata') {
      if (failQuery) {
        return new Response(
          JSON.stringify({ error: 'Metadata service offline.' }),
          { status: 503 },
        );
      }
      return new Response(
        JSON.stringify({
          enabled: false,
          connected: true,
          running: false,
          pause_reason: null,
          cooldown_until: 0,
          budget: { used: 2, limit: 50 },
          jobs: [],
          recent: [],
          coverage: {
            tracks: 54,
            events: 385,
            tracks_with_artwork: 10,
            events_with_artwork: 100,
          },
        }),
      );
    }
    if (failMutation) {
      return new Response(
        JSON.stringify({ error: 'Queueing tracks failed.' }),
        { status: 500 },
      );
    }
    return new Response(JSON.stringify({ selected: 25 }));
  });
  vi.stubGlobal('fetch', fetcher);
  mount(<MetadataPanel />);
  const queryAlert = await screen.findByRole('alert');
  expect(queryAlert).toHaveTextContent('Metadata service offline.');
  failQuery = false;
  await user.click(
    within(queryAlert).getByRole('button', { name: 'Try again' }),
  );
  expect(
    await screen.findByText(/2 \/ 50 catalog requests/),
  ).toBeInTheDocument();

  await user.click(
    screen.getByRole('button', { name: 'Queue next 100 tracks' }),
  );
  const mutationAlert = await screen.findByRole('alert');
  expect(mutationAlert).toHaveTextContent('Queueing tracks failed.');
  failMutation = false;
  await user.click(
    within(mutationAlert).getByRole('button', { name: 'Try again' }),
  );
  expect(await screen.findByRole('status')).toHaveTextContent(
    '25 tracks selected',
  );
});
