import type { ContentType } from '../shared/types';
import type { InsightEntity, ListeningPatterns } from '../shared/insights';

const identity = (entity: InsightEntity) =>
  JSON.stringify([entity.content_type, entity.key]);
const order = (a: InsightEntity, b: InsightEntity) =>
  a.name.localeCompare(b.name) || identity(a).localeCompare(identity(b));
const monthIndex = (month: string) =>
  Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

/** Collect during existing passes: no extra archive scan or event-pair expansion. */
export function createPatternCollector() {
  const artists = new Map<
    string,
    {
      entity: InsightEntity;
      count: number;
      hours: number[];
      days: Set<string>;
    }
  >();
  const types = new Map<
    ContentType,
    {
      days: Set<string>;
      hours: number[];
      count: number;
      months: Map<string, Map<string, number>>;
    }
  >();
  const loops = new Map<
    string,
    {
      home: InsightEntity;
      away: InsightEntity;
      count: number;
      days: Set<string>;
    }
  >();
  let lastLeft: InsightEntity | null = null;

  return {
    observe(
      type: ContentType,
      artist: InsightEntity | null,
      day: string,
      hour: number,
    ) {
      const group = types.get(type) ?? {
        days: new Set<string>(),
        hours: Array<number>(24).fill(0),
        count: 0,
        months: new Map<string, Map<string, number>>(),
      };
      group.days.add(day);
      types.set(type, group);
      if (!artist) return;
      group.count++;
      group.hours[hour]++;
      const key = identity(artist);
      const month = day.slice(0, 7);
      const shares = group.months.get(month) ?? new Map<string, number>();
      shares.set(key, (shares.get(key) ?? 0) + 1);
      group.months.set(month, shares);
      const item = artists.get(key) ?? {
        entity: artist,
        count: 0,
        hours: Array<number>(24).fill(0),
        days: new Set<string>(),
      };
      item.count++;
      item.hours[hour]++;
      item.days.add(day);
      artists.set(key, item);
    },
    // Call for every archive row; null breaks the chain at any ineligible edge.
    edge(left: InsightEntity | null, right: InsightEntity | null, day: string) {
      if (
        left &&
        right &&
        lastLeft &&
        identity(lastLeft) === identity(right) &&
        identity(left) !== identity(right)
      ) {
        const key = JSON.stringify([identity(right), identity(left)]);
        const item = loops.get(key) ?? {
          home: right,
          away: left,
          count: 0,
          days: new Set<string>(),
        };
        item.count++;
        item.days.add(day);
        loops.set(key, item);
      }
      lastLeft = left && right ? left : null;
    },
    finish(): ListeningPatterns {
      const ranked = [...artists.values()].sort(
        (a, b) => b.count - a.count || order(a.entity, b.entity),
      );
      const clocks = ranked
        .filter((a) => a.count >= 10)
        .slice(0, 12)
        .map((a) => {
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
        const candidates = ranked
          .filter((a) => a.entity.content_type === type && a.days.size >= 5)
          .slice(0, 40);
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
          const previousCount = [...previous.values()].reduce(
            (s, n) => s + n,
            0,
          );
          const currentCount = [...current.values()].reduce((s, n) => s + n, 0);
          if (previousCount < 20 || currentCount < 20) continue;
          const changes = [...new Set([...previous.keys(), ...current.keys()])]
            .map((key) => ({
              entity: artists.get(key)!.entity,
              change:
                ((current.get(key) ?? 0) / currentCount -
                  (previous.get(key) ?? 0) / previousCount) *
                100,
            }))
            .sort((a, b) => b.change - a.change || order(a.entity, b.entity));
          shifts.push({
            content_type: type,
            from,
            to,
            previous_events: previousCount,
            current_events: currentCount,
            distance: Math.min(
              100,
              changes.reduce((s, c) => s + Math.abs(c.change), 0) / 2,
            ),
            rising: changes[0].change > 0 ? changes[0] : null,
            fading: changes.at(-1)!.change < 0 ? changes.at(-1)! : null,
          });
        }
      }
      return {
        clocks,
        shared_days: shared
          .sort(
            (a, b) =>
              b.lift - a.lift ||
              b.shared_days - a.shared_days ||
              order(a.left, b.left) ||
              order(a.right, b.right),
          )
          .slice(0, 12),
        taste_shifts: shifts.sort(
          (a, b) =>
            a.to.localeCompare(b.to) ||
            a.content_type.localeCompare(b.content_type),
        ),
        boomerangs: [...loops.values()]
          .sort(
            (a, b) =>
              b.count - a.count ||
              b.days.size - a.days.size ||
              order(a.home, b.home) ||
              order(a.away, b.away),
          )
          .slice(0, 8)
          .map((a) => ({ ...a, days: a.days.size })),
      };
    },
  };
}
