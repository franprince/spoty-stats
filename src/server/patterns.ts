import type { ContentType } from '../shared/types';
import type { InsightEntity, ListeningPatterns } from '../shared/insights';

const identity = (entity: InsightEntity) =>
  `${entity.content_type}\0${entity.key}`;
const order = (a: InsightEntity, b: InsightEntity) =>
  a.name.localeCompare(b.name) || identity(a).localeCompare(identity(b));
const monthIndex = (month: string) =>
  Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

export interface DayTracker {
  dayCount: number;
  lastDay: string;
  prevDay: string;
  days?: Set<string>;
}

export function recordDay(tracker: DayTracker, day: string) {
  if (tracker.days) {
    tracker.days.add(day);
    return;
  }
  if (day === tracker.lastDay) return;
  if (day > tracker.lastDay) {
    tracker.prevDay = tracker.lastDay;
    tracker.lastDay = day;
    tracker.dayCount++;
    return;
  }
  const set = new Set<string>();
  if (tracker.prevDay) set.add(tracker.prevDay);
  set.add(tracker.lastDay);
  tracker.dayCount -= set.size;
  set.add(day);
  tracker.days = set;
}

export const distinctDays = (tracker: DayTracker) =>
  tracker.days ? tracker.dayCount + tracker.days.size : tracker.dayCount;

export function topK<T>(
  items: Iterable<T>,
  limit: number,
  compare: (a: T, b: T) => number,
): T[] {
  const best: T[] = [];
  for (const item of items) {
    if (best.length < limit) {
      let i = best.length;
      while (i > 0 && compare(item, best[i - 1]) < 0) {
        best[i] = best[i - 1];
        i--;
      }
      best[i] = item;
    } else if (compare(item, best[limit - 1]) < 0) {
      let i = limit - 1;
      while (i > 0 && compare(item, best[i - 1]) < 0) {
        best[i] = best[i - 1];
        i--;
      }
      best[i] = item;
    }
  }
  return best;
}

/** Collect during existing passes: no extra archive scan or event-pair expansion. */
export function createPatternCollector() {
  const artists = new Map<
    number,
    {
      entity: InsightEntity;
      count: number;
      hours: number[];
      days: Set<string>;
      lastDay: string;
    }
  >();
  const types = new Map<
    ContentType,
    {
      days: Set<string>;
      lastDay: string;
      hours: number[];
      count: number;
      months: Map<string, Map<number, number>>;
      lastMonth: string;
      lastMonthShares: Map<number, number> | null;
    }
  >();
  const loops = new Map<
    number,
    DayTracker & {
      home: InsightEntity;
      away: InsightEntity;
      count: number;
    }
  >();
  let fallbackIds: Map<string, number> | null = null;
  let nextFallbackId = 1;
  const resolveFallbackId = (entity: InsightEntity): number => {
    if (!fallbackIds) fallbackIds = new Map();
    const key = identity(entity);
    let id = fallbackIds.get(key);
    if (id === undefined) {
      id = nextFallbackId++;
      fallbackIds.set(key, id);
    }
    return id;
  };
  let lastLeft: InsightEntity | null = null;
  let lastLeftId = 0;

  return {
    observe(
      type: ContentType,
      artist: InsightEntity | null,
      day: string,
      hour: number,
      artistId?: number,
    ) {
      let group = types.get(type);
      if (!group) {
        group = {
          days: new Set<string>(),
          lastDay: '',
          hours: Array<number>(24).fill(0),
          count: 0,
          months: new Map<string, Map<number, number>>(),
          lastMonth: '',
          lastMonthShares: null,
        };
        types.set(type, group);
      }
      if (day !== group.lastDay) {
        group.days.add(day);
        group.lastDay = day;
      }
      if (!artist) return;
      group.count++;
      group.hours[hour]++;
      const id = artistId !== undefined ? artistId : resolveFallbackId(artist);
      let shares = group.lastMonthShares;
      if (!shares || !day.startsWith(group.lastMonth)) {
        const month = day.slice(0, 7);
        shares = group.months.get(month) ?? null;
        if (!shares) {
          shares = new Map<number, number>();
          group.months.set(month, shares);
        }
        group.lastMonth = month;
        group.lastMonthShares = shares;
      }
      shares.set(id, (shares.get(id) ?? 0) + 1);
      let item = artists.get(id);
      if (!item) {
        item = {
          entity: artist,
          count: 0,
          hours: Array<number>(24).fill(0),
          days: new Set<string>(),
          lastDay: '',
        };
        artists.set(id, item);
      }
      item.count++;
      item.hours[hour]++;
      if (day !== item.lastDay) {
        item.days.add(day);
        item.lastDay = day;
      }
    },
    // Call for every archive row; null breaks the chain at any ineligible edge.
    edge(
      left: InsightEntity | null,
      right: InsightEntity | null,
      day: string,
      leftId?: number,
      rightId?: number,
    ) {
      if (left && right) {
        const lid = leftId !== undefined ? leftId : resolveFallbackId(left);
        const rid = rightId !== undefined ? rightId : resolveFallbackId(right);
        if (lastLeft && lastLeftId === rid && lid !== rid) {
          const key = rid * 0x1000000 + lid;
          const item = loops.get(key);
          if (item) {
            item.count++;
            recordDay(item, day);
          } else {
            loops.set(key, {
              home: right,
              away: left,
              count: 1,
              dayCount: 1,
              lastDay: day,
              prevDay: '',
            });
          }
        }
        lastLeft = left;
        lastLeftId = lid;
      } else {
        lastLeft = null;
        lastLeftId = 0;
      }
    },
    finish(): ListeningPatterns {
      const artistOrder = (
        a: { entity: InsightEntity; count: number },
        b: { entity: InsightEntity; count: number },
      ) => b.count - a.count || order(a.entity, b.entity);
      const clocks = topK(
        (function* () {
          for (const a of artists.values()) {
            if (a.count >= 10) yield a;
          }
        })(),
        12,
        artistOrder,
      ).map((a) => {
        const baseline = types.get(a.entity.content_type)!;
        const peak = a.hours.indexOf(Math.max(...a.hours));
        return {
          entity: a.entity,
          count: a.count,
          hours: a.hours,
          baseline_hours: baseline.hours,
          baseline_count: baseline.count,
          peak_hour: peak,
          peak_lift:
            a.hours[peak] / a.count / (baseline.hours[peak] / baseline.count),
        };
      });
      const shared: ListeningPatterns['shared_days'] = [];
      const shifts: ListeningPatterns['taste_shifts'] = [];
      for (const [type, baseline] of types) {
        const candidates = topK(
          (function* () {
            for (const a of artists.values()) {
              if (a.entity.content_type === type && a.days.size >= 5) yield a;
            }
          })(),
          40,
          artistOrder,
        );
        for (let i = 0; i < candidates.length; i++) {
          for (let j = i + 1; j < candidates.length; j++) {
            const [a, b] = [candidates[i], candidates[j]].sort((x, y) =>
              order(x.entity, y.entity),
            );
            const [small, large] =
              a.days.size < b.days.size ? [a.days, b.days] : [b.days, a.days];
            let overlap = 0;
            for (const day of small) if (large.has(day)) overlap++;
            const expected = (a.days.size * b.days.size) / baseline.days.size;
            if (overlap >= 3 && overlap > expected)
              shared.push({
                left: a.entity,
                right: b.entity,
                left_days: a.days.size,
                right_days: b.days.size,
                shared_days: overlap,
                total_days: baseline.days.size,
                expected_days: expected,
                lift: overlap / expected,
              });
          }
        }
        const months = [...baseline.months.entries()].sort(([a], [b]) =>
          a.localeCompare(b),
        );
        for (let i = 1; i < months.length; i++) {
          const [from, previous] = months[i - 1];
          const [to, current] = months[i];
          if (monthIndex(to) - monthIndex(from) !== 1) continue;
          let previousCount = 0;
          for (const n of previous.values()) previousCount += n;
          let currentCount = 0;
          for (const n of current.values()) currentCount += n;
          if (previousCount < 20 || currentCount < 20) continue;
          // Summed in main's order (largest change first): float addition
          // depends on order, and the result picks the biggest shift.
          const changes: number[] = [];
          let risingEntity: InsightEntity | null = null;
          let risingChange = 0;
          let fadingEntity: InsightEntity | null = null;
          let fadingChange = 0;
          for (const [id, prevCount] of previous) {
            const currCount = current.get(id) ?? 0;
            const change =
              (currCount / currentCount - prevCount / previousCount) * 100;
            changes.push(change);
            if (change > 0) {
              if (change > risingChange) {
                risingChange = change;
                risingEntity = artists.get(id)!.entity;
              } else if (change === risingChange) {
                const entity = artists.get(id)!.entity;
                if (order(entity, risingEntity!) < 0) risingEntity = entity;
              }
            } else if (change < 0) {
              if (change < fadingChange) {
                fadingChange = change;
                fadingEntity = artists.get(id)!.entity;
              } else if (change === fadingChange) {
                const entity = artists.get(id)!.entity;
                if (order(entity, fadingEntity!) > 0) fadingEntity = entity;
              }
            }
          }
          for (const [id, currCount] of current) {
            if (previous.has(id)) continue;
            const change = (currCount / currentCount) * 100;
            changes.push(change);
            if (change > risingChange) {
              risingChange = change;
              risingEntity = artists.get(id)!.entity;
            } else if (change === risingChange) {
              const entity = artists.get(id)!.entity;
              if (order(entity, risingEntity!) < 0) risingEntity = entity;
            }
          }
          shifts.push({
            content_type: type,
            from,
            to,
            previous_events: previousCount,
            current_events: currentCount,
            distance: Math.min(
              100,
              changes
                .sort((a, b) => b - a)
                .reduce((sum, change) => sum + Math.abs(change), 0) / 2,
            ),
            rising: risingEntity
              ? { entity: risingEntity, change: risingChange }
              : null,
            fading: fadingEntity
              ? { entity: fadingEntity, change: fadingChange }
              : null,
          });
        }
      }
      return {
        clocks,
        shared_days: topK(
          shared,
          12,
          (a, b) =>
            b.lift - a.lift ||
            b.shared_days - a.shared_days ||
            order(a.left, b.left) ||
            order(a.right, b.right),
        ),
        taste_shifts: shifts.sort(
          (a, b) =>
            a.to.localeCompare(b.to) ||
            a.content_type.localeCompare(b.content_type),
        ),
        boomerangs: topK(
          loops.values(),
          8,
          (a, b) =>
            b.count - a.count ||
            distinctDays(b) - distinctDays(a) ||
            order(a.home, b.home) ||
            order(a.away, b.away),
        ).map((a) => ({
          home: a.home,
          away: a.away,
          count: a.count,
          days: distinctDays(a),
        })),
      };
    },
  };
}
