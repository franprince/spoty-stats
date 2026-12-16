import type { Ranking } from '../../shared/types';
import type { EntityRankingKind } from '../../shared/rankings';
import type { createCatalog } from '../catalog';
import type { createArtists } from '../artists';

export function findArtistCatalog(
  item: {
    key: string;
    name: string;
    artist: string;
    music_artist?: boolean;
  },
  catalog: ReturnType<typeof createCatalog>,
  artists: ReturnType<typeof createArtists>,
) {
  return !!item.music_artist && artists.has(item.key)
    ? artists.find(item.key)
    : catalog.find('artist', item.name, item.artist);
}

/**
 * Catalog and artwork for ranked entries, one decorator per ranking kind, so
 * /api/report and /api/rankings describe the same entry identically.
 */
export function rankingDecorators(
  catalog: ReturnType<typeof createCatalog>,
  artists: ReturnType<typeof createArtists>,
): Record<EntityRankingKind, <T extends Ranking>(items: T[]) => T[]> {
  return {
    tracks: (items) => catalog.decorate('track', items),
    artists: (items) =>
      items.map((item) => {
        const owned = !!item.music_artist && artists.has(item.key);
        const config = owned ? artists.configuration(item.key) : null;
        return {
          ...item,
          artist_names: config?.group
            ? config.members.map((member) => member.name)
            : undefined,
          catalog: findArtistCatalog(item, catalog, artists),
        };
      }),
    albums: (items) => catalog.decorate('album', items),
  };
}
