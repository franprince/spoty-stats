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
 * Which ticks to show, given their bar indexes in ascending order, so that
 * shown ticks are at least `need` bars apart. The first is always shown and
 * the rest are taken greedily; the last is shown too, dropping the ticks it
 * would crowd, unless it would crowd the first.
 */
export function spacedTicks(
  starts: readonly number[],
  need: number,
): boolean[] {
  const shown = starts.map(() => false);
  if (starts.length === 0) return shown;
  shown[0] = true;
  let previous = 0;
  for (let i = 1; i < starts.length; i++) {
    if (starts[i] - starts[previous] < need) continue;
    shown[i] = true;
    previous = i;
  }
  const end = starts.length - 1;
  if (shown[end]) return shown;
  for (let i = end - 1; i > 0 && starts[end] - starts[i] < need; i--)
    shown[i] = false;
  shown[end] = starts[end] - starts[0] >= need;
  return shown;
}
