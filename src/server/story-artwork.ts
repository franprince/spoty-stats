import type { CatalogItem, Observation } from '../shared/types';
import type { StoryAlbum, StoryMedia } from '../shared/listening-stories';
import { safeImage, type createCatalog } from './catalog';
import { normalize } from './importer';

export type StoryArtworkBatchOptions = {
  keys: Iterable<string>;
  rows: readonly Observation[];
  startIndex?: number;
  artistNames?: ReadonlyMap<string, string>;
  trackLabels?: ReadonlyMap<string, { title: string; artist: string }>;
  albumLabels?: ReadonlyMap<string, { name: string; artist: string }>;
  resolveArtistKey?: (row: Observation) => string;
  resolveTrackKey?: (row: Observation) => string;
  resolveAlbumKey?: (row: Observation) => string;
  includePlaceholders?: boolean;
};

/** Saved artwork only; never triggers provider lookups. */
export function createStoryArtwork(
  catalog: ReturnType<typeof createCatalog>,
  profiles: Map<string, string>,
) {
  const media = new Map<string, StoryMedia>();
  const hidden = new Set<string>();
  const trackCatalog = new Map<string, CatalogItem | null>();
  const albumCatalog = new Map<string, CatalogItem | null>();
  const cachedTrack = (row: Observation, uri = row.uri) => {
    const key = uri || `${normalize(row.artist)}:${normalize(row.title)}`;
    if (!trackCatalog.has(key))
      trackCatalog.set(key, catalog.find('track', row.title, row.artist, uri));
    return trackCatalog.get(key) ?? null;
  };
  const cachedAlbum = (albumKey: string, name: string, artist: string) => {
    if (!albumCatalog.has(albumKey))
      albumCatalog.set(albumKey, catalog.find('album', name, artist));
    return albumCatalog.get(albumKey) ?? null;
  };
  function resolveArtist(artistKey: string, artistName: string): boolean {
    const artistMediaKey = 'artist:' + artistKey;
    if (!media.has(artistMediaKey)) {
      const profileId = profiles.get(artistKey);
      const profile = profileId
        ? catalog.artistById(profileId)
        : catalog.find('artist', artistName, artistName);
      const image = safeImage(profile?.image);
      media.set(artistMediaKey, {
        kind: 'artist',
        name: artistName,
        image,
        artwork_kind: image ? 'artist' : null,
      });
      if (
        profile?.overrides &&
        'image' in profile.overrides &&
        profile.overrides.image === null
      )
        hidden.add(artistMediaKey);
    }
    return !media.get(artistMediaKey)?.image && !hidden.has(artistMediaKey);
  }
  function fallbackArtist(
    artistKey: string,
    sourceTrack: CatalogItem | null,
  ): boolean {
    const artistMediaKey = 'artist:' + artistKey;
    const artistMedia = media.get(artistMediaKey);
    if (!artistMedia || artistMedia.image || hidden.has(artistMediaKey))
      return true;
    const image = safeImage(sourceTrack?.image);
    if (image) {
      media.set(artistMediaKey, {
        ...artistMedia,
        image,
        artwork_kind: 'album',
      });
      return true;
    }
    return false;
  }
  function resolveAlbum(
    albumKey: string,
    name: string,
    artist: string,
  ): boolean {
    const albumMediaKey = 'album:' + albumKey;
    if (!media.has(albumMediaKey)) {
      const savedAlbum = cachedAlbum(albumKey, name, artist);
      const isHidden =
        savedAlbum?.overrides &&
        'image' in savedAlbum.overrides &&
        savedAlbum.overrides.image === null;
      if (isHidden) hidden.add(albumMediaKey);
      const image = isHidden ? null : (safeImage(savedAlbum?.image) ?? null);
      media.set(albumMediaKey, {
        kind: 'album',
        name,
        artist,
        image,
        artwork_kind: image ? 'album' : null,
      });
    }
    return !media.get(albumMediaKey)?.image && !hidden.has(albumMediaKey);
  }
  function fallbackAlbum(
    albumKey: string,
    rowAlbum: string,
    sourceTrack: CatalogItem | null,
  ): boolean {
    const albumMediaKey = 'album:' + albumKey;
    const albumMedia = media.get(albumMediaKey);
    if (!albumMedia || albumMedia.image || hidden.has(albumMediaKey))
      return true;
    if (
      sourceTrack?.album &&
      normalize(sourceTrack.album) === normalize(rowAlbum)
    ) {
      const image = safeImage(sourceTrack.image);
      if (image) {
        media.set(albumMediaKey, {
          ...albumMedia,
          image,
          artwork_kind: 'album',
        });
        return true;
      }
    }
    return false;
  }
  function resolveTrackDirect(
    trackKey: string,
    title: string,
    artist: string,
  ): boolean {
    const trackMediaKey = 'track:' + trackKey;
    if (trackKey.startsWith('spotify:track:')) {
      if (!trackCatalog.has(trackKey))
        trackCatalog.set(
          trackKey,
          catalog.find('track', title, artist, trackKey),
        );
      const representative = trackCatalog.get(trackKey) ?? null;
      const representativeHidden =
        representative?.overrides &&
        'image' in representative.overrides &&
        representative.overrides.image === null;
      if (representativeHidden) {
        media.set(trackMediaKey, {
          kind: 'track',
          name: title,
          artist,
          image: null,
          artwork_kind: null,
        });
        hidden.add(trackMediaKey);
        return false;
      }
      const image = safeImage(representative?.image);
      if (image) {
        media.set(trackMediaKey, {
          kind: 'track',
          name: title,
          artist,
          image,
          artwork_kind: 'album',
        });
        return false;
      }
    }
    return true;
  }
  function fallbackTrack(
    row: Observation,
    trackKey: string,
    sourceTrack: CatalogItem | null,
  ): boolean {
    const representative = trackKey.startsWith('spotify:track:')
      ? cachedTrack(row, trackKey)
      : sourceTrack;
    const track = representative ?? sourceTrack;
    const trackMediaKey = 'track:' + trackKey;
    if (
      !media.has(trackMediaKey) ||
      (!media.get(trackMediaKey)?.image && !hidden.has(trackMediaKey))
    ) {
      const representativeHidden =
        track?.overrides &&
        'image' in track.overrides &&
        track.overrides.image === null;
      const image = representativeHidden
        ? null
        : (safeImage(track?.image) ?? safeImage(sourceTrack?.image));
      media.set(trackMediaKey, {
        kind: 'track',
        name: row.title,
        artist: row.artist,
        image,
        artwork_kind: image ? 'album' : null,
      });
      if (representativeHidden) hidden.add(trackMediaKey);
    }
    return Boolean(
      media.get(trackMediaKey)?.image || hidden.has(trackMediaKey),
    );
  }
  function music(
    row: Observation,
    artist: { key: string; name: string },
    trackKey: string,
  ): CatalogItem | null {
    const sourceTrack = cachedTrack(row);
    fallbackTrack(row, trackKey, sourceTrack);
    resolveArtist(artist.key, artist.name);
    // A source track's saved cover can represent recorded listening by this
    // grouped artist. Its kind stays album so the UI never calls it a portrait.
    fallbackArtist(artist.key, sourceTrack);
    return sourceTrack;
  }
  function album(
    row: Observation,
    sourceTrack: CatalogItem | null,
    existing: StoryAlbum | undefined,
    precomputedAlbumKey?: string,
  ): StoryAlbum {
    const albumKey =
      precomputedAlbumKey ??
      `${normalize(row.artist)}:${normalize(row.album!)}`;
    let album = existing;
    if (!album) {
      const savedAlbum = cachedAlbum(albumKey, row.album!, row.artist);
      const isHidden =
        savedAlbum?.overrides &&
        'image' in savedAlbum.overrides &&
        savedAlbum.overrides.image === null;
      const matchedCover =
        sourceTrack?.album &&
        normalize(sourceTrack.album) === normalize(row.album!)
          ? sourceTrack.image
          : null;
      if (isHidden) hidden.add('album:' + albumKey);
      const image = isHidden
        ? null
        : (safeImage(savedAlbum?.image) ??
          safeImage(matchedCover) ??
          media.get('album:' + albumKey)?.image ??
          null);
      album = {
        key: albumKey,
        name: row.album!,
        artist: row.artist,
        image,
        events: 0,
        measured_ms: 0,
      };
      media.set('album:' + albumKey, {
        kind: 'album',
        name: row.album!,
        artist: row.artist,
        image,
        artwork_kind: image ? 'album' : null,
      });
    }
    if (
      !album.image &&
      !hidden.has('album:' + albumKey) &&
      sourceTrack?.album &&
      normalize(sourceTrack.album) === normalize(row.album!)
    ) {
      const image = safeImage(sourceTrack.image);
      if (image) {
        album.image = image;
        media.set('album:' + albumKey, {
          kind: 'album',
          name: album.name,
          artist: album.artist,
          image,
          artwork_kind: 'album',
        });
      }
    }
    return album;
  }
  function resolveBatch({
    keys,
    rows,
    startIndex = 0,
    artistNames,
    trackLabels,
    albumLabels,
    resolveArtistKey,
    resolveTrackKey,
    resolveAlbumKey,
    includePlaceholders = false,
  }: StoryArtworkBatchOptions): Record<string, StoryMedia> {
    const orderedKeys =
      Array.isArray(keys) || keys instanceof Set ? keys : [...keys];
    const unresolvedArtists = new Set<string>();
    const unresolvedTracks = new Set<string>();
    const unresolvedAlbums = new Set<string>();
    for (const key of orderedKeys) {
      if (key.startsWith('artist:')) {
        const artistKey = key.slice(7);
        const name = artistNames?.get(artistKey);
        if (name !== undefined && resolveArtist(artistKey, name))
          unresolvedArtists.add(artistKey);
      } else if (key.startsWith('track:')) {
        const trackKey = key.slice(6);
        const label = trackLabels?.get(trackKey);
        if (label && resolveTrackDirect(trackKey, label.title, label.artist))
          unresolvedTracks.add(trackKey);
      } else if (key.startsWith('album:')) {
        const albumKey = key.slice(6);
        const label = albumLabels?.get(albumKey);
        if (label && resolveAlbum(albumKey, label.name, label.artist))
          unresolvedAlbums.add(albumKey);
      }
    }
    if (
      startIndex >= 0 &&
      (unresolvedArtists.size || unresolvedTracks.size || unresolvedAlbums.size)
    ) {
      const artistKeyOf =
        resolveArtistKey ?? ((row: Observation) => normalize(row.artist));
      const trackKeyOf =
        resolveTrackKey ??
        ((row: Observation) =>
          row.uri || `${normalize(row.artist)}:${normalize(row.title)}`);
      const albumKeyOf =
        resolveAlbumKey ??
        ((row: Observation) =>
          `${normalize(row.artist)}:${normalize(row.album!)}`);
      for (let i = startIndex; i < rows.length; i++) {
        const row = rows[i];
        if (row.content_type !== 'music') continue;
        const artistKey = unresolvedArtists.size ? artistKeyOf(row) : '';
        const needArtist =
          unresolvedArtists.size > 0 && unresolvedArtists.has(artistKey);
        const trackKey = unresolvedTracks.size ? trackKeyOf(row) : '';
        const needTrack =
          unresolvedTracks.size > 0 && unresolvedTracks.has(trackKey);
        const rowAlbumKey =
          unresolvedAlbums.size > 0 && row.album ? albumKeyOf(row) : '';
        const needAlbum =
          rowAlbumKey !== '' && unresolvedAlbums.has(rowAlbumKey);
        if (!needArtist && !needTrack && !needAlbum) continue;
        const sourceTrack = cachedTrack(row);
        if (needTrack && fallbackTrack(row, trackKey, sourceTrack))
          unresolvedTracks.delete(trackKey);
        if (needArtist && fallbackArtist(artistKey, sourceTrack))
          unresolvedArtists.delete(artistKey);
        if (needAlbum && fallbackAlbum(rowAlbumKey, row.album!, sourceTrack))
          unresolvedAlbums.delete(rowAlbumKey);
        if (
          !unresolvedArtists.size &&
          !unresolvedTracks.size &&
          !unresolvedAlbums.size
        )
          break;
      }
    }
    const result: Record<string, StoryMedia> = {};
    for (const key of orderedKeys) {
      const item = media.get(key);
      if (item) result[key] = item;
      else if (includePlaceholders)
        result[key] = {
          kind: key.startsWith('artist:')
            ? 'artist'
            : key.startsWith('album:')
              ? 'album'
              : 'track',
          name: key.slice(key.indexOf(':') + 1),
          image: null,
          artwork_kind: null,
        };
    }
    return result;
  }
  function hydrateAlbums(albums: readonly StoryAlbum[]): StoryAlbum[] {
    return albums.map((item) => ({
      ...item,
      image: hidden.has('album:' + item.key)
        ? null
        : (media.get('album:' + item.key)?.image ?? item.image),
    }));
  }
  return {
    media,
    hidden,
    music,
    album,
    track: (row: Observation) => cachedTrack(row),
    resolveArtist,
    fallbackArtist,
    resolveAlbum,
    fallbackAlbum,
    resolveTrackDirect,
    fallbackTrack,
    resolveBatch,
    hydrateAlbums,
  };
}
