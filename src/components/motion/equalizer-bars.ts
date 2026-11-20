/** Bars in an equalizer lit to a share, unless a caller asks for fewer. */
export const EQUALIZER_BARS = 32;

const clamp01 = (value: number) => Math.min(Math.max(value, 0), 1);

/**
 * Fixed, uneven heights (in % of the row) and tempos (in ms), so the bars
 * look like music, not a chart.
 */
export const barShapes = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    height:
      30 + Math.round(70 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.6))),
    tempo: 380 + ((i * 137) % 420),
  }));

/**
 * How many of `count` bars light up for a share of the way. Every bar lights
 * only when the share is whole (1); short of it, one bar at least stays dark,
 * so a meter never looks full before it is.
 */
export function litBars(share: number, count = EQUALIZER_BARS) {
  const done = clamp01(share);
  return done === 1 ? count : Math.min(Math.round(done * count), count - 1);
}

/** How many of `count` sized bars a caller's `lit` lights: whole, 0 to `count`. */
export function litValues(lit: number, count: number) {
  return Number.isNaN(lit) ? 0 : Math.min(Math.max(Math.round(lit), 0), count);
}

/** Bar heights (in %) proportional to the values, never below a 4% stub. */
export function sizedHeights(values: readonly number[]): number[] {
  const max = Math.max(0, ...values);
  return values.map((value) =>
    max <= 0 ? 4 : Math.max(4, Math.round((value / max) * 100)),
  );
}
