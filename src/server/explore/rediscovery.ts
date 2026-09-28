import type { Filters } from '../../shared/types';
import type { RediscoveryItem } from '../../shared/explore';
import { daysBetween, type Analytics } from './shared';

export function rediscovery(
  analytics: Analytics,
  filters: Filters,
): {
  anchor: string | null;
  items: RediscoveryItem[];
} {
  const data = analytics.exploreData({
    ...filters,
    range: 'all',
    content: 'music',
  });
  const rows = data.statisticalAll.filter(
    (row) => row.content_type === 'music',
  );
  const anchor = rows.length ? data.local(rows.at(-1)!.occurred_at).day : null;
  if (!anchor) return { anchor, items: [] };
  const tracks = new Map<string, RediscoveryItem>();
  for (const row of rows) {
    const key = data.keyForTrack(row);
    const day = data.local(row.occurred_at).day;
    const artist = data.resolveArtist(row);
    const entry = tracks.get(key) ?? {
      key,
      title: row.title,
      artist: artist.name,
      artist_key: artist.key,
      uri: key.startsWith('spotify:track:') ? key : row.uri,
      plays: 0,
      last_day: day,
      days_away: 0,
    };
    entry.plays++;
    entry.last_day = day;
    tracks.set(key, entry);
  }
  return {
    anchor,
    items: [...tracks.values()]
      .map((item) => ({
        ...item,
        days_away: daysBetween(item.last_day, anchor),
      }))
      .filter((item) => item.plays >= 3 && item.days_away >= 90)
      .sort(
        (a, b) =>
          b.plays - a.plays ||
          b.days_away - a.days_away ||
          a.key.localeCompare(b.key),
      )
      .slice(0, 40),
  };
}
