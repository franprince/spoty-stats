import { expect, test } from 'bun:test';
import type { StoryAlbum } from '../../src/shared/listening-stories';
import type { Observation } from '../../src/shared/types';
import { artistProfileMap, createArtists } from '../../src/server/artists';
import {
  createCatalog,
  mergeCatalog,
  setImageOverride,
} from '../../src/server/catalog';
import { openDatabase, readState } from '../../src/server/database';
import { importHistory } from '../../src/server/importer';
import { createStoryArtwork } from '../../src/server/story-artwork';
import { uri } from './fixtures/database';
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
    art.resolveAlbum('artist a:visible album', 'Visible Album', 'Artist A');
    art.resolveAlbum('artist b:hidden album', 'Hidden Album', 'Artist B');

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

test('resolveBatch bounds Phase 2 fallback scans to [startIndex, endIndex) for both artwork and no-artwork paths', () => {
  const db = openDatabase(':memory:');
  try {
    const rows = [
      makeRow(1, {
        title: 'Track Before',
        artist: 'Bounded Artist',
        uri: uri(1),
      }),
      makeRow(2, {
        title: 'Track Inside',
        artist: 'Bounded Artist',
        uri: uri(2),
      }),
      makeRow(3, {
        title: 'Track After',
        artist: 'Bounded Artist',
        uri: uri(3),
      }),
      makeRow(4, {
        title: 'Track Far After',
        artist: 'Bounded Artist',
        uri: uri(4),
      }),
    ];

    // Path 1: !hasTrackArtwork (track-spelling loop) respects endIndex.
    const scannedNoArt: number[] = [];
    const artNoTrack = createStoryArtwork(createCatalog(db), new Map());
    const resNoArt = artNoTrack.resolveBatch({
      keys: ['track:alias-key'],
      rows,
      startIndex: 1,
      endIndex: 2,
      trackLabels: new Map([
        ['alias-key', { title: 'Fallback Title', artist: 'Bounded Artist' }],
      ]),
      resolveTrackKey: (row) => {
        scannedNoArt.push(Number(row.id));
        return 'alias-key';
      },
    });
    expect(scannedNoArt).toEqual([2]);
    expect(resNoArt['track:alias-key']?.name).toBe('Track Inside');

    // Path 2: hasTrackArtwork fallback scan respects endIndex and never inspects rows >= endIndex.
    mergeCatalog(
      db,
      'track',
      id(3),
      {
        name: 'Track After',
        artist: 'Bounded Artist',
        album: 'Album 3',
        image: 'https://i.scdn.co/image/after3',
      },
      'spotify-api',
    );
    const scannedWithArt: number[] = [];
    const artWithTrack = createStoryArtwork(createCatalog(db), new Map());
    const resBounded = artWithTrack.resolveBatch({
      keys: ['artist:bounded artist'],
      rows,
      startIndex: 1,
      endIndex: 2,
      artistNames: new Map([['bounded artist', 'Bounded Artist']]),
      resolveArtistKey: (row) => {
        scannedWithArt.push(Number(row.id));
        return 'bounded artist';
      },
    });
    expect(scannedWithArt).toEqual([2]);
    // Artwork only exists on row 3 (outside [1, 2)), so artist remains without fallback image.
    expect(resBounded['artist:bounded artist']?.image).toBeNull();

    // Expanding endIndex to include row 3 resolves the artist artwork and stops before row 4.
    const scannedExpanded: number[] = [];
    const artExpanded = createStoryArtwork(createCatalog(db), new Map());
    const resExpanded = artExpanded.resolveBatch({
      keys: ['artist:bounded artist'],
      rows,
      startIndex: 1,
      endIndex: 3,
      artistNames: new Map([['bounded artist', 'Bounded Artist']]),
      resolveArtistKey: (row) => {
        scannedExpanded.push(Number(row.id));
        return 'bounded artist';
      },
    });
    expect(scannedExpanded).toEqual([2, 3]);
    expect(resExpanded['artist:bounded artist']?.image).toBe(
      'https://i.scdn.co/image/after3',
    );

    // endIndex <= startIndex scans 0 rows; endIndex > rows.length clamps safely.
    const scannedEmpty: number[] = [];
    createStoryArtwork(createCatalog(db), new Map()).resolveBatch({
      keys: ['artist:bounded artist'],
      rows,
      startIndex: 2,
      endIndex: 2,
      artistNames: new Map([['bounded artist', 'Bounded Artist']]),
      resolveArtistKey: (row) => {
        scannedEmpty.push(Number(row.id));
        return 'bounded artist';
      },
    });
    expect(scannedEmpty).toEqual([]);
  } finally {
    db.close();
  }
});
