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
      const [c0, c1, c2, c3, c4, c5] = scan.columns;
      const [k0, k1, k2, k3, k4, k5] = counts;
      scan.forEachRow(data.rows, (_row, slot) => {
        eligible++;
        k0[c0[slot]]++;
        k1[c1[slot]]++;
        k2[c2[slot]]++;
        k3[c3[slot]]++;
        k4[c4[slot]]++;
        k5[c5[slot]]++;
      });
      for (let i = 0; i < names.length; i++) {
        const name = names[i];
        const dict = scan.dicts[i];
        const fieldCounts = counts[i];
        fields[name].supplied = eligible - fieldCounts[0];
        const entries: [string, number][] = [];
        for (let code = 1; code < dict.length; code++) {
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
