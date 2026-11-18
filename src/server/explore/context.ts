import type { Database } from 'bun:sqlite';
import type { Filters } from '../../shared/types';
import type { ContextField } from '../../shared/explore';
import type { Analytics } from './shared';
import {
  contextFields as names,
  createContextIndex,
  type ContextIndex,
} from './context-index';

/** Only six allowlisted values are retained, within an estimated eight MiB index. */
export function createContext(
  db: Database,
  analytics: Analytics,
  index: ContextIndex = createContextIndex(db),
) {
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
    index.each(data.statisticalAll, (id, labels) => {
      if (!ids.has(id)) return;
      names.forEach((name, i) => {
        const label = labels[i];
        if (!label) return;
        fields[name].supplied++;
        counts[i].set(label, (counts[i].get(label) ?? 0) + 1);
      });
    });
    names.forEach((name, i) => {
      fields[name].values = [...counts[i]]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([bucket, count]) => ({ name: bucket, count }));
    });
    return { eligible: ids.size, fields };
  };
}
