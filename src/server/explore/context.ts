import type { Database } from 'bun:sqlite';
import type { Filters } from '../../shared/types';
import type { ContextField, ContextRawValue } from '../../shared/explore';
import {
  formatEndReason,
  formatStartReason,
  platformFamilyName,
} from '../../shared/explore-context';
import type { Analytics } from './shared';
import {
  contextFields as names,
  createContextIndex,
  type ContextFieldName,
  type ContextIndex,
} from './context-index';
import { countryKey, countryName } from './context-places';
import { platformFamily } from './platform-family';

const TOP_VALUES = 12;
const TOP_RAW = 12;

type Translator = (raw: string) => string;

const translators: Partial<Record<ContextFieldName, Translator>> = {
  platform: (raw) => platformFamilyName(platformFamily(raw)),
  reason_start: formatStartReason,
  reason_end: formatEndReason,
  country: (raw) => countryName(countryKey(raw)),
};

function buildField(
  name: ContextFieldName,
  supplied: number,
  entries: [string, number][],
): ContextField {
  const translate = translators[name];
  if (!translate) {
    return {
      supplied,
      values: entries
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, TOP_VALUES)
        .map(([bucket, count]) => ({ name: bucket, count })),
    };
  }

  const aggregated = new Map<string, number>();
  const rawEntries: ContextRawValue[] = [];
  for (const [raw, count] of entries) {
    const label = translate(raw);
    aggregated.set(label, (aggregated.get(label) ?? 0) + count);
    rawEntries.push({ name: raw, label, count });
  }

  rawEntries.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const raw = rawEntries.slice(0, TOP_RAW);
  const overflow = rawEntries.slice(TOP_RAW);

  return {
    supplied,
    values: [...aggregated]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, TOP_VALUES)
      .map(([label, count]) => ({ name: label, count })),
    raw,
    raw_more: {
      values: overflow.length,
      events: overflow.reduce((sum, item) => sum + item.count, 0),
    },
  };
}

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
      names.map((name) => [name, buildField(name, 0, [])]),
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
        const supplied = eligible - fieldCounts[0];
        const entries: [string, number][] = [];
        for (const code of seen[i]) {
          const count = fieldCounts[code];
          if (count > 0) entries.push([dict[code], count]);
        }
        fields[name] = buildField(name, supplied, entries);
      }
      return { eligible, fields };
    }

    let eligible = 0;
    const supplied = names.map(() => 0);
    const counts = names.map(() => new Map<string, number>());
    index.streamFiltered(data.rows, (_row, labels) => {
      eligible++;
      for (let i = 0; i < names.length; i++) {
        const label = labels[i];
        if (!label) continue;
        supplied[i]++;
        counts[i].set(label, (counts[i].get(label) ?? 0) + 1);
      }
    });
    for (let i = 0; i < names.length; i++) {
      const name = names[i];
      fields[name] = buildField(name, supplied[i], [...counts[i]]);
    }
    return { eligible, fields };
  };
}
