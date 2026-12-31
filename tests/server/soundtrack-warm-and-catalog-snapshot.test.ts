import { expect, spyOn, test } from 'bun:test';
import { openDatabase } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { statisticalEvents } from '../../src/server/activity-estimates';
import { createArtists } from '../../src/server/artists';
import { createCatalog, mergeCatalog } from '../../src/server/catalog';
import { createCalculator } from '../../src/server/analytics-cache/calculator';
import * as genreAttribution from '../../src/server/genre-attribution';
import {
  allocationWeight,
  genreAllocator,
  unknownGenre,
} from '../../src/server/genre-attribution';
import {
  soundtrackBounds,
  soundtrackChoices,
} from '../../src/server/soundtrack';
import type { CatalogItem, CatalogKind } from '../../src/shared/types';
import { uri as trackUri } from './fixtures/database';
import { instrumentQueries } from './fixtures/instrumentation';

const spotifyId = (n: number) => String(n).padStart(22, '0');

test('createCalculator /api/soundtrack and /api/soundtrack/choices reuse warm statisticalEvents with zero effective_events queries', async () => {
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

    const queries = instrumentQueries(db, {
      predicates: {
        effectiveEvents: (sql) => sql.includes('FROM effective_events'),
      },
    });
    try {
      for (const tz of ['UTC', 'America/Argentina/Buenos_Aires']) {
        queries.reset();
        const result = await calc(
          {
            kind: '/api/soundtrack',
            query: `timezone=${encodeURIComponent(tz)}`,
            clock: false,
          },
          Date.now(),
        );
        expect(result.status).toBe(200);
        expect(queries.counts.effectiveEvents).toBe(0);

        const expected = JSON.stringify(soundtrackBounds(db, tz));
        expect(new TextDecoder().decode(result.bytes)).toBe(expected);
      }
      queries.reset();
      const choicesResult = await calc(
        {
          kind: '/api/soundtrack/choices',
          query: '',
          clock: false,
        },
        Date.now(),
      );
      expect(choicesResult.status).toBe(200);
      expect(queries.counts.effectiveEvents).toBe(0);
      expect(new TextDecoder().decode(choicesResult.bytes)).toBe(
        JSON.stringify(soundtrackChoices(db)),
      );
    } finally {
      queries.restore();
    }
  } finally {
    db.close();
  }
});

test('soundtrackBounds and soundtrackChoices reuse injected statisticalEvents and catalog without querying effective_events', () => {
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

    const expectedBounds = soundtrackBounds(db, 'UTC');
    const expectedChoices = soundtrackChoices(db);
    // Bump catalog_revision to force choiceLists recomputation without changing data.
    db.run(
      "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='catalog_revision'",
    );

    const queries = instrumentQueries(db, {
      predicates: {
        effectiveEvents: (sql) => sql.includes('FROM effective_events'),
      },
    });
    try {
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
      const injectedEvents = [
        {
          content_type: 'music' as const,
          occurred_at: Date.parse('2023-05-01T12:00:00Z'),
          title: 'Track 1',
          artist: 'Alpha',
          uri: trackUri(1),
        },
      ];
      let boundsLoaderCalls = 0;
      const bounds = soundtrackBounds(db, 'UTC', {
        statisticalEvents: () => {
          boundsLoaderCalls++;
          return injectedEvents;
        },
      });

      expect(boundsLoaderCalls).toBe(1);
      expect(queries.counts.effectiveEvents).toBe(0);
      expect(bounds).toEqual(expectedBounds);

      let choicesLoaderCalls = 0;
      const choices = soundtrackChoices(db, {
        statisticalEvents: () => {
          choicesLoaderCalls++;
          return injectedEvents;
        },
        catalog: spiedCatalog,
      });

      expect(choicesLoaderCalls).toBe(1);
      expect(snapshotCalls).toBe(1);
      expect(queries.counts.effectiveEvents).toBe(0);
      expect(choices).toEqual(expectedChoices);
    } finally {
      queries.restore();
    }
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
    const queries = instrumentQueries(db, { catalogRevision: true });

    try {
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
        if (allocationWeight(result, 'synthpop') > 0) synthpopCount++;
        if (allocationWeight(result, unknownGenre) > 0) unknownCount++;
      }

      expect(queries.counts.catalogRevision).toBeLessThanOrEqual(1);
      expect(artistFallbackFinds).toBeLessThanOrEqual(500);
      expect(synthpopCount).toBe(20);
      expect(unknownCount).toBe(9_980);
    } finally {
      queries.restore();
    }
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
      expect(res).toEqual([{ key: 'unknown', tag: unknownGenre, weight: 1 }]);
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
    expect(res).toEqual([{ key: 'unknown', tag: unknownGenre, weight: 1 }]);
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
    expect(result).toEqual([
      { key: 'unknown', tag: unknownGenre, weight: expected },
    ]);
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

  expect(first).toEqual([
    { key: 'genre:ambient', tag: 'ambient', weight: 0.5 },
    { key: 'genre:electronic', tag: 'electronic', weight: 0.5 },
  ]);
  expect(second).toEqual([
    { key: 'genre:ambient', tag: 'ambient', weight: 0.5 },
    { key: 'genre:electronic', tag: 'electronic', weight: 0.5 },
  ]);
  expect(artistFinds).toBe(1);
});

test('mergeCatalog immediately reflects in /api/soundtrack/choices, Listening Stories, and Metadata Rankings', async () => {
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

    const beforeChoices = await readJson('/api/soundtrack/choices', '');
    const beforeStories = await readJson(
      '/api/listening-stories',
      'range=all&timezone=UTC',
    );
    const beforeGenres = await readJson(
      '/api/rankings',
      'kind=genres&range=all&timezone=UTC',
    );
    expect(beforeChoices.genres).toEqual([]);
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

    const afterChoices = await readJson('/api/soundtrack/choices', '');
    const afterStories = await readJson(
      '/api/listening-stories',
      'range=all&timezone=UTC',
    );
    const afterGenres = await readJson(
      '/api/rankings',
      'kind=genres&range=all&timezone=UTC',
    );
    expect(afterChoices.genres).toEqual(['post-rock']);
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

test('cold soundtrackChoices loads artist settings once and skips re-iterating already-seen genre allocation maps', () => {
  const db = openDatabase(':memory:');
  try {
    const records = [];
    const startMs = Date.parse('2024-01-01T00:00:00Z');
    for (let i = 0; i < 400; i++) {
      const slot = i % 4;
      const artist =
        slot === 0
          ? 'Alpha'
          : slot === 1
            ? 'Beta'
            : slot === 2
              ? 'Gamma'
              : 'Delta';
      records.push({
        ts: new Date(startMs + i * 60_000).toISOString(),
        ms_played: 180_000,
        master_metadata_track_name: `Track ${slot}`,
        master_metadata_album_artist_name: artist,
        master_metadata_album_album_name: `Album ${slot}`,
        spotify_track_uri: trackUri(slot + 1),
      });
    }
    importHistory(db, 'repeated.json', records);
    mergeCatalog(
      db,
      'artist',
      spotifyId(1),
      { name: 'Alpha', genres: ['Rock', 'Indie'] },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      spotifyId(2),
      { name: 'Beta', genres: ['Jazz'] },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'artist',
      spotifyId(3),
      { name: 'Gamma', genres: [] },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      spotifyId(3),
      {
        name: 'Track 2',
        artist: 'Gamma',
        artists: [
          { id: spotifyId(2), name: 'Beta' },
          { id: spotifyId(3), name: 'Gamma' },
        ],
      },
      'spotify-api',
    );

    const events = statisticalEvents(db);
    const catalog = createCatalog(db);
    catalog.snapshot();

    const queries = instrumentQueries(db, {
      predicates: {
        artistGroups: (sql) => sql.includes('FROM artist_groups'),
        artistGroupMembers: (sql) => sql.includes('FROM artist_group_members'),
        artistProfiles: (sql) => sql.includes('FROM artist_profiles'),
      },
    });
    const origGenreAllocator = genreAttribution.genreAllocator;
    let allocationTraversals = 0;
    let allocationEntryReads = 0;
    const allocatorSpy = spyOn(
      genreAttribution,
      'genreAllocator',
    ).mockImplementation((...args) => {
      const allocate = origGenreAllocator(...args);
      const proxied = new WeakMap<
        genreAttribution.GenreAllocation,
        genreAttribution.GenreAllocation
      >();
      return (row, artist) => {
        const allocation = allocate(row, artist);
        let proxy = proxied.get(allocation);
        if (!proxy) {
          proxy = new Proxy(allocation, {
            get(target, prop, receiver) {
              if (prop === '0') allocationTraversals++;
              if (
                typeof prop === 'string' &&
                /^\d+$/.test(prop) &&
                Number(prop) < target.length
              ) {
                allocationEntryReads++;
              }
              return Reflect.get(target, prop, receiver);
            },
          });
          proxied.set(allocation, proxy);
        }
        return proxy;
      };
    });
    try {
      const choices = soundtrackChoices(db, {
        statisticalEvents: () => events,
        catalog,
      });
      expect(choices.genres).toEqual(['indie', 'jazz', 'rock']);
      expect(choices.artists).toEqual([
        { key: 'alpha', name: 'Alpha' },
        { key: 'beta', name: 'Beta' },
        { key: 'delta', name: 'Delta' },
        { key: 'gamma', name: 'Gamma' },
      ]);
      // Artist settings must be loaded once (1 query per settings table), not twice or three times.
      expect(queries.counts.artistGroups).toBe(1);
      expect(queries.counts.artistGroupMembers).toBe(1);
      expect(queries.counts.artistProfiles).toBe(1);
      // 400 plays resolve to 4 distinct allocation arrays (2 + 1 + 2 + 1 = 6 entries);
      // each distinct allocation is traversed exactly once instead of on every play.
      expect(allocationTraversals).toBe(4);
      expect(allocationEntryReads).toBe(6);

      // Warm cache hit does not reload artist settings or iterate genre allocations.
      queries.reset();
      allocationTraversals = 0;
      allocationEntryReads = 0;
      const warm = soundtrackChoices(db, {
        statisticalEvents: () => events,
        catalog,
      });
      expect(warm).toEqual(choices);
      expect(queries.counts.artistGroups).toBe(0);
      expect(queries.counts.artistGroupMembers).toBe(0);
      expect(queries.counts.artistProfiles).toBe(0);
      expect(allocationTraversals).toBe(0);
      expect(allocationEntryReads).toBe(0);
    } finally {
      allocatorSpy.mockRestore();
      queries.restore();
    }
  } finally {
    db.close();
  }
});

test('soundtrackChoices preserves genre normalization, Unknown exclusion, top-500 artist tie-breaking, invalidation, and minimal catalog compatibility', () => {
  const db = openDatabase(':memory:');
  try {
    const startMs = Date.parse('2023-01-01T00:00:00Z');
    const records = [];
    // 505 distinct artists with ties at count=1 and count=2, plus Artist-504 outside the
    // alphabetical top-500 cutoff promoted by higher play count to displace Artist-499.
    for (let i = 0; i < 505; i++) {
      const name = `Artist-${String(i).padStart(3, '0')}`;
      const plays = i < 5 ? 3 : i < 20 || i === 504 ? 2 : 1;
      for (let p = 0; p < plays; p++) {
        records.push({
          ts: new Date(startMs + (i * 10 + p) * 60_000).toISOString(),
          ms_played: 120_000,
          master_metadata_track_name: `Song-${i}`,
          master_metadata_album_artist_name: name,
          master_metadata_album_album_name: `Album-${i}`,
          spotify_track_uri: trackUri(i + 1),
        });
      }
    }
    // Add an alias artist to be grouped with Artist-000, plus a non-music episode that must be ignored.
    records.push(
      {
        ts: new Date(startMs + 600_000_000).toISOString(),
        ms_played: 120_000,
        master_metadata_track_name: 'Alias Song',
        master_metadata_album_artist_name: 'Artist-Alias',
        master_metadata_album_album_name: 'Alias Album',
        spotify_track_uri: trackUri(900),
      },
      {
        ts: new Date(startMs + 600_060_000).toISOString(),
        ms_played: 600_000,
        episode_name: 'Podcast Ep',
        episode_show_name: 'Podcast Show',
        spotify_episode_uri: 'spotify:episode:' + spotifyId(1),
      },
    );
    importHistory(db, 'top500.json', records);

    // 1. Empty catalog: no genres, top 500 artists ordered by play count then artist key.
    const emptyChoices = soundtrackChoices(db);
    expect(emptyChoices.genres).toEqual([]);
    expect(emptyChoices.artists).toHaveLength(500);
    expect(emptyChoices.artists[0]).toEqual({
      key: 'artist-000',
      name: 'Artist-000',
    });
    expect(emptyChoices.artists[20]).toEqual({
      key: 'artist-504',
      name: 'Artist-504',
    });
    expect(emptyChoices.artists[499]).toEqual({
      key: 'artist-498',
      name: 'Artist-498',
    });
    expect(
      emptyChoices.artists.some((artist) => artist.key === 'artist-499'),
    ).toBe(false);

    // 2. Group Artist-000 + Artist-Alias and assign an explicit profile with normalized/duplicate genres.
    const artists = createArtists(db);
    const group = artists.group({
      key: 'artist-000',
      revision: artists.configuration('artist-000').revision,
      name: 'Combined Zero',
      members: ['artist-000', 'artist-alias'],
    });
    mergeCatalog(
      db,
      'artist',
      spotifyId(700),
      {
        name: 'Combined Zero',
        genres: [' Synthwave ', 'synthwave', 'Ambient'],
      },
      'spotify-api',
    );
    artists.profile({
      key: group.key,
      revision: artists.configuration(group.key).revision,
      id: spotifyId(700),
    });
    mergeCatalog(
      db,
      'artist',
      spotifyId(701),
      { name: 'Artist-001', genres: ['Folk', ''] },
      'spotify-api',
    );

    // Archive + catalog edits invalidate cache immediately.
    const updated = soundtrackChoices(db);
    expect(updated.genres).toEqual(['ambient', 'folk', 'synthwave']);
    expect(updated.genres).not.toContain(unknownGenre);
    expect(updated.artists).toHaveLength(500);
    expect(updated.artists[0]).toEqual({
      key: group.key,
      name: 'Combined Zero',
    });

    // 3. Minimal catalog mock without snapshot() remains compatible.
    db.run(
      "UPDATE state SET value=CAST(value AS INTEGER)+1 WHERE key='catalog_revision'",
    );
    const mockArtist: CatalogItem = {
      kind: 'artist',
      id: spotifyId(700),
      name: 'Combined Zero',
      artist: 'Combined Zero',
      album: null,
      album_id: null,
      image: null,
      genres: ['Dream Pop', ' Shoegaze '],
      release_date: null,
      source: 'spotify-api',
      recovered_at: '2024-01-01T00:00:00.000Z',
    };
    const minimalCatalog = {
      find: () => null,
      artistById: (id: string) => (id === mockArtist.id ? mockArtist : null),
    } as unknown as ReturnType<typeof createCatalog>;
    const minimalChoices = soundtrackChoices(db, {
      catalog: minimalCatalog,
    });
    expect(minimalChoices.genres).toEqual(['dream pop', 'shoegaze']);
    expect(minimalChoices.artists).toEqual(updated.artists);
  } finally {
    db.close();
  }
});
