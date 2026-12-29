import type { Database } from 'bun:sqlite';
import type { Observation } from '../../shared/types';
import {
  allowedLabels,
  contextFields,
  fieldAt,
  type ContextFieldName,
  type ContextLabels,
} from '../context-fields';

export {
  allowedLabels,
  contextFields,
  fieldAt,
  type ContextFieldName,
  type ContextLabels,
};

export const CONTEXT_INDEX_BYTES = 8 * 1024 * 1024;

const FIELD_COUNT = contextFields.length;
const UINT8_MAX = 0xff;
const UINT16_MAX = 0xffff;
/** Conservative per-string object + slot overhead alongside UTF-16 code units. */
const DICT_ENTRY_OVERHEAD = 32;

export type ContextColumn = Uint8Array | Uint16Array | Uint32Array;

type CachedIndex = {
  source: Observation[];
  count: number;
  positions: Uint32Array;
  columns: ContextColumn[];
  dicts: string[][];
  bytes: number;
};

export type ContextScan = {
  /** Dictionary strings per field; code 0 is always ''. */
  dicts: readonly (readonly string[])[];
  /** Columnar typed arrays ordered by `statisticalAll` position. */
  columns: readonly ContextColumn[];
  /**
   * Visits every extended row in `rows` that belongs to the cached `source`,
   * invoking `visit(row, slot)` in `rows` order via binary + galloping merge
   * without allocating lookup maps.
   */
  forEachRow(
    rows: readonly Observation[],
    visit: (row: Observation, slot: number) => void,
  ): void;
};

type ContextDbRow = {
  observation_id: string;
  platform: string;
  shuffle: string;
  offline: string;
  reason_start: string;
  reason_end: string;
  country: string;
};

// Readers include the query-only analytics worker. Callers already hold the
// effective extended observation IDs in memory, so scan `observation_context`
// sequentially without joining `observations`, checking `reconciliation`, or
// sorting by `occurred_at`. Unmatched target IDs (for example rows invalidated
// by triggers between writer-side backfills) fall back to bounded reads of
// `observations.raw_json` without mutating `observation_context`.
export const CONTEXT_ROWS_SQL = `
  SELECT observation_id, platform, shuffle, offline,
         reason_start, reason_end, country
  FROM observation_context
`;

const MISSING_ROW_CHUNK_SIZE = 500;
const FULL_MISSING_CHUNK_SQL = `SELECT id, raw_json FROM observations WHERE id IN (${Array.from(
  { length: MISSING_ROW_CHUNK_SIZE },
  () => '?',
).join(',')})`;

function scanObservationContext(
  db: Database,
  visit: (row: ContextDbRow) => boolean | void,
): void {
  const stmt = db.query<ContextDbRow, []>(CONTEXT_ROWS_SQL);
  let exhausted = false;
  try {
    for (const row of stmt.iterate()) {
      if (visit(row) === false) return;
    }
    exhausted = true;
  } finally {
    if (!exhausted) stmt.finalize();
  }
}

function* queryMissingContextRows(
  db: Database,
  ids: readonly string[],
): Generator<ContextDbRow> {
  for (let offset = 0; offset < ids.length; offset += MISSING_ROW_CHUNK_SIZE) {
    const chunk = ids.slice(offset, offset + MISSING_ROW_CHUNK_SIZE);
    const sql =
      chunk.length === MISSING_ROW_CHUNK_SIZE
        ? FULL_MISSING_CHUNK_SQL
        : `SELECT id, raw_json FROM observations WHERE id IN (${chunk.map(() => '?').join(',')})`;
    const rows = db
      .query<{ id: string; raw_json: string }, string[]>(sql)
      .all(...chunk);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const [
        platform = '',
        shuffle = '',
        offline = '',
        reason_start = '',
        reason_end = '',
        country = '',
      ] = allowedLabels(row.raw_json);
      yield {
        observation_id: row.id,
        platform,
        shuffle,
        offline,
        reason_start,
        reason_end,
        country,
      };
    }
  }
}

function compareObs(a: Observation, b: Observation): number {
  const dt = a.occurred_at - b.occurred_at;
  if (dt !== 0) return dt;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function createScan(index: CachedIndex): ContextScan {
  const { source, count, positions, columns, dicts } = index;
  return {
    dicts,
    columns,
    forEachRow(rows, visit) {
      if (count === 0 || rows.length === 0) return;
      let r = 0;
      while (r < rows.length && rows[r].source !== 'extended') r++;
      if (r >= rows.length) return;
      const firstRow = rows[r];
      let lo = 0;
      let hi = count;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (compareObs(source[positions[mid]], firstRow) < 0) lo = mid + 1;
        else hi = mid;
      }
      let slot = lo;
      for (; r < rows.length && slot < count; r++) {
        const row = rows[r];
        if (row.source !== 'extended') continue;
        if (source[positions[slot]] === row) {
          visit(row, slot);
          slot++;
          continue;
        }
        const cmp = compareObs(source[positions[slot]], row);
        if (cmp > 0) continue;
        let step = 1;
        let prev = 0;
        while (
          slot + step < count &&
          compareObs(source[positions[slot + step]], row) < 0
        ) {
          prev = step;
          step <<= 1;
        }
        let bLo = slot + prev + 1;
        let bHi = Math.min(count, slot + step + 1);
        while (bLo < bHi) {
          const mid = (bLo + bHi) >>> 1;
          if (compareObs(source[positions[mid]], row) < 0) bLo = mid + 1;
          else bHi = mid;
        }
        slot = bLo;
        if (slot < count && source[positions[slot]] === row) {
          visit(row, slot);
          slot++;
        }
      }
    },
  };
}

type Builder = {
  maxRows: number;
  positions: Uint32Array;
  idToSlot: Map<string, number>;
  columns: ContextColumn[];
  dicts: string[][];
  lookups: Map<string, number>[];
  bytes: number;
};

function initBuilder(
  source: Observation[],
  limit: number,
): Builder | undefined {
  let maxRows = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i].source === 'extended') maxRows++;
  }
  const initialBytes =
    maxRows *
    (Uint32Array.BYTES_PER_ELEMENT +
      FIELD_COUNT * Uint8Array.BYTES_PER_ELEMENT);
  if (initialBytes > limit) return undefined;
  const positions = new Uint32Array(maxRows);
  const idToSlot = new Map<string, number>();
  let slot = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i].source === 'extended') {
      positions[slot] = i;
      idToSlot.set(source[i].id, slot);
      slot++;
    }
  }
  return {
    maxRows,
    positions,
    idToSlot,
    columns: Array.from({ length: FIELD_COUNT }, () => new Uint8Array(maxRows)),
    dicts: Array.from({ length: FIELD_COUNT }, () => ['']),
    lookups: Array.from(
      { length: FIELD_COUNT },
      () => new Map<string, number>(),
    ),
    bytes: initialBytes,
  };
}

function internField(
  builder: Builder,
  f: number,
  label: string,
  slot: number,
  limit: number,
): boolean {
  if (!label) return true;
  const lookup = builder.lookups[f];
  let code = lookup.get(label);
  if (code === undefined) {
    const dict = builder.dicts[f];
    code = dict.length;
    let col = builder.columns[f];
    let nextBytes = builder.bytes + DICT_ENTRY_OVERHEAD + label.length * 2;
    const widenTo16 = code > UINT8_MAX && col instanceof Uint8Array;
    const widenTo32 = code > UINT16_MAX && col instanceof Uint16Array;
    if (widenTo16 || widenTo32) nextBytes += col.byteLength;
    if (nextBytes > limit) return false;
    if (widenTo16) {
      const widened = new Uint16Array(builder.maxRows);
      widened.set(col);
      builder.columns[f] = widened;
      col = widened;
    } else if (widenTo32) {
      const widened = new Uint32Array(builder.maxRows);
      widened.set(col);
      builder.columns[f] = widened;
      col = widened;
    }
    dict.push(label);
    lookup.set(label, code);
    builder.bytes = nextBytes;
    col[slot] = code;
  } else {
    builder.columns[f][slot] = code;
  }
  return true;
}

function writeRowToSlot(
  builder: Builder,
  slot: number,
  row: ContextDbRow,
  limit: number,
): boolean {
  return (
    internField(builder, 0, row.platform, slot, limit) &&
    internField(builder, 1, row.shuffle, slot, limit) &&
    internField(builder, 2, row.offline, slot, limit) &&
    internField(builder, 3, row.reason_start, slot, limit) &&
    internField(builder, 4, row.reason_end, slot, limit) &&
    internField(builder, 5, row.country, slot, limit)
  );
}

/**
 * Shares the allowlisted labels of every extended effective event between the
 * Listening context views. Labels are dictionary-encoded in compact
 * `Uint8Array`-first columnar typed arrays ordered by `source` (`statisticalAll`)
 * position and stay in memory only while their byte footprint fits `limit`;
 * a larger archive streams from the lightweight `observation_context` table.
 */
export function createContextIndex(db: Database, limit = CONTEXT_INDEX_BYTES) {
  let cached: CachedIndex | undefined;
  let cachedScan: ContextScan | undefined;

  function resetCache(): void {
    cached = undefined;
    cachedScan = undefined;
  }

  function commitCache(source: Observation[], builder: Builder): ContextScan {
    cached = {
      source,
      count: builder.maxRows,
      positions: builder.positions,
      columns: builder.columns,
      dicts: builder.dicts,
      bytes: builder.bytes,
    };
    cachedScan = createScan(cached);
    return cachedScan;
  }

  function fillLabels(labels: string[], row: ContextDbRow): void {
    labels[0] = row.platform;
    labels[1] = row.shuffle;
    labels[2] = row.offline;
    labels[3] = row.reason_start;
    labels[4] = row.reason_end;
    labels[5] = row.country;
  }

  return {
    /** Whether the last read fitted the limit and is being reused. */
    retained: () => cached !== undefined,
    /** Estimated retained bytes for the cached columnar index (0 when not retained). */
    bytes: () => cached?.bytes ?? 0,
    /**
     * Ensures the columnar index for `source` is built when it fits `limit`,
     * returning a code-level `ContextScan` handle, or `undefined` if over `limit`.
     */
    prepare(source: Observation[]): ContextScan | undefined {
      if (cached?.source === source && cachedScan) return cachedScan;
      resetCache();
      const builder = initBuilder(source, limit);
      if (!builder) return undefined;
      if (builder.maxRows === 0) return commitCache(source, builder);
      const { idToSlot, positions, maxRows } = builder;
      const seen = new Uint8Array(maxRows);
      let matched = 0;
      let overflowed = false;
      scanObservationContext(db, (row) => {
        const slot = idToSlot.get(row.observation_id);
        if (slot === undefined) return;
        if (seen[slot] === 0) {
          seen[slot] = 1;
          matched++;
        }
        if (!writeRowToSlot(builder, slot, row, limit)) {
          overflowed = true;
          return false;
        }
        if (matched === maxRows) return false;
      });
      if (overflowed) return undefined;
      if (matched < maxRows) {
        const missingIds: string[] = [];
        for (let slot = 0; slot < maxRows; slot++) {
          if (seen[slot] === 0) {
            missingIds.push(source[positions[slot]].id);
          }
        }
        for (const row of queryMissingContextRows(db, missingIds)) {
          const slot = idToSlot.get(row.observation_id);
          if (slot === undefined) continue;
          if (!writeRowToSlot(builder, slot, row, limit)) {
            return undefined;
          }
        }
      }
      return commitCache(source, builder);
    },
    /**
     * Uncached fallback: streams matching extended rows from `observation_context`
     * using `raw_json` only when a normalized row is missing.
     */
    streamFiltered(
      rows: readonly Observation[],
      visit: (row: Observation, labels: readonly string[]) => void,
    ): void {
      const rowById = new Map<string, Observation>();
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (row.source === 'extended') rowById.set(row.id, row);
      }
      if (rowById.size === 0) return;
      const labels = new Array<string>(FIELD_COUNT);
      scanObservationContext(db, (row) => {
        const obs = rowById.get(row.observation_id);
        if (!obs) return;
        rowById.delete(row.observation_id);
        fillLabels(labels, row);
        visit(obs, labels);
        if (rowById.size === 0) return false;
      });
      if (rowById.size > 0) {
        const missingIds = [...rowById.keys()];
        for (const row of queryMissingContextRows(db, missingIds)) {
          const obs = rowById.get(row.observation_id);
          if (!obs) continue;
          fillLabels(labels, row);
          visit(obs, labels);
        }
      }
    },
    /** Visits every extended effective event, in no guaranteed order. */
    each(
      source: Observation[],
      visit: (id: string, labels: string[]) => void,
    ): void {
      if (cached?.source === source) {
        const { count, positions, columns, dicts } = cached;
        const labels = new Array<string>(FIELD_COUNT);
        for (let i = 0; i < count; i++) {
          for (let f = 0; f < FIELD_COUNT; f++) {
            labels[f] = dicts[f][columns[f][i]];
          }
          visit(source[positions[i]].id, labels);
        }
        return;
      }
      resetCache();
      let builder = initBuilder(source, limit);
      if (builder) {
        if (builder.maxRows === 0) {
          commitCache(source, builder);
          return;
        }
        const { idToSlot, positions, maxRows } = builder;
        const seen = new Uint8Array(maxRows);
        let matched = 0;
        const labels = new Array<string>(FIELD_COUNT);
        scanObservationContext(db, (row) => {
          const slot = idToSlot.get(row.observation_id);
          if (slot === undefined) return;
          if (seen[slot] === 0) {
            seen[slot] = 1;
            matched++;
          }
          fillLabels(labels, row);
          visit(row.observation_id, labels);
          if (builder && !writeRowToSlot(builder, slot, row, limit)) {
            builder = undefined;
          }
          if (matched === maxRows) return false;
        });
        if (matched < maxRows) {
          const missingIds: string[] = [];
          for (let slot = 0; slot < maxRows; slot++) {
            if (seen[slot] === 0) {
              missingIds.push(source[positions[slot]].id);
            }
          }
          for (const row of queryMissingContextRows(db, missingIds)) {
            const slot = idToSlot.get(row.observation_id);
            if (slot === undefined) continue;
            fillLabels(labels, row);
            visit(row.observation_id, labels);
            if (builder && !writeRowToSlot(builder, slot, row, limit)) {
              builder = undefined;
            }
          }
        }
        if (builder) commitCache(source, builder);
        return;
      }

      const pendingIds = new Set<string>();
      for (let i = 0; i < source.length; i++) {
        if (source[i].source === 'extended') pendingIds.add(source[i].id);
      }
      if (pendingIds.size === 0) return;
      const labels = new Array<string>(FIELD_COUNT);
      scanObservationContext(db, (row) => {
        if (!pendingIds.delete(row.observation_id)) return;
        fillLabels(labels, row);
        visit(row.observation_id, labels);
        if (pendingIds.size === 0) return false;
      });
      if (pendingIds.size > 0) {
        for (const row of queryMissingContextRows(db, [...pendingIds])) {
          fillLabels(labels, row);
          visit(row.observation_id, labels);
        }
      }
    },
  };
}
export type ContextIndex = ReturnType<typeof createContextIndex>;
