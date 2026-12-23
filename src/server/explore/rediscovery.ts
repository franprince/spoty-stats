import type { Filters, Observation } from '../../shared/types';
import type { RediscoveryItem } from '../../shared/explore';
import { topK } from '../top-k';
import { daysBetween, type Analytics } from './shared';

interface TrackAccumulator {
  key: string;
  firstRow: Observation;
  plays: number;
  lastOccurredAt: number;
}

interface RediscoveryCandidate {
  key: string;
  firstRow: Observation;
  plays: number;
  last_day: string;
  days_away: number;
}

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
    minimum_ms: 0,
  });
  const rows = data.rows;
  const anchor = rows.length ? data.local(rows.at(-1)!.occurred_at).day : null;
  if (!anchor) return { anchor, items: [] };
  const tracks = new Map<string, TrackAccumulator>();
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const key = data.keyForTrack(row);
    const entry = tracks.get(key);
    if (entry !== undefined) {
      entry.plays++;
      entry.lastOccurredAt = row.occurred_at;
    } else {
      tracks.set(key, {
        key,
        firstRow: row,
        plays: 1,
        lastOccurredAt: row.occurred_at,
      });
    }
  }
  const candidates: RediscoveryCandidate[] = [];
  for (const entry of tracks.values()) {
    if (entry.plays < 3) continue;
    const last_day = data.local(entry.lastOccurredAt).day;
    const days_away = daysBetween(last_day, anchor);
    if (days_away < 90) continue;
    candidates.push({
      key: entry.key,
      firstRow: entry.firstRow,
      plays: entry.plays,
      last_day,
      days_away,
    });
  }
  const winners = topK(
    candidates,
    40,
    (a, b) =>
      b.plays - a.plays ||
      b.days_away - a.days_away ||
      a.key.localeCompare(b.key),
  );
  return {
    anchor,
    items: winners.map((winner) => {
      const artist = data.resolveArtist(winner.firstRow);
      return {
        key: winner.key,
        title: winner.firstRow.title,
        artist: artist.name,
        artist_key: artist.key,
        uri: winner.key.startsWith('spotify:track:')
          ? winner.key
          : winner.firstRow.uri,
        plays: winner.plays,
        last_day: winner.last_day,
        days_away: winner.days_away,
      };
    }),
  };
}
