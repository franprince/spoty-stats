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

const id = (n: number) => String(n).padStart(22, '0');
const uri = (n: number) => 'spotify:track:' + id(n);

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

    const base = createCatalog(db);
    let trackFindCalls = 0;
    const countingCatalog = {
      ...base,
      find: ((kind, name, artist, trackUri) => {
        if (kind === 'track') trackFindCalls++;
        return base.find(kind, name, artist, trackUri);
      }) as typeof base.find,
    };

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
    expect(trackFindCalls).toBe(1);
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
