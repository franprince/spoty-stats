/**
 * The Countdown's clock. The quiet lower half goes by quickly and the top
 * three take their time: each entry stays on the podium for `stepMs(index)`,
 * then the drum roll lasts `ROLL_MS` before number one drops in. Its record
 * slides out `PULL_MS` after the drop.
 */
export const ROLL_MS = 2400;
export const PULL_MS = 700;

/** How long the entry at `index` (0 is number one) stays on the podium. */
export function stepMs(index: number): number {
  if (index >= 10) return 400;
  if (index >= 3) return 720;
  if (index === 2) return 1400;
  return 2300;
}

/** The whole countdown for `length` entries, from the last one to number one. */
export function countdownMs(length: number): number {
  if (length < 1) return 0;
  let total = ROLL_MS;
  for (let index = length - 1; index >= 1; index--) total += stepMs(index);
  return total;
}

/** The numeral's weight: light at the bottom of the list, heavy at the top. */
export function rankWeight(rank: number, length: number): number {
  if (length <= 1) return 800;
  return Math.round(260 + ((length - rank) / Math.max(1, length - 1)) * 540);
}
