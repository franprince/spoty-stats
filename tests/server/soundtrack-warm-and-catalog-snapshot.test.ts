import { expect, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { createCatalog, mergeCatalog } from '../../src/server/catalog';
import { createCalculator } from '../../src/server/analytics-cache/calculator';
import {
  genreAllocator,
  unknownGenre,
} from '../../src/server/genre-attribution';
import { soundtrackSetup } from '../../src/server/soundtrack';
import type { CatalogItem, CatalogKind } from '../../src/shared/types';

const trackUri = (n: number) => 'spotify:track:' + String(n).padStart(22, '0');
const spotifyId = (n: number) => String(n).padStart(22, '0');

function instrumentDb(db: ReturnType<typeof openDatabase>) {
  const counts = {
    effectiveEvents: 0,
    catalogRevision: 0,
  };
  const wrappedStatements = new WeakSet<object>();
  const origQuery = db.query.bind(db);
  (db as unknown as { query: typeof db.query }).query = ((
    sql: string,
    ...args: unknown[]
  ) => {
    if (sql.includes('FROM effective_events')) counts.effectiveEvents++;
    const stmt = (
      origQuery as (...a: unknown[]) => ReturnType<typeof db.query>
    )(sql, ...args);
    if (sql.includes('FROM state WHERE key') && !wrappedStatements.has(stmt)) {
      wrappedStatements.add(stmt);
      const origGet = stmt.get.bind(stmt);
      stmt.get = ((...gArgs: unknown[]) => {
        if (gArgs[0] === 'catalog_revision') counts.catalogRevision++;
        return (origGet as (...a: unknown[]) => unknown)(...gArgs);
      }) as typeof stmt.get;
    }
    return stmt;
  }) as typeof db.query;
  return counts;
}

test('createCalculator /api/soundtrack reuses warm statisticalEvents with zero effective_events queries', async () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'warm.json', [
      {
        ts: '2023-01-01T12:00:00Z',
        ms_played: 240_000,
        master_metadata_track_name: 'Song A',
        master_metadata_album_artist_name: 'Alpha',
        master_metadata_album_album_name: 'Album A',
        spotify_track_uri: trackUri(1),
      },
      {
        ts: '2024-03-16T01:00:00Z',
        ms_played: 180_000,
        master_metadata_track_name: 'Song B',
        master_metadata_album_artist_name: 'Beta',
        master_metadata_album_album_name: 'Album B',
        spotify_track_uri: trackUri(2),
      },
    ]);
    mergeCatalog(
      db,
      'artist',
      spotifyId(10),
      { name: 'Beta', genres: ['Rock', 'Indie'] },
      'spotify-api',
    );

    const calc = createCalculator(db);
    // Warm analytics snapshot first.
    await calc(
      { kind: '/api/artists', query: 'all=1', clock: false },
      Date.now(),
    );

    const counts = instrumentDb(db);
    for (const tz of ['UTC', 'America/Argentina/Buenos_Aires']) {
      counts.effectiveEvents = 0;
      const result = await calc(
        {
          kind: '/api/soundtrack',
          query: `timezone=${encodeURIComponent(tz)}`,
          clock: false,
        },
        Date.now(),
      );
      expect(result.status).toBe(200);
      expect(counts.effectiveEvents).toBe(0);

      const expected = JSON.stringify(soundtrackSetup(db, tz));
      expect(new TextDecoder().decode(result.bytes)).toBe(expected);
    }
  } finally {
    db.close();
  }
});

test('soundtrackSetup reuses injected statisticalEvents and catalog without querying effective_events', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'injected.json', [
      {
        ts: '2023-05-01T12:00:00Z',
        ms_played: 200_000,
        master_metadata_track_name: 'Track 1',
        master_metadata_album_artist_name: 'Alpha',
        master_metadata_album_album_name: 'Album 1',
        spotify_track_uri: trackUri(1),
      },
    ]);
    mergeCatalog(
      db,
      'artist',
      spotifyId(1),
      { name: 'Alpha', genres: ['Electronic'] },
      'spotify-api',
    );

    const expected = soundtrackSetup(db, 'UTC');
    // Bump catalog_revision to force choiceLists recomputation without changing data.
    db.run(
      "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='catalog_revision'",
    );

    const counts = instrumentDb(db);
    const catalog = createCatalog(db);
    let snapshotCalls = 0;
    const origSnapshot = catalog.snapshot;
    const spiedCatalog = {
      ...catalog,
      snapshot: () => {
        snapshotCalls++;
        return origSnapshot();
      },
    };
    let loaderCalls = 0;
    const setup = soundtrackSetup(db, 'UTC', {
      statisticalEvents: () => {
        loaderCalls++;
        return [
          {
            content_type: 'music',
            occurred_at: Date.parse('2023-05-01T12:00:00Z'),
            title: 'Track 1',
            artist: 'Alpha',
            uri: trackUri(1),
          },
        ];
      },
      catalog: spiedCatalog,
    });

    expect(loaderCalls).toBe(1);
    expect(snapshotCalls).toBe(1);
    expect(counts.effectiveEvents).toBe(0);
    expect(setup).toEqual(expected);
  } finally {
    db.close();
  }
});

test('genreAllocator reads catalog_revision at most once and memoizes artist fallbacks across 10,000 tracks and 500 artists', () => {
  const db = openDatabase(':memory:');
  try {
    // Add one genre-bearing artist so the catalog is non-empty and exercises
    // full track lookup + artist fallback memoization across all 10,000 tracks.
    mergeCatalog(
      db,
      'artist',
      spotifyId(1),
      { name: 'Artist 0', genres: ['Synthpop'] },
      'spotify-api',
    );

    const catalog = createCatalog(db);
    const counts = instrumentDb(db);

    let artistFallbackFinds = 0;
    const origSnapshot = catalog.snapshot;
    const spiedCatalog = {
      ...catalog,
      snapshot: () => {
        const snap = origSnapshot();
        return {
          ...snap,
          find: (
            kind: CatalogKind,
            name: string,
            artist: string,
            uri?: string | null,
          ) => {
            if (kind === 'artist') artistFallbackFinds++;
            return snap.find(kind, name, artist, uri);
          },
        };
      },
    };

    const allocate = genreAllocator(spiedCatalog, new Map());
    let synthpopCount = 0;
    let unknownCount = 0;
    for (let i = 0; i < 10_000; i++) {
      const artistIdx = i % 500;
      const artistName = `Artist ${artistIdx}`;
      const result = allocate(
        {
          content_type: 'music',
          title: `Track ${i}`,
          artist: artistName,
          uri: trackUri(i),
        },
        { key: artistName.toLowerCase(), name: artistName },
      );
      if (result.has('synthpop')) synthpopCount++;
      if (result.has(unknownGenre)) unknownCount++;
    }

    expect(counts.catalogRevision).toBeLessThanOrEqual(1);
    expect(artistFallbackFinds).toBeLessThanOrEqual(500);
    expect(synthpopCount).toBe(20);
    expect(unknownCount).toBe(9_980);
  } finally {
    db.close();
  }
});

test('genreAllocator short-circuits only an empty catalog; a genreless catalog still walks its credits', () => {
  const db = openDatabase(':memory:');
  try {
    // 1. Completely empty catalog.
    const emptyCatalog = createCatalog(db);
    let emptyFinds = 0;
    let emptyArtistById = 0;
    const origEmptySnap = emptyCatalog.snapshot;
    const spiedEmpty = {
      ...emptyCatalog,
      snapshot: () => {
        const snap = origEmptySnap();
        expect(snap.isEmpty).toBe(true);
        expect(snap.hasGenres).toBe(false);
        return {
          ...snap,
          find: (...args: Parameters<typeof snap.find>) => {
            emptyFinds++;
            return snap.find(...args);
          },
          artistById: (id: string) => {
            emptyArtistById++;
            return snap.artistById(id);
          },
        };
      },
    };
    const allocEmpty = genreAllocator(spiedEmpty, new Map());
    for (let i = 0; i < 50; i++) {
      const res = allocEmpty(
        {
          content_type: 'music',
          title: `Track ${i}`,
          artist: `Artist ${i % 10}`,
          uri: trackUri(i),
        },
        { key: `artist ${i % 10}`, name: `Artist ${i % 10}` },
      );
      expect([...res.entries()]).toEqual([[unknownGenre, 1]]);
    }
    expect(emptyFinds).toBe(0);
    expect(emptyArtistById).toBe(0);

    // 2. Non-empty catalog with no genre-bearing artists.
    mergeCatalog(
      db,
      'artist',
      spotifyId(99),
      { name: 'Artist 0', genres: [] },
      'spotify-api',
    );
    const genrelessCatalog = createCatalog(db);
    let genrelessFinds = 0;
    const origGenrelessSnap = genrelessCatalog.snapshot;
    const spiedGenreless = {
      ...genrelessCatalog,
      snapshot: () => {
        const snap = origGenrelessSnap();
        expect(snap.isEmpty).toBe(false);
        expect(snap.hasGenres).toBe(false);
        return {
          ...snap,
          find: (...args: Parameters<typeof snap.find>) => {
            genrelessFinds++;
            return snap.find(...args);
          },
        };
      },
    };
    const allocGenreless = genreAllocator(spiedGenreless, new Map());
    const res = allocGenreless(
      {
        content_type: 'music',
        title: 'Track 0',
        artist: 'Artist 0',
        uri: trackUri(0),
      },
      { key: 'artist 0', name: 'Artist 0' },
    );
    expect([...res.entries()]).toEqual([[unknownGenre, 1]]);
    expect(genrelessFinds).toBeGreaterThan(0);
  } finally {
    db.close();
  }
});

test('genreAllocator splits a six-credit track on a genreless catalog exactly as main does', () => {
  const db = openDatabase(':memory:');
  try {
    const credits = Array.from({ length: 6 }, (_, i) => ({
      id: spotifyId(200 + i),
      name: `Credit ${i}`,
    }));
    for (const credit of credits)
      mergeCatalog(
        db,
        'artist',
        credit.id,
        { name: credit.name, genres: [] },
        'spotify-api',
      );
    mergeCatalog(
      db,
      'track',
      spotifyId(300),
      { name: 'Six Credits', artist: 'Credit 0', artists: credits },
      'spotify-api',
    );
    const allocate = genreAllocator(createCatalog(db), new Map());
    const result = allocate(
      {
        content_type: 'music',
        title: 'Six Credits',
        artist: 'Credit 0',
        uri: trackUri(300),
      },
      { key: 'credit 0', name: 'Credit 0' },
    );
    // Main adds one sixth per credited artist, which in floating point is
    // 0.9999999999999999 rather than 1. Rankings and stories must not move.
    let expected = 0;
    for (let i = 0; i < credits.length; i++) expected += 1 / credits.length;
    expect(expected).toBe(0.9999999999999999);
    expect([...result.entries()]).toEqual([[unknownGenre, expected]]);
  } finally {
    db.close();
  }
});

test('genreAllocator remains backward compatible with minimal { find, artistById } mocks without snapshot()', () => {
  let artistFinds = 0;
  const mockArtist: CatalogItem = {
    kind: 'artist',
    id: spotifyId(1),
    name: 'Mock Artist',
    artist: 'Mock Artist',
    album: null,
    album_id: null,
    image: null,
    genres: ['Ambient', 'Electronic'],
    release_date: null,
    source: 'spotify-api',
    recovered_at: '2024-01-01T00:00:00.000Z',
  };
  const mockCatalog = {
    find: (kind: CatalogKind, name: string) => {
      if (kind === 'artist') {
        artistFinds++;
        return name === 'Mock Artist' ? mockArtist : null;
      }
      return null;
    },
    artistById: (id: string) => (id === mockArtist.id ? mockArtist : null),
  };

  const allocate = genreAllocator(mockCatalog, new Map());
  const first = allocate(
    {
      content_type: 'music',
      title: 'Track 1',
      artist: 'Mock Artist',
      uri: trackUri(1),
    },
    { key: 'mock artist', name: 'Mock Artist' },
  );
  const second = allocate(
    {
      content_type: 'music',
      title: 'Track 2',
      artist: 'Mock Artist',
      uri: trackUri(2),
    },
    { key: 'mock artist', name: 'Mock Artist' },
  );

  expect([...first.entries()]).toEqual([
    ['ambient', 0.5],
    ['electronic', 0.5],
  ]);
  expect([...second.entries()]).toEqual([
    ['ambient', 0.5],
    ['electronic', 0.5],
  ]);
  expect(artistFinds).toBe(1);
});

test('mergeCatalog immediately reflects in /api/soundtrack, Listening Stories, and Metadata Rankings', async () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'invalidation.json', [
      {
        ts: '2024-01-10T12:00:00Z',
        ms_played: 240_000,
        master_metadata_track_name: 'Song 1',
        master_metadata_album_artist_name: 'Alpha',
        master_metadata_album_album_name: 'Album 1',
        spotify_track_uri: trackUri(1),
      },
      {
        ts: '2024-02-10T12:00:00Z',
        ms_played: 240_000,
        master_metadata_track_name: 'Song 2',
        master_metadata_album_artist_name: 'Alpha',
        master_metadata_album_album_name: 'Album 1',
        spotify_track_uri: trackUri(2),
      },
    ]);

    const calc = createCalculator(db);
    const readJson = async (kind: string, query: string) => {
      const res = await calc({ kind, query, clock: false }, Date.now());
      expect(res.status).toBe(200);
      return JSON.parse(new TextDecoder().decode(res.bytes));
    };

    const beforeSetup = await readJson('/api/soundtrack', 'timezone=UTC');
    const beforeStories = await readJson(
      '/api/listening-stories',
      'range=all&timezone=UTC',
    );
    const beforeGenres = await readJson(
      '/api/rankings',
      'kind=genres&range=all&timezone=UTC',
    );
    expect(beforeSetup.genres).toEqual([]);
    expect(
      beforeStories.months.flatMap((m: { genres: { key: string }[] }) =>
        m.genres.map((g) => g.key),
      ),
    ).not.toContain('genre:post-rock');
    expect(beforeGenres.items).toEqual([]);

    mergeCatalog(
      db,
      'artist',
      spotifyId(1),
      { name: 'Alpha', genres: ['Post-Rock'] },
      'spotify-api',
    );

    const afterSetup = await readJson('/api/soundtrack', 'timezone=UTC');
    const afterStories = await readJson(
      '/api/listening-stories',
      'range=all&timezone=UTC',
    );
    const afterGenres = await readJson(
      '/api/rankings',
      'kind=genres&range=all&timezone=UTC',
    );
    expect(afterSetup.genres).toEqual(['post-rock']);
    expect(
      afterStories.months.flatMap((m: { genres: { key: string }[] }) =>
        m.genres.map((g) => g.key),
      ),
    ).toContain('genre:post-rock');
    expect(
      afterGenres.items.map((item: { name: string }) => item.name),
    ).toEqual(['post-rock']);
  } finally {
    db.close();
  }
});
