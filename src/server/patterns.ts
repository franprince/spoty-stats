import type { ContentType } from '../shared/types';
import type { InsightEntity, ListeningPatterns } from '../shared/insights';
import { topK } from './top-k';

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

export interface PairDayTable {
  readonly size: number;
  readonly firstIds: number[];
  readonly secondIds: number[];
  readonly counts: number[];
  record(
    pairKey: number,
    firstId: number,
    secondId: number,
    day: string,
    firstVariant: InsightEntity | null,
    secondVariant: InsightEntity | null,
  ): void;
  distinctDays(index: number): number;
  firstVariant(index: number): InsightEntity | undefined;
  secondVariant(index: number): InsightEntity | undefined;
}

export function createPairDayTable(): PairDayTable {
  const indexByPairKey = new Map<number, number>();
  const firstIds: number[] = [];
  const secondIds: number[] = [];
  const counts: number[] = [];
  const dayCounts: number[] = [];
  const lastDays: string[] = [];
  const prevDays: string[] = [];
  let daysOverflow: Map<number, Set<string>> | null = null;
  let firstVariants: Map<number, InsightEntity> | null = null;
  let secondVariants: Map<number, InsightEntity> | null = null;

  return {
    get size() {
      return counts.length;
    },
    firstIds,
    secondIds,
    counts,
    record(pairKey, firstId, secondId, day, firstVariant, secondVariant) {
      const idx = indexByPairKey.get(pairKey);
      if (idx !== undefined) {
        counts[idx]++;
        const overflow = daysOverflow?.get(idx);
        if (overflow) {
          overflow.add(day);
          return;
        }
        const prevLast = lastDays[idx];
        if (day === prevLast) return;
        if (day > prevLast) {
          prevDays[idx] = prevLast;
          lastDays[idx] = day;
          dayCounts[idx]++;
          return;
        }
        const set = new Set<string>();
        const prev = prevDays[idx];
        if (prev) set.add(prev);
        set.add(prevLast);
        dayCounts[idx] -= set.size;
        set.add(day);
        if (!daysOverflow) daysOverflow = new Map();
        daysOverflow.set(idx, set);
        return;
      }
      const nextIdx = counts.length;
      indexByPairKey.set(pairKey, nextIdx);
      firstIds.push(firstId);
      secondIds.push(secondId);
      counts.push(1);
      dayCounts.push(1);
      lastDays.push(day);
      prevDays.push('');
      if (firstVariant) {
        if (!firstVariants) firstVariants = new Map();
        firstVariants.set(nextIdx, firstVariant);
      }
      if (secondVariant) {
        if (!secondVariants) secondVariants = new Map();
        secondVariants.set(nextIdx, secondVariant);
      }
    },
    distinctDays(index: number) {
      const overflow = daysOverflow?.get(index);
      return overflow ? dayCounts[index] + overflow.size : dayCounts[index];
    },
    firstVariant(index: number) {
      return firstVariants?.get(index);
    },
    secondVariant(index: number) {
      return secondVariants?.get(index);
    },
  };
}

export function topKIndices(
  count: number,
  limit: number,
  compare: (a: number, b: number) => number,
): number[] {
  const k = Math.floor(limit);
  if (!(k > 0)) return [];
  const best: number[] = [];
  for (let idx = 0; idx < count; idx++) {
    let i = best.length;
    if (i === k) {
      if (!(compare(idx, best[k - 1]) < 0)) continue;
      i = k - 1;
    }
    while (i > 0 && compare(idx, best[i - 1]) < 0) {
      best[i] = best[i - 1];
      i--;
    }
    best[i] = idx;
  }
  return best;
}

export interface PatternCollectorOptions {
  sharedMonths?: ReadonlyMap<
    ContentType,
    ReadonlyMap<string, Map<number, number>>
  >;
}

interface ArtistPatternState {
  entity: InsightEntity;
  count: number;
  packedHours: number;
  hours: number[] | null;
  d0: string;
  d1: string;
  d2: string;
  d3: string;
  dayCount: number;
  days: Set<string> | null;
  lastDay: string;
}

/** Collect during existing passes: no extra archive scan or event-pair expansion. */
export function createPatternCollector(options?: PatternCollectorOptions) {
  const sharedMonths = options?.sharedMonths ?? null;
  const artists = new Map<number, ArtistPatternState>();
  const types = new Map<
    ContentType,
    {
      days: Set<string>;
      lastDay: string;
      hours: number[];
      count: number;
      months: Map<string, Map<number, number>> | null;
      lastMonth: string;
      lastMonthShares: Map<number, number> | null;
    }
  >();
  const loops = createPairDayTable();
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
  let lastType: ContentType | null = null;
  let lastGroup: {
    days: Set<string>;
    lastDay: string;
    hours: number[];
    count: number;
    months: Map<string, Map<number, number>> | null;
    lastMonth: string;
    lastMonthShares: Map<number, number> | null;
  } | null = null;

  return {
    observe(
      type: ContentType,
      artist: InsightEntity | null,
      day: string,
      hour: number,
      artistId?: number,
    ) {
      let group = type === lastType ? lastGroup : types.get(type);
      if (!group) {
        group = {
          days: new Set<string>(),
          lastDay: '',
          hours: Array<number>(24).fill(0),
          count: 0,
          months: sharedMonths ? null : new Map<string, Map<number, number>>(),
          lastMonth: '',
          lastMonthShares: null,
        };
        types.set(type, group);
      }
      lastType = type;
      lastGroup = group;
      if (day !== group.lastDay) {
        group.days.add(day);
        group.lastDay = day;
      }
      if (!artist) return;
      group.count++;
      group.hours[hour]++;
      const id = artistId !== undefined ? artistId : resolveFallbackId(artist);
      if (group.months) {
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
      }
      const item = artists.get(id);
      if (!item) {
        artists.set(id, {
          entity: artist,
          count: 1,
          packedHours: hour,
          hours: null,
          d0: day,
          d1: '',
          d2: '',
          d3: '',
          dayCount: 1,
          days: null,
          lastDay: day,
        });
        return;
      }
      const nextCount = item.count + 1;
      item.count = nextCount;
      if (item.hours) {
        item.hours[hour]++;
      } else if (nextCount < 10) {
        item.packedHours = item.packedHours * 32 + hour;
      } else {
        const hours = Array<number>(24).fill(0);
        let packed = item.packedHours;
        for (let k = 0; k < 9; k++) {
          hours[packed % 32]++;
          packed = Math.floor(packed / 32);
        }
        hours[hour]++;
        item.hours = hours;
      }
      if (day !== item.lastDay) {
        item.lastDay = day;
        if (item.days) {
          item.days.add(day);
        } else if (
          day !== item.d0 &&
          day !== item.d1 &&
          day !== item.d2 &&
          day !== item.d3
        ) {
          if (item.dayCount === 1) {
            item.d1 = day;
            item.dayCount = 2;
          } else if (item.dayCount === 2) {
            item.d2 = day;
            item.dayCount = 3;
          } else if (item.dayCount === 3) {
            item.d3 = day;
            item.dayCount = 4;
          } else {
            const set = new Set<string>();
            set.add(item.d0);
            set.add(item.d1);
            set.add(item.d2);
            set.add(item.d3);
            set.add(day);
            item.days = set;
          }
        }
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
          const homeVariant = artists.get(rid)?.entity === right ? null : right;
          const awayVariant = artists.get(lid)?.entity === left ? null : left;
          loops.record(key, rid, lid, day, homeVariant, awayVariant);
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
        artists.values(),
        12,
        artistOrder,
        (a) => a.hours !== null,
      ).map((a) => {
        const baseline = types.get(a.entity.content_type)!;
        const hours = a.hours!;
        const peak = hours.indexOf(Math.max(...hours));
        return {
          entity: a.entity,
          count: a.count,
          hours,
          baseline_hours: baseline.hours,
          baseline_count: baseline.count,
          peak_hour: peak,
          peak_lift:
            hours[peak] / a.count / (baseline.hours[peak] / baseline.count),
        };
      });
      const shared: ListeningPatterns['shared_days'] = [];
      const shifts: ListeningPatterns['taste_shifts'] = [];
      for (const [type, baseline] of types) {
        const candidates = topK(
          artists.values(),
          40,
          artistOrder,
          (a) => a.entity.content_type === type && a.days !== null,
        );
        for (let i = 0; i < candidates.length; i++) {
          for (let j = i + 1; j < candidates.length; j++) {
            const [a, b] = [candidates[i], candidates[j]].sort((x, y) =>
              order(x.entity, y.entity),
            );
            const aDays = a.days!;
            const bDays = b.days!;
            const [small, large] =
              aDays.size < bDays.size ? [aDays, bDays] : [bDays, aDays];
            let overlap = 0;
            for (const day of small) if (large.has(day)) overlap++;
            const expected = (aDays.size * bDays.size) / baseline.days.size;
            if (overlap >= 3 && overlap > expected)
              shared.push({
                left: a.entity,
                right: b.entity,
                left_days: aDays.size,
                right_days: bDays.size,
                shared_days: overlap,
                total_days: baseline.days.size,
                expected_days: expected,
                lift: overlap / expected,
              });
          }
        }
        const typeMonths = sharedMonths
          ? sharedMonths.get(type)
          : baseline.months;
        if (!typeMonths) continue;
        const months = [...typeMonths.entries()].sort(([a], [b]) =>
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
      const resolveLoopHome = (idx: number) =>
        loops.firstVariant(idx) ?? artists.get(loops.firstIds[idx])!.entity;
      const resolveLoopAway = (idx: number) =>
        loops.secondVariant(idx) ?? artists.get(loops.secondIds[idx])!.entity;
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
        boomerangs: topKIndices(
          loops.size,
          8,
          (a, b) =>
            loops.counts[b] - loops.counts[a] ||
            loops.distinctDays(b) - loops.distinctDays(a) ||
            order(resolveLoopHome(a), resolveLoopHome(b)) ||
            order(resolveLoopAway(a), resolveLoopAway(b)),
        ).map((idx) => ({
          home: resolveLoopHome(idx),
          away: resolveLoopAway(idx),
          count: loops.counts[idx],
          days: loops.distinctDays(idx),
        })),
      };
    },
  };
}
