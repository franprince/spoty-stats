import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ArtistArt,
  ArtistThumbnail,
} from '../../src/components/artwork/ArtistArt';
import { FrameEditor } from '../../src/components/artwork/FrameEditor';
import {
  center,
  useArtistFrame,
  type ArtistFrame,
} from '../../src/components/artwork/frames';
import { PreferenceContext } from '../../src/preferences';
import { ReadOnlyContext } from '../../src/read-only';
import {
  applyPreference,
  type PreferenceChange,
  type Preferences,
} from '../../src/shared/preferences';

function createMockIndexedDB(initialEntries: Record<string, unknown> = {}) {
  const store = new Map<string, unknown>(Object.entries(initialEntries));
  const stats = {
    opens: 0,
    transactions: 0,
    readTransactions: 0,
    writeTransactions: 0,
    getAllKeysCalls: 0,
    getKeys: [] as string[],
    putKeys: [] as string[],
    deleteKeys: [] as string[],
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
      if (mode === 'readwrite') stats.writeTransactions += 1;
      else stats.readTransactions += 1;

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
              const keyStr = String(key);
              stats.putKeys.push(keyStr);
              store.set(keyStr, value);
              return makeRequest(key);
            },
            delete(key: IDBValidKey) {
              const keyStr = String(key);
              stats.deleteKeys.push(keyStr);
              store.delete(keyStr);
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
    open(name: string, version?: number) {
      expect(name).toBe('music-stats-frames');
      expect(version).toBe(1);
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

function ThumbnailList({ page, count = 50 }: { page: number; count?: number }) {
  const start = page * count;
  return (
    <div data-testid="thumbnail-list">
      {Array.from({ length: count }, (_, index) => {
        const id = `artist-${start + index}`;
        return (
          <div key={id} data-testid={`row-${id}`}>
            <ArtistThumbnail artistKey={id} name={`Artist ${start + index}`} />
          </div>
        );
      })}
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Artist frame IndexedDB key-index gating', () => {
  it('opens 1 IDB transaction for 50 uncustomized ArtistThumbnail rows and 0 more on pagination', async () => {
    const mock = createMockIndexedDB();
    vi.stubGlobal('indexedDB', mock.factory);
    const client = makeQueryClient();

    const { rerender } = render(
      <QueryClientProvider client={client}>
        <ThumbnailList page={0} count={50} />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(mock.stats.getAllKeysCalls).toBe(1);
    });
    // Allow any follow-up microtasks/effects to settle.
    await act(async () => {
      await Promise.resolve();
    });

    expect(mock.stats.transactions).toBe(1);
    expect(mock.stats.readTransactions).toBe(1);
    expect(mock.stats.getKeys).toEqual([]);
    expect(
      screen.getByTestId('row-artist-49').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Sleeve');

    // Paginate to 50 completely new uncustomized artist rows.
    rerender(
      <QueryClientProvider client={client}>
        <ThumbnailList page={1} count={50} />
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(mock.stats.transactions).toBe(1);
    expect(mock.stats.getAllKeysCalls).toBe(1);
    expect(mock.stats.getKeys).toEqual([]);
    expect(screen.getByTestId('row-artist-99')).toBeInTheDocument();

    client.clear();
  });

  it('opens at most 1 + K IDB transactions for 50 rows with K customized artists and never reads off-screen photo blobs', async () => {
    const offscreenBlob = new Blob(['large-photo-bytes'], {
      type: 'image/jpeg',
    });
    const customA: ArtistFrame = {
      style: 'Gallery',
      mat: 'Apricot',
      size: 24,
      pad: 10,
      source: 'Initials',
      ...center,
    };
    const customB: ArtistFrame = {
      style: 'Bare',
      mat: 'Ink',
      size: 32,
      pad: 0,
      source: 'Catalog',
      ...center,
    };
    const offscreenFrame: ArtistFrame = {
      style: 'Sleeve',
      mat: 'Lilac',
      size: 28,
      pad: 7,
      source: 'Photo',
      photo: offscreenBlob,
      ...center,
    };

    const mock = createMockIndexedDB({
      'artist:artist-3': customA,
      'artist:artist-42': customB,
      'artist:offscreen-artist': offscreenFrame,
    });
    vi.stubGlobal('indexedDB', mock.factory);
    const client = makeQueryClient();

    render(
      <QueryClientProvider client={client}>
        <ThumbnailList page={0} count={50} />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByTestId('row-artist-3').querySelector('.artist-art'),
      ).toHaveAttribute('data-finish', 'Gallery');
      expect(
        screen.getByTestId('row-artist-42').querySelector('.artist-art'),
      ).toHaveAttribute('data-finish', 'Bare');
    });

    // 1 getAllKeys() + 2 mounted customized artists = 3 total transactions.
    expect(mock.stats.getAllKeysCalls).toBe(1);
    expect(mock.stats.transactions).toBe(3);
    expect(mock.stats.getKeys.sort()).toEqual([
      'artist:artist-3',
      'artist:artist-42',
    ]);
    expect(mock.stats.getKeys).not.toContain('artist:offscreen-artist');
    expect(mock.stats.getKeys).not.toContain('default');
    expect(
      screen.getByTestId('row-artist-0').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Sleeve');

    client.clear();
  });

  it('syncs creating, updating, setting as default, and resetting a local frame across ArtistThumbnail and FrameEditor without reload', async () => {
    const mock = createMockIndexedDB();
    vi.stubGlobal('indexedDB', mock.factory);
    const client = makeQueryClient();
    const user = userEvent.setup();

    function EditorHarness({ artistKey }: { artistKey: string }) {
      const control = useArtistFrame(artistKey);
      return (
        <div>
          <div data-testid="editor-art">
            <ArtistArt
              control={control}
              artistKey={artistKey}
              name="Target Artist"
            />
          </div>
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
        <div data-testid="target-thumb">
          <ArtistThumbnail artistKey="target" name="Target Artist" />
        </div>
        <div data-testid="other-thumb">
          <ArtistThumbnail artistKey="other" name="Other Artist" />
        </div>
        <EditorHarness artistKey="target" />
      </QueryClientProvider>,
    );

    const openButton = screen.getByRole('button', { name: 'Open editor' });
    await waitFor(() => expect(openButton).toBeEnabled());

    // 1. Create a custom local frame (Gallery + Apricot) and save.
    await user.click(openButton);
    const editor = screen.getByRole('region', { name: 'Artwork frame' });
    await user.click(within(editor).getByRole('button', { name: 'Gallery' }));
    await user.click(within(editor).getByRole('button', { name: 'Apricot' }));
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
      screen.getByTestId('editor-art').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Gallery');
    expect(
      screen.getByTestId('other-thumb').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Sleeve');
    expect(client.getQueryData<Set<string>>(['frame-keys'])).toEqual(
      new Set(['artist:target']),
    );

    // 2. Update the frame to Bare and set as default for other artists.
    await user.click(openButton);
    const editor2 = screen.getByRole('region', { name: 'Artwork frame' });
    await user.click(within(editor2).getByRole('button', { name: 'Bare' }));
    await user.click(
      within(editor2).getByRole('checkbox', {
        name: /default for other artists/i,
      }),
    );
    await user.click(within(editor2).getByRole('button', { name: 'Done' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Artwork frame' }),
      ).not.toBeInTheDocument();
    });

    expect(
      screen.getByTestId('target-thumb').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Bare');
    expect(
      screen.getByTestId('editor-art').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Bare');
    expect(
      screen.getByTestId('other-thumb').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Bare');
    expect(client.getQueryData<Set<string>>(['frame-keys'])).toEqual(
      new Set(['artist:target', 'default']),
    );

    // 3. Reset the target artist frame; it should fall back to the saved default
    //    and remove 'artist:target' from both IDB and the cached key index.
    //    First set target back to Gallery so we can verify reset reverts to Bare default.
    await user.click(openButton);
    const editor3 = screen.getByRole('region', { name: 'Artwork frame' });
    await user.click(within(editor3).getByRole('button', { name: 'Gallery' }));
    await user.click(within(editor3).getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(
        screen.getByTestId('target-thumb').querySelector('.artist-art'),
      ).toHaveAttribute('data-finish', 'Gallery');
    });

    await user.click(openButton);
    const editor4 = screen.getByRole('region', { name: 'Artwork frame' });
    await user.click(within(editor4).getByRole('button', { name: 'Reset' }));
    await user.click(
      within(editor4).getByRole('button', { name: 'Confirm reset' }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Artwork frame' }),
      ).not.toBeInTheDocument();
    });

    expect(
      screen.getByTestId('target-thumb').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Bare');
    expect(
      screen.getByTestId('editor-art').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Bare');
    expect(mock.store.has('artist:target')).toBe(false);
    expect(client.getQueryData<Set<string>>(['frame-keys'])).toEqual(
      new Set(['default']),
    );
    expect(client.getQueryData(['frame', 'artist:target'])).toBeNull();

    client.clear();
  });

  it('preserves readOnly precedence without opening IDB and handles missing indexedDB', async () => {
    const mock = createMockIndexedDB({
      'artist:a1': {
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

    render(
      <QueryClientProvider client={client}>
        <ReadOnlyContext.Provider
          value={{
            defaultFrame: { style: 'Bare', mat: 'Ink', size: 30, pad: 0 },
            frames: {},
          }}
        >
          <div data-testid="readonly-thumb">
            <ArtistThumbnail artistKey="a1" name="Public Artist" />
          </div>
        </ReadOnlyContext.Provider>
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });

    expect(mock.stats.opens).toBe(0);
    expect(mock.stats.transactions).toBe(0);
    expect(
      screen.getByTestId('readonly-thumb').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Bare');

    cleanup();
    client.clear();

    // Also verify missing indexedDB (SSR / restricted environment) works cleanly.
    vi.stubGlobal('indexedDB', undefined);
    render(
      <QueryClientProvider client={client}>
        <div data-testid="no-idb-thumb">
          <ArtistThumbnail artistKey="a1" name="No IDB Artist" />
        </div>
      </QueryClientProvider>,
    );

    expect(
      screen.getByTestId('no-idb-thumb').querySelector('.artist-art'),
    ).toHaveAttribute('data-finish', 'Sleeve');

    client.clear();
  });

  it('merges archive-synced preferences with local device photo overrides identically', async () => {
    const localPhoto = new Blob(['photo'], { type: 'image/png' });
    const mock = createMockIndexedDB({
      'artist:a1': {
        style: 'Sleeve',
        mat: 'Ivory',
        size: 28,
        pad: 7,
        source: 'Photo',
        photo: localPhoto,
        fill: true,
        zoom: 140,
        x: 30,
        y: 60,
      } satisfies ArtistFrame,
    });
    vi.stubGlobal('indexedDB', mock.factory);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:local-photo');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const client = makeQueryClient();
    let prefs: Preferences = {
      frames: {
        'artist:a1': {
          style: 'Gallery',
          mat: 'Lilac',
          size: 26,
          pad: 9,
          source: 'Catalog',
        },
      },
    };
    const save = vi.fn(async (change: PreferenceChange) => {
      prefs = applyPreference(prefs, change);
    });

    render(
      <QueryClientProvider client={client}>
        <PreferenceContext.Provider
          value={{ values: prefs, save, failed: false }}
        >
          <div data-testid="merged-thumb">
            <ArtistThumbnail artistKey="a1" name="Merged Artist" />
          </div>
        </PreferenceContext.Provider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      const img = screen
        .getByTestId('merged-thumb')
        .querySelector('img[alt*="local photo"]');
      expect(img).not.toBeNull();
    });

    const art = screen.getByTestId('merged-thumb').querySelector('.artist-art');
    expect(art).toHaveAttribute('data-finish', 'Gallery');
    expect(art).toHaveStyle({ '--art-zoom': '1.4', '--art-x': '30%' });

    client.clear();
  });

  it('reads a local photo written after the key index was cached when opening the editor and deletes it on reset', async () => {
    const mock = createMockIndexedDB();
    vi.stubGlobal('indexedDB', mock.factory);
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:other-tab-photo');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const client = makeQueryClient();
    const user = userEvent.setup();
    let prefs: Preferences = { frames: {} };
    const save = vi.fn(async (change: PreferenceChange) => {
      prefs = applyPreference(prefs, change);
    });

    function EditorHarness({ artistKey }: { artistKey: string }) {
      const control = useArtistFrame(artistKey);
      return (
        <div>
          <div data-testid="editor-art">
            <ArtistArt
              control={control}
              artistKey={artistKey}
              name="Target Artist"
            />
          </div>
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

    function Harness({ showEditor }: { showEditor: boolean }) {
      return (
        <QueryClientProvider client={client}>
          <PreferenceContext.Provider
            value={{ values: prefs, save, failed: false }}
          >
            <div data-testid="target-thumb">
              <ArtistThumbnail artistKey="target" name="Target Artist" />
            </div>
            {showEditor && <EditorHarness artistKey="target" />}
          </PreferenceContext.Provider>
        </QueryClientProvider>
      );
    }

    // 1. Load and cache the key index via thumbnails before any local photo exists.
    const { rerender } = render(<Harness showEditor={false} />);

    await waitFor(() => {
      expect(mock.stats.getAllKeysCalls).toBe(1);
    });
    expect(client.getQueryData<Set<string>>(['frame-keys'])).toEqual(new Set());

    // 2. Simulate another tab saving a local photo to IndexedDB after the index was cached.
    const otherTabPhoto = new Blob(['other-tab-photo'], { type: 'image/png' });
    mock.store.set('artist:target', {
      style: 'Sleeve',
      mat: 'Ivory',
      size: 28,
      pad: 7,
      source: 'Photo',
      photo: otherTabPhoto,
      fill: true,
      zoom: 125,
      x: 40,
      y: 60,
    } satisfies ArtistFrame);

    // 3. Mount the editor for this artist; it must read its own key before enabling.
    rerender(<Harness showEditor />);

    const openButton = screen.getByRole('button', { name: 'Open editor' });
    expect(openButton).toBeDisabled();
    await waitFor(() => expect(openButton).toBeEnabled());
    expect(mock.stats.getKeys).toContain('artist:target');

    // 4. Open the editor and verify the local photo is visible.
    await user.click(openButton);
    const editor = screen.getByRole('region', { name: 'Artwork frame' });
    expect(
      screen.getByTestId('editor-art').querySelector('img[alt*="local photo"]'),
    ).not.toBeNull();
    expect(
      within(editor).getByRole('button', { name: 'Photo' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(editor).getByRole('button', { name: 'Remove local photo' }),
    ).toBeInTheDocument();

    // 5. Reset and confirm; the local photo must be deleted from IndexedDB.
    await user.click(within(editor).getByRole('button', { name: 'Reset' }));
    await user.click(
      within(editor).getByRole('button', { name: 'Confirm reset' }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole('region', { name: 'Artwork frame' }),
      ).not.toBeInTheDocument();
    });

    expect(mock.stats.deleteKeys).toContain('artist:target');
    expect(mock.store.has('artist:target')).toBe(false);
    expect(
      screen.getByTestId('editor-art').querySelector('img[alt*="local photo"]'),
    ).toBeNull();
    expect(
      screen
        .getByTestId('target-thumb')
        .querySelector('img[alt*="local photo"]'),
    ).toBeNull();

    client.clear();
  });
});
