import type { CatalogItem, Observation } from '../shared/types';
import type { StoryAlbum, StoryMedia } from '../shared/listening-stories';
import { safeImage, type createCatalog } from './catalog';
import { normalize } from './importer';

/** Saved artwork only; never triggers provider lookups. */
export function createStoryArtwork(
  catalog: ReturnType<typeof createCatalog>,
  profiles: Map<string, string>,
) {
  const media = new Map<string, StoryMedia>();
  const hidden = new Set<string>();
  const trackCatalog = new Map<string, CatalogItem | null>();
  const cachedTrack = (row: Observation, uri = row.uri) => {
    const key = uri || `${normalize(row.artist)}:${normalize(row.title)}`;
    if (!trackCatalog.has(key))
      trackCatalog.set(key, catalog.find('track', row.title, row.artist, uri));
    return trackCatalog.get(key) ?? null;
  };
  function music(
    row: Observation,
    artist: { key: string; name: string },
    trackKey: string,
  ): CatalogItem | null {
    const sourceTrack = cachedTrack(row);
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
      if (
        track?.overrides &&
        'image' in track.overrides &&
        track.overrides.image === null
      )
        hidden.add(trackMediaKey);
    }
    const artistMediaKey = 'artist:' + artist.key;
    if (!media.has(artistMediaKey)) {
      const profileId = profiles.get(artist.key);
      const profile = profileId
        ? catalog.artistById(profileId)
        : catalog.find('artist', artist.name, artist.name);
      const image = safeImage(profile?.image);
      media.set(artistMediaKey, {
        kind: 'artist',
        name: artist.name,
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
    // A source track's saved cover can represent recorded listening by this
    // grouped artist. Its kind stays album so the UI never calls it a portrait.
    const artistMedia = media.get(artistMediaKey)!;
    if (!artistMedia.image && !hidden.has(artistMediaKey)) {
      const image = safeImage(sourceTrack?.image);
      if (image)
        media.set(artistMediaKey, {
          ...artistMedia,
          image,
          artwork_kind: 'album',
        });
    }
    return sourceTrack;
  }
  function album(
    row: Observation,
    sourceTrack: CatalogItem | null,
    existing: StoryAlbum | undefined,
  ): StoryAlbum {
    const albumKey = `${normalize(row.artist)}:${normalize(row.album!)}`;
    let album = existing;
    if (!album) {
      const savedAlbum = catalog.find('album', row.album!, row.artist);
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
  return { media, hidden, music, album };
}
