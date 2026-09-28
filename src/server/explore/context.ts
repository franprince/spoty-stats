import type { Database } from 'bun:sqlite';
import type { Filters, Observation } from '../../shared/types';
import type { ContextField } from '../../shared/explore';
import type { Analytics } from './shared';

const names = [
  'platform',
  'shuffle',
  'offline',
  'reason_start',
  'reason_end',
  'country',
] as const;
function allowed(raw: string): string[] {
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return names.map((name) => {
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

/** Only six allowlisted values are retained, within an estimated eight MiB index. */
export function createContext(db: Database, analytics: Analytics) {
  let cached:
    { source: Observation[]; values: Map<string, string[]> } | undefined;
  return (
    filters: Filters,
  ): { eligible: number; fields: Record<string, ContextField> } => {
    const data = analytics.exploreData(filters);
    const ids = new Set(
      data.rows.filter((row) => row.source === 'extended').map((row) => row.id),
    );
    const fields: Record<string, ContextField> = Object.fromEntries(
      names.map((name) => [name, { supplied: 0, values: [] }]),
    );
    const counts = names.map(() => new Map<string, number>());
    function count(id: string, labels: string[]) {
      if (!ids.has(id)) return;
      names.forEach((name, i) => {
        const label = labels[i];
        if (!label) return;
        fields[name].supplied++;
        counts[i].set(label, (counts[i].get(label) ?? 0) + 1);
      });
    }
    if (cached?.source === data.statisticalAll) {
      for (const [id, labels] of cached.values) count(id, labels);
    } else {
      cached = undefined;
      let values: Map<string, string[]> | undefined = new Map();
      let bytes = 0;
      const rows = db
        .query<{ id: string; raw_json: string }, []>(
          "SELECT id,raw_json FROM effective_events WHERE source='extended'",
        )
        .iterate();
      for (const row of rows) {
        const labels = allowed(row.raw_json);
        count(row.id, labels);
        if (values) {
          bytes +=
            256 +
            row.id.length * 2 +
            labels.reduce((sum, label) => sum + label.length * 2, 0);
          if (bytes > 8 * 1024 * 1024) values = undefined;
          else values.set(row.id, labels);
        }
      }
      if (values) cached = { source: data.statisticalAll, values };
    }
    names.forEach((name, i) => {
      fields[name].values = [...counts[i]]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([bucket, count]) => ({ name: bucket, count }));
    });
    return { eligible: ids.size, fields };
  };
}
