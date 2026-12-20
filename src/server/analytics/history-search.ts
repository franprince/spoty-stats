import type { Observation } from '../../shared/types';
import { normalize } from '../importer';
import { MemoryCache } from '../analytics-cache/memory';

export const DEFAULT_HISTORY_METADATA_MAX_BYTES = 8 * 1024 * 1024;
export const DEFAULT_HISTORY_METADATA_MAX_ENTRIES = 8;
export const DEFAULT_HISTORY_MATCH_MAX_BYTES = 4 * 1024 * 1024;
export const DEFAULT_HISTORY_MATCH_MAX_ENTRIES = 64;

const EMPTY_MATCHES = new Uint32Array(0);

export type HistoryMetadataIndex = {
  /** Deduplicated normalized `${title} ${artist} ${album || ''}` strings. */
  texts: string[];
  /** Maps each row index in the selection (0..rows.length - 1) to its index in `texts`. */
  rowMetadataIds: Uint32Array;
  estimatedBytes: number;
};

export type HistorySearchOptions = {
  metadataMaxBytes?: number;
  metadataMaxEntries?: number;
  matchMaxBytes?: number;
  matchMaxEntries?: number;
};

/**
 * Deduplicates `(title, artist, album)` search strings for a selection so each
 * unique metadata tuple is normalized once and referenced by a compact 4-byte ID.
 */
export function buildHistoryMetadataIndex(
  rows: readonly Observation[],
): HistoryMetadataIndex {
  const texts: string[] = [];
  const rowMetadataIds = new Uint32Array(rows.length);
  const idByRaw = new Map<string, number>();
  let textBytes = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const raw = `${row.title} ${row.artist} ${row.album || ''}`;
    let id = idByRaw.get(raw);
    if (id === undefined) {
      id = texts.length;
      const normalized = normalize(raw);
      texts.push(normalized);
      idByRaw.set(raw, id);
      textBytes += normalized.length * 2 + 48;
    }
    rowMetadataIds[i] = id;
  }
  const estimatedBytes = 256 + rowMetadataIds.byteLength + textBytes;
  return { texts, rowMetadataIds, estimatedBytes };
}

function scanMatches(index: HistoryMetadataIndex, term: string): Uint32Array {
  const { texts, rowMetadataIds } = index;
  const mask = new Uint8Array(texts.length);
  let matchedUnique = 0;
  for (let i = 0; i < texts.length; i++) {
    if (texts[i].includes(term)) {
      mask[i] = 1;
      matchedUnique++;
    }
  }
  if (matchedUnique === 0) return EMPTY_MATCHES;
  if (matchedUnique === texts.length) {
    const matches = new Uint32Array(rowMetadataIds.length);
    for (let i = rowMetadataIds.length - 1, write = 0; i >= 0; i--, write++) {
      matches[write] = i;
    }
    return matches;
  }
  let count = 0;
  for (let i = rowMetadataIds.length - 1; i >= 0; i--) {
    if (mask[rowMetadataIds[i]]) count++;
  }
  const matches = new Uint32Array(count);
  let write = 0;
  for (let i = rowMetadataIds.length - 1; i >= 0; i--) {
    if (mask[rowMetadataIds[i]]) matches[write++] = i;
  }
  return matches;
}

function narrowMatches(
  index: HistoryMetadataIndex,
  prefixMatches: Uint32Array,
  term: string,
): Uint32Array {
  if (prefixMatches.length === 0) return EMPTY_MATCHES;
  const { texts, rowMetadataIds } = index;
  // 0 = unchecked, 1 = non-match, 2 = match
  const state = new Uint8Array(texts.length);
  let count = 0;
  for (let i = 0; i < prefixMatches.length; i++) {
    const metaId = rowMetadataIds[prefixMatches[i]];
    let status = state[metaId];
    if (status === 0) {
      status = texts[metaId].includes(term) ? 2 : 1;
      state[metaId] = status;
    }
    if (status === 2) count++;
  }
  if (count === 0) return EMPTY_MATCHES;
  if (count === prefixMatches.length) return prefixMatches;
  const matches = new Uint32Array(count);
  let write = 0;
  for (let i = 0; i < prefixMatches.length; i++) {
    const rowIdx = prefixMatches[i];
    if (state[rowMetadataIds[rowIdx]] === 2) matches[write++] = rowIdx;
  }
  return matches;
}

/**
 * Bounded per-worker history search accelerator combining a deduplicated
 * metadata index cache with a match-index LRU cache and prefix narrowing.
 */
export function createHistorySearch(options: HistorySearchOptions = {}) {
  const metadataCache = new MemoryCache<HistoryMetadataIndex>(
    options.metadataMaxBytes ?? DEFAULT_HISTORY_METADATA_MAX_BYTES,
    options.metadataMaxEntries ?? DEFAULT_HISTORY_METADATA_MAX_ENTRIES,
  );
  const matchCache = new MemoryCache<Uint32Array>(
    options.matchMaxBytes ?? DEFAULT_HISTORY_MATCH_MAX_BYTES,
    options.matchMaxEntries ?? DEFAULT_HISTORY_MATCH_MAX_ENTRIES,
  );
  let matchCacheHits = 0;
  let prefixNarrowings = 0;
  let fullScans = 0;
  let metadataIndexBuilds = 0;

  function matchIndices(
    selectionKey: string,
    metadataKey: string,
    rows: readonly Observation[],
    term: string,
  ): Uint32Array {
    const key = `${selectionKey}\0${term}`;
    const cached = matchCache.get(key);
    if (cached !== undefined) {
      matchCacheHits++;
      return cached;
    }
    let index = metadataCache.get(metadataKey);
    if (!index) {
      index = buildHistoryMetadataIndex(rows);
      metadataIndexBuilds++;
      metadataCache.set(metadataKey, index, index.estimatedBytes);
    }
    let prefixMatches: Uint32Array | undefined;
    for (let len = term.length - 1; len >= 1; len--) {
      const candidate = matchCache.get(
        `${selectionKey}\0${term.slice(0, len)}`,
      );
      if (candidate !== undefined) {
        prefixMatches = candidate;
        break;
      }
    }
    let matches: Uint32Array;
    if (prefixMatches !== undefined) {
      prefixNarrowings++;
      matches = narrowMatches(index, prefixMatches, term);
    } else {
      fullScans++;
      matches = scanMatches(index, term);
    }
    const entryBytes = matches.byteLength + 128 + key.length * 2;
    matchCache.set(key, matches, entryBytes);
    return matches;
  }

  return {
    matchIndices,
    clear() {
      metadataCache.clear();
      matchCache.clear();
    },
    stats() {
      return {
        metadataEntries: metadataCache.size,
        metadataBytes: metadataCache.bytes,
        metadataEvictions: metadataCache.evictions,
        matchEntries: matchCache.size,
        matchBytes: matchCache.bytes,
        matchEvictions: matchCache.evictions,
        matchCacheHits,
        prefixNarrowings,
        fullScans,
        metadataIndexBuilds,
      };
    },
  };
}
