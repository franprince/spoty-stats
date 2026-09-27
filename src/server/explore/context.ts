import type { Database } from 'bun:sqlite';
import type { Filters } from '../../shared/types';
import type { ContextField } from '../../shared/explore';
import type { Analytics } from './shared';

export function context(
  db: Database,
  analytics: Analytics,
  filters: Filters,
): {
  eligible: number;
  fields: Record<string, ContextField>;
} {
  const data = analytics.exploreData(filters);
  const ids = new Set(
    data.rows.filter((row) => row.source === 'extended').map((row) => row.id),
  );
  const names = [
    'platform',
    'shuffle',
    'offline',
    'reason_start',
    'reason_end',
    'country',
  ] as const;
  const fields: Record<string, ContextField> = Object.fromEntries(
    names.map((name) => [name, { supplied: 0, values: [] }]),
  );
  const counts = Object.fromEntries(
    names.map((name) => [name, new Map<string, number>()]),
  ) as Record<string, Map<string, number>>;
  const raw = db
    .query<{ id: string; raw_json: string }, []>(
      "SELECT id,raw_json FROM effective_events WHERE source='extended'",
    )
    .all();
  for (const item of raw) {
    if (!ids.has(item.id)) continue;
    let value: Record<string, unknown>;
    try {
      value = JSON.parse(item.raw_json);
    } catch {
      continue;
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const mapped: Record<string, unknown> = {
      platform: value.platform,
      shuffle: value.shuffle,
      offline: value.offline,
      reason_start: value.reason_start,
      reason_end: value.reason_end,
      country: value.conn_country,
    };
    for (const name of names) {
      const itemValue = mapped[name];
      const label =
        typeof itemValue === 'boolean'
          ? itemValue
            ? 'Yes'
            : 'No'
          : typeof itemValue === 'string'
            ? itemValue.trim().slice(0, 80)
            : '';
      if (!label) continue;
      fields[name].supplied++;
      counts[name].set(label, (counts[name].get(label) ?? 0) + 1);
    }
  }
  for (const name of names)
    fields[name].values = [...counts[name]]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([bucket, count]) => ({ name: bucket, count }));
  return { eligible: ids.size, fields };
}
