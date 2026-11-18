import type { Observation } from '../shared/types';
import type { createCatalog } from './catalog';

/** The allocation name of the part of an event that has no known genre. */
export const unknownGenre = 'Unknown';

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
  catalog: Pick<ReturnType<typeof createCatalog>, 'find' | 'artistById'>,
  profiles: Map<string, string>,
) {
  const cache = new Map<string, Map<string, number>>();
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
        ? catalog.find('track', row.title, row.artist, row.uri)
        : null;
    const identities =
      row.content_type !== 'music'
        ? []
        : id
          ? [catalog.artistById(id)]
          : track?.artists?.length
            ? [...new Map(track.artists.map((a) => [a.id, a])).values()].map(
                (a) => catalog.artistById(a.id),
              )
            : [catalog.find('artist', artist.name, artist.name, null)];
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
