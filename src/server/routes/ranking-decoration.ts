import type { Ranking } from '../../shared/types';
import type { EntityRankingKind } from '../../shared/rankings';
import type { CatalogSnapshot, createCatalog } from '../catalog';
import type { ArtistLookupSnapshot, createArtists } from '../artists';

export function findArtistCatalog(
  item: {
    key: string;
    name: string;
    artist: string;
    music_artist?: boolean;
  },
  catalog: ReturnType<typeof createCatalog>,
  artists: ReturnType<typeof createArtists>,
  snapshot?: CatalogSnapshot,
  artistSnapshot?: ArtistLookupSnapshot,
) {
  const artistLookup = artistSnapshot ?? artists;
  return !!item.music_artist && artistLookup.has(item.key)
    ? artistLookup.find(item.key, snapshot)
    : (snapshot ?? catalog).find('artist', item.name, item.artist);
}

function decorateRanking<T extends Ranking>(
  snapshot: CatalogSnapshot,
  kind: 'track' | 'album',
  items: T[],
): T[] {
  return items.map((item) => ({
    ...item,
    ...(kind === 'album'
      ? { album_artwork: snapshot.albumArtwork(item.name, item.artist) }
      : {}),
    catalog: snapshot.find(
      kind,
      item.name,
      item.artist,
      kind === 'track' ? item.uri || item.key : null,
    ),
  }));
}

/**
 * Catalog and artwork for ranked entries, one decorator per ranking kind, so
 * /api/report and /api/rankings describe the same entry identically.
 */
export function rankingDecorators(
  catalog: ReturnType<typeof createCatalog>,
  artists: ReturnType<typeof createArtists>,
  snapshot?: CatalogSnapshot,
  artistSnapshot?: ArtistLookupSnapshot,
): Record<EntityRankingKind, <T extends Ranking>(items: T[]) => T[]> {
  return {
    tracks: (items) =>
      items.length
        ? decorateRanking(snapshot ?? catalog.snapshot(), 'track', items)
        : [],
    artists: (items) => {
      if (!items.length) return [];
      const snap = snapshot ?? catalog.snapshot();
      const artistSnap =
        artistSnapshot ??
        (items.some((item) => item.music_artist)
          ? artists.lookupSnapshot()
          : undefined);
      return items.map((item) => {
        if (item.music_artist && artistSnap?.has(item.key)) {
          return {
            ...item,
            artist_names: artistSnap.groupMemberNames(item.key),
            catalog: artistSnap.find(item.key, snap),
          };
        }
        return {
          ...item,
          artist_names: undefined,
          catalog: snap.find('artist', item.name, item.artist),
        };
      });
    },
    albums: (items) =>
      items.length
        ? decorateRanking(snapshot ?? catalog.snapshot(), 'album', items)
        : [],
  };
}
