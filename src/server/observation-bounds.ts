import type { Observation } from '../shared/types';

export function lowerBound(
  rows: readonly Pick<Observation, 'occurred_at'>[],
  target: number,
): number {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].occurred_at < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function upperBound(
  rows: readonly Pick<Observation, 'occurred_at'>[],
  target: number,
): number {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].occurred_at <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
