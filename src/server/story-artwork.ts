import type { CatalogItem, Observation } from '../shared/types';
import type { StoryAlbum, StoryMedia } from '../shared/listening-stories';
import { isImageHidden, safeImage, type createCatalog } from './catalog';
import { normalize } from './importer';

type KeyLabels = {
  artists?: ReadonlyMap<string, string>;
  tracks?: ReadonlyMap<string, { title: string; artist: string }>;
  albums?: ReadonlyMap<string, { name: string; artist: string }>;
};

const matchingAlbumCover = (
  sourceTrack: CatalogItem | null,
  albumName: string,
) =>
  sourceTrack?.album && normalize(sourceTrack.album) === normalize(albumName)
    ? safeImage(sourceTrack.image)
    : null;

export type StoryArtworkBatchOptions = {
  keys: Iterable<string>;
  rows: readonly Observation[];
  startIndex?: number;
  endIndex?: number;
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
  // One catalog read per build: the candidate scan and per-key lookups below
  // run across many rows and must not re-check the catalog revision each time.
  const snapshot = catalog.snapshot();
  const artworkIndex = snapshot.trackArtworkIndex();
  const hasTrackArtwork = artworkIndex.hasTrackArtwork;
  const artworkTracks = new Map<string, CatalogItem | null>();
  const trackWithArtwork = (row: Observation) => {
    const key =
      row.uri && !row.uri.startsWith('local:music:')
        ? row.uri
        : `\u0000${row.artist}\u0000${row.title}`;
    let item = artworkTracks.get(key);
    if (item === undefined) {
      item = artworkIndex.trackWithArtwork(row.title, row.artist, row.uri);
      artworkTracks.set(key, item);
    }
    return item;
  };
  const artistCandidates = new Map<string, Observation>();
  const albumCandidates = new Map<string, Observation>();
  const trackCandidates = new Map<string, Observation[]>();
  const trackHasImage = new Set<string>();
  const trackHasNullOverride = new Set<string>();
  const cachedTrack = (row: Observation, uri = row.uri) => {
    const key = uri || `${normalize(row.artist)}:${normalize(row.title)}`;
    if (!trackCatalog.has(key))
      trackCatalog.set(key, snapshot.find('track', row.title, row.artist, uri));
    return trackCatalog.get(key) ?? null;
  };
  const cachedAlbum = (albumKey: string, name: string, artist: string) => {
    if (!albumCatalog.has(albumKey))
      albumCatalog.set(albumKey, snapshot.find('album', name, artist));
    return albumCatalog.get(albumKey) ?? null;
  };
  const applyFallbackCover = (
    mediaKey: string,
    resolveImage: () => string | null,
  ) => {
    const current = media.get(mediaKey);
    if (!current || current.image || hidden.has(mediaKey)) return true;
    const image = resolveImage();
    if (!image) return false;
    media.set(mediaKey, { ...current, image, artwork_kind: 'album' });
    return true;
  };
  const loadAlbumArtwork = (albumKey: string, name: string, artist: string) => {
    const savedAlbum = cachedAlbum(albumKey, name, artist);
    const isHidden = isImageHidden(savedAlbum);
    if (isHidden) hidden.add('album:' + albumKey);
    return { isHidden, image: isHidden ? null : safeImage(savedAlbum?.image) };
  };
  function resolveArtist(artistKey: string, artistName: string): boolean {
    const artistMediaKey = 'artist:' + artistKey;
    if (!media.has(artistMediaKey)) {
      const profileId = profiles.get(artistKey);
      const profile = profileId
        ? snapshot.artistById(profileId)
        : snapshot.find('artist', artistName, artistName);
      const image = safeImage(profile?.image);
      media.set(artistMediaKey, {
        kind: 'artist',
        name: artistName,
        image,
        artwork_kind: image ? 'artist' : null,
      });
      if (isImageHidden(profile)) hidden.add(artistMediaKey);
    }
    return !media.get(artistMediaKey)?.image && !hidden.has(artistMediaKey);
  }
  const fallbackArtist = (artistKey: string, sourceTrack: CatalogItem | null) =>
    applyFallbackCover('artist:' + artistKey, () =>
      safeImage(sourceTrack?.image),
    );
  function resolveAlbum(
    albumKey: string,
    name: string,
    artist: string,
  ): boolean {
    const albumMediaKey = 'album:' + albumKey;
    if (!media.has(albumMediaKey)) {
      const { image } = loadAlbumArtwork(albumKey, name, artist);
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
  const fallbackAlbum = (
    albumKey: string,
    rowAlbum: string,
    sourceTrack: CatalogItem | null,
  ) =>
    applyFallbackCover('album:' + albumKey, () =>
      matchingAlbumCover(sourceTrack, rowAlbum),
    );
  function resolveTrackDirect(
    trackKey: string,
    title: string,
    artist: string,
  ): boolean {
    const trackMediaKey = 'track:' + trackKey;
    if (!media.has(trackMediaKey)) {
      media.set(trackMediaKey, {
        kind: 'track',
        name: title,
        artist,
        image: null,
        artwork_kind: null,
      });
    }
    if (!hasTrackArtwork) return true;
    if (trackKey.startsWith('spotify:track:')) {
      if (!trackCatalog.has(trackKey))
        trackCatalog.set(
          trackKey,
          snapshot.find('track', title, artist, trackKey),
        );
      const representative = trackCatalog.get(trackKey) ?? null;
      if (isImageHidden(representative)) {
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
      const representativeHidden = isImageHidden(track);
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
    const albumMediaKey = 'album:' + albumKey;
    let album = existing;
    if (!album) {
      const { isHidden, image: savedImage } = loadAlbumArtwork(
        albumKey,
        row.album!,
        row.artist,
      );
      const image = isHidden
        ? null
        : (savedImage ??
          matchingAlbumCover(sourceTrack, row.album!) ??
          media.get(albumMediaKey)?.image ??
          null);
      album = {
        key: albumKey,
        name: row.album!,
        artist: row.artist,
        image,
        events: 0,
        measured_ms: 0,
      };
      media.set(albumMediaKey, {
        kind: 'album',
        name: row.album!,
        artist: row.artist,
        image,
        artwork_kind: image ? 'album' : null,
      });
    }
    if (!album.image && !hidden.has(albumMediaKey)) {
      const image = matchingAlbumCover(sourceTrack, row.album!);
      if (image) {
        album.image = image;
        media.set(albumMediaKey, {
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
  function captureCandidate(
    row: Observation,
    target: {
      artistKey?: string;
      trackKey?: string;
      albumKey?: string | null;
    },
  ) {
    if (!hasTrackArtwork) return;
    const needArtist =
      target.artistKey !== undefined && !artistCandidates.has(target.artistKey);
    const needTrack =
      target.trackKey !== undefined && !trackHasImage.has(target.trackKey);
    const needAlbum =
      Boolean(target.albumKey && row.album) &&
      !albumCandidates.has(target.albumKey!);
    if (!needArtist && !needTrack && !needAlbum) return;
    const sourceTrack = trackWithArtwork(row);
    if (!sourceTrack) return;
    const hasImage = safeImage(sourceTrack.image) !== null;
    if (needArtist && hasImage) artistCandidates.set(target.artistKey!, row);
    if (
      needAlbum &&
      hasImage &&
      sourceTrack.album &&
      normalize(sourceTrack.album) === normalize(row.album!)
    ) {
      albumCandidates.set(target.albumKey!, row);
    }
    if (needTrack) {
      const key = target.trackKey!;
      if (hasImage) {
        const list = trackCandidates.get(key) ?? [];
        list.push(row);
        trackCandidates.set(key, list);
        trackHasImage.add(key);
      } else if (!trackHasNullOverride.has(key)) {
        const list = trackCandidates.get(key) ?? [];
        list.push(row);
        trackCandidates.set(key, list);
        trackHasNullOverride.add(key);
      }
    }
  }
  function collectMedia(
    orderedKeys: Iterable<string>,
    includePlaceholders: boolean,
  ): Record<string, StoryMedia> {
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
  function dispatchKeys(
    keys: Iterable<string>,
    labels: KeyLabels,
    unresolved: {
      artist: (key: string) => void;
      track: (key: string) => void;
      album: (key: string) => void;
    },
    includePlaceholders: boolean,
    afterDispatch?: () => void,
  ): Record<string, StoryMedia> {
    const orderedKeys =
      Array.isArray(keys) || keys instanceof Set ? keys : [...keys];
    for (const key of orderedKeys) {
      if (key.startsWith('artist:')) {
        const artistKey = key.slice(7);
        const name = labels.artists?.get(artistKey);
        if (name !== undefined && resolveArtist(artistKey, name))
          unresolved.artist(artistKey);
      } else if (key.startsWith('track:')) {
        const trackKey = key.slice(6);
        const label = labels.tracks?.get(trackKey);
        if (label && resolveTrackDirect(trackKey, label.title, label.artist))
          unresolved.track(trackKey);
      } else if (key.startsWith('album:')) {
        const albumKey = key.slice(6);
        const label = labels.albums?.get(albumKey);
        if (label && resolveAlbum(albumKey, label.name, label.artist))
          unresolved.album(albumKey);
      }
    }
    afterDispatch?.();
    return collectMedia(orderedKeys, includePlaceholders);
  }
  function resolveKeys(
    keys: Iterable<string>,
    labels: KeyLabels & {
      /** Latest row label per track; unresolved tracks keep it, as a full scan would. */
      lastTracks?: Map<string, { title: string; artist: string }>;
    },
    includePlaceholders = false,
  ): Record<string, StoryMedia> {
    return dispatchKeys(
      keys,
      labels,
      {
        artist(artistKey) {
          const candidate = artistCandidates.get(artistKey);
          if (candidate) fallbackArtist(artistKey, cachedTrack(candidate));
        },
        track(trackKey) {
          let resolved = false;
          for (const candidate of trackCandidates.get(trackKey) ?? []) {
            if (fallbackTrack(candidate, trackKey, cachedTrack(candidate))) {
              resolved = true;
              break;
            }
          }
          const last = labels.lastTracks?.get(trackKey);
          if (!resolved && last)
            media.set('track:' + trackKey, {
              kind: 'track',
              name: last.title,
              artist: last.artist,
              image: null,
              artwork_kind: null,
            });
        },
        album(albumKey) {
          const candidate = albumCandidates.get(albumKey);
          if (candidate)
            fallbackAlbum(albumKey, candidate.album!, cachedTrack(candidate));
        },
      },
      includePlaceholders,
    );
  }
  function resolveBatch({
    keys,
    rows,
    startIndex = 0,
    endIndex,
    artistNames,
    trackLabels,
    albumLabels,
    resolveArtistKey,
    resolveTrackKey,
    resolveAlbumKey,
    includePlaceholders = false,
  }: StoryArtworkBatchOptions): Record<string, StoryMedia> {
    const unresolvedArtists = new Set<string>();
    const unresolvedTracks = new Set<string>();
    const unresolvedAlbums = new Set<string>();
    const scanEnd = Math.min(rows.length, endIndex ?? rows.length);
    return dispatchKeys(
      keys,
      { artists: artistNames, tracks: trackLabels, albums: albumLabels },
      {
        artist: (artistKey) => unresolvedArtists.add(artistKey),
        track: (trackKey) => unresolvedTracks.add(trackKey),
        album: (albumKey) => unresolvedAlbums.add(albumKey),
      },
      includePlaceholders,
      () => {
        if (startIndex >= 0 && unresolvedTracks.size && !hasTrackArtwork) {
          // No saved track has a cover or a hidden-cover override, so no row can
          // supply artwork: skip the catalog probes. Artists and albums keep their
          // media and tracks keep the latest spelling, exactly what the scan leaves.
          const trackKeyOf =
            resolveTrackKey ??
            ((row: Observation) =>
              row.uri || `${normalize(row.artist)}:${normalize(row.title)}`);
          const latest = new Map<string, Observation>();
          for (let i = startIndex; i < scanEnd; i++) {
            const row = rows[i];
            if (row.content_type !== 'music') continue;
            const trackKey = trackKeyOf(row);
            if (unresolvedTracks.has(trackKey)) latest.set(trackKey, row);
          }
          for (const [trackKey, row] of latest)
            media.set('track:' + trackKey, {
              kind: 'track',
              name: row.title,
              artist: row.artist,
              image: null,
              artwork_kind: null,
            });
        } else if (
          startIndex >= 0 &&
          hasTrackArtwork &&
          (unresolvedArtists.size ||
            unresolvedTracks.size ||
            unresolvedAlbums.size)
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
          for (let i = startIndex; i < scanEnd; i++) {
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
            if (
              needAlbum &&
              fallbackAlbum(rowAlbumKey, row.album!, sourceTrack)
            )
              unresolvedAlbums.delete(rowAlbumKey);
            if (
              !unresolvedArtists.size &&
              !unresolvedTracks.size &&
              !unresolvedAlbums.size
            )
              break;
          }
        }
      },
    );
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
    canFallback: hasTrackArtwork,
    captureCandidate,
    resolveKeys,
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
