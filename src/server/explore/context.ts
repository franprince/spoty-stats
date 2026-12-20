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
    const fields: Record<string, ContextField> = Object.fromEntries(
      names.map((name) => [name, { supplied: 0, values: [] }]),
    );
    const scan = index.prepare(data.statisticalAll);
    if (scan) {
      let eligible = 0;
      const counts = scan.dicts.map((dict) => new Uint32Array(dict.length));
      // Preserve the order in which values first occur inside this filter.
      const seen = scan.dicts.map(() => [] as number[]);
      scan.forEachRow(data.rows, (_row, slot) => {
        eligible++;
        for (let i = 0; i < names.length; i++) {
          const code = scan.columns[i][slot];
          if (counts[i][code]++ === 0 && code !== 0) seen[i].push(code);
        }
      });
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const dict = scan.dicts[i];
        const fieldCounts = counts[i];
        fields[name].supplied = eligible - fieldCounts[0];
        const entries: [string, number][] = [];
        for (const code of seen[i]) {
          const count = fieldCounts[code];
          if (count > 0) entries.push([dict[code], count]);
        }
        fields[name].values = entries
          .sort((a, b) => b[1] - a[1])
          .slice(0, 12)
          .map(([bucket, count]) => ({ name: bucket, count }));
      }
      return { eligible, fields };
    }

    let eligible = 0;
    const counts = names.map(() => new Map<string, number>());
    index.streamFiltered(data.rows, (_row, labels) => {
      eligible++;
      for (let i = 0; i < names.length; i++) {
        const label = labels[i];
        if (!label) continue;
        fields[names[i]].supplied++;
        counts[i].set(label, (counts[i].get(label) ?? 0) + 1);
      }
    });
    for (let i = 0; i < names.length; i++) {
      fields[names[i]].values = [...counts[i]]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 12)
        .map(([bucket, count]) => ({ name: bucket, count }));
    }
    return { eligible, fields };
  };
}
