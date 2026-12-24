import type { Ranking } from '../../shared/types';
import type { EntityRankingKind } from '../../shared/rankings';
import {
  slimCatalog,
  type CatalogSnapshot,
  type createCatalog,
} from '../catalog';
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
    tracks: (items) => catalog.decorate('track', items, snapshot),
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
            catalog: slimCatalog(artistSnap.find(item.key, snap)),
          };
        }
        return {
          ...item,
          artist_names: undefined,
          catalog: slimCatalog(snap.find('artist', item.name, item.artist)),
        };
      });
    },
    albums: (items) => catalog.decorate('album', items, snapshot),
  };
}
