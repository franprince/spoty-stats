import type {
  FavoriteMoment,
  FavoriteRank,
  FavoriteTimeline,
  StoryMedia,
} from './listening-stories';

export const favoriteKinds = ['artist', 'track'] as const;
export const favoriteMetrics = ['events', 'hours'] as const;
export type FavoriteKind = (typeof favoriteKinds)[number];
export type FavoriteMetric = (typeof favoriteMetrics)[number];

/** Days covered by one ranking window, ending on its weekly checkpoint. */
export const FAVORITE_WINDOW_DAYS = 28;
export const shiftDay = (day: string, days: number) =>
  new Date(Date.parse(day + 'T12:00:00Z') + days * 86400000)
    .toISOString()
    .slice(0, 10);

/** What never changes between windows. One identity may carry several names. */
export type FavoriteEntity = [
  key: string,
  name: string,
  first_recorded: string,
];
/** What one window recorded for one entity; the first value indexes `entities`. */
export type FavoriteRankFacts = [
  entity: number,
  events: number,
  measured_ms: number,
  active_days: number,
];
export interface FavoriteWindowFacts {
  to: string;
  events: number;
  measured_events: number;
  measured_ms: number;
  active_days: number;
  supported: boolean;
  /** Ranking order. Ranks and shares follow from these and the window totals. */
  ranks: FavoriteRankFacts[];
  /** Only when more identities share the lead than `ranks` lists. */
  leaders?: string[];
}
/**
 * One favorites timeline as sent: a 28-day ranking at weekly checkpoints for one
 * kind and one measure. `expandFavoriteTimeline` restores the full timeline.
 */
export interface FavoriteTimelinePart {
  kind: FavoriteKind;
  metric: FavoriteMetric;
  entities: FavoriteEntity[];
  windows: FavoriteWindowFacts[];
  moments: FavoriteMoment[];
  /** Saved artwork keyed `${kind}:${key}`. A null image means unavailable. */
  media: Record<string, StoryMedia>;
}

/** Shares display to 0.1%; four decimals keep that exact. */
const share = (part: number, whole: number) =>
  Math.round((whole ? part / whole : 0) * 10000) / 10000;

export function compactFavoriteTimeline(
  timeline: FavoriteTimeline,
  media: Record<string, StoryMedia>,
): FavoriteTimelinePart {
  const indexes = new Map<string, number>();
  const entities: FavoriteEntity[] = [];
  const windows = timeline.windows.map((window): FavoriteWindowFacts => {
    const ranks = window.ranks.map((rank): FavoriteRankFacts => {
      const identity = rank.key + '\u0000' + rank.name;
      let index = indexes.get(identity);
      if (index === undefined) {
        index = entities.length;
        indexes.set(identity, index);
        entities.push([rank.key, rank.name, rank.first_recorded]);
      }
      return [index, rank.events, rank.measured_ms, rank.active_days];
    });
    const listed = window.ranks
      .filter((rank) => rank.rank === 1)
      .map((rank) => rank.key);
    const derivable =
      listed.length === window.leaders.length &&
      listed.every((key, index) => key === window.leaders[index]);
    return {
      to: window.to,
      events: window.events,
      measured_events: window.measured_events,
      measured_ms: window.measured_ms,
      active_days: window.active_days,
      supported: window.supported,
      ranks,
      ...(derivable ? {} : { leaders: window.leaders }),
    };
  });
  return {
    kind: timeline.kind,
    metric: timeline.metric,
    entities,
    windows,
    moments: timeline.moments,
    media,
  };
}

export function expandFavoriteTimeline(
  part: FavoriteTimelinePart,
): FavoriteTimeline {
  const hours = part.metric === 'hours';
  return {
    kind: part.kind,
    metric: part.metric,
    windows: part.windows.map((window) => {
      let previous = -1,
        position = 0;
      const ranks = window.ranks.map(
        ([entity, events, measured_ms, active_days], index): FavoriteRank => {
          const [key, name, first_recorded] = part.entities[entity];
          // Equal values share a rank, exactly as the ranking assigned them.
          const score = hours ? measured_ms : events;
          if (score !== previous) position = index + 1;
          previous = score;
          return {
            key,
            name,
            events,
            measured_ms,
            share: share(events, window.events),
            time_share: share(measured_ms, window.measured_ms),
            rank: position,
            first_recorded,
            active_days,
          };
        },
      );
      return {
        from: shiftDay(window.to, 1 - FAVORITE_WINDOW_DAYS),
        to: window.to,
        events: window.events,
        measured_events: window.measured_events,
        measured_ms: window.measured_ms,
        active_days: window.active_days,
        supported: window.supported,
        ranks,
        leaders:
          window.leaders ??
          ranks.filter((rank) => rank.rank === 1).map((rank) => rank.key),
      };
    }),
    moments: part.moments,
  };
}
