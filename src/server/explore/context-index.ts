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

/**
 * Shares the allowlisted labels of every extended effective event between the
 * Listening context views. The labels stay in memory only while their estimate
 * fits the limit; a larger archive is read again for each calculation instead.
 */
export function createContextIndex(db: Database, limit = CONTEXT_INDEX_BYTES) {
  let cached:
    { source: Observation[]; values: Map<string, string[]> } | undefined;
  return {
    /** Whether the last read fitted the limit and is being reused. */
    retained: () => cached !== undefined,
    /** Visits every extended effective event, in no guaranteed order. */
    each(
      source: Observation[],
      visit: (id: string, labels: string[]) => void,
    ): void {
      if (cached?.source === source) {
        for (const [id, labels] of cached.values) visit(id, labels);
        return;
      }
      cached = undefined;
      let values: Map<string, string[]> | undefined = new Map();
      let bytes = 0;
      const rows = db
        .query<{ id: string; raw_json: string }, []>(
          "SELECT id,raw_json FROM effective_events WHERE source='extended'",
        )
        .iterate();
      for (const row of rows) {
        const labels = allowedLabels(row.raw_json);
        visit(row.id, labels);
        if (!values) continue;
        bytes +=
          256 +
          row.id.length * 2 +
          labels.reduce((sum, label) => sum + label.length * 2, 0);
        if (bytes > limit) values = undefined;
        else values.set(row.id, labels);
      }
      if (values) cached = { source, values };
    },
  };
}
export type ContextIndex = ReturnType<typeof createContextIndex>;
