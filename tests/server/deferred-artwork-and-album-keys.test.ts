import { expect, spyOn, test } from 'bun:test';
import { openDatabase, readState } from '../../src/server/database';
import { createAnalytics } from '../../src/server/analytics';
import { rankSelection } from '../../src/server/analytics/rankings';
import { createArtists } from '../../src/server/artists';
import {
  createCatalog,
  mergeCatalog,
  setImageOverride,
} from '../../src/server/catalog';
import { createFavoriteStories } from '../../src/server/favorite-stories';
import { createHomeTimeline } from '../../src/server/home-timeline';
import {
  createAlbumKeyMemoizer,
  importHistory,
  normalize,
} from '../../src/server/importer';
import {
  createListeningStories,
  createListeningStoriesOrigins,
} from '../../src/server/listening-stories';
import { saveArtistOrigin } from '../../src/server/listening-stories-origins';
import { createStoryArtwork } from '../../src/server/story-artwork';
import { seedArtworkEdgeCases } from './fixtures/artwork-dataset';
import { filters, uri } from './fixtures/database';
import { createCountingCatalog } from './fixtures/instrumentation';

const id = (n: number) => String(n).padStart(22, '0');

test('deferred artwork resolves hidden overrides, aliased tracks, grouped artists, and pre-window vs in-window fallbacks identically', () => {
  const db = openDatabase(':memory:');
  try {
    const { groupKey } = seedArtworkEdgeCases(db, {
      filename: 'fixture.json',
      includeAlbumCatalog: true,
    });

    const analytics = createAnalytics(db);
    const f = filters('&content=all');
    const home = createHomeTimeline(db, analytics, false)(f);
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.parse('2025-04-01'),
      false,
    )(f);

    // Pre-window fallback cover is used in home timeline, while listening stories restricts to >= start.
    expect(home.media['artist:fallbackartist']).toEqual({
      kind: 'artist',
      name: 'FallbackArtist',
      image: 'https://i.scdn.co/image/oldfallback1',
      artwork_kind: 'album',
    });
    expect(home.media['album:fallbackartist:fallbackalbum']).toEqual({
      kind: 'album',
      name: 'FallbackAlbum',
      artist: 'FallbackArtist',
      image: 'https://i.scdn.co/image/oldfallback1',
      artwork_kind: 'album',
    });
    expect(stories.media!['artist:fallbackartist']).toEqual({
      kind: 'artist',
      name: 'FallbackArtist',
      image: 'https://i.scdn.co/image/newfallback2',
      artwork_kind: 'album',
    });
    expect(stories.media!['album:fallbackartist:fallbackalbum']).toEqual({
      kind: 'album',
      name: 'FallbackAlbum',
      artist: 'FallbackArtist',
      image: 'https://i.scdn.co/image/newfallback2',
      artwork_kind: 'album',
    });

    // Hidden overrides stay blank and never fall back to track covers.
    expect(home.media['artist:hiddenartist']).toEqual({
      kind: 'artist',
      name: 'HiddenArtist',
      image: null,
      artwork_kind: null,
    });
    expect(home.media['album:hiddenartist:hiddenalbum']).toEqual({
      kind: 'album',
      name: 'HiddenAlbum',
      artist: 'HiddenArtist',
      image: null,
      artwork_kind: null,
    });
    expect(home.media['track:' + uri(3)]).toEqual({
      kind: 'track',
      name: 'Hidden Track',
      artist: 'HiddenArtist',
      image: null,
      artwork_kind: null,
    });
    const janHome = home.months.find((m) => m.month === '2025-01')!;
    expect(
      janHome.albums.find((a) => a.key === 'hiddenartist:hiddenalbum')?.image,
    ).toBeNull();
    const janStory = stories.months.find((m) => m.month === '2025-01')!;
    expect(
      janStory.albums.find((a) => a.key === 'hiddenartist:hiddenalbum')?.image,
    ).toBeNull();

    // Aliased track falls back to member track cover in listening order.
    expect(home.media['track:' + uri(4)]).toEqual({
      kind: 'track',
      name: 'Aliased Remaster',
      artist: 'AliasArtist',
      image: 'https://i.scdn.co/image/aliascover5',
      artwork_kind: 'album',
    });

    // Grouped artist uses first matching member track cover with artwork_kind 'album'.
    expect(home.media['artist:' + groupKey]).toEqual({
      kind: 'artist',
      name: 'The Group',
      image: 'https://i.scdn.co/image/groupcover7',
      artwork_kind: 'album',
    });
    expect(stories.media!['artist:' + groupKey]).toEqual({
      kind: 'artist',
      name: 'The Group',
      image: 'https://i.scdn.co/image/groupcover7',
      artwork_kind: 'album',
    });

    // Direct artist portrait keeps artwork_kind 'artist' and direct album gets its saved cover.
    expect(home.media['artist:directartist']).toEqual({
      kind: 'artist',
      name: 'DirectArtist',
      image: 'https://i.scdn.co/image/directartist90',
      artwork_kind: 'artist',
    });
    expect(home.media['album:directartist:directalbum']).toEqual({
      kind: 'album',
      name: 'DirectAlbum',
      artist: 'DirectArtist',
      image: 'https://i.scdn.co/image/directalbum91',
      artwork_kind: 'album',
    });

    // Non-music artist is omitted from home.media and falls back to placeholder in stories.media.
    expect(home.media['artist:podcast host']).toBeUndefined();
    expect(stories.media!['artist:podcast host']).toEqual({
      kind: 'artist',
      name: 'podcast host',
      image: null,
      artwork_kind: null,
    });

    // Repeated invocations remain byte-identical.
    const home2 = createHomeTimeline(db, analytics, false)(f);
    const stories2 = createListeningStories(
      db,
      analytics,
      () => Date.parse('2025-04-01'),
      false,
    )(f);
    expect(JSON.stringify(home2)).toBe(JSON.stringify(home));
    expect(JSON.stringify(stories2)).toBe(JSON.stringify(stories));
  } finally {
    db.close();
  }
});

test('catalog.find is called only for displayed mediaKeys rather than every album bucket', () => {
  const db = openDatabase(':memory:');
  try {
    // 25 distinct albums in one month (each played multiple times) -> only top 6 are displayed.
    const events = [];
    for (let a = 0; a < 25; a++) {
      const plays = a < 6 ? 10 - a : 1;
      for (let p = 0; p < plays; p++) {
        events.push({
          ts: new Date(
            Date.UTC(2025, 0, 1) + (a * 100 + p) * 60000,
          ).toISOString(),
          ms_played: 180000,
          master_metadata_track_name: `Song ${a}-${p}`,
          master_metadata_album_artist_name: `Artist ${a}`,
          master_metadata_album_album_name: `Album ${a}`,
          spotify_track_uri: uri(a * 100 + p + 1),
          skipped: false,
        });
      }
      mergeCatalog(
        db,
        'album',
        id(a + 1),
        {
          name: `Album ${a}`,
          artist: `Artist ${a}`,
          image: `https://i.scdn.co/image/album-${a}`,
        },
        'spotify-api',
      );
      mergeCatalog(
        db,
        'artist',
        id(1000 + a),
        {
          name: `Artist ${a}`,
          image: `https://i.scdn.co/image/artist-${a}`,
        },
        'spotify-api',
      );
    }
    importHistory(db, 'many-albums.json', events);
    const analytics = createAnalytics(db);

    const homeCat = createCountingCatalog(db);
    const home = createHomeTimeline(
      db,
      analytics,
      false,
      homeCat.catalog,
    )(filters());
    const homeDisplayedAlbums = Object.keys(home.media).filter((k) =>
      k.startsWith('album:'),
    ).length;
    expect(homeDisplayedAlbums).toBe(6);
    expect(homeCat.counts.album).toBe(homeDisplayedAlbums);
    expect(homeCat.counts.album).toBeLessThan(25);

    const storyCat = createCountingCatalog(db);
    const stories = createListeningStories(
      db,
      analytics,
      Date.now,
      false,
      storyCat.catalog,
    )(filters());
    const storyDisplayedAlbums = Object.keys(stories.media ?? {}).filter((k) =>
      k.startsWith('album:'),
    ).length;
    expect(storyDisplayedAlbums).toBe(6);
    expect(storyCat.counts.album).toBe(storyDisplayedAlbums);
    expect(storyCat.counts.album).toBeLessThan(25);
  } finally {
    db.close();
  }
});

test('createStoryArtwork caches album catalog lookups and accepts a precomputed album key', () => {
  const db = openDatabase(':memory:');
  try {
    mergeCatalog(
      db,
      'album',
      id(1),
      {
        name: 'Café',
        artist: 'Résumé',
        image: 'https://i.scdn.co/image/cafe1',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      id(2),
      {
        name: 'Track 1',
        artist: 'Résumé',
        album: 'Café',
        album_id: id(1),
      },
      'spotify-api',
    );
    const { catalog, counts } = createCountingCatalog(db);
    const art = createStoryArtwork(catalog, new Map());
    const row = {
      id: 1,
      occurred_at: Date.UTC(2025, 0, 1),
      ms_played: 180000,
      track_duration_ms: null,
      content_type: 'music' as const,
      title: 'Track 1',
      artist: 'Résumé',
      album: 'Café',
      uri: uri(1),
      skipped: false,
      reason_start: null,
      reason_end: null,
      shuffle: null,
      offline: null,
      incognito: null,
      platform: null,
      source: 'test',
    };
    const precomputed = `${normalize(row.artist)}:${normalize(row.album)}`;
    const first = art.album(row, null, undefined, precomputed);
    const second = art.album(row, null, undefined, precomputed);
    expect(first.key).toBe(precomputed);
    expect(second.key).toBe(precomputed);
    expect(first.image).toBe('https://i.scdn.co/image/cafe1');
    expect(counts.album).toBe(1);
  } finally {
    db.close();
  }
});

test('createAlbumKeyMemoizer matches uncached normalization and rankSelection uses it accurately', () => {
  const memo = createAlbumKeyMemoizer();
  expect(memo('  Café  ', 'Naïve')).toBe(
    `${normalize('  Café  ')}:${normalize('Naïve')}`,
  );
  expect(memo('  Café  ', 'Naïve')).toBe('café:naïve');

  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'rank.json', [
      {
        ts: '2025-01-01T10:00:00Z',
        ms_played: 120000,
        master_metadata_track_name: 'Song A',
        master_metadata_album_artist_name: 'Café',
        master_metadata_album_album_name: 'Naïve',
        spotify_track_uri: uri(1),
        skipped: false,
      },
      {
        ts: '2025-01-02T10:00:00Z',
        ms_played: 120000,
        master_metadata_track_name: 'Song B',
        master_metadata_album_artist_name: 'Café',
        master_metadata_album_album_name: 'Naïve',
        spotify_track_uri: uri(2),
        skipped: false,
      },
    ]);
    const analytics = createAnalytics(db);
    const data = analytics.exploreData(filters());
    const ranked = rankSelection({
      rows: data.rows,
      contentRows: data.rows,
      local: data.local,
      keyForTrack: data.keyForTrack,
      resolveArtist: data.resolveArtist,
    });
    expect(ranked.albums).toHaveLength(1);
    expect(ranked.albums[0]).toMatchObject({
      key: 'café:naïve',
      name: 'Naïve',
      count: 2,
      measured_ms: 240000,
    });
  } finally {
    db.close();
  }
});

test('fallback artwork resolution executes zero catalog.find("track", ...) probes on an empty catalog across all three builders', () => {
  const db = openDatabase(':memory:');
  try {
    const events = [];
    for (let day = 1; day <= 14; day++) {
      const d = String(day).padStart(2, '0');
      for (let i = 0; i < 4; i++) {
        events.push({
          ts: `2025-01-${d}T1${i}:00:00Z`,
          ms_played: 180000,
          master_metadata_track_name: `Song ${i}`,
          master_metadata_album_artist_name: `Artist ${i}`,
          master_metadata_album_album_name: `Album ${i}`,
          spotify_track_uri: uri(i + 1),
          skipped: false,
        });
      }
    }
    importHistory(db, 'empty-catalog.json', events);
    const analytics = createAnalytics(db);
    const f = filters();

    const homeCat = createCountingCatalog(db);
    const home = createHomeTimeline(db, analytics, false, homeCat.catalog)(f);
    expect(homeCat.counts.track).toBe(0);
    expect(home.summary.events).toBe(56);
    expect(Object.keys(home.media)).toEqual(
      expect.arrayContaining([
        'artist:artist 0',
        'album:artist 0:album 0',
        'track:' + uri(1),
      ]),
    );
    expect(home.media['track:' + uri(1)]).toEqual({
      kind: 'track',
      name: 'Song 0',
      artist: 'Artist 0',
      image: null,
      artwork_kind: null,
    });

    const favArtistCat = createCountingCatalog(db);
    const favArtist = createFavoriteStories(
      db,
      analytics,
      favArtistCat.catalog,
    )(f, 'artist', 'events');
    expect(favArtistCat.counts.track).toBe(0);
    expect(Object.keys(favArtist.media).length).toBeGreaterThan(0);

    const favTrackCat = createCountingCatalog(db);
    const favTrack = createFavoriteStories(db, analytics, favTrackCat.catalog)(
      f,
      'track',
      'events',
    );
    expect(favTrackCat.counts.track).toBe(0);
    expect(favTrack.media['track:' + uri(1)]).toEqual({
      kind: 'track',
      name: 'Song 0',
      artist: 'Artist 0',
      image: null,
      artwork_kind: null,
    });

    // On a completely empty catalog, genreAllocator short-circuits (every play
    // is Unknown) and fallback artwork resolution adds zero track probes.
    const emptyStoryCat = createCountingCatalog(db);
    const emptyStories = createListeningStories(
      db,
      analytics,
      Date.now,
      false,
      emptyStoryCat.catalog,
    )(f);
    expect(emptyStoryCat.counts.track).toBe(0);
    expect(emptyStories.months).toHaveLength(1);
    expect(emptyStories.months[0].events).toBe(56);

    // With explicit artist profiles (still zero catalog tracks), genreAllocator
    // skips track lookups too, confirming zero track probes end-to-end.
    const artists = createArtists(db);
    for (let i = 0; i < 4; i++) {
      artists.profile({
        key: `artist ${i}`,
        id: id(500 + i),
        revision: Number(readState(db, 'revision')),
      });
    }
    const storyCat = createCountingCatalog(db);
    const stories = createListeningStories(
      db,
      analytics,
      Date.now,
      false,
      storyCat.catalog,
    )(f);
    expect(storyCat.counts.track).toBe(0);
    expect(stories.months).toHaveLength(1);
    expect(stories.months[0].events).toBe(56);
  } finally {
    db.close();
  }
});

test('createCatalog indexes saved track artwork and explicit null overrides per revision', () => {
  const db = openDatabase(':memory:');
  try {
    const catalog = createCatalog(db);
    expect(catalog.trackArtworkIndex().hasTrackArtwork).toBe(false);
    expect(
      catalog
        .trackArtworkIndex()
        .trackWithArtwork('Song A', 'Artist A', uri(1)),
    ).toBeNull();

    // Track without image or null override does not activate the index.
    mergeCatalog(
      db,
      'track',
      id(1),
      { name: 'Song A', artist: 'Artist A', album: 'Album A' },
      'spotify-api',
    );
    expect(catalog.trackArtworkIndex().hasTrackArtwork).toBe(false);
    expect(
      catalog
        .trackArtworkIndex()
        .trackWithArtwork('Song A', 'Artist A', uri(1)),
    ).toBeNull();

    // Adding a valid saved image activates the index for both URI and local/alias lookup.
    mergeCatalog(
      db,
      'track',
      id(2),
      {
        name: 'Song B',
        artist: 'Artist B',
        album: 'Album B',
        image: 'https://i.scdn.co/image/songb2',
      },
      'spotify-api',
    );
    expect(catalog.trackArtworkIndex().hasTrackArtwork).toBe(true);
    expect(
      catalog.trackArtworkIndex().trackWithArtwork('Song B', 'Artist B', uri(2))
        ?.id,
    ).toBe(id(2));
    expect(
      catalog
        .trackArtworkIndex()
        .trackWithArtwork('Song B', 'Artist B', 'local:music:songb')?.id,
    ).toBe(id(2));
    expect(
      catalog.trackArtworkIndex().trackWithArtwork('Song B', 'Artist B', null)
        ?.id,
    ).toBe(id(2));
    expect(
      catalog
        .trackArtworkIndex()
        .trackWithArtwork('Song A', 'Artist A', uri(1)),
    ).toBeNull();

    // Explicit null image override is also indexed.
    setImageOverride(db, 'track', id(1), null);
    expect(
      catalog.trackArtworkIndex().trackWithArtwork('Song A', 'Artist A', uri(1))
        ?.id,
    ).toBe(id(1));
    expect(
      catalog.trackArtworkIndex().trackWithArtwork('Song A', 'Artist A', null)
        ?.id,
    ).toBe(id(1));
  } finally {
    db.close();
  }
});

test('track media without saved artwork keeps the latest spelling a full scan would', () => {
  const row = (ts: string, title: string, artist: string, n: number) => ({
    ts,
    ms_played: 180000,
    master_metadata_track_name: title,
    master_metadata_album_artist_name: artist,
    master_metadata_album_album_name: 'Album',
    spotify_track_uri: uri(n),
    skipped: false,
  });
  for (const withArtwork of [false, true]) {
    const db = openDatabase(':memory:');
    try {
      importHistory(db, 'spellings.json', [
        row('2025-01-05T10:00:00Z', 'Song', 'Artist', 10),
        row('2025-01-06T10:00:00Z', 'SONG', 'ARTIST', 10),
        row('2025-01-07T10:00:00Z', 'Other', 'Artist', 11),
      ]);
      // Another track's cover turns on the candidate index without matching.
      if (withArtwork)
        mergeCatalog(
          db,
          'track',
          id(11),
          {
            name: 'Other',
            artist: 'Artist',
            album: 'Elsewhere',
            image: 'https://i.scdn.co/image/other',
          },
          'spotify-api',
        );
      const analytics = createAnalytics(db);
      const expected = {
        kind: 'track',
        name: 'SONG',
        artist: 'ARTIST',
        image: null,
        artwork_kind: null,
      };
      const home = createHomeTimeline(db, analytics, false)(filters());
      expect(home.media['track:' + uri(10)]).toEqual(expected);
      const favorites = createFavoriteStories(db, analytics)(
        filters(),
        'track',
        'events',
      );
      expect(favorites.media['track:' + uri(10)]).toEqual(expected);
    } finally {
      db.close();
    }
  }
});

test('genre and origin totals keep row-by-row float summation', () => {
  const db = openDatabase(':memory:');
  try {
    const row = (ts: string) => ({
      ts,
      ms_played: 1000,
      master_metadata_track_name: 'Song',
      master_metadata_album_artist_name: 'Trio',
      master_metadata_album_album_name: 'Album',
      spotify_track_uri: uri(20),
      skipped: false,
    });
    // Two January rows and four February rows: summing month subtotals of
    // 1/3 weights gives 2, while the row-by-row sum is 1.9999999999999998.
    importHistory(db, 'trio.json', [
      row('2025-01-05T10:00:00Z'),
      row('2025-01-06T10:00:00Z'),
      row('2025-02-05T10:00:00Z'),
      row('2025-02-06T10:00:00Z'),
      row('2025-02-07T10:00:00Z'),
      row('2025-02-08T10:00:00Z'),
    ]);
    mergeCatalog(
      db,
      'artist',
      id(21),
      { name: 'Trio', artist: 'Trio', genres: ['folk', 'jazz', 'rock'] },
      'spotify-api',
    );
    saveArtistOrigin(db, {
      artist_key: 'trio',
      countries: ['AR', 'GB', 'US'],
      meaning: 'formation',
      source_url: 'https://example.org/trio',
      note: 'Three countries.',
    });
    let rowByRow = 0;
    for (let i = 0; i < 6; i++) rowByRow += 1 / 3;
    expect(rowByRow).not.toBe(2);
    const stories = createListeningStories(
      db,
      createAnalytics(db),
      Date.now,
      false,
    )(filters());
    expect(
      stories.genre_categories.find((g) => g.key === 'genre:rock')?.events,
    ).toBe(rowByRow);
    const origins = createListeningStoriesOrigins(
      db,
      createAnalytics(db),
    )(filters()).origins;
    expect(origins.countries.map((c) => c.events)).toEqual([
      rowByRow,
      rowByRow,
      rowByRow,
    ]);
  } finally {
    db.close();
  }
});

test('normalize bypasses String.prototype.normalize for plain ASCII and matches Unicode canonical keys byte-for-byte', () => {
  const reference = (value: string) =>
    value.normalize('NFC').trim().toLocaleLowerCase('en-US');

  const asciiInputs = [
    '',
    '   ',
    '\t\n\r\v\f  The Beatles  \t',
    "  1989 (Taylor's Version) [Deluxe]  ",
    'AC/DC - Back in Black (2009 Remaster)',
    '  multiple   internal   spaces  ',
    'R.E.M. / Automatic for the People',
    ...Array.from({ length: 128 }, (_, code) => {
      const ch = String.fromCharCode(code);
      return ` ${ch}AbZ09${ch} `;
    }),
  ];
  const expectedAscii = asciiInputs.map(reference);

  const unicodeInputs = [
    'Café',
    'Cafe\u0301',
    '  Édith Piaf  ',
    '  E\u0301dith Piaf  ',
    'Björk',
    'Bjo\u0308rk',
    '\u00a0Non-Breaking Space\u00a0',
    '\ufeffByte Order Mark\ufeff',
    'ＡＢＣ１２３　Full-Width',
    'Daft Punk 🎵🔥',
    'İstanbul',
    'Straße',
    '日本語 アルバム',
  ];
  const expectedUnicode = unicodeInputs.map(reference);

  const normalizeSpy = spyOn(String.prototype, 'normalize');
  try {
    for (let i = 0; i < asciiInputs.length; i++) {
      expect(normalize(asciiInputs[i])).toBe(expectedAscii[i]);
    }
    expect(normalizeSpy).not.toHaveBeenCalled();

    for (let i = 0; i < unicodeInputs.length; i++) {
      normalizeSpy.mockClear();
      expect(normalize(unicodeInputs[i])).toBe(expectedUnicode[i]);
      expect(normalizeSpy).toHaveBeenCalledTimes(1);
    }
    // Composed and decomposed forms produce identical canonical keys
    expect(normalize('Café')).toBe(normalize('Cafe\u0301'));
    expect(normalize('Édith Piaf')).toBe(normalize('E\u0301dith Piaf'));
    expect(normalize('Björk')).toBe(normalize('Bjo\u0308rk'));
  } finally {
    normalizeSpy.mockRestore();
  }
});

test('Rankings and Listening Stories reuse revision-scoped albumKey cache and reset on archive revision update', () => {
  const db = openDatabase(':memory:');
  try {
    const play = (
      ts: string,
      artist: string,
      album: string,
      trackNum: number,
    ) => ({
      ts,
      ms_played: 180000,
      master_metadata_track_name: `Track ${trackNum}`,
      master_metadata_album_artist_name: artist,
      master_metadata_album_album_name: album,
      spotify_track_uri: uri(trackNum),
      skipped: false,
    });
    importHistory(db, 'rev1.json', [
      play('2025-01-01T10:00:00Z', 'Artist A', 'Café 1', 1),
      play('2025-01-02T10:00:00Z', 'Artist A', 'Café 1', 1),
      play('2025-01-03T10:00:00Z', 'Artist B', 'Naïve 2', 2),
      play('2025-01-04T10:00:00Z', 'Artist C', 'Résumé 3', 3),
    ]);

    const analytics = createAnalytics(db);
    const stories = createListeningStories(db, analytics, Date.now, false);
    const rev1AlbumKey = analytics.exploreData(filters()).albumKey;
    expect(analytics.exploreData(filters('minimum_ms=30000')).albumKey).toBe(
      rev1AlbumKey,
    );

    const normalizeSpy = spyOn(String.prototype, 'normalize');
    try {
      // First uncached Rankings call populates the revision-scoped albumKey cache (3 distinct accented albums)
      const rankAll = analytics.rankings(filters(), {
        kind: 'albums',
        offset: 0,
        limit: 50,
        search: '',
      });
      expect(rankAll.total).toBe(3);
      expect(normalizeSpy).toHaveBeenCalledTimes(3);

      // Second uncached Rankings call with different filters reuses cached album keys
      normalizeSpy.mockClear();
      const rankFiltered = analytics.rankings(filters('minimum_ms=30000'), {
        kind: 'albums',
        offset: 0,
        limit: 50,
        search: '',
      });
      expect(rankFiltered.total).toBe(3);
      expect(normalizeSpy).not.toHaveBeenCalled();

      // Uncached Listening Stories calls on the same revision reuse the cached album keys
      const storiesAll = stories(filters());
      expect(storiesAll.months[0]?.albums?.map((a) => a.key)).toEqual([
        'artist a:café 1',
        'artist b:naïve 2',
        'artist c:résumé 3',
      ]);

      // Importing new plays advances the archive revision and resets the shared albumKey cache
      importHistory(db, 'rev2.json', [
        play('2025-01-05T10:00:00Z', 'Artist D', 'Björk 4', 4),
      ]);
      const rev2AlbumKey = analytics.exploreData(filters()).albumKey;
      expect(rev2AlbumKey).not.toBe(rev1AlbumKey);

      // Listening Stories populates the fresh rev2 albumKey cache first
      const storiesAfterImport = stories(filters());
      expect(storiesAfterImport.months[0]?.albums?.map((a) => a.key)).toContain(
        'artist d:björk 4',
      );

      // Rankings on rev2 immediately reuses the album keys populated by Listening Stories (0 recomputations)
      normalizeSpy.mockClear();
      const rankAfterImport = analytics.rankings(filters(), {
        kind: 'albums',
        offset: 0,
        limit: 50,
        search: '',
      });
      expect(rankAfterImport.total).toBe(4);
      expect(normalizeSpy).not.toHaveBeenCalled();
    } finally {
      normalizeSpy.mockRestore();
    }
  } finally {
    db.close();
  }
});
