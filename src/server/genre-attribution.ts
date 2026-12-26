import type { CatalogItem, Observation } from '../shared/types';
import type { CatalogSnapshot, createCatalog } from './catalog';

/** The allocation name of the part of an event that has no known genre. */
export const unknownGenre = 'Unknown';

export type GenreAllocationEntry = {
  readonly key: string;
  readonly tag: string;
  readonly weight: number;
};

export type GenreAllocation = readonly GenreAllocationEntry[];

const unknownAllocation: GenreAllocation = [
  { key: 'unknown', tag: unknownGenre, weight: 1 },
];

export function isUnknownOnly(alloc: GenreAllocation): boolean {
  return alloc.length === 1 && alloc[0].tag === unknownGenre;
}

export function allocationWeight(alloc: GenreAllocation, tag: string): number {
  for (let i = 0; i < alloc.length; i++) {
    if (alloc[i].tag === tag) return alloc[i].weight;
  }
  return 0;
}

const genreKey = (tag: string): string =>
  tag === unknownGenre ? 'unknown' : 'genre:' + tag;

type UriCacheEntry = {
  artistKey: string | null;
  allocations: GenreAllocation;
};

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
  // Only an empty catalog may skip the walk: it gives every event a single
  // Unknown identity, so the exact weight of one is what the walk would add.
  // A catalog with artists but no genres still splits each event by credit,
  // and those shares must add up exactly as they always have.
  if ('isEmpty' in source && source.isEmpty) return () => unknownAllocation;
  const hasProfiles = profiles.size > 0;
  const uriCache = new Map<string, UriCacheEntry>();
  const cache = new Map<string, Map<string, GenreAllocation>>();
  const artistIdAllocations = new Map<string, GenreAllocation>();
  const fallbackAllocations = new Map<string, GenreAllocation>();
  const creditSetAllocations = new Map<string, GenreAllocation>();
  const singleIdentityAllocation = (
    item: CatalogItem | null,
  ): GenreAllocation => {
    const tags = [
      ...new Set(
        item?.genres.map((g) => g.trim().toLocaleLowerCase()).filter(Boolean) ??
          [],
      ),
    ];
    if (!tags.length) return unknownAllocation;
    const weight = 1 / tags.length;
    const allocations: GenreAllocationEntry[] = new Array(tags.length);
    for (let i = 0; i < tags.length; i++) {
      const tag = tags[i];
      allocations[i] = { key: genreKey(tag), tag, weight };
    }
    return allocations;
  };
  const computeAllocation = (
    identities: (CatalogItem | null)[],
  ): GenreAllocation => {
    const weights = new Map<string, number>();
    for (const item of identities) {
      const tags = [
        ...new Set(
          item?.genres
            .map((g) => g.trim().toLocaleLowerCase())
            .filter(Boolean) ?? [],
        ),
      ];
      for (const tag of tags.length ? tags : [unknownGenre])
        weights.set(
          tag,
          (weights.get(tag) ?? 0) + 1 / identities.length / (tags.length || 1),
        );
    }
    const allocations: GenreAllocationEntry[] = [];
    for (const [tag, weight] of weights) {
      allocations.push({ key: genreKey(tag), tag, weight });
    }
    return allocations;
  };
  const allocationForArtistId = (id: string): GenreAllocation => {
    let allocations = artistIdAllocations.get(id);
    if (!allocations) {
      allocations = singleIdentityAllocation(source.artistById(id));
      artistIdAllocations.set(id, allocations);
    }
    return allocations;
  };
  const resolveAllocation = (
    row: Pick<Observation, 'title' | 'artist' | 'uri'>,
    artist: { key: string; name: string },
  ): { allocations: GenreAllocation; fromTrack: boolean } => {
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
        return {
          allocations: allocationForArtistId(creditIds[0]),
          fromTrack: true,
        };
      }
      const creditKey = creditIds.join('\0');
      let allocations = creditSetAllocations.get(creditKey);
      if (!allocations) {
        allocations = computeAllocation(
          creditIds.map((creditId) => source.artistById(creditId)),
        );
        creditSetAllocations.set(creditKey, allocations);
      }
      return { allocations, fromTrack: true };
    }
    let allocations = fallbackAllocations.get(artist.key);
    if (!allocations) {
      const fallback =
        source.find('artist', artist.name, artist.name, null) ?? null;
      allocations = singleIdentityAllocation(fallback);
      fallbackAllocations.set(artist.key, allocations);
    }
    return { allocations, fromTrack: false };
  };
  return (
    row: Pick<Observation, 'content_type' | 'title' | 'artist' | 'uri'>,
    artist: { key: string; name: string },
  ): GenreAllocation => {
    if (row.content_type !== 'music') return unknownAllocation;
    if (hasProfiles) {
      const id = profiles.get(artist.key);
      if (id) return allocationForArtistId(id);
    }
    const uri = row.uri;
    if (uri && !uri.startsWith('local:music:')) {
      const cached = uriCache.get(uri);
      if (
        cached !== undefined &&
        (cached.artistKey === null || cached.artistKey === artist.key)
      ) {
        return cached.allocations;
      }
      if (cached === undefined) {
        const resolved = resolveAllocation(row, artist);
        uriCache.set(uri, {
          artistKey: resolved.fromTrack ? null : artist.key,
          allocations: resolved.allocations,
        });
        return resolved.allocations;
      }
    }
    const trackKey = uri ?? row.title;
    let byTrack = cache.get(artist.key);
    let allocations = byTrack?.get(trackKey);
    if (allocations) return allocations;
    allocations = resolveAllocation(row, artist).allocations;
    if (!byTrack) {
      byTrack = new Map<string, GenreAllocation>();
      cache.set(artist.key, byTrack);
    }
    byTrack.set(trackKey, allocations);
    return allocations;
  };
}
