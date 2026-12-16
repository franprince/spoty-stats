import type { Filters, Observation } from '../../shared/types';
import type { EraSummary } from '../../shared/explore';
import { parseFilters } from '../analytics';
import type { Analytics } from './shared';

export function parseComparePeriods(params: URLSearchParams) {
  const earlier_from = params.get('earlier_from') || '';
  const earlier_to = params.get('earlier_to') || '';
  const later_from = params.get('later_from') || '';
  const later_to = params.get('later_to') || '';
  for (const [from, to] of [
    [earlier_from, earlier_to],
    [later_from, later_to],
  ])
    parseFilters(new URLSearchParams({ range: 'custom', from, to }));
  return { earlier_from, earlier_to, later_from, later_to };
}

function period(filters: Filters, from: string, to: string): Filters {
  const params = new URLSearchParams({
    timezone: filters.timezone,
    range: 'custom',
    from,
    to,
    content: filters.content,
    minimum_ms: String(filters.minimum_ms),
  });
  return parseFilters(params);
}

export function compare(
  analytics: Analytics,
  filters: Filters,
  earlierFrom: string,
  earlierTo: string,
  laterFrom: string,
  laterTo: string,
): EraSummary {
  const earlier = analytics.exploreData(
    period(filters, earlierFrom, earlierTo),
  );
  const later = analytics.exploreData(period(filters, laterFrom, laterTo));
  const aggregate = (rows: Observation[]) => {
    const artists = new Map<
      string,
      { name: string; count: number; music_artist: boolean }
    >();
    for (const row of rows) {
      const identity = earlier.resolveArtist(row);
      const entry = artists.get(identity.key) ?? {
        name: identity.name,
        count: 0,
        music_artist: row.content_type === 'music',
      };
      entry.count++;
      entry.music_artist &&= row.content_type === 'music';
      artists.set(identity.key, entry);
    }
    const ranks = new Map(
      [...artists.entries()]
        .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
        .map(([key], i) => [key, i + 1]),
    );
    return {
      artists,
      ranks,
      events: rows.length,
      measured_ms: rows.reduce((sum, row) => sum + (row.ms_played ?? 0), 0),
      measured_events: rows.filter((row) => row.ms_played !== null).length,
      active_days: new Set(
        rows.map((row) => earlier.local(row.occurred_at).day),
      ).size,
    };
  };
  const a = aggregate(earlier.rows);
  const b = aggregate(later.rows);
  const keys = new Set([...a.artists.keys(), ...b.artists.keys()]);
  const sharedArtists = [...a.artists.keys()].filter((key) =>
    b.artists.has(key),
  ).length;
  const leaders = [...keys]
    .map((key) => ({
      key,
      name: b.artists.get(key)?.name ?? a.artists.get(key)!.name,
      earlier: a.artists.get(key)?.count ?? 0,
      later: b.artists.get(key)?.count ?? 0,
      change:
        (b.artists.get(key)?.count ?? 0) - (a.artists.get(key)?.count ?? 0),
      earlier_rank: a.ranks.get(key) ?? null,
      later_rank: b.ranks.get(key) ?? null,
      music_artist:
        (a.artists.get(key)?.music_artist ?? true) &&
        (b.artists.get(key)?.music_artist ?? true),
    }))
    .sort(
      (x, y) =>
        Math.abs(y.change) - Math.abs(x.change) ||
        y.later - x.later ||
        x.name.localeCompare(y.name),
    );
  return {
    from: earlierFrom,
    to: laterTo,
    events: b.events,
    measured_ms: b.measured_ms,
    measured_events: b.measured_events,
    active_days: b.active_days,
    relationship: {
      earlier_artists: a.artists.size,
      later_artists: b.artists.size,
      shared_artists: sharedArtists,
      new_artists: b.artists.size - sharedArtists,
      past_artists: a.artists.size - sharedArtists,
      overlap_percent: keys.size
        ? Math.round((sharedArtists / keys.size) * 100)
        : 0,
    },
    leaders: leaders.slice(0, 30),
    earlier: {
      from: earlierFrom,
      to: earlierTo,
      events: a.events,
      measured_ms: a.measured_ms,
      measured_events: a.measured_events,
      active_days: a.active_days,
    },
    later: {
      from: laterFrom,
      to: laterTo,
      events: b.events,
      measured_ms: b.measured_ms,
      measured_events: b.measured_events,
      active_days: b.active_days,
    },
  };
}
