import type { Filters, Observation } from '../../shared/types';
import type { Journey, JourneyChoice } from '../../shared/explore';
import { daysBetween, type Analytics } from './shared';

export function journeys(
  analytics: Analytics,
  filters: Filters,
  key?: string,
  search = '',
): {
  choices: JourneyChoice[];
  journey: Journey | null;
} {
  if (search.length > 100) throw new Error('Artist search is too long.');
  const data = analytics.exploreData({ ...filters, range: 'all' });
  const rows = data.statisticalAll.filter(
    (row) => filters.content === 'all' || row.content_type === filters.content,
  );
  const groups = new Map<
    string,
    { name: string; rows: Observation[]; music_artist: boolean }
  >();
  for (const row of rows) {
    const artist = data.resolveArtist(row);
    const entry = groups.get(artist.key) ?? {
      name: artist.name,
      rows: [],
      music_artist: row.content_type === 'music',
    };
    entry.rows.push(row);
    entry.music_artist &&= row.content_type === 'music';
    groups.set(artist.key, entry);
  }
  const choices = [...groups.entries()]
    .sort(
      (a, b) => b[1].rows.length - a[1].rows.length || a[0].localeCompare(b[0]),
    )
    .filter(([, item]) =>
      item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
    )
    .slice(0, 100)
    .map(([id, item]) => ({
      key: id,
      name: item.name,
      events: item.rows.length,
      music_artist: item.music_artist,
    }));
  const selectedKey = key && groups.has(key) ? key : choices[0]?.key;
  const selected = selectedKey ? groups.get(selectedKey) : null;
  if (!selected) return { choices, journey: null };
  if (!choices.some((item) => item.key === selectedKey))
    choices.unshift({
      key: selectedKey!,
      name: selected.name,
      events: selected.rows.length,
      music_artist: selected.music_artist,
    });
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
      music_artist: selected.music_artist,
      months: [...months].map(([month, events]) => ({ month, events })),
      returns: returns.slice(-20).reverse(),
    },
  };
}
