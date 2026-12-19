import { openDatabase, readState } from '../../../src/server/database';
import { createArtists } from '../../../src/server/artists';
import { mergeCatalog, setImageOverride } from '../../../src/server/catalog';
import { importHistory } from '../../../src/server/importer';
import { restoreTrackGroups } from '../../../src/server/track-groups';

type TestDatabase = ReturnType<typeof openDatabase>;

const uri = (n: number) => 'spotify:track:' + String(n).padStart(22, '0');
const id = (n: number) => String(n).padStart(22, '0');

export interface SeedArtworkEdgeCasesOptions {
  filename: string;
  includeJanuaryDirectSong?: boolean;
  includeAlbumCatalog?: boolean;
  includeAliasedRepCatalog?: boolean;
}

export function seedArtworkEdgeCases(
  db: TestDatabase,
  options: SeedArtworkEdgeCasesOptions,
) {
  const {
    filename,
    includeJanuaryDirectSong = false,
    includeAlbumCatalog = false,
    includeAliasedRepCatalog = false,
  } = options;

  importHistory(db, filename, [
    // Pre-window row (> 240 months before 2025-03).
    {
      ts: '2004-01-05T10:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Old Track',
      master_metadata_album_artist_name: 'FallbackArtist',
      master_metadata_album_album_name: 'FallbackAlbum',
      spotify_track_uri: uri(1),
      skipped: false,
    },
    // In-window row for FallbackArtist with a different track cover.
    {
      ts: '2025-01-05T10:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'New Track',
      master_metadata_album_artist_name: 'FallbackArtist',
      master_metadata_album_album_name: 'FallbackAlbum',
      spotify_track_uri: uri(2),
      skipped: false,
    },
    // Hidden artist, album, and track.
    {
      ts: '2025-01-06T10:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Hidden Track',
      master_metadata_album_artist_name: 'HiddenArtist',
      master_metadata_album_album_name: 'HiddenAlbum',
      spotify_track_uri: uri(3),
      skipped: false,
    },
    // Aliased track: representative (uri 4) has no image; alias (uri 5) supplies cover.
    {
      ts: '2025-01-07T10:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Aliased Rep',
      master_metadata_album_artist_name: 'AliasArtist',
      master_metadata_album_album_name: 'AliasAlbum',
      spotify_track_uri: uri(4),
      skipped: false,
    },
    {
      ts: '2025-01-08T10:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Aliased Remaster',
      master_metadata_album_artist_name: 'AliasArtist',
      master_metadata_album_album_name: 'AliasAlbum',
      spotify_track_uri: uri(5),
      skipped: false,
    },
    // Grouped artist: member A has no cover; member B supplies fallback cover.
    {
      ts: '2025-01-09T10:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Group Song A',
      master_metadata_album_artist_name: 'Member A',
      master_metadata_album_album_name: 'Group Album',
      spotify_track_uri: uri(6),
      skipped: false,
    },
    {
      ts: '2025-01-10T10:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Group Song B',
      master_metadata_album_artist_name: 'Member B',
      master_metadata_album_album_name: 'Group Album',
      spotify_track_uri: uri(7),
      skipped: false,
    },
    // Non-music (podcast) row.
    {
      ts: '2025-02-01T10:00:00Z',
      ms_played: 600000,
      episode_name: 'Episode 1',
      episode_show_name: 'Podcast Host',
      spotify_episode_uri: 'spotify:episode:' + id(8),
      skipped: false,
    },
    // Optional January play so Direct Song ranks in a checkpoint window.
    ...(includeJanuaryDirectSong
      ? [
          {
            ts: '2025-01-11T10:00:00Z',
            ms_played: 180000,
            master_metadata_track_name: 'Direct Song',
            master_metadata_album_artist_name: 'DirectArtist',
            master_metadata_album_album_name: 'DirectAlbum',
            spotify_track_uri: uri(9),
            skipped: false,
          },
        ]
      : []),
    // Direct catalog artwork anchor in latest month.
    {
      ts: '2025-03-15T10:00:00Z',
      ms_played: 180000,
      master_metadata_track_name: 'Direct Song',
      master_metadata_album_artist_name: 'DirectArtist',
      master_metadata_album_album_name: 'DirectAlbum',
      spotify_track_uri: uri(9),
      skipped: false,
    },
  ]);

  const artists = createArtists(db);
  const { key: groupKey } = artists.group({
    key: 'member a',
    name: 'The Group',
    members: ['member a', 'member b'],
    revision: Number(readState(db, 'revision')),
  });
  restoreTrackGroups(db, [
    {
      key: uri(4),
      members: [uri(4), uri(5)],
      joined_at: '2025-01-01T00:00:00Z',
    },
  ]);

  mergeCatalog(
    db,
    'track',
    id(1),
    {
      name: 'Old Track',
      artist: 'FallbackArtist',
      album: 'FallbackAlbum',
      image: 'https://i.scdn.co/image/oldfallback1',
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    id(2),
    {
      name: 'New Track',
      artist: 'FallbackArtist',
      album: 'FallbackAlbum',
      image: 'https://i.scdn.co/image/newfallback2',
    },
    'spotify-api',
  );
  if (includeAlbumCatalog) {
    mergeCatalog(
      db,
      'album',
      id(31),
      {
        name: 'HiddenAlbum',
        artist: 'HiddenArtist',
        image: 'https://i.scdn.co/image/hiddenalbum31',
      },
      'spotify-api',
    );
    setImageOverride(db, 'album', id(31), null);
  }
  mergeCatalog(
    db,
    'track',
    id(3),
    {
      name: 'Hidden Track',
      artist: 'HiddenArtist',
      album: 'HiddenAlbum',
      ...(includeAlbumCatalog ? { album_id: id(31) } : {}),
      image: includeAlbumCatalog
        ? 'https://i.scdn.co/image/shouldbehidden3'
        : 'https://i.scdn.co/image/hiddentrack',
    },
    'spotify-api',
  );
  setImageOverride(db, 'track', id(3), null);
  mergeCatalog(
    db,
    'artist',
    id(30),
    {
      name: 'HiddenArtist',
      image: includeAlbumCatalog
        ? 'https://i.scdn.co/image/hiddenartist30'
        : 'https://i.scdn.co/image/hiddenartist',
    },
    'spotify-api',
  );
  setImageOverride(db, 'artist', id(30), null);
  if (includeAliasedRepCatalog) {
    mergeCatalog(
      db,
      'track',
      id(4),
      { name: 'Aliased Rep', artist: 'AliasArtist', album: 'AliasAlbum' },
      'spotify-api',
    );
  }
  mergeCatalog(
    db,
    'track',
    id(5),
    {
      name: 'Aliased Remaster',
      artist: 'AliasArtist',
      album: 'AliasAlbum',
      image: 'https://i.scdn.co/image/aliascover5',
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'track',
    id(7),
    {
      name: 'Group Song B',
      artist: 'Member B',
      album: 'Group Album',
      image: 'https://i.scdn.co/image/groupcover7',
    },
    'spotify-api',
  );
  mergeCatalog(
    db,
    'artist',
    id(90),
    {
      name: 'DirectArtist',
      image: 'https://i.scdn.co/image/directartist90',
    },
    'spotify-api',
  );
  if (includeAlbumCatalog) {
    mergeCatalog(
      db,
      'album',
      id(91),
      {
        name: 'DirectAlbum',
        artist: 'DirectArtist',
        image: 'https://i.scdn.co/image/directalbum91',
      },
      'spotify-api',
    );
  }
  mergeCatalog(
    db,
    'track',
    id(9),
    {
      name: 'Direct Song',
      artist: 'DirectArtist',
      album: 'DirectAlbum',
      ...(includeAlbumCatalog ? { album_id: id(91) } : {}),
      image: 'https://i.scdn.co/image/directtrack9',
    },
    'spotify-api',
  );

  return { groupKey };
}
