/**
 * The index of the bar under a pointer, for `count` equal bars across a box
 * `width` wide from `left`. Clamped to the bars, and 0 for a box with no width.
 */
export function barAt(
  clientX: number,
  left: number,
  width: number,
  count: number,
): number {
  if (width <= 0 || count <= 0) return 0;
  const index = Math.floor(((clientX - left) / width) * count);
  return Math.min(Math.max(index, 0), count - 1);
}

const enabledAt = (disabled: readonly boolean[], index: number) =>
  index >= 0 && index < disabled.length && !disabled[index];

/**
 * The enabled index nearest to `index`, the later one on a tie, or -1 when
 * every index is disabled.
 */
export function nearestEnabled(
  disabled: readonly boolean[],
  index: number,
): number {
  const reach = Math.max(index, disabled.length - 1 - index);
  for (let distance = 0; distance <= reach; distance++) {
    if (enabledAt(disabled, index + distance)) return index + distance;
    if (enabledAt(disabled, index - distance)) return index - distance;
  }
  return -1;
}

/** The first enabled index walking from `start` by `step`, or -1. */
function walk(disabled: readonly boolean[], start: number, step: 1 | -1) {
  for (let i = start; i >= 0 && i < disabled.length; i += step)
    if (!disabled[i]) return i;
  return -1;
}

/**
 * Where a key moves from `from`: the arrows to the previous or next enabled
 * index, Home and End to the first or last enabled, which may be `from` itself,
 * so the key picks the bar it is on. `null` for any other key, or when there
 * is nothing that way.
 */
export function keyTarget(
  disabled: readonly boolean[],
  from: number,
  key: string,
): number | null {
  const target =
    key === 'ArrowLeft'
      ? walk(disabled, from - 1, -1)
      : key === 'ArrowRight'
        ? walk(disabled, from + 1, 1)
        : key === 'Home'
          ? walk(disabled, 0, 1)
          : key === 'End'
            ? walk(disabled, disabled.length - 1, -1)
            : -1;
  return target < 0 ? null : target;
}

/**
 * Where a Shift key moves the far end of a span of `count` bars from `from`:
 * the arrows by one bar, gaps included, Home and End to the first or last.
 * `null` for any other key.
 */
export function spanStep(
  count: number,
  from: number,
  key: string,
): number | null {
  if (count <= 0) return null;
  const last = count - 1;
  if (key === 'ArrowLeft') return Math.max(from - 1, 0);
  if (key === 'ArrowRight') return Math.min(from + 1, last);
  if (key === 'Home') return 0;
  if (key === 'End') return last;
  return null;
}

/**
 * Which ticks to show, given their bar indexes in ascending order, so that
 * labels `width` bars wide stay at least `gap` bars apart in a row of `count`
 * bars. The last tick always shows: with less than `width` bars after it, its
 * label is anchored at the right edge (`end`) instead of being cut there.
 * Earlier ticks are taken greedily from the first, wherever they fit before
 * the last label, so the first gives way when only one of them fits.
 */
export function spacedTicks(
  starts: readonly number[],
  width: number,
  gap: number,
  count: number,
): { shown: boolean[]; end: boolean } {
  const shown = starts.map(() => false);
  if (starts.length === 0) return { shown, end: false };
  const last = starts.length - 1;
  const end = count - starts[last] < width;
  // Where the last label starts, at its tick or against the edge.
  const edge = end ? count - width : starts[last];
  const need = width + gap;
  shown[last] = true;
  let previous = -Infinity;
  for (let i = 0; i < last; i++) {
    if (starts[i] - previous < need || edge - starts[i] < need) continue;
    shown[i] = true;
    previous = starts[i];
  }
  return { shown, end };
}

/**
 * The room, in bar slots, kept past the last of `count` bars for a goal mark
 * at `at` (bar i spans i to i + 1): enough to reach it, at least one slot,
 * and at most a few, more for a longer wave. The flag is drawn to scale until
 * it would leave its room. Beyond that it stands at the end of the room,
 * `beyond` marks it, and the page's words give the true distance.
 */
export function goalRoom(
  count: number,
  at: number,
): { room: number; at: number; beyond: boolean } {
  const need = Math.ceil(at - count + 0.5);
  const cap = Math.min(6, Math.max(2, Math.ceil(count / 20)));
  const room = Math.min(Math.max(need, 1), cap);
  const limit = count + room - 0.5;
  return { room, at: Math.min(at, limit), beyond: at > limit };
}
