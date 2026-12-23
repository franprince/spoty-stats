import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { Artwork } from '../../src/components/Artwork';
import { EntityDetails } from '../../src/components/EntityDetails';
import type {
  CatalogItem,
  CatalogListItem,
  Ranking,
} from '../../src/shared/types';
import { renderWithQuery } from './fixtures/query-harness';
import { restoreDialog, stubDialog } from './fixtures/dialog';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  restoreDialog();
});
const catalog: CatalogItem = {
  kind: 'artist',
  id: 'a'.repeat(22),
  name: 'Artist',
  artist: 'Artist',
  album: null,
  album_id: null,
  image: 'https://i.scdn.co/image/abc',
  genres: ['rock'],
  release_date: null,
  source: 'legacy-cache',
  recovered_at: '2026-09-08T12:00:00Z',
};
const item: Ranking = {
  key: 'artist',
  name: 'Artist',
  artist: 'Artist',
  uri: null,
  count: 2,
  measured_ms: 120000,
  measured_events: 2,
  first_observed: '2026-01-01',
  catalog,
};

it('falls back accessibly when an image is absent or fails, and retries a different image', () => {
  const { rerender } = render(<Artwork name="Artist" artist />);
  expect(
    screen.getByRole('img', { name: 'No saved artwork for Artist' }),
  ).toBeInTheDocument();
  rerender(<Artwork item={catalog} name="Artist" artist />);
  const image = screen.getByRole('img', { name: 'Artist artist image' });
  expect(
    screen.getByRole('link', { name: 'Open Artist on Spotify' }),
  ).toHaveAttribute('href', `https://open.spotify.com/artist/${catalog.id}`);
  // The browser reports load failures; user-event has no equivalent.
  fireEvent.error(image);
  expect(
    screen.getByRole('img', { name: 'No saved artwork for Artist' }),
  ).toBeInTheDocument();
  rerender(
    <Artwork
      item={{ ...catalog, fetched_at: '2026-09-09T12:00:00Z' }}
      name="Artist"
      artist
    />,
  );
  expect(
    screen.getByRole('img', { name: 'Artist artist image' }),
  ).toHaveAttribute('src', catalog.image);
  rerender(
    <Artwork
      item={{ ...catalog, image: 'https://i.scdn.co/image/def' }}
      name="Artist"
      artist
    />,
  );
  expect(
    screen.getByRole('img', { name: 'Artist artist image' }),
  ).toHaveAttribute('src', 'https://i.scdn.co/image/def');
});

it('loads details with the current filters, shows cache provenance and unknown time, and closes', async () => {
  const user = userEvent.setup();
  // jsdom does not manage a browser top layer; browser smoke tests cover modal focus and Escape.
  stubDialog();
  const fetcher = vi.fn(async (input: string) => {
    if (!input.startsWith('/api/entity?'))
      throw new Error('Unexpected request');
    return new Response(
      JSON.stringify({
        kind: 'artist',
        key: 'artist',
        name: 'Artist',
        artist: 'Artist',
        catalog,
        events: 2,
        measured_ms: 0,
        measured_events: 0,
        first: '2026-01-01T12:00:00Z',
        last: '2026-01-02T12:00:00Z',
        tracks: [],
        albums: [],
      }),
    );
  });
  vi.stubGlobal('fetch', fetcher);
  const close = vi.fn();
  renderWithQuery(
    <EntityDetails
      kind="artist"
      item={item}
      query="range=28d&anchor=latest&timezone=UTC"
      timezone="UTC"
      close={close}
    />,
  );
  // No listen has a measured duration: the deck says its hours are unknown.
  expect(await screen.findByText('unknown')).toBeInTheDocument();
  expect(screen.getByText('measured hours')).toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Artist' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Catalog & options' }));
  expect(screen.getByText('rock')).toBeInTheDocument();
  expect(
    screen.getByText(/Original fetch date is unknown/),
  ).toBeInTheDocument();
  expect(fetcher.mock.calls[0]?.[0]).toBe(
    '/api/entity?range=28d&anchor=latest&timezone=UTC&kind=artist&key=artist',
  );
  await user.click(screen.getByRole('button', { name: 'Close details' }));
  expect(close).toHaveBeenCalledOnce();
});

it('shows representative album artwork without inventing a Spotify link and respects hidden covers', () => {
  const { rerender } = render(
    <Artwork name="Album" fallbackImage={catalog.image} />,
  );
  const image = screen.getByRole('img', {
    name: 'Album representative cover artwork',
  });
  expect(image).toHaveAttribute('src', catalog.image);
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  // The browser reports load failures; user-event has no equivalent.
  fireEvent.error(image);
  expect(
    screen.getByRole('img', { name: 'No saved artwork for Album' }),
  ).toBeInTheDocument();
  rerender(
    <Artwork
      name="Album"
      item={{
        ...catalog,
        kind: 'album',
        image: null,
        overrides: { image: null },
      }}
      fallbackImage="https://i.scdn.co/image/other"
    />,
  );
  expect(
    screen.getByRole('img', { name: 'No saved artwork for Album' }),
  ).toBeInTheDocument();
});

it('keeps an unmatched album cover visible in details without enabling edition-specific actions', async () => {
  const user = userEvent.setup();
  stubDialog();
  const album = { ...item, key: 'artist:album', name: 'Album', catalog: null };
  const fetcher = vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          kind: 'album',
          key: album.key,
          name: album.name,
          artist: album.artist,
          catalog: null,
          album_artwork: {
            image: catalog.image,
            source_track_id: 'b'.repeat(22),
          },
          events: 2,
          measured_ms: 120000,
          measured_events: 2,
          first: '2026-01-01T12:00:00Z',
          last: '2026-01-02T12:00:00Z',
          tracks: [],
          albums: [],
        }),
      ),
  );
  vi.stubGlobal('fetch', fetcher);
  renderWithQuery(
    <EntityDetails
      kind="album"
      item={album}
      query="timezone=UTC"
      timezone="UTC"
      close={vi.fn()}
    />,
  );
  expect(
    await screen.findByRole('img', {
      name: 'Album representative cover artwork',
    }),
  ).toHaveAttribute('src', catalog.image);
  await user.click(screen.getByRole('button', { name: 'Catalog & options' }));
  expect(
    screen.getByText('Representative cover from a saved track on this album.'),
  ).toBeInTheDocument();
  expect(screen.getByText(/No unambiguous catalog match/)).toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /Fetch missing details/ }),
  ).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledOnce();
});

it('handles a slim catalog item in EntityDetails while /api/entity is pending and renders full metadata once loaded', async () => {
  const user = userEvent.setup();
  stubDialog();
  const slimCatalogItem: CatalogListItem = {
    kind: 'artist',
    id: 'a'.repeat(22),
    name: 'Artist',
    image: 'https://i.scdn.co/image/abc',
    recovered_at: '2026-09-08T12:00:00Z',
  };
  let resolveEntity!: (response: Response) => void;
  const pendingEntity = new Promise<Response>((resolve) => {
    resolveEntity = resolve;
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(() => pendingEntity),
  );
  renderWithQuery(
    <EntityDetails
      kind="artist"
      item={{ ...item, catalog: slimCatalogItem }}
      query="range=28d&anchor=latest&timezone=UTC"
      timezone="UTC"
      close={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Catalog & options' }));
  expect(screen.getByText('Saved catalog data')).toBeInTheDocument();
  expect(
    screen.queryByText(/No unambiguous catalog match/),
  ).not.toBeInTheDocument();

  resolveEntity(
    new Response(
      JSON.stringify({
        kind: 'artist',
        key: 'artist',
        name: 'Artist',
        artist: 'Artist',
        catalog,
        events: 2,
        measured_ms: 120000,
        measured_events: 2,
        first: '2026-01-01T12:00:00Z',
        last: '2026-01-02T12:00:00Z',
        tracks: [],
        albums: [],
      }),
    ),
  );
  expect(await screen.findByText('rock')).toBeInTheDocument();
  expect(
    screen.getByText(/Original fetch date is unknown/),
  ).toBeInTheDocument();
});
