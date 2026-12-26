import '@testing-library/jest-dom/vitest';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ArtistArt,
  ArtistThumbnail,
} from '../../src/components/artwork/ArtistArt';
import { ArtistFramesProvider } from '../../src/components/artwork/ArtistFramesProvider';
import { FrameEditor } from '../../src/components/artwork/FrameEditor';
import {
  center,
  useArtistFrame,
  type ArtistFrame,
  type Finish,
} from '../../src/components/artwork/frames';
import { RecordWall } from '../../src/components/home/RecordWall';
import { ReadOnlyContext } from '../../src/read-only';
import type { HomeMonth, HomeTimeline } from '../../src/shared/home-timeline';

function createMockIndexedDB(initialEntries: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(initialEntries));
  const stats = {
    opens: 0,
    transactions: 0,
    getAllKeysCalls: 0,
    getKeys: [] as string[],
  };

  function makeRequest<T>(value: T): IDBRequest<T> {
    const req: {
      result: T;
      error: DOMException | null;
      onsuccess: ((ev: Event) => void) | null;
      onerror: ((ev: Event) => void) | null;
    } = {
      result: value,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      req.onsuccess?.(new Event('success'));
    });
    return req as unknown as IDBRequest<T>;
  }

  const db = {
    onversionchange: null as (() => void) | null,
    onclose: null as (() => void) | null,
    close: vi.fn(),
    createObjectStore: vi.fn(),
    transaction(_storeName: string, mode: IDBTransactionMode = 'readonly') {
      stats.transactions += 1;
      const tx: {
        error: DOMException | null;
        oncomplete: ((ev: Event) => void) | null;
        onabort: ((ev: Event) => void) | null;
        objectStore: () => IDBObjectStore;
      } = {
        error: null,
        oncomplete: null,
        onabort: null,
        objectStore() {
          return {
            getAllKeys() {
              stats.getAllKeysCalls += 1;
              return makeRequest(Array.from(store.keys()));
            },
            get(key: IDBValidKey) {
              const keyStr = String(key);
              stats.getKeys.push(keyStr);
              return makeRequest(store.get(keyStr));
            },
            put(value: unknown, key: IDBValidKey) {
              store.set(String(key), value);
              return makeRequest(key);
            },
            delete(key: IDBValidKey) {
              store.delete(String(key));
              return makeRequest(undefined);
            },
          } as unknown as IDBObjectStore;
        },
      };

      if (mode === 'readwrite') {
        queueMicrotask(() => {
          tx.oncomplete?.(new Event('complete'));
        });
      }

      return tx as unknown as IDBTransaction;
    },
  };

  const factory = {
    open() {
      stats.opens += 1;
      const req: {
        result: typeof db;
        error: DOMException | null;
        onupgradeneeded: ((ev: Event) => void) | null;
        onsuccess: ((ev: Event) => void) | null;
        onerror: ((ev: Event) => void) | null;
      } = {
        result: db,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };
      queueMicrotask(() => {
        req.onsuccess?.(new Event('success'));
      });
      return req as unknown as IDBOpenDBRequest;
    },
  };

  return { factory, store, stats };
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
}

function countFrameObservers(client: QueryClient): number {
  return client
    .getQueryCache()
    .getAll()
    .filter(
      (query) =>
        query.queryKey[0] === 'frame-keys' || query.queryKey[0] === 'frame',
    )
    .reduce((sum, query) => sum + query.getObserversCount(), 0);
}

function countArtistFrameObservers(client: QueryClient): number {
  return client
    .getQueryCache()
    .getAll()
    .filter(
      (query) =>
        query.queryKey[0] === 'frame' &&
        typeof query.queryKey[1] === 'string' &&
        query.queryKey[1].startsWith('artist:'),
    )
    .reduce((sum, query) => sum + query.getObserversCount(), 0);
}

function buildTwentyYearTimeline(): HomeTimeline {
  const months: HomeMonth[] = [];
  for (let year = 2007; year <= 2026; year++) {
    for (let m = 1; m <= 12; m++) {
      const idx = (year - 2007) * 12 + (m - 1);
      const artistIndex = idx % 120;
      const key = `artist-${artistIndex}`;
      const name = `Artist ${artistIndex}`;
      months.push({
        month: `${year}-${String(m).padStart(2, '0')}`,
        events: 40,
        measured_ms: 4_800_000,
        measured_events: 40,
        active_days: 14,
        partial: false,
        supported: true,
        leaders: [
          {
            key,
            name,
            events: 24,
            measured_ms: 2_880_000,
            share: 0.6,
            time_share: 0.6,
          },
        ],
        songs: [],
        albums: [],
      });
    }
  }
  return {
    revision: 'rev-20y',
    period: { from: '2007-01-01', to: '2026-12-31' },
    from: '2007-01-01',
    to: '2026-12-31',
    truncated: false,
    summary: {
      events: months.length * 40,
      measured_ms: months.length * 4_800_000,
      measured_events: months.length * 40,
      active_days: months.length * 14,
      months: months.length,
      leaders: months[0].leaders,
      songs: [],
      albums: [],
    },
    months,
    media: {},
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ArtistFramesProvider shared query hoisting', () => {
  it('registers at most 2 frame observers across 72 initial and 240 expanded uncustomized RecordWall thumbnails', async () => {
    const mock = createMockIndexedDB();
    vi.stubGlobal('indexedDB', mock.factory);
    const client = makeQueryClient();
    const timeline = buildTwentyYearTimeline();
    const query = 'timezone=UTC&range=all&content=music&minimum_ms=0';
    client.setQueryData(['home-timeline', query], timeline);

    const { container, rerender } = render(
      <QueryClientProvider client={client}>
        <ArtistFramesProvider>
          <RecordWall
            query={query}
            shared
            deck={timeline.months}
            period={null}
            selected={null}
            opened={false}
            onOpen={() => {}}
            onChoose={() => {}}
          />
        </ArtistFramesProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(mock.stats.getAllKeysCalls).toBe(1);
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Initial 6-year view: 72 thumbnails, at most 2 frame observers, 0 artist observers.
    expect(container.querySelectorAll('.artist-art')).toHaveLength(72);
    expect(countFrameObservers(client)).toBeLessThanOrEqual(2);
    expect(countArtistFrameObservers(client)).toBe(0);
    expect(mock.stats.transactions).toBe(1);

    // Expand to all 20 years (240 thumbnails): still at most 2 frame observers.
    rerender(
      <QueryClientProvider client={client}>
        <ArtistFramesProvider>
          <RecordWall
            query={query}
            shared
            deck={timeline.months}
            period={null}
            selected={null}
            opened
            onOpen={() => {}}
            onChoose={() => {}}
          />
        </ArtistFramesProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelectorAll('.artist-art')).toHaveLength(240);
    expect(countFrameObservers(client)).toBeLessThanOrEqual(2);
    expect(countArtistFrameObservers(client)).toBe(0);
    expect(mock.stats.transactions).toBe(1);
    expect(mock.stats.getKeys).toEqual([]);

    client.clear();
  });

  it('registers 0 frame observers in read-only mode via ReadOnlyContext or readOnly prop across 240 thumbnails', async () => {
    const mock = createMockIndexedDB({
      'artist:artist-0': {
        style: 'Gallery',
        mat: 'Apricot',
        size: 24,
        pad: 10,
        source: 'Initials',
        ...center,
      },
    });
    vi.stubGlobal('indexedDB', mock.factory);
    const client = makeQueryClient();
    const timeline = buildTwentyYearTimeline();
    const query = 'timezone=UTC&range=all&content=music&minimum_ms=0';
    client.setQueryData(['home-timeline', query], timeline);

    const { container } = render(
      <QueryClientProvider client={client}>
        <ReadOnlyContext
          value={{
            defaultFrame: { style: 'Bare', mat: 'Ink', size: 30, pad: 0 },
            frames: {
              'artist:artist-0': {
                style: 'Gallery',
                mat: 'Lilac',
                size: 26,
                pad: 8,
                source: 'Catalog',
              },
            },
          }}
        >
          <ArtistFramesProvider>
            <RecordWall
              query={query}
              shared
              deck={timeline.months}
              period={null}
              selected={null}
              opened
              onOpen={() => {}}
              onChoose={() => {}}
            />
          </ArtistFramesProvider>
        </ReadOnlyContext>
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(container.querySelectorAll('.artist-art')).toHaveLength(240);
    expect(countFrameObservers(client)).toBe(0);
    expect(mock.stats.opens).toBe(0);
    expect(mock.stats.transactions).toBe(0);

    cleanup();
    client.clear();

    // Also verify readOnly prop on ArtistFramesProvider wrapping ReadOnlyContext (public-bootstrap shape).
    client.setQueryData(['home-timeline', query], timeline);
    const { container: container2 } = render(
      <QueryClientProvider client={client}>
        <ArtistFramesProvider readOnly>
          <ReadOnlyContext
            value={{
              defaultFrame: { style: 'Bare', mat: 'Ink', size: 30, pad: 0 },
              frames: {},
            }}
          >
            <RecordWall
              query={query}
              shared
              deck={timeline.months}
              period={null}
              selected={null}
              opened
              onOpen={() => {}}
              onChoose={() => {}}
            />
          </ReadOnlyContext>
        </ArtistFramesProvider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(container2.querySelectorAll('.artist-art')).toHaveLength(240);
    expect(countFrameObservers(client)).toBe(0);
    expect(mock.stats.opens).toBe(0);
    expect(mock.stats.transactions).toBe(0);
    expect(container2.querySelector('.artist-art')).toHaveAttribute(
      'data-finish',
      'Bare',
    );

    client.clear();
  });

  it('mounts exactly 1 artist-specific observer per customized thumbnail and 0 for uncustomized siblings', async () => {
    const localPhoto = new Blob(['photo-bytes'], { type: 'image/png' });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:custom-photo');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const customPhoto: ArtistFrame = {
      style: 'Gallery',
      mat: 'Apricot',
      size: 24,
      pad: 10,
      source: 'Photo',
      photo: localPhoto,
      fill: true,
      zoom: 130,
      x: 40,
      y: 60,
    };
    const customFinish: ArtistFrame = {
      style: 'Bare',
      mat: 'Ink',
      size: 30,
      pad: 0,
      source: 'Catalog',
      ...center,
    };

    const mock = createMockIndexedDB({
      'artist:a-2': customPhoto,
      'artist:a-5': customFinish,
      'artist:offscreen': customFinish,
    });
    vi.stubGlobal('indexedDB', mock.factory);
    const client = makeQueryClient();

    render(
      <QueryClientProvider client={client}>
        <ArtistFramesProvider>
          <div>
            {Array.from({ length: 240 }, (_, index) => (
              <div key={index} data-testid={`tile-${index}`}>
                <ArtistThumbnail
                  artistKey={`a-${index}`}
                  name={`Artist ${index}`}
                />
              </div>
            ))}
          </div>
        </ArtistFramesProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByTestId('tile-2').querySelector('img[alt*="local photo"]'),
      ).not.toBeNull();
      expect(
        screen.getByTestId('tile-5').querySelector('.artist-art'),
      ).toHaveAttribute('data-finish', 'Bare');
    });

    expect(
      screen.getByTestId('tile-2').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Gallery');
    expect(
      screen.getByTestId('tile-0').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Sleeve');

    // 2 shared observers + 2 customized artist observers = 4 total.
    expect(countArtistFrameObservers(client)).toBe(2);
    expect(countFrameObservers(client)).toBeLessThanOrEqual(4);
    expect(mock.stats.getAllKeysCalls).toBe(1);
    expect(mock.stats.getKeys.sort()).toEqual(['artist:a-2', 'artist:a-5']);
    expect(mock.stats.getKeys).not.toContain('artist:offscreen');

    client.clear();
  });

  it('mounts and unmounts artist observers live as frames are saved and reset in FrameEditor', async () => {
    const mock = createMockIndexedDB();
    vi.stubGlobal('indexedDB', mock.factory);
    const client = makeQueryClient();
    const user = userEvent.setup();

    function EditorHarness({ artistKey }: { artistKey: string }) {
      const control = useArtistFrame(artistKey);
      return (
        <div>
          <ArtistArt
            control={control}
            artistKey={artistKey}
            name="Target Artist"
          />
          <button
            type="button"
            disabled={!control.ready}
            onClick={control.open}
          >
            Open editor
          </button>
          {control.editing && (
            <FrameEditor control={control} name="Target Artist" />
          )}
        </div>
      );
    }

    render(
      <QueryClientProvider client={client}>
        <ArtistFramesProvider>
          <div data-testid="target-thumb">
            <ArtistThumbnail artistKey="target" name="Target Artist" />
          </div>
          <div data-testid="other-thumb">
            <ArtistThumbnail artistKey="other" name="Other Artist" />
          </div>
          <EditorHarness artistKey="target" />
        </ArtistFramesProvider>
      </QueryClientProvider>,
    );

    const openButton = screen.getByRole('button', { name: 'Open editor' });
    await waitFor(() => expect(openButton).toBeEnabled());

    // Before customization: only the editor holds an artist observer for target.
    expect(
      client
        .getQueryCache()
        .find({ queryKey: ['frame', 'artist:target'] })
        ?.getObserversCount(),
    ).toBe(1);

    // Save a custom finish for target and set as default.
    await user.click(openButton);
    const editor = screen.getByRole('region', { name: 'Artwork frame' });
    await user.click(within(editor).getByRole('button', { name: 'Gallery' }));
    await user.click(
      within(editor).getByRole('checkbox', {
        name: /default for other artists/i,
      }),
    );
    await user.click(within(editor).getByRole('button', { name: 'Done' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Artwork frame' }),
      ).not.toBeInTheDocument();
    });

    expect(
      screen.getByTestId('target-thumb').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Gallery');
    expect(
      screen.getByTestId('other-thumb').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Gallery');
    expect(client.getQueryData<Set<string>>(['frame-keys'])).toEqual(
      new Set(['artist:target', 'default']),
    );
    // Now both editor and target thumbnail observe ['frame', 'artist:target'].
    expect(
      client
        .getQueryCache()
        .find({ queryKey: ['frame', 'artist:target'] })
        ?.getObserversCount(),
    ).toBe(2);

    // Reset target: thumbnail unmounts its artist observer and falls back to default.
    await user.click(openButton);
    const editor2 = screen.getByRole('region', { name: 'Artwork frame' });
    await user.click(within(editor2).getByRole('button', { name: 'Reset' }));
    await user.click(
      within(editor2).getByRole('button', { name: 'Confirm reset' }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Artwork frame' }),
      ).not.toBeInTheDocument();
    });

    expect(client.getQueryData<Set<string>>(['frame-keys'])).toEqual(
      new Set(['default']),
    );
    expect(
      client
        .getQueryCache()
        .find({ queryKey: ['frame', 'artist:target'] })
        ?.getObserversCount(),
    ).toBe(1);
    expect(
      screen.getByTestId('target-thumb').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Gallery');

    client.clear();
  });

  it('reads the frame index again after sign-out removes the cached queries', async () => {
    const mock = createMockIndexedDB();
    vi.stubGlobal('indexedDB', mock.factory);
    const client = makeQueryClient();

    render(
      <QueryClientProvider client={client}>
        <ArtistFramesProvider>
          <div data-testid="thumb">
            <ArtistThumbnail artistKey="a1" name="Artist 1" />
          </div>
        </ArtistFramesProvider>
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(client.getQueryData(['frame-keys'])).toEqual(new Set()),
    );
    const art = () => screen.getByTestId('thumb').querySelector('.artist-art');
    expect(art()).toHaveAttribute('data-finish', 'Sleeve');

    const custom: ArtistFrame = {
      style: 'Bare',
      mat: 'Ink',
      size: 30,
      pad: 0,
      source: 'Catalog',
      ...center,
    };
    mock.store.set('artist:a1', custom);
    act(() => {
      client.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'session',
      });
    });

    await waitFor(() => expect(art()).toHaveAttribute('data-finish', 'Bare'));
    expect(mock.stats.getAllKeysCalls).toBe(2);
    expect(
      client
        .getQueryCache()
        .find({ queryKey: ['frame-keys'] })
        ?.getObserversCount(),
    ).toBe(1);

    client.clear();
  });

  it('registers 0 frame observers when indexedDB is unavailable', () => {
    vi.stubGlobal('indexedDB', undefined);
    const client = makeQueryClient();

    render(
      <QueryClientProvider client={client}>
        <ArtistFramesProvider>
          <div data-testid="no-idb">
            <ArtistThumbnail artistKey="a1" name="No IDB Artist" />
          </div>
        </ArtistFramesProvider>
      </QueryClientProvider>,
    );

    expect(countFrameObservers(client)).toBe(0);
    expect(
      screen.getByTestId('no-idb').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Sleeve');

    client.clear();
  });

  it('ignores cached local photos and local default finish in read-only mode without ArtistFramesProvider', () => {
    const localPhoto = new Blob(['photo-bytes'], { type: 'image/png' });
    const createObjectURL = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:cached-local-photo');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const client = makeQueryClient();
    const cachedDefault: Finish = {
      style: 'Gallery',
      mat: 'Apricot',
      size: 24,
      pad: 10,
    };
    const cachedPhotoFrame: ArtistFrame = {
      style: 'Bare',
      mat: 'Ink',
      size: 30,
      pad: 0,
      source: 'Photo',
      photo: localPhoto,
      fill: true,
      zoom: 130,
      x: 40,
      y: 60,
    };

    client.setQueryData(
      ['frame-keys'],
      new Set(['default', 'artist:a-photo', 'artist:a-shared']),
    );
    client.setQueryData(['frame', 'default'], cachedDefault);
    client.setQueryData(['frame', 'artist:a-photo'], cachedPhotoFrame);
    client.setQueryData(['frame', 'artist:a-shared'], cachedPhotoFrame);

    render(
      <QueryClientProvider client={client}>
        <ReadOnlyContext
          value={{
            frames: {
              'artist:a-shared': {
                style: 'Bare',
                mat: 'Lilac',
                size: 26,
                pad: 0,
                source: 'Catalog',
              },
            },
          }}
        >
          <div data-testid="ro-photo">
            <ArtistThumbnail artistKey="a-photo" name="Photo Artist" />
          </div>
          <div data-testid="ro-default">
            <ArtistThumbnail artistKey="a-default" name="Default Artist" />
          </div>
          <div data-testid="ro-shared">
            <ArtistThumbnail artistKey="a-shared" name="Shared Artist" />
          </div>
        </ReadOnlyContext>
      </QueryClientProvider>,
    );

    const photoTile = screen.getByTestId('ro-photo');
    expect(photoTile.querySelector('img[alt*="local photo"]')).toBeNull();
    expect(photoTile.querySelector('.artist-art')).toHaveAttribute(
      'data-finish',
      'Sleeve',
    );

    const defaultTile = screen.getByTestId('ro-default');
    expect(defaultTile.querySelector('.artist-art')).toHaveAttribute(
      'data-finish',
      'Sleeve',
    );

    const sharedTile = screen.getByTestId('ro-shared');
    expect(sharedTile.querySelector('img[alt*="local photo"]')).toBeNull();
    expect(sharedTile.querySelector('.artist-art')).toHaveAttribute(
      'data-finish',
      'Bare',
    );

    expect(createObjectURL).not.toHaveBeenCalled();

    client.clear();
  });
});
