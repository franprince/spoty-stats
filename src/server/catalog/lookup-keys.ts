import type { CatalogItem } from '../../shared/types';
import { normalize } from '../importer/values';

/**
 * Match the broader owner-reviewed edition candidates in createCatalog.
 * Association keys and observation identities continue to use NFC.
 */
export function candidatesKey(name: string, artist: string): string {
  return JSON.stringify([
    name.normalize('NFKC').trim().toLowerCase(),
    artist.normalize('NFKC').trim().toLowerCase(),
  ]);
}

export function catalogLookupKeys(
  item: Pick<CatalogItem, 'kind' | 'name' | 'artist'>,
): { nameNorm: string | null; candidateKey: string | null } {
  if (item.kind === 'artist') {
    return { nameNorm: normalize(item.name), candidateKey: null };
  }
  if (item.kind === 'track') {
    return {
      nameNorm: null,
      candidateKey: candidatesKey(item.name, item.artist),
    };
  }
  return { nameNorm: null, candidateKey: null };
}
