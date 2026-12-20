import type { Filters, Observation } from '../shared/types';
import type {
  SpokenEpisode,
  SpokenEpisodes,
  SpokenKind,
  SpokenMonth,
  SpokenReport,
  SpokenShow,
  SpokenSide,
  SpokenTally,
} from '../shared/spoken';
import type { Analytics } from './explore/shared';
import { parsePagination } from './analytics';
import { MemoryCache } from './analytics-cache/memory';
import { nextMonth } from './story-values';

export const SPOKEN_SHOW_LIMIT = 200,
  SPOKEN_RECENT = 10,
  SPOKEN_EPISODE_PAGE = 25,
  SPOKEN_EPISODE_PAGE_MAX = 100;

type Tally = {
  events: number;
  measured_ms: number;
  measured_events: number;
  days: Set<string>;
  first_day: string;
  last_day: string;
};
type Show = {
  key: string;
  name: string;
  tally: Tally;
  episodes: Map<string, { key: string; title: string; tally: Tally }>;
  sortedEpisodes?: SpokenEpisode[];
};
type Month = {
  events: number;
  measured_ms: number;
  measured_events: number;
  shows: Map<
    string,
    {
      key: string;
      name: string;
      events: number;
      measured_ms: number;
      measured_events: number;
    }
  >;
};
type Side = {
  tally: Tally | null;
  shows: Map<string, Show>;
  episodes: Set<string>;
  months: Map<string, Month>;
  rows: Observation[];
};
type Collected = {
  from: string | null;
  to: string | null;
  local: (timestamp: number) => { day: string };
  sides: Record<SpokenKind, Side>;
};

function estimateCollectedBytes(sides: Record<SpokenKind, Side>) {
  let bytes = 512;
  for (const side of [sides.podcast, sides.audiobook]) {
    bytes += side.rows.length * 8 + side.episodes.size * 64;
    for (const show of side.shows.values()) {
      bytes += 160 + show.tally.days.size * 32 + show.episodes.size * 256;
    }
    for (const month of side.months.values()) {
      bytes += 96 + month.shows.size * 128;
    }
  }
  return bytes;
}

const isSpoken = (kind: string): kind is SpokenKind =>
  kind === 'podcast' || kind === 'audiobook';
function count(tally: Tally | null | undefined, row: Observation, day: string) {
  // Rows arrive oldest first, so the first day seen is the first recorded day.
  tally ??= {
    events: 0,
    measured_ms: 0,
    measured_events: 0,
    days: new Set(),
    first_day: day,
    last_day: day,
  };
  tally.events++;
  tally.measured_ms += row.ms_played ?? 0;
  tally.measured_events += row.ms_played === null ? 0 : 1;
  tally.days.add(day);
  tally.last_day = day;
  return tally;
}
const publish = (tally: Tally): SpokenTally => ({
  events: tally.events,
  measured_ms: tally.measured_ms,
  measured_events: tally.measured_events,
  days: tally.days.size,
  first_day: tally.first_day,
  last_day: tally.last_day,
});
/** Most measured time, then recorded events, then identity key: stable on ties. */
const ranked = <T extends { key: string; events: number; measured_ms: number }>(
  a: T,
  b: T,
) =>
  b.measured_ms - a.measured_ms ||
  b.events - a.events ||
  (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/**
 * Podcasts and audiobooks from the counted selection. The Content filter is
 * replaced by "all" so both kinds share one period window, then music and
 * unidentified records are dropped here.
 */
export function createSpoken(analytics: Analytics) {
  // Spoken aggregates are collected once per selection key, then reused across
  // overview() and every episodes() show click and page turn.
  const collectedCache = new MemoryCache<Collected>(8 * 1024 * 1024, 8);
  function collect(filters: Filters): Collected {
    const data = analytics.exploreData({ ...filters, content: 'all' });
    const cached = collectedCache.get(data.key);
    if (cached) return cached;
    const sides: Record<SpokenKind, Side> = {
      podcast: {
        tally: null,
        shows: new Map(),
        episodes: new Set(),
        months: new Map(),
        rows: [],
      },
      audiobook: {
        tally: null,
        shows: new Map(),
        episodes: new Set(),
        months: new Map(),
        rows: [],
      },
    };
    for (const row of data.rows) {
      if (!isSpoken(row.content_type)) continue;
      const side = sides[row.content_type];
      const day = data.local(row.occurred_at).day;
      const identity = data.resolveArtist(row);
      const episodeKey = data.keyForTrack(row);
      side.tally = count(side.tally, row, day);
      side.episodes.add(episodeKey);
      side.rows.push(row);
      let show = side.shows.get(identity.key);
      if (!show) {
        show = {
          key: identity.key,
          name: identity.name,
          tally: count(null, row, day),
          episodes: new Map(),
        };
        side.shows.set(identity.key, show);
      } else count(show.tally, row, day);
      const episode = show.episodes.get(episodeKey);
      if (episode) count(episode.tally, row, day);
      else
        show.episodes.set(episodeKey, {
          key: episodeKey,
          title: row.title,
          tally: count(null, row, day),
        });
      const monthKey = day.slice(0, 7);
      let month = side.months.get(monthKey);
      if (!month) {
        month = {
          events: 0,
          measured_ms: 0,
          measured_events: 0,
          shows: new Map(),
        };
        side.months.set(monthKey, month);
      }
      const ms = row.ms_played ?? 0,
        measured = row.ms_played === null ? 0 : 1;
      month.events++;
      month.measured_ms += ms;
      month.measured_events += measured;
      const leader = month.shows.get(identity.key) ?? {
        key: identity.key,
        name: identity.name,
        events: 0,
        measured_ms: 0,
        measured_events: 0,
      };
      leader.events++;
      leader.measured_ms += ms;
      leader.measured_events += measured;
      month.shows.set(identity.key, leader);
    }
    const collected: Collected = {
      from: data.from,
      to: data.to,
      local: data.local,
      sides,
    };
    collectedCache.set(data.key, collected, estimateCollectedBytes(sides));
    return collected;
  }
  function side(
    kind: SpokenKind,
    source: Side,
    local: (timestamp: number) => { day: string },
  ): SpokenSide {
    const shows: SpokenShow[] = [...source.shows.values()]
      .map((show) => ({
        key: show.key,
        name: show.name,
        episodes: show.episodes.size,
        ...publish(show.tally),
      }))
      .sort(ranked);
    const months: SpokenMonth[] = [];
    if (source.tally)
      for (
        let month = source.tally.first_day.slice(0, 7);
        month <= source.tally.last_day.slice(0, 7);
        month = nextMonth(month)
      ) {
        const bucket = source.months.get(month);
        months.push({
          month,
          events: bucket?.events ?? 0,
          measured_ms: bucket?.measured_ms ?? 0,
          measured_events: bucket?.measured_events ?? 0,
          shows: bucket?.shows.size ?? 0,
          leader: bucket ? [...bucket.shows.values()].sort(ranked)[0] : null,
        });
      }
    return {
      kind,
      events: source.tally?.events ?? 0,
      measured_ms: source.tally?.measured_ms ?? 0,
      measured_events: source.tally?.measured_events ?? 0,
      days: source.tally?.days.size ?? 0,
      first_day: source.tally?.first_day ?? null,
      last_day: source.tally?.last_day ?? null,
      episodes: source.episodes.size,
      shows_total: shows.length,
      shows: shows.slice(0, SPOKEN_SHOW_LIMIT),
      months,
      recent: source.rows
        .slice(-SPOKEN_RECENT)
        .reverse()
        .map((row) => ({
          id: row.id,
          day: local(row.occurred_at).day,
          show: row.artist,
          title: row.title,
          ms_played: row.ms_played,
        })),
    };
  }
  return {
    overview(filters: Filters): SpokenReport {
      const { from, to, local, sides } = collect(filters);
      return {
        period: { from, to },
        minimum_ms: filters.minimum_ms,
        podcast: side('podcast', sides.podcast, local),
        audiobook: side('audiobook', sides.audiobook, local),
      };
    },
    episodes(
      filters: Filters,
      kind: SpokenKind,
      show: string,
      offset = 0,
      limit = SPOKEN_EPISODE_PAGE,
    ): SpokenEpisodes {
      const found = collect(filters).sides[kind].shows.get(show);
      let items: SpokenEpisode[];
      if (!found) {
        items = [];
      } else {
        if (!found.sortedEpisodes) {
          found.sortedEpisodes = [...found.episodes.values()]
            .map((episode) => ({
              key: episode.key,
              title: episode.title,
              ...publish(episode.tally),
            }))
            .sort(ranked);
        }
        items = found.sortedEpisodes;
      }
      return {
        kind,
        show,
        total: items.length,
        offset,
        limit,
        items: items.slice(offset, offset + limit),
      };
    },
  };
}

/** Bounds shared by the cache key and the route, so both reject the same input. */
export function spokenEpisodeParams(params: URLSearchParams) {
  const kind = params.get('kind') || '';
  if (!isSpoken(kind)) throw new Error('Invalid spoken content kind.');
  const show = params.get('show') || '';
  if (!show || show.length > 500 || show.includes('\0'))
    throw new Error('Invalid show.');
  const { offset, limit } = parsePagination(
    params,
    SPOKEN_EPISODE_PAGE,
    SPOKEN_EPISODE_PAGE_MAX,
  );
  return { kind, show, offset, limit };
}
