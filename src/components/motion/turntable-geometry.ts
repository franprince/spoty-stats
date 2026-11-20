import { clamp01 } from './clamp';

/**
 * One month's groove on a record: `share` (0 to 1), its leader's share of the
 * month, sets how far round the arc runs; `color` is any CSS colour, such as
 * `identityColor(key)`.
 */
export type Groove = { share: number; color: string };

/**
 * The grooved band, in units of a 100-unit disc (radius 50) whose label edge
 * is at 24: the outermost groove's outer edge, and the innermost's inner edge.
 */
export const GROOVE_OUTER = 47;
export const GROOVE_INNER = 27;

/** Grooves are never wider than a sixth of the band, so a short record keeps a lead-out. */
const FEWEST = 6;
const round = (n: number) => Math.round(n * 100) / 100;

/** Each groove's radius and stroke, outermost first, rounded to 2 decimals. */
export function grooveRings(count: number): { r: number; stroke: number }[] {
  const pitch = (GROOVE_OUTER - GROOVE_INNER) / Math.max(count, FEWEST);
  return Array.from({ length: Math.max(count, 0) }, (_, k) => ({
    r: round(GROOVE_OUTER - (k + 0.5) * pitch),
    stroke: round(0.8 * pitch),
  }));
}

/** How many grooves, from the outside in, the needle has reached. */
export function litGrooves(progress: number, count: number): number {
  return Math.ceil(clamp01(progress) * count);
}

/**
 * The share of the 47 → 27 band the needle has crossed: a short record's
 * grooves end before the band does.
 */
export function needleReach(progress: number, count: number): number {
  return clamp01(progress) * (count ? count / Math.max(count, FEWEST) : 1);
}

/** One turn of the record at 33⅓ and at 45 rpm. */
export const TURN = { 33: '1800ms', 45: '1333ms' } as const;
