import { expect, test } from 'bun:test';
import type { StoryAlbum } from '../../src/shared/listening-stories';
import type { Observation } from '../../src/shared/types';
import { artistProfileMap, createArtists } from '../../src/server/artists';
import { createAnalytics } from '../../src/server/analytics';
import {
  createCatalog,
  mergeCatalog,
  setImageOverride,
} from '../../src/server/catalog';
import { openDatabase, readState } from '../../src/server/database';
import { createHomeTimeline } from '../../src/server/home-timeline';
import { importHistory } from '../../src/server/importer';
import { createListeningStories } from '../../src/server/listening-stories';
import { createStoryArtwork } from '../../src/server/story-artwork';
import { seedArtworkEdgeCases } from './fixtures/artwork-dataset';
import { filters, uri } from './fixtures/database';
import {
  createCountingCatalog,
  instrumentQueries,
} from './fixtures/instrumentation';

const id = (n: number) => String(n).padStart(22, '0');

function makeRow(n: number, overrides: Partial<Observation> = {}): Observation {
  return {
    id: n,
    occurred_at: Date.UTC(2025, 0, n),
    ms_played: 180000,
    track_duration_ms: null,
    content_type: 'music',
    title: `Song ${n}`,
    artist: `Artist ${n}`,
    album: `Album ${n}`,
    uri: uri(n),
    skipped: false,
    reason_start: null,
    reason_end: null,
    shuffle: null,
    offline: null,
    incognito: null,
    platform: null,
    source: 'test',
    ...overrides,
  };
}

test('resolveBatch skips Phase 2 when Phase 1 resolves all keys or startIndex is negative', () => {
  const db = openDatabase(':memory:');
  try {
    mergeCatalog(
      db,
      'artist',
      id(10),
      { name: 'Direct Artist', image: 'https://i.scdn.co/image/artist10' },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'album',
      id(20),
      {
        name: 'Direct Album',
        artist: 'Direct Artist',
        image: 'https://i.scdn.co/image/album20',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      id(1),
      {
        name: 'Direct Song',
        artist: 'Direct Artist',
        album: 'Direct Album',
        album_id: id(20),
        image: 'https://i.scdn.co/image/track1',
      },
      'spotify-api',
    );

    const rows = [
      makeRow(1, {
        title: 'Direct Song',
        artist: 'Direct Artist',
        album: 'Direct Album',
        uri: uri(1),
      }),
      makeRow(2, {
        title: 'Fallback Song',
        artist: 'Fallback Artist',
        album: 'Fallback Album',
        uri: uri(2),
      }),
    ];

    let resolverCalls = 0;
    const art1 = createStoryArtwork(createCatalog(db), new Map());
    const directResult = art1.resolveBatch({
      keys: [
        'artist:direct artist',
        'album:direct artist:direct album',
        'track:' + uri(1),
      ],
      rows,
      startIndex: 0,
      artistNames: new Map([['direct artist', 'Direct Artist']]),
      albumLabels: new Map([
        [
          'direct artist:direct album',
          { name: 'Direct Album', artist: 'Direct Artist' },
        ],
      ]),
      trackLabels: new Map([
        [uri(1), { title: 'Direct Song', artist: 'Direct Artist' }],
      ]),
      resolveArtistKey: () => {
        resolverCalls++;
        return 'direct artist';
      },
      resolveTrackKey: () => {
        resolverCalls++;
        return uri(1);
      },
      resolveAlbumKey: () => {
        resolverCalls++;
        return 'direct artist:direct album';
      },
    });
    expect(resolverCalls).toBe(0);
    expect(directResult['artist:direct artist']?.image).toBe(
      'https://i.scdn.co/image/artist10',
    );
    expect(directResult['album:direct artist:direct album']?.image).toBe(
      'https://i.scdn.co/image/album20',
    );
    expect(directResult['track:' + uri(1)]?.image).toBe(
      'https://i.scdn.co/image/track1',
    );

    // Negative startIndex skips Phase 2 even when keys remain unresolved.
    mergeCatalog(
      db,
      'track',
      id(2),
      {
        name: 'Fallback Song',
        artist: 'Fallback Artist',
        album: 'Fallback Album',
        image: 'https://i.scdn.co/image/track2',
      },
      'spotify-api',
    );
    const art2 = createStoryArtwork(createCatalog(db), new Map());
    const skippedPhase2 = art2.resolveBatch({
      keys: ['artist:fallback artist'],
      rows,
      startIndex: -1,
      artistNames: new Map([['fallback artist', 'Fallback Artist']]),
      resolveArtistKey: () => {
        resolverCalls++;
        return 'fallback artist';
      },
    });
    expect(resolverCalls).toBe(0);
    expect(skippedPhase2['artist:fallback artist']).toEqual({
      kind: 'artist',
      name: 'Fallback Artist',
      image: null,
      artwork_kind: null,
    });
  } finally {
    db.close();
  }
});

test('resolveBatch scans from startIndex, calls track lookup once per matching row, and exits early', () => {
  const db = openDatabase(':memory:');
  try {
    mergeCatalog(
      db,
      'track',
      id(1),
      {
        name: 'Pre-window Song',
        artist: 'Shared Artist',
        album: 'Shared Album',
        image: 'https://i.scdn.co/image/prewindow1',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      id(2),
      {
        name: 'In-window Song',
        artist: 'Shared Artist',
        album: 'Shared Album',
        image: 'https://i.scdn.co/image/inwindow2',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      id(3),
      {
        name: 'Never Scanned Song',
        artist: 'Other Artist',
        album: 'Other Album',
        image: 'https://i.scdn.co/image/never3',
      },
      'spotify-api',
    );

    const rows = [
      makeRow(1, {
        title: 'Pre-window Song',
        artist: 'Shared Artist',
        album: 'Shared Album',
        uri: uri(1),
      }),
      makeRow(2, {
        title: 'In-window Song',
        artist: 'Shared Artist',
        album: 'Shared Album',
        uri: uri(2),
      }),
      makeRow(3, {
        title: 'Never Scanned Song',
        artist: 'Other Artist',
        album: 'Other Album',
        uri: uri(3),
      }),
    ];

    const { catalog: countingCatalog, counts } = createCountingCatalog(db);

    const scannedRowIds: number[] = [];
    const art = createStoryArtwork(countingCatalog, new Map());
    const media = art.resolveBatch({
      keys: [
        'artist:shared artist',
        'album:shared artist:shared album',
        'track:custom-alias-key',
      ],
      rows,
      startIndex: 1,
      artistNames: new Map([['shared artist', 'Shared Artist']]),
      albumLabels: new Map([
        [
          'shared artist:shared album',
          { name: 'Shared Album', artist: 'Shared Artist' },
        ],
      ]),
      trackLabels: new Map([
        [
          'custom-alias-key',
          { title: 'In-window Song', artist: 'Shared Artist' },
        ],
      ]),
      resolveArtistKey: (row) => {
        scannedRowIds.push(row.id);
        return row.artist.toLowerCase();
      },
      resolveTrackKey: (row) =>
        row.id === 2 ? 'custom-alias-key' : (row.uri ?? ''),
      resolveAlbumKey: (row) =>
        `${row.artist.toLowerCase()}:${row.album!.toLowerCase()}`,
    });

    // Row 0 was skipped via startIndex=1, row 1 resolved all three keys, and row 2 was never scanned.
    expect(scannedRowIds).toEqual([2]);
    // catalog.find('track', ...) was called only once for row 2 even though artist, album, and track all matched it.
    expect(counts.track).toBe(1);
    expect(media['artist:shared artist']).toEqual({
      kind: 'artist',
      name: 'Shared Artist',
      image: 'https://i.scdn.co/image/inwindow2',
      artwork_kind: 'album',
    });
    expect(media['album:shared artist:shared album']).toEqual({
      kind: 'album',
      name: 'Shared Album',
      artist: 'Shared Artist',
      image: 'https://i.scdn.co/image/inwindow2',
      artwork_kind: 'album',
    });
    expect(media['track:custom-alias-key']).toEqual({
      kind: 'track',
      name: 'In-window Song',
      artist: 'Shared Artist',
      image: 'https://i.scdn.co/image/inwindow2',
      artwork_kind: 'album',
    });
  } finally {
    db.close();
  }
});

test('resolveBatch toggles missing-key placeholders cleanly', () => {
  const db = openDatabase(':memory:');
  try {
    const keys = [
      'artist:podcast host',
      'album:unknown:missing',
      'track:spotify:episode:123',
    ];
    const art = createStoryArtwork(createCatalog(db), new Map());

    const omitted = art.resolveBatch({
      keys,
      rows: [],
      includePlaceholders: false,
    });
    expect(omitted).toEqual({});

    const withPlaceholders = art.resolveBatch({
      keys,
      rows: [],
      includePlaceholders: true,
    });
    expect(withPlaceholders).toEqual({
      'artist:podcast host': {
        kind: 'artist',
        name: 'podcast host',
        image: null,
        artwork_kind: null,
      },
      'album:unknown:missing': {
        kind: 'album',
        name: 'unknown:missing',
        image: null,
        artwork_kind: null,
      },
      'track:spotify:episode:123': {
        kind: 'track',
        name: 'spotify:episode:123',
        image: null,
        artwork_kind: null,
      },
    });
  } finally {
    db.close();
  }
});

test('resolveKeys returns resolved media, toggles placeholders, handles single-pass iterables, and preserves hydrateAlbums state', () => {
  const db = openDatabase(':memory:');
  try {
    mergeCatalog(
      db,
      'artist',
      id(10),
      { name: 'Known Artist', image: 'https://i.scdn.co/image/artist10' },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'album',
      id(20),
      {
        name: 'Known Album',
        artist: 'Known Artist',
        image: 'https://i.scdn.co/image/album20',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      id(1),
      {
        name: 'Known Song',
        artist: 'Known Artist',
        album: 'Known Album',
        album_id: id(20),
        image: 'https://i.scdn.co/image/track1',
      },
      'spotify-api',
    );

    function* keyStream() {
      yield 'artist:known artist';
      yield 'artist:missing host';
      yield 'album:known artist:known album';
      yield 'album:unknown:missing';
      yield 'track:spotify:episode:123';
    }

    const labels = {
      artists: new Map([['known artist', 'Known Artist']]),
      albums: new Map([
        [
          'known artist:known album',
          { name: 'Known Album', artist: 'Known Artist' },
        ],
      ]),
    };

    const art = createStoryArtwork(createCatalog(db), new Map());
    const omitted = art.resolveKeys(keyStream(), labels);
    expect(omitted).toEqual({
      'artist:known artist': {
        kind: 'artist',
        name: 'Known Artist',
        image: 'https://i.scdn.co/image/artist10',
        artwork_kind: 'artist',
      },
      'album:known artist:known album': {
        kind: 'album',
        name: 'Known Album',
        artist: 'Known Artist',
        image: 'https://i.scdn.co/image/album20',
        artwork_kind: 'album',
      },
    });
    expect(Object.keys(omitted)).toEqual([
      'artist:known artist',
      'album:known artist:known album',
    ]);

    const hydrated = art.hydrateAlbums([
      {
        key: 'known artist:known album',
        name: 'Known Album',
        artist: 'Known Artist',
        image: null,
        events: 3,
        measured_ms: 540000,
      },
    ]);
    expect(hydrated[0]?.image).toBe('https://i.scdn.co/image/album20');

    const withPlaceholders = art.resolveKeys(keyStream(), labels, true);
    expect(Object.keys(withPlaceholders)).toEqual([
      'artist:known artist',
      'artist:missing host',
      'album:known artist:known album',
      'album:unknown:missing',
      'track:spotify:episode:123',
    ]);
    expect(withPlaceholders).toEqual({
      'artist:known artist': {
        kind: 'artist',
        name: 'Known Artist',
        image: 'https://i.scdn.co/image/artist10',
        artwork_kind: 'artist',
      },
      'artist:missing host': {
        kind: 'artist',
        name: 'missing host',
        image: null,
        artwork_kind: null,
      },
      'album:known artist:known album': {
        kind: 'album',
        name: 'Known Album',
        artist: 'Known Artist',
        image: 'https://i.scdn.co/image/album20',
        artwork_kind: 'album',
      },
      'album:unknown:missing': {
        kind: 'album',
        name: 'unknown:missing',
        image: null,
        artwork_kind: null,
      },
      'track:spotify:episode:123': {
        kind: 'track',
        name: 'spotify:episode:123',
        image: null,
        artwork_kind: null,
      },
    });
  } finally {
    db.close();
  }
});

test('hydrateAlbums applies resolved covers, enforces hidden overrides, and keeps fallback images', () => {
  const db = openDatabase(':memory:');
  try {
    mergeCatalog(
      db,
      'album',
      id(1),
      {
        name: 'Visible Album',
        artist: 'Artist A',
        image: 'https://i.scdn.co/image/visible1',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      id(11),
      {
        name: 'Track A',
        artist: 'Artist A',
        album: 'Visible Album',
        album_id: id(1),
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'album',
      id(2),
      {
        name: 'Hidden Album',
        artist: 'Artist B',
        image: 'https://i.scdn.co/image/hidden2',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      id(12),
      {
        name: 'Track B',
        artist: 'Artist B',
        album: 'Hidden Album',
        album_id: id(2),
      },
      'spotify-api',
    );
    setImageOverride(db, 'album', id(2), null);

    const art = createStoryArtwork(createCatalog(db), new Map());
    art.resolveKeys(
      ['album:artist a:visible album', 'album:artist b:hidden album'],
      {
        albums: new Map([
          [
            'artist a:visible album',
            { name: 'Visible Album', artist: 'Artist A' },
          ],
          [
            'artist b:hidden album',
            { name: 'Hidden Album', artist: 'Artist B' },
          ],
        ]),
      },
    );

    const input: StoryAlbum[] = [
      {
        key: 'artist a:visible album',
        name: 'Visible Album',
        artist: 'Artist A',
        image: null,
        events: 5,
        measured_ms: 900000,
      },
      {
        key: 'artist b:hidden album',
        name: 'Hidden Album',
        artist: 'Artist B',
        image: 'https://i.scdn.co/image/stale',
        events: 3,
        measured_ms: 540000,
      },
      {
        key: 'artist c:untouched album',
        name: 'Untouched Album',
        artist: 'Artist C',
        image: 'https://i.scdn.co/image/existing',
        events: 2,
        measured_ms: 360000,
      },
    ];

    const hydrated = art.hydrateAlbums(input);
    expect(hydrated.map((a) => a.image)).toEqual([
      'https://i.scdn.co/image/visible1',
      null,
      'https://i.scdn.co/image/existing',
    ]);
    // Input array items are not mutated in place.
    expect(input[0].image).toBeNull();
    expect(input[1].image).toBe('https://i.scdn.co/image/stale');
  } finally {
    db.close();
  }
});

test('artistProfileMap returns saved artist_key to artist_id mappings', () => {
  const db = openDatabase(':memory:');
  try {
    importHistory(db, 'profiles.json', [
      {
        ts: '2025-01-01T10:00:00Z',
        ms_played: 180000,
        master_metadata_track_name: 'Song 1',
        master_metadata_album_artist_name: 'Selected Artist',
        master_metadata_album_album_name: 'Album 1',
        spotify_track_uri: uri(1),
        skipped: false,
      },
    ]);
    const artists = createArtists(db);
    artists.profile({
      key: 'selected artist',
      id: id(42),
      revision: Number(readState(db, 'revision')),
    });
    const map = artistProfileMap(db);
    expect(map.get('selected artist')).toBe(id(42));
    expect(map.size).toBe(1);
  } finally {
    db.close();
  }
});

test('createStoryArtwork.resolveBatch reads catalog_revision once across many artists, albums, and tracks', () => {
  const db = openDatabase(':memory:');
  try {
    const artistCount = 40;
    const rows: Observation[] = [];
    const keys: string[] = [];
    const artistNames = new Map<string, string>();
    const albumLabels = new Map<string, { name: string; artist: string }>();
    const trackLabels = new Map<string, { title: string; artist: string }>();
    const profiles = new Map<string, string>();

    for (let i = 1; i <= artistCount; i++) {
      const artistName = `Artist ${i}`;
      const artistKey = artistName.toLowerCase();
      const albumName = `Album ${i}`;
      const albumKey = `${artistKey}:${albumName.toLowerCase()}`;
      const songTitle = `Song ${i}`;
      const trackUri = uri(i);

      if (i % 2 === 0) {
        mergeCatalog(
          db,
          'artist',
          id(1000 + i),
          { name: artistName, image: `https://i.scdn.co/image/artist${i}` },
          'spotify-api',
        );
        if (i % 4 === 0) profiles.set(artistKey, id(1000 + i));
      }
      mergeCatalog(
        db,
        'album',
        id(2000 + i),
        {
          name: albumName,
          artist: artistName,
          image: i % 3 === 0 ? `https://i.scdn.co/image/album${i}` : null,
        },
        'spotify-api',
      );
      mergeCatalog(
        db,
        'track',
        id(i),
        {
          name: songTitle,
          artist: artistName,
          album: albumName,
          album_id: id(2000 + i),
          image: `https://i.scdn.co/image/track${i}`,
        },
        'spotify-api',
      );

      rows.push(
        makeRow(i, {
          title: songTitle,
          artist: artistName,
          album: albumName,
          uri: trackUri,
        }),
      );
      artistNames.set(artistKey, artistName);
      albumLabels.set(albumKey, { name: albumName, artist: artistName });
      trackLabels.set(trackUri, { title: songTitle, artist: artistName });
      keys.push(
        'artist:' + artistKey,
        'album:' + albumKey,
        'track:' + trackUri,
      );
    }

    const catalog = createCatalog(db);
    const queries = instrumentQueries(db, { catalogRevision: true });
    try {
      const art = createStoryArtwork(catalog, profiles);
      const result = art.resolveBatch({
        keys,
        rows,
        artistNames,
        albumLabels,
        trackLabels,
      });

      expect(queries.counts.catalogRevision).toBe(1);
      expect(result['artist:artist 4']).toEqual({
        kind: 'artist',
        name: 'Artist 4',
        image: 'https://i.scdn.co/image/artist4',
        artwork_kind: 'artist',
      });
      expect(result['artist:artist 1']).toEqual({
        kind: 'artist',
        name: 'Artist 1',
        image: 'https://i.scdn.co/image/track1',
        artwork_kind: 'album',
      });
      expect(result['album:artist 3:album 3']).toEqual({
        kind: 'album',
        name: 'Album 3',
        artist: 'Artist 3',
        image: 'https://i.scdn.co/image/album3',
        artwork_kind: 'album',
      });
      expect(result['album:artist 1:album 1']).toEqual({
        kind: 'album',
        name: 'Album 1',
        artist: 'Artist 1',
        image: 'https://i.scdn.co/image/track1',
        artwork_kind: 'album',
      });
      expect(result['track:' + uri(1)]).toEqual({
        kind: 'track',
        name: 'Song 1',
        artist: 'Artist 1',
        image: 'https://i.scdn.co/image/track1',
        artwork_kind: 'album',
      });
    } finally {
      queries.restore();
    }
  } finally {
    db.close();
  }
});

test('createStoryArtwork reflects mergeCatalog, setImageOverride, and catalog.select immediately on next build', () => {
  const db = openDatabase(':memory:');
  try {
    mergeCatalog(
      db,
      'track',
      id(1),
      {
        name: 'Shared Song',
        artist: 'Fresh Artist',
        album: 'Edition A',
        image: 'https://i.scdn.co/image/editionA',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      id(2),
      {
        name: 'Shared Song',
        artist: 'Fresh Artist',
        album: 'Edition B',
        image: 'https://i.scdn.co/image/editionB',
      },
      'spotify-api',
    );

    const catalog = createCatalog(db);
    const localRow = makeRow(1, {
      title: 'Shared Song',
      artist: 'Fresh Artist',
      album: 'Edition A',
      uri: 'local:music:fresh artist:shared song',
    });

    const resolveArtistImage = () =>
      createStoryArtwork(catalog, new Map()).resolveBatch({
        keys: ['artist:fresh artist', 'track:' + localRow.uri],
        rows: [localRow],
        artistNames: new Map([['fresh artist', 'Fresh Artist']]),
        trackLabels: new Map([
          [localRow.uri!, { title: 'Shared Song', artist: 'Fresh Artist' }],
        ]),
      });

    // Ambiguous local track initially has no resolved image.
    const before = resolveArtistImage();
    expect(before['artist:fresh artist']?.image).toBeNull();
    expect(before['track:' + localRow.uri]?.image).toBeNull();

    // catalog.select() immediately resolves the local track on the next build.
    catalog.select('Shared Song', 'Fresh Artist', id(2));
    const afterSelect = resolveArtistImage();
    expect(afterSelect['track:' + localRow.uri]?.image).toBe(
      'https://i.scdn.co/image/editionB',
    );
    expect(afterSelect['artist:fresh artist']?.image).toBe(
      'https://i.scdn.co/image/editionB',
    );

    // mergeCatalog() immediately supplies artist portrait on the next build.
    mergeCatalog(
      db,
      'artist',
      id(50),
      { name: 'Fresh Artist', image: 'https://i.scdn.co/image/portrait50' },
      'spotify-api',
    );
    const afterMerge = resolveArtistImage();
    expect(afterMerge['artist:fresh artist']).toEqual({
      kind: 'artist',
      name: 'Fresh Artist',
      image: 'https://i.scdn.co/image/portrait50',
      artwork_kind: 'artist',
    });

    // setImageOverride() immediately hides the artist portrait on the next build.
    setImageOverride(db, 'artist', id(50), null);
    const afterHide = resolveArtistImage();
    expect(afterHide['artist:fresh artist']?.image).toBeNull();
  } finally {
    db.close();
  }
});

test('captureCandidate caches negative track misses so repeat plays of uncataloged tracks invoke trackWithArtwork only once', () => {
  const db = openDatabase(':memory:');
  try {
    mergeCatalog(
      db,
      'track',
      id(1),
      {
        name: 'Cataloged Song',
        artist: 'Known Artist',
        album: 'Known Album',
        image: 'https://i.scdn.co/image/cataloged1',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      id(2),
      {
        name: 'Hidden Song',
        artist: 'Hidden Artist',
        album: 'Hidden Album',
        image: 'https://i.scdn.co/image/hidden2',
      },
      'spotify-api',
    );
    setImageOverride(db, 'track', id(2), null);
    mergeCatalog(
      db,
      'track',
      id(3),
      {
        name: 'Alias Image Song',
        artist: 'Alias Artist',
        album: 'Alias Album',
        image: 'https://i.scdn.co/image/alias3',
      },
      'spotify-api',
    );

    const baseCatalog = createCatalog(db);
    const probesByKey = new Map<string, number>();
    const instrumentedCatalog: ReturnType<typeof createCatalog> = {
      ...baseCatalog,
      snapshot: () => {
        const snap = baseCatalog.snapshot();
        return {
          ...snap,
          trackArtworkIndex: () => {
            const idx = snap.trackArtworkIndex();
            return {
              hasTrackArtwork: idx.hasTrackArtwork,
              trackWithArtwork: (name, artist, u) => {
                const probeKey =
                  u && !u.startsWith('local:music:') ? u : `${artist}:${name}`;
                probesByKey.set(probeKey, (probesByKey.get(probeKey) ?? 0) + 1);
                return idx.trackWithArtwork(name, artist, u);
              },
            };
          },
        };
      },
    };

    const art = createStoryArtwork(instrumentedCatalog, new Map());
    const uncatalogedSpotify = makeRow(10, {
      title: 'Missing Spotify Song',
      artist: 'Missing Artist',
      album: 'Missing Album',
      uri: uri(99),
    });
    const uncatalogedLocal = makeRow(11, {
      title: 'Missing Local Song',
      artist: 'Local Artist',
      album: 'Local Album',
      uri: 'local:music:local artist:missing local song',
    });
    const catalogedRow = makeRow(12, {
      title: 'Cataloged Song',
      artist: 'Known Artist',
      album: 'Known Album',
      uri: uri(1),
    });

    for (let i = 0; i < 5; i++) {
      art.captureCandidate(
        uncatalogedSpotify,
        'missing artist',
        uri(99),
        'missing artist:missing album',
      );
      art.captureCandidate(
        uncatalogedLocal,
        'local artist',
        uncatalogedLocal.uri!,
        'local artist:local album',
      );
      art.captureCandidate(
        catalogedRow,
        'known artist',
        uri(1),
        'known artist:known album',
      );
    }

    expect(probesByKey.get(uri(99))).toBe(1);
    expect(probesByKey.get('Local Artist:Missing Local Song')).toBe(1);
    expect(probesByKey.get(uri(1))).toBe(1);

    // An uncataloged representative under an aliased trackKey must not block
    // a later member row with saved artwork under the same trackKey.
    const uncatalogedAliasRep = makeRow(13, {
      title: 'Alias Rep',
      artist: 'Alias Artist',
      album: 'Alias Album',
      uri: uri(100),
    });
    const catalogedAliasMember = makeRow(14, {
      title: 'Alias Image Song',
      artist: 'Alias Artist',
      album: 'Alias Album',
      uri: uri(3),
    });
    art.captureCandidate(uncatalogedAliasRep, 'alias artist', uri(100));
    art.captureCandidate(uncatalogedAliasRep, 'alias artist', uri(100));
    art.captureCandidate(catalogedAliasMember, 'alias artist', uri(100));
    expect(probesByKey.get(uri(100))).toBe(1);

    // A null-override track seen before an aliased image track stays hidden.
    const hiddenRow = makeRow(15, {
      title: 'Hidden Song',
      artist: 'Hidden Artist',
      album: 'Hidden Album',
      uri: uri(2),
    });
    art.captureCandidate(hiddenRow, 'hidden artist', uri(2));
    art.captureCandidate(catalogedAliasMember, 'hidden artist', uri(2));

    const resolved = art.resolveKeys(
      ['track:' + uri(100), 'track:' + uri(2), 'track:' + uri(1)],
      {
        tracks: new Map([
          [uri(100), { title: 'Alias Rep', artist: 'Alias Artist' }],
          [uri(2), { title: 'Hidden Song', artist: 'Hidden Artist' }],
          [uri(1), { title: 'Cataloged Song', artist: 'Known Artist' }],
        ]),
      },
    );
    expect(resolved['track:' + uri(100)]?.image).toBe(
      'https://i.scdn.co/image/alias3',
    );
    expect(resolved['track:' + uri(2)]?.image).toBeNull();
    expect(resolved['track:' + uri(1)]?.image).toBe(
      'https://i.scdn.co/image/cataloged1',
    );
  } finally {
    db.close();
  }
});

test('negative-miss caching probes repeated uncataloged plays once and keeps seedArtworkEdgeCases media identical', () => {
  const db = openDatabase(':memory:');
  try {
    const { groupKey } = seedArtworkEdgeCases(db, {
      filename: 'edge-cases.json',
      includeAlbumCatalog: true,
    });
    const uncatalogedUri = uri(999);
    importHistory(
      db,
      'uncataloged-repeats.json',
      Array.from({ length: 8 }, (_, i) => ({
        ts: `2025-02-${String(i + 2).padStart(2, '0')}T10:00:00Z`,
        ms_played: 180000,
        master_metadata_track_name: 'Uncataloged Repeat',
        master_metadata_album_artist_name: 'Uncataloged Artist',
        master_metadata_album_album_name: 'Uncataloged Album',
        spotify_track_uri: uncatalogedUri,
        skipped: false,
      })),
    );

    const analytics = createAnalytics(db);
    const f = filters('&content=all');

    const makeInstrumented = () => {
      const baseCatalog = createCatalog(db);
      let uncatalogedProbes = 0;
      const catalog: ReturnType<typeof createCatalog> = {
        ...baseCatalog,
        snapshot: () => {
          const snap = baseCatalog.snapshot();
          return {
            ...snap,
            trackArtworkIndex: () => {
              const idx = snap.trackArtworkIndex();
              return {
                hasTrackArtwork: idx.hasTrackArtwork,
                trackWithArtwork: (name, artist, u) => {
                  if (u === uncatalogedUri) uncatalogedProbes++;
                  return idx.trackWithArtwork(name, artist, u);
                },
              };
            },
          };
        },
      };
      return { catalog, getProbes: () => uncatalogedProbes };
    };

    const homeInst = makeInstrumented();
    const home = createHomeTimeline(db, analytics, false, homeInst.catalog)(f);
    expect(homeInst.getProbes()).toBe(1);

    const storyInst = makeInstrumented();
    const stories = createListeningStories(
      db,
      analytics,
      () => Date.parse('2025-04-01'),
      false,
      storyInst.catalog,
    )(f);
    expect(storyInst.getProbes()).toBe(1);

    // Pre-window vs in-window fallback order preserved.
    expect(home.media['artist:fallbackartist']?.image).toBe(
      'https://i.scdn.co/image/oldfallback1',
    );
    expect(home.media['album:fallbackartist:fallbackalbum']?.image).toBe(
      'https://i.scdn.co/image/oldfallback1',
    );
    expect(stories.media!['artist:fallbackartist']?.image).toBe(
      'https://i.scdn.co/image/newfallback2',
    );
    expect(stories.media!['album:fallbackartist:fallbackalbum']?.image).toBe(
      'https://i.scdn.co/image/newfallback2',
    );
    // Hidden overrides, aliased track, grouped artist, and direct covers preserved.
    expect(home.media['artist:hiddenartist']?.image).toBeNull();
    expect(home.media['album:hiddenartist:hiddenalbum']?.image).toBeNull();
    expect(home.media['track:' + uri(3)]?.image).toBeNull();
    expect(home.media['track:' + uri(4)]?.image).toBe(
      'https://i.scdn.co/image/aliascover5',
    );
    expect(home.media['artist:' + groupKey]?.image).toBe(
      'https://i.scdn.co/image/groupcover7',
    );
    expect(stories.media!['artist:' + groupKey]?.image).toBe(
      'https://i.scdn.co/image/groupcover7',
    );
    expect(home.media['artist:directartist']?.image).toBe(
      'https://i.scdn.co/image/directartist90',
    );
    expect(home.media['album:directartist:directalbum']?.image).toBe(
      'https://i.scdn.co/image/directalbum91',
    );
    expect(home.media['track:' + uncatalogedUri]).toEqual({
      kind: 'track',
      name: 'Uncataloged Repeat',
      artist: 'Uncataloged Artist',
      image: null,
      artwork_kind: null,
    });
  } finally {
    db.close();
  }
});

test('captureCandidate avoids redundant key computation for complete candidates and avoids Set/Array/normalize work on cache hits', () => {
  const db = openDatabase(':memory:');
  try {
    mergeCatalog(
      db,
      'track',
      id(1),
      {
        name: 'Cataloged Song',
        artist: 'Known Artist',
        album: 'Known Album',
        image: 'https://i.scdn.co/image/cataloged1',
      },
      'spotify-api',
    );
    mergeCatalog(
      db,
      'track',
      id(2),
      {
        name: 'Local Cataloged Song',
        artist: 'Local Known Artist',
        album: 'Local Album',
        image: 'https://i.scdn.co/image/local2',
      },
      'spotify-api',
    );

    const art = createStoryArtwork(createCatalog(db), new Map());

    // 1. Trigger a negative miss first (previously set trackMisses.size > 0).
    const uncatalogedRow = makeRow(1, {
      title: 'Uncataloged Song',
      artist: 'Missing Artist',
      album: 'Missing Album',
      uri: uri(99),
    });
    art.captureCandidate(
      uncatalogedRow,
      'missing artist',
      uri(99),
      'missing artist:missing album',
    );

    // 2. Capture complete candidates for both a Spotify track and a local track.
    const spotifyRow = makeRow(2, {
      title: 'Cataloged Song',
      artist: 'Known Artist',
      album: 'Known Album',
      uri: uri(1),
    });
    const localRow = makeRow(3, {
      title: 'Local Cataloged Song',
      artist: 'Local Known Artist',
      album: 'Local Album',
      uri: 'local:music:local known artist:local cataloged song',
    });
    art.captureCandidate(
      spotifyRow,
      'known artist',
      uri(1),
      'known artist:known album',
    );
    art.captureCandidate(
      localRow,
      'local known artist',
      localRow.uri!,
      'local known artist:local album',
    );

    // 3. Re-visiting already-complete candidates after a miss must not read
    // uri/artist/title to compute an artwork key or query any miss Set.
    let spotifyUriReads = 0;
    const completeSpotifyRow = makeRow(4, {
      title: 'Cataloged Song',
      artist: 'Known Artist',
      album: 'Known Album',
    });
    Object.defineProperty(completeSpotifyRow, 'uri', {
      get() {
        spotifyUriReads++;
        return uri(1);
      },
      enumerable: true,
    });

    let localKeyReads = 0;
    const completeLocalRow = makeRow(5, {
      album: 'Local Album',
    });
    Object.defineProperty(completeLocalRow, 'uri', {
      get() {
        localKeyReads++;
        return 'local:music:local known artist:local cataloged song';
      },
      enumerable: true,
    });
    Object.defineProperty(completeLocalRow, 'artist', {
      get() {
        localKeyReads++;
        return 'Local Known Artist';
      },
      enumerable: true,
    });
    Object.defineProperty(completeLocalRow, 'title', {
      get() {
        localKeyReads++;
        return 'Local Cataloged Song';
      },
      enumerable: true,
    });

    // 4. Measure Set/Array/normalize work during already-complete calls and
    // during a cache-hit capture (same cataloged track under new target keys
    // with an exact matching album name).
    const origSetHas = Set.prototype.has;
    const origSetAdd = Set.prototype.add;
    const origArrayPush = Array.prototype.push;
    const origToLowerCase = String.prototype.toLowerCase;
    let completeSetHas = 0;
    let hitSetHas = 0;
    let hitSetAdd = 0;
    let hitArrayPush = 0;
    let hitToLowerCase = 0;
    let phase: 'complete' | 'hit' = 'complete';

    Set.prototype.has = function (value) {
      if (phase === 'complete') completeSetHas++;
      else hitSetHas++;
      return origSetHas.call(this, value);
    };
    Set.prototype.add = function (value) {
      if (phase === 'hit') hitSetAdd++;
      return origSetAdd.call(this, value);
    };
    Array.prototype.push = function (...items) {
      if (phase === 'hit') hitArrayPush++;
      return origArrayPush.apply(this, items);
    };
    String.prototype.toLowerCase = function () {
      if (phase === 'hit') hitToLowerCase++;
      return origToLowerCase.call(this);
    };

    try {
      art.captureCandidate(
        completeSpotifyRow,
        'known artist',
        uri(1),
        'known artist:known album',
      );
      art.captureCandidate(
        completeLocalRow,
        'local known artist',
        'local:music:local known artist:local cataloged song',
        'local known artist:local album',
      );

      phase = 'hit';
      // Same cached Spotify track under new artist/track/album keys with exact
      // album match: must hit artworkTracks directly without Set lookups,
      // track-candidate array pushes, or album normalize() calls.
      art.captureCandidate(
        spotifyRow,
        'grouped known artist',
        'alias-track-key',
        'grouped known artist:known album',
      );
    } finally {
      Set.prototype.has = origSetHas;
      Set.prototype.add = origSetAdd;
      Array.prototype.push = origArrayPush;
      String.prototype.toLowerCase = origToLowerCase;
    }

    expect(spotifyUriReads).toBe(0);
    expect(localKeyReads).toBe(0);
    expect(completeSetHas).toBe(0);
    expect(hitSetHas).toBe(0);
    expect(hitSetAdd).toBe(0);
    expect(hitArrayPush).toBe(0);
    expect(hitToLowerCase).toBe(0);

    const resolved = art.resolveKeys(
      [
        'artist:grouped known artist',
        'track:alias-track-key',
        'album:grouped known artist:known album',
      ],
      {
        artists: new Map([['grouped known artist', 'Known Artist']]),
        tracks: new Map([
          [
            'alias-track-key',
            { title: 'Cataloged Song', artist: 'Known Artist' },
          ],
        ]),
        albums: new Map([
          [
            'grouped known artist:known album',
            { name: 'Known Album', artist: 'Known Artist' },
          ],
        ]),
      },
    );
    expect(resolved['artist:grouped known artist']?.image).toBe(
      'https://i.scdn.co/image/cataloged1',
    );
    expect(resolved['track:alias-track-key']?.image).toBe(
      'https://i.scdn.co/image/cataloged1',
    );
    expect(resolved['album:grouped known artist:known album']?.image).toBe(
      'https://i.scdn.co/image/cataloged1',
    );
  } finally {
    db.close();
  }
});
