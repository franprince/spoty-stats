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
  const cache = new Map<string, Map<string, Map<string, number>>>();
  const artistIdAllocations = new Map<string, Map<string, number>>();
  const fallbackAllocations = new Map<string, Map<string, number>>();
  const creditSetAllocations = new Map<string, Map<string, number>>();
  const singleIdentityAllocation = (
    item: CatalogItem | null,
  ): Map<string, number> => {
    const tags = [
      ...new Set(
        item?.genres.map((g) => g.trim().toLocaleLowerCase()).filter(Boolean) ??
          [],
      ),
    ];
    if (!tags.length) return unknownAllocation;
    const allocations = new Map<string, number>();
    const weight = 1 / tags.length;
    for (const tag of tags) allocations.set(tag, weight);
    return allocations;
  };
  const computeAllocation = (
    identities: (CatalogItem | null)[],
  ): Map<string, number> => {
    const allocations = new Map<string, number>();
    for (const item of identities) {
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
            1 / identities.length / (tags.length || 1),
        );
    }
    return allocations;
  };
  const allocationForArtistId = (id: string): Map<string, number> => {
    let allocations = artistIdAllocations.get(id);
    if (!allocations) {
      allocations = singleIdentityAllocation(source.artistById(id));
      artistIdAllocations.set(id, allocations);
    }
    return allocations;
  };
  return (
    row: Pick<Observation, 'content_type' | 'title' | 'artist' | 'uri'>,
    artist: { key: string; name: string },
  ): Map<string, number> => {
    if (row.content_type !== 'music') return unknownAllocation;
    const id = profiles.get(artist.key);
    if (id) return allocationForArtistId(id);
    const trackKey = row.uri ?? row.title;
    let byTrack = cache.get(artist.key);
    let allocations = byTrack?.get(trackKey);
    if (allocations) return allocations;
    const track = source.find('track', row.title, row.artist, row.uri);
    if (track?.artists?.length) {
      const seen = new Set<string>();
      const creditIds: string[] = [];
      for (let i = 0; i < track.artists.length; i++) {
        const creditId = track.artists[i].id;
        if (!seen.has(creditId)) {
          seen.add(creditId);
          creditIds.push(creditId);
        }
      }
      if (creditIds.length === 1) {
        allocations = allocationForArtistId(creditIds[0]);
      } else {
        const creditKey = creditIds.join('\0');
        allocations = creditSetAllocations.get(creditKey);
        if (!allocations) {
          allocations = computeAllocation(
            creditIds.map((creditId) => source.artistById(creditId)),
          );
          creditSetAllocations.set(creditKey, allocations);
        }
      }
    } else {
      allocations = fallbackAllocations.get(artist.key);
      if (!allocations) {
        const fallback =
          source.find('artist', artist.name, artist.name, null) ?? null;
        allocations = singleIdentityAllocation(fallback);
        fallbackAllocations.set(artist.key, allocations);
      }
    }
    if (!byTrack) {
      byTrack = new Map<string, Map<string, number>>();
      cache.set(artist.key, byTrack);
    }
    byTrack.set(trackKey, allocations);
    return allocations;
  };
}
