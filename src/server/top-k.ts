export function topK<T>(
  items: Iterable<T>,
  limit: number,
  compare: (a: T, b: T) => number,
  include?: (item: T) => boolean,
): T[] {
  const k = Math.floor(limit);
  if (!(k > 0)) return [];
  const best: T[] = [];
  for (const item of items) {
    if (include && !include(item)) continue;
    let i = best.length;
    if (i === k) {
      if (!(compare(item, best[k - 1]) < 0)) continue;
      i = k - 1;
    }
    while (i > 0 && compare(item, best[i - 1]) < 0) {
      best[i] = best[i - 1];
      i--;
    }
    best[i] = item;
  }
  return best;
}
