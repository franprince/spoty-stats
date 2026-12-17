import type { CatalogItem, Observation } from '../shared/types';
import type { CatalogSnapshot, createCatalog } from './catalog';

/** The allocation name of the part of an event that has no known genre. */
export const unknownGenre = 'Unknown';

type GenreCatalog = Pick<
  ReturnType<typeof createCatalog>,
  'find' | 'artistById'
> & {
  snapshot?: () => Pick<CatalogSnapshot, 'find' | 'artistById'> &
    Partial<Pick<CatalogSnapshot, 'isEmpty'>>;
};

/**
 * How one counted event is shared among genres. Stories and the Genres ranking
 * both allocate through this function, so the two views cannot disagree.
 *
 * Prefer explicit owner identity; otherwise require an unambiguous catalog
 * artist match. Never infer genre from a display name or split punctuation.
 * The event is split equally among its supported artist identities, and each
 * identity's part equally among its distinct tags; an identity without tags
 * keeps its part as Unknown. The weights of one event always add up to one.
 */
export function genreAllocator(
  catalog: GenreCatalog,
  profiles: Map<string, string>,
) {
  const source = catalog.snapshot ? catalog.snapshot() : catalog;
  const unknownAllocation = new Map<string, number>([[unknownGenre, 1]]);
  // Only an empty catalog may skip the walk: it gives every event a single
  // Unknown identity, so the exact weight of one is what the walk would add.
  // A catalog with artists but no genres still splits each event by credit,
  // and those shares must add up exactly as they always have.
  if ('isEmpty' in source && source.isEmpty) return () => unknownAllocation;
  const cache = new Map<string, Map<string, number>>();
  const artistFallback = new Map<string, CatalogItem | null>();
  return (
    row: Pick<Observation, 'content_type' | 'title' | 'artist' | 'uri'>,
    artist: { key: string; name: string },
  ): Map<string, number> => {
    const cacheKey =
      row.content_type + ':' + artist.key + ':' + (row.uri ?? row.title);
    let allocations = cache.get(cacheKey);
    if (allocations) return allocations;
    allocations = new Map<string, number>();
    const id = profiles.get(artist.key);
    const track =
      row.content_type === 'music' && !id
        ? source.find('track', row.title, row.artist, row.uri)
        : null;
    let identities: (CatalogItem | null)[];
    if (row.content_type !== 'music') {
      identities = [];
    } else if (id) {
      identities = [source.artistById(id)];
    } else if (track?.artists?.length) {
      identities = [
        ...new Map(track.artists.map((a) => [a.id, a])).values(),
      ].map((a) => source.artistById(a.id));
    } else {
      let fallback = artistFallback.get(artist.key);
      if (!artistFallback.has(artist.key)) {
        fallback =
          source.find('artist', artist.name, artist.name, null) ?? null;
        artistFallback.set(artist.key, fallback);
      }
      identities = [fallback ?? null];
    }
    for (const item of identities.length ? identities : [null]) {
      const tags = [
        ...new Set(
          item?.genres
            .map((g) => g.trim().toLocaleLowerCase())
            .filter(Boolean) ?? [],
        ),
      ];
      for (const tag of tags.length ? tags : [unknownGenre])
        allocations.set(
          tag,
          (allocations.get(tag) ?? 0) +
            1 / (identities.length || 1) / (tags.length || 1),
        );
    }
    cache.set(cacheKey, allocations);
    return allocations;
  };
}
