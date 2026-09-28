import type { Filters, Observation } from '../../shared/types';
import type { Journey } from '../../shared/explore';
import { daysBetween, type Analytics } from './shared';

export function createJourneys(analytics: Analytics) {
  let cached:
    | {
        source: Observation[];
        content: string;
        groups: Map<string, { name: string; rows: Observation[] }>;
      }
    | undefined;
  return (
    filters: Filters,
    key?: string,
    search = '',
  ): {
    choices: { key: string; name: string; events: number }[];
    journey: Journey | null;
  } => {
    if (search.length > 100) throw new Error('Artist search is too long.');
    const data = analytics.exploreData({ ...filters, range: 'all' });
    const rows = data.statisticalAll.filter(
      (row) =>
        filters.content === 'all' || row.content_type === filters.content,
    );
    const reuse =
      cached?.source === data.statisticalAll &&
      cached.content === filters.content;
    const groups = reuse
      ? cached!.groups
      : new Map<string, { name: string; rows: Observation[] }>();
    for (const row of reuse ? [] : rows) {
      const artist = data.resolveArtist(row);
      const entry = groups.get(artist.key) ?? { name: artist.name, rows: [] };
      entry.rows.push(row);
      groups.set(artist.key, entry);
    }
    if (!reuse)
      cached =
        rows.length * 8 + groups.size * 512 <= 8 * 1024 * 1024
          ? { source: data.statisticalAll, content: filters.content, groups }
          : undefined;
    const choices = [...groups.entries()]
      .sort(
        (a, b) =>
          b[1].rows.length - a[1].rows.length || a[0].localeCompare(b[0]),
      )
      .filter(([, item]) =>
        item.name
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase()),
      )
      .slice(0, 100)
      .map(([id, item]) => ({
        key: id,
        name: item.name,
        events: item.rows.length,
      }));
    const selectedKey =
      key && choices.some((item) => item.key === key) ? key : choices[0]?.key;
    const selected = selectedKey ? groups.get(selectedKey) : null;
    if (!selected) return { choices, journey: null };
    const months = new Map<string, number>();
    const returns: Journey['returns'] = [];
    let previousDay = '';
    for (const row of selected.rows) {
      const day = data.local(row.occurred_at).day;
      const month = day.slice(0, 7);
      months.set(month, (months.get(month) ?? 0) + 1);
      if (previousDay && daysBetween(previousDay, day) >= 30)
        returns.push({ day, days_away: daysBetween(previousDay, day) });
      previousDay = day;
    }
    const first = data.local(selected.rows[0].occurred_at).day;
    return {
      choices,
      journey: {
        key: selectedKey!,
        name: selected.name,
        first_day: first,
        last_day: previousDay,
        events: selected.rows.length,
        measured_ms: selected.rows.reduce(
          (sum, row) => sum + (row.ms_played ?? 0),
          0,
        ),
        months: [...months].map(([month, events]) => ({ month, events })),
        returns: returns.slice(-20).reverse(),
      },
    };
  };
}
