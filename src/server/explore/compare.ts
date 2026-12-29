import type { Filters, Observation } from '../../shared/types';
import type { EraSummary } from '../../shared/explore';
import { parseFilters } from '../analytics';
import { topK } from '../top-k';
import type { Analytics } from './shared';

const BUCKET_MS = 900_000;
const LEADER_LIMIT = 30;

interface ArtistStats {
  name: string;
  count: number;
  music_artist: boolean;
}

interface LeaderCandidate {
  key: string;
  name: string;
  earlier: number;
  later: number;
  change: number;
  music_artist: boolean;
}

function compareLeaderCandidates(x: LeaderCandidate, y: LeaderCandidate) {
  return (
    Math.abs(y.change) - Math.abs(x.change) ||
    y.later - x.later ||
    x.name.localeCompare(y.name)
  );
}

function computeExactRanks(
  artists: Map<string, ArtistStats>,
  targetKeys: readonly string[],
): Map<string, number> {
  const targets: {
    key: string;
    count: number;
    rank: number;
    seen: boolean;
  }[] = [];
  for (const key of targetKeys) {
    const stats = artists.get(key);
    if (stats) {
      targets.push({ key, count: stats.count, rank: 1, seen: false });
    }
  }
  if (targets.length === 0) return new Map();

  for (const [key, stats] of artists) {
    const count = stats.count;
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      if (count > target.count) {
        target.rank++;
      } else if (count === target.count) {
        if (key === target.key) {
          target.seen = true;
        } else {
          const cmp = key.localeCompare(target.key);
          if (cmp < 0 || (cmp === 0 && !target.seen)) {
            target.rank++;
          }
        }
      }
    }
  }

  const ranks = new Map<string, number>();
  for (let i = 0; i < targets.length; i++) {
    ranks.set(targets[i].key, targets[i].rank);
  }
  return ranks;
}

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
    const artists = new Map<string, ArtistStats>();
    const activeDays = new Set<string>();
    let measured_ms = 0;
    let measured_events = 0;
    let lastBucket = Number.NaN;
    let lastDay = '';
    for (const row of rows) {
      const identity = earlier.resolveArtist(row);
      const isMusic = row.content_type === 'music';
      const existing = artists.get(identity.key);
      if (existing) {
        existing.count++;
        if (!isMusic) existing.music_artist = false;
      } else {
        artists.set(identity.key, {
          name: identity.name,
          count: 1,
          music_artist: isMusic,
        });
      }
      if (row.ms_played !== null) {
        measured_ms += row.ms_played;
        measured_events++;
      }
      const bucket = Math.floor(row.occurred_at / BUCKET_MS);
      if (bucket !== lastBucket) {
        lastBucket = bucket;
        const day = earlier.local(row.occurred_at).day;
        if (day !== lastDay) {
          lastDay = day;
          activeDays.add(day);
        }
      }
    }
    return {
      artists,
      events: rows.length,
      measured_ms,
      measured_events,
      active_days: activeDays.size,
    };
  };
  const a = aggregate(earlier.rows);
  const b = aggregate(later.rows);
  let sharedArtists = 0;
  function* candidates(): Iterable<LeaderCandidate> {
    for (const [key, earlierArtist] of a.artists) {
      const laterArtist = b.artists.get(key);
      if (laterArtist) sharedArtists++;
      const earlierCount = earlierArtist.count;
      const laterCount = laterArtist?.count ?? 0;
      yield {
        key,
        name: laterArtist?.name ?? earlierArtist.name,
        earlier: earlierCount,
        later: laterCount,
        change: laterCount - earlierCount,
        music_artist:
          earlierArtist.music_artist && (laterArtist?.music_artist ?? true),
      };
    }
    for (const [key, laterArtist] of b.artists) {
      if (a.artists.has(key)) continue;
      yield {
        key,
        name: laterArtist.name,
        earlier: 0,
        later: laterArtist.count,
        change: laterArtist.count,
        music_artist: laterArtist.music_artist,
      };
    }
  }
  const selectedLeaders = topK(
    candidates(),
    LEADER_LIMIT,
    compareLeaderCandidates,
  );
  const selectedKeys = selectedLeaders.map((item) => item.key);
  const aRanks = computeExactRanks(a.artists, selectedKeys);
  const bRanks = computeExactRanks(b.artists, selectedKeys);
  const unionSize = a.artists.size + b.artists.size - sharedArtists;
  const leaders = selectedLeaders.map((item) => ({
    key: item.key,
    name: item.name,
    earlier: item.earlier,
    later: item.later,
    change: item.change,
    earlier_rank: aRanks.get(item.key) ?? null,
    later_rank: bRanks.get(item.key) ?? null,
    music_artist: item.music_artist,
  }));
  return {
    from: earlierFrom,
    to: laterTo,
    events: b.events,
    measured_ms: b.measured_ms,
    measured_events: b.measured_events,
    active_days: b.active_days,
    relationship: {
      shared_artists: sharedArtists,
      new_artists: b.artists.size - sharedArtists,
      past_artists: a.artists.size - sharedArtists,
      overlap_percent: unionSize
        ? Math.round((sharedArtists / unionSize) * 100)
        : 0,
    },
    leaders,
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
