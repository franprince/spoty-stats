import type {
  FavoriteTimeline,
  FavoriteWindow,
  FavoriteMoment,
  FavoriteRank,
} from '../shared/listening-stories';
import {
  FAVORITE_WINDOW_DAYS,
  favoriteKinds,
  favoriteMetrics,
  shiftDay as shift,
  type FavoriteKind,
  type FavoriteMetric,
} from '../shared/listening-stories-favorites';
export interface StoryEvent {
  day: string;
  artist_key: string;
  artist_name: string;
  track_key: string;
  track_name: string;
  ms: number;
  measured: boolean;
}
const TOP_RANKS = 12;
const MAX_LEADERS = 50;

interface PopulationEntry {
  key: string;
  name: string;
  events: number;
  ms: number;
  days: Map<string, number>;
}

function insertLeader(leaders: string[], key: string) {
  if (
    leaders.length === MAX_LEADERS &&
    leaders[MAX_LEADERS - 1].localeCompare(key) <= 0
  ) {
    return;
  }
  let pos = leaders.length < MAX_LEADERS ? leaders.length : MAX_LEADERS - 1;
  while (pos > 0 && leaders[pos - 1].localeCompare(key) > 0) pos--;
  if (leaders.length < MAX_LEADERS) leaders.push(key);
  for (let j = leaders.length - 1; j > pos; j--) leaders[j] = leaders[j - 1];
  leaders[pos] = key;
}

function selectTop(population: Iterable<PopulationEntry>, hours: boolean) {
  const top: PopulationEntry[] = [];
  const leaders: string[] = [];
  let topScore = -1;
  let minScore = -1;
  for (const v of population) {
    if (hours && v.ms <= 0) continue;
    const score = hours ? v.ms : v.events;
    if (score < minScore) continue;
    if (score > topScore) {
      topScore = score;
      leaders.length = 0;
      leaders.push(v.key);
    } else if (score === topScore) {
      insertLeader(leaders, v.key);
    }
    if (
      top.length === TOP_RANKS &&
      score === minScore &&
      top[TOP_RANKS - 1].key.localeCompare(v.key) <= 0
    ) {
      continue;
    }
    let pos = top.length < TOP_RANKS ? top.length : TOP_RANKS - 1;
    while (pos > 0) {
      const prev = top[pos - 1];
      const prevScore = hours ? prev.ms : prev.events;
      if (
        prevScore > score ||
        (prevScore === score && prev.key.localeCompare(v.key) <= 0)
      ) {
        break;
      }
      pos--;
    }
    if (top.length < TOP_RANKS) top.push(v);
    for (let j = top.length - 1; j > pos; j--) top[j] = top[j - 1];
    top[pos] = v;
    if (top.length === TOP_RANKS) {
      const last = top[TOP_RANKS - 1];
      minScore = hours ? last.ms : last.events;
    }
  }
  return { top, leaders };
}

const days = (a: string, b: string) =>
  (Date.parse(b) - Date.parse(a)) / 86400000;
/** Every kind and measure, or only the one timeline named by `only`. */
export function favoriteTimelines(
  events: StoryEvent[],
  firstRecorded: Map<string, string>,
  only?: { kind: FavoriteKind; metric: FavoriteMetric },
): FavoriteTimeline[] {
  const kinds = only ? [only.kind] : favoriteKinds;
  const metrics = only ? [only.metric] : favoriteMetrics;
  if (!events.length)
    return kinds.flatMap((kind) =>
      metrics.map((metric): FavoriteTimeline => ({
        kind,
        metric,
        windows: [],
        moments: [],
      })),
    );
  const first = events[0].day,
    last = events.at(-1)!.day;
  return kinds.flatMap((kind) => {
    const timelines = metrics.map((metric): FavoriteTimeline => ({
      kind,
      metric,
      windows: [],
      moments: [],
    }));
    const population = new Map<string, PopulationEntry>();
    const active = new Map<string, number>();
    let left = 0,
      right = 0,
      total = 0,
      ms = 0,
      measured = 0;
    function update(e: StoryEvent, d: number) {
      const key = kind === 'artist' ? e.artist_key : e.track_key,
        name = kind === 'artist' ? e.artist_name : e.track_name;
      const v = population.get(key) ?? {
        key,
        name,
        events: 0,
        ms: 0,
        days: new Map<string, number>(),
      };
      v.events += d;
      v.ms += e.ms * d;
      const count = (v.days.get(e.day) ?? 0) + d;
      if (count) v.days.set(e.day, count);
      else v.days.delete(e.day);
      if (v.events) population.set(key, v);
      else population.delete(key);
      total += d;
      ms += e.ms * d;
      measured += e.measured ? d : 0;
      const daily = (active.get(e.day) ?? 0) + d;
      if (daily) active.set(e.day, daily);
      else active.delete(e.day);
    }
    const ends: string[] = [];
    for (let day = first; day <= last; day = shift(day, 7)) ends.push(day);

    for (const to of ends) {
      const from = shift(to, 1 - FAVORITE_WINDOW_DAYS);
      while (right < events.length && events[right].day <= to)
        update(events[right++], 1);
      while (left < right && events[left].day < from)
        update(events[left++], -1);
      for (const timeline of timelines) {
        const hours = timeline.metric === 'hours';
        const { top, leaders } = selectTop(population.values(), hours);
        let previous = -1,
          rank = 0;
        const ranks: FavoriteRank[] = [];
        for (let i = 0; i < top.length; i++) {
          const v = top[i],
            score = hours ? v.ms : v.events;
          if (score !== previous) rank = i + 1;
          previous = score;
          ranks.push({
            key: v.key,
            name: v.name,
            events: v.events,
            measured_ms: v.ms,
            share: total ? v.events / total : 0,
            time_share: ms ? v.ms / ms : 0,
            rank,
            first_recorded: firstRecorded.get(kind + ':' + v.key) ?? first,
            active_days: v.days.size,
          });
        }
        timeline.windows.push({
          from,
          to,
          events: total,
          measured_events: measured,
          measured_ms: ms,
          active_days: active.size,
          supported:
            from >= first &&
            total >= 20 &&
            active.size >= 5 &&
            (!hours || measured / total >= 0.8),
          ranks,
          leaders,
        });
      }
    }
    for (const timeline of timelines) {
      const windows = timeline.windows,
        moments: FavoriteMoment[] = [];
      const formerLeaders = new Set<string>();
      let exchanges = 0,
        lastPair = '';
      const emit = (
        w: FavoriteWindow,
        type: FavoriteMoment['type'],
        keys: string[],
        previous: string[],
        evidence: string,
        follow = 'Future persistence is unknown.',
      ) =>
        moments.push({
          id: `${kind}:${timeline.metric}:${w.to}:${type}`,
          day: w.to,
          type,
          keys,
          previous_leaders: previous,
          evidence,
          follow_up: follow,
        });
      for (let i = 1; i < windows.length; i++) {
        const w = windows[i],
          prev = windows[i - 1];
        if (!w.supported || !prev.supported) {
          exchanges = 0;
          lastPair = '';
          continue;
        }
        const newly = w.leaders.filter((k) => !prev.leaders.includes(k));
        if (newly.length) {
          emit(
            w,
            'new number one',
            newly,
            prev.leaders,
            `Co-leaders are preserved. Ranking covers ${w.from} to ${w.to}: ${w.events} counted events on ${w.active_days} days.`,
          );
          for (const key of newly) {
            const r = w.ranks.find((v) => v.key === key);
            if (!r) continue;
            if (
              days(r.first_recorded, w.to) <= 28 &&
              r.events >= 10 &&
              r.active_days >= 5
            )
              emit(
                w,
                'instant obsession',
                [key],
                prev.leaders,
                `${r.events} events on ${r.active_days} days; first recorded ${r.first_recorded}, within 28 days of this lead.`,
              );
            // A comeback requires a former lead and three non-overlapping adequate
            // windows in which the artist/track was outside the displayed top ranks.
            if (
              formerLeaders.has(key) &&
              i >= 12 &&
              windows.slice(i - 12, i + 1).every((a) => a.supported) &&
              [4, 8, 12].every(
                (n) =>
                  windows[i - n].supported &&
                  !windows[i - n].ranks.some((v) => v.key === key),
              )
            )
              emit(
                w,
                'comeback favorite',
                [key],
                prev.leaders,
                'Previously led; outside the displayed top 12 in three supported, non-overlapping 28-day windows before returning.',
              );
            if (days(r.first_recorded, w.to) >= 180 && i >= 12) {
              const prior = [12, 8, 4, 0].map((n) => windows[i - n]);
              const shares = prior.map(
                (a) =>
                  a.ranks.find((v) => v.key === key)?.[
                    timeline.metric === 'events' ? 'share' : 'time_share'
                  ],
              );
              if (
                windows.slice(i - 12, i + 1).every((a) => a.supported) &&
                prior.every((a) => a.supported) &&
                shares.every(
                  (s, j) => s !== undefined && (j === 0 || s > shares[j - 1]!),
                )
              )
                emit(
                  w,
                  'slow burn',
                  [key],
                  prev.leaders,
                  'First recorded at least 180 days ago; listening share rose across four supported non-overlapping 28-day windows.',
                );
            }
          }
          if (w.leaders.length === 1 && prev.leaders.length === 1) {
            const pair = [w.leaders[0], prev.leaders[0]].sort().join('|');
            exchanges = pair === lastPair ? exchanges + 1 : 1;
            lastPair = pair;
            if (exchanges === 3)
              emit(
                w,
                'rivalry',
                [w.leaders[0], prev.leaders[0]],
                prev.leaders,
                'These two entities exchanged sole leadership three times across consecutive supported checkpoints; rolling windows overlap.',
              );
          }
        }
        // Lasting evidence uses 4-week spacing and also requires every intervening
        // checkpoint to be adequate, so sparse gaps cannot be bridged.
        if (
          i >= 12 &&
          windows.slice(i - 12, i + 1).every((a) => a.supported) &&
          w.leaders.length === 1
        ) {
          const key = w.leaders[0];
          if (
            [4, 8, 12].every(
              (n) =>
                windows[i - n].leaders.length === 1 &&
                windows[i - n].leaders[0] === key,
            ) &&
            windows
              .slice(i - 12, i + 1)
              .every((a) => a.leaders.length === 1 && a.leaders[0] === key) &&
            !moments.some(
              (m) =>
                m.type === 'long reign' &&
                m.keys[0] === key &&
                days(m.day, w.to) < 84,
            )
          )
            emit(
              w,
              'long reign',
              [key],
              prev.leaders,
              'Sole leader throughout 13 weekly checkpoints, including four non-overlapping 28-day windows.',
              `Observed through ${w.to}; future persistence is unknown.`,
            );
        }
        if (i >= 12) {
          const peak = windows[i - 12];
          if (peak.supported && peak.leaders.length === 1) {
            const key = peak.leaders[0],
              p = peak.ranks.find((v) => v.key === key);
            const metric =
              timeline.metric === 'events' ? 'share' : 'time_share';
            const later = [8, 4, 0].map((n) => windows[i - n]);
            if (
              p &&
              p[metric] >= 0.3 &&
              windows.slice(i - 12, i + 1).every((a) => a.supported) &&
              later.every((a) => a.supported) &&
              later.every(
                (a) =>
                  (a.ranks.find((v) => v.key === key)?.[metric] ??
                    (a.ranks.length < 12
                      ? 0
                      : (a.ranks.at(-1)?.[metric] ?? 0))) <=
                  p[metric] * 0.25,
              )
            )
              emit(
                w,
                'passing phase',
                [key],
                [],
                `Led on ${peak.to} with ${(p[metric] * 100).toFixed(1)}% share; three non-overlapping later windows each show at most a quarter of that share.`,
                `Decline supported through ${w.to}.`,
              );
          }
        }
        for (const k of prev.leaders) formerLeaders.add(k);
      }
      timeline.moments = moments.slice(-60);
    }
    // Shares display to 0.1%; full-precision floats tripled this payload. Round
    // only after moments, which compare exact shares.
    for (const timeline of timelines)
      for (const window of timeline.windows)
        for (const rank of window.ranks) {
          rank.share = Math.round(rank.share * 10000) / 10000;
          rank.time_share = Math.round(rank.time_share * 10000) / 10000;
        }
    return timelines;
  });
}
