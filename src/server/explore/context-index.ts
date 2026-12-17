import type { Database } from 'bun:sqlite';
import type { Observation } from '../../shared/types';

/** The only raw export values any Listening context view may read. */
export const contextFields = [
  'platform',
  'shuffle',
  'offline',
  'reason_start',
  'reason_end',
  'country',
] as const;
export type ContextFieldName = (typeof contextFields)[number];
export const fieldAt = (name: ContextFieldName) => contextFields.indexOf(name);

/** One short label per allowlisted field; '' means the row did not supply it. */
export function allowedLabels(raw: string): string[] {
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return contextFields.map((name) => {
    const item = value[name === 'country' ? 'conn_country' : name];
    return typeof item === 'boolean'
      ? item
        ? 'Yes'
        : 'No'
      : typeof item === 'string'
        ? item.trim().slice(0, 80)
        : '';
  });
}

export const CONTEXT_INDEX_BYTES = 8 * 1024 * 1024;

const FIELD_COUNT = contextFields.length;
const UINT16_MAX = 0xffff;
/** Conservative per-string object + slot overhead alongside UTF-16 code units. */
const DICT_ENTRY_OVERHEAD = 32;

type Column = Uint16Array | Uint32Array;

type CachedIndex = {
  source: Observation[];
  count: number;
  positions: Uint32Array;
  columns: Column[];
  dicts: string[][];
  bytes: number;
};

/**
 * Shares the allowlisted labels of every extended effective event between the
 * Listening context views. Labels are dictionary-encoded in columnar typed
 * arrays aligned to `source` and stay in memory only while their byte footprint
 * fits `limit`; a larger archive is read again for each calculation instead.
 */
export function createContextIndex(db: Database, limit = CONTEXT_INDEX_BYTES) {
  let cached: CachedIndex | undefined;
  return {
    /** Whether the last read fitted the limit and is being reused. */
    retained: () => cached !== undefined,
    /** Estimated retained bytes for the cached columnar index (0 when not retained). */
    bytes: () => cached?.bytes ?? 0,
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
      cached = undefined;
      let maxRows = 0;
      for (let i = 0; i < source.length; i++) {
        if (source[i].source === 'extended') maxRows++;
      }
      const initialBytes =
        maxRows *
        (Uint32Array.BYTES_PER_ELEMENT +
          FIELD_COUNT * Uint16Array.BYTES_PER_ELEMENT);
      let idToIndex: Map<string, number> | undefined;
      let building:
        | {
            count: number;
            positions: Uint32Array;
            columns: Column[];
            dicts: string[][];
            lookups: Map<string, number>[];
            bytes: number;
          }
        | undefined;
      if (initialBytes <= limit) {
        idToIndex = new Map<string, number>();
        for (let i = 0; i < source.length; i++) {
          if (source[i].source === 'extended') idToIndex.set(source[i].id, i);
        }
        building = {
          count: 0,
          positions: new Uint32Array(maxRows),
          columns: Array.from(
            { length: FIELD_COUNT },
            () => new Uint16Array(maxRows),
          ),
          dicts: Array.from({ length: FIELD_COUNT }, () => ['']),
          lookups: Array.from(
            { length: FIELD_COUNT },
            () => new Map<string, number>(),
          ),
          bytes: initialBytes,
        };
      }
      const rows = db
        .query<{ id: string; raw_json: string }, []>(
          "SELECT id,raw_json FROM effective_events WHERE source='extended'",
        )
        .iterate();
      for (const row of rows) {
        const labels = allowedLabels(row.raw_json);
        visit(row.id, labels);
        if (!building || !idToIndex) continue;
        const sourceIndex = idToIndex.get(row.id);
        if (sourceIndex === undefined) continue;
        const pos = building.count;
        building.positions[pos] = sourceIndex;
        let overflow = false;
        for (let f = 0; f < FIELD_COUNT; f++) {
          const label = labels[f];
          if (!label) {
            building.columns[f][pos] = 0;
            continue;
          }
          const lookup = building.lookups[f];
          let code = lookup.get(label);
          if (code === undefined) {
            const dict = building.dicts[f];
            code = dict.length;
            let col = building.columns[f];
            let nextBytes =
              building.bytes + DICT_ENTRY_OVERHEAD + label.length * 2;
            const needsWiden = code > UINT16_MAX && col instanceof Uint16Array;
            if (needsWiden) nextBytes += col.byteLength;
            if (nextBytes > limit) {
              overflow = true;
              break;
            }
            if (needsWiden) {
              const widened = new Uint32Array(maxRows);
              widened.set(col.subarray(0, pos));
              building.columns[f] = widened;
              col = widened;
            }
            dict.push(label);
            lookup.set(label, code);
            building.bytes = nextBytes;
            col[pos] = code;
          } else {
            building.columns[f][pos] = code;
          }
        }
        if (overflow) {
          building = undefined;
          idToIndex = undefined;
        } else {
          building.count = pos + 1;
        }
      }
      if (building) {
        cached = {
          source,
          count: building.count,
          positions: building.positions,
          columns: building.columns,
          dicts: building.dicts,
          bytes: building.bytes,
        };
      }
    },
  };
}
export type ContextIndex = ReturnType<typeof createContextIndex>;
