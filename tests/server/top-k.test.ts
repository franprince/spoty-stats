import { expect, test } from 'bun:test';
import { topK } from '../../src/server/top-k';

const desc = (a: number, b: number) => b - a;

test('topK returns empty array for empty iterables and non-positive, NaN, or sub-1 limits without calling compare', () => {
  let compareCalls = 0;
  let includeCalls = 0;
  const compare = (a: number, b: number) => {
    compareCalls++;
    return b - a;
  };
  const include = () => {
    includeCalls++;
    return true;
  };

  expect(topK([], 5, compare, include)).toEqual([]);
  expect(topK([1, 2, 3], 0, compare, include)).toEqual([]);
  expect(topK([1, 2, 3], -5, compare, include)).toEqual([]);
  expect(topK([1, 2, 3], Number.NaN, compare, include)).toEqual([]);
  expect(topK([1, 2, 3], Number.NEGATIVE_INFINITY, compare, include)).toEqual(
    [],
  );
  expect(topK([1, 2, 3], 0.9, compare, include)).toEqual([]);
  expect(compareCalls).toBe(0);
  expect(includeCalls).toBe(0);
});

test('topK floors fractional limits and handles iterables smaller than, equal to, and larger than limit', () => {
  const input = new Set([4, 1, 9, 2, 7, 5]);
  expect(topK(input, 1.9, desc)).toEqual([9]);
  expect(topK(input, 3.7, desc)).toEqual([9, 7, 5]);
  expect(topK(input, 6, desc)).toEqual([9, 7, 5, 4, 2, 1]);
  expect(topK(input, 10, desc)).toEqual([9, 7, 5, 4, 2, 1]);
  expect(topK(input, Number.POSITIVE_INFINITY, desc)).toEqual([
    9, 7, 5, 4, 2, 1,
  ]);
});

test('topK skips items failing include before invoking compare', () => {
  const items = [
    { id: 'excluded-high', score: 100, ok: false },
    { id: 'a', score: 20, ok: true },
    { id: 'excluded-mid', score: 50, ok: false },
    { id: 'b', score: 30, ok: true },
    { id: 'c', score: 10, ok: true },
    { id: 'd', score: 25, ok: true },
  ];
  const comparedIds = new Set<string>();
  const result = topK(
    items,
    2,
    (a, b) => {
      comparedIds.add(a.id);
      comparedIds.add(b.id);
      return b.score - a.score;
    },
    (item) => item.ok,
  );
  expect(result.map((item) => item.id)).toEqual(['b', 'd']);
  expect(comparedIds.has('excluded-high')).toBe(false);
  expect(comparedIds.has('excluded-mid')).toBe(false);
});

test('topK preserves insertion order on compare === 0 ties', () => {
  const items = [
    { id: 'first-5', score: 5 },
    { id: 'first-3', score: 3 },
    { id: 'second-5', score: 5 },
    { id: 'second-3', score: 3 },
    { id: 'third-5', score: 5 },
    { id: 'fourth-5', score: 5 },
    { id: 'first-10', score: 10 },
  ];
  const result = topK(items, 4, (a, b) => b.score - a.score);
  expect(result.map((item) => item.id)).toEqual([
    'first-10',
    'first-5',
    'second-5',
    'third-5',
  ]);
});

test('topK performs only a single threshold comparison for below-threshold items', () => {
  const items = [
    { id: 'top-1', score: 100 },
    { id: 'top-2', score: 90 },
    { id: 'top-3', score: 80 },
    ...Array.from({ length: 100 }, (_, i) => ({
      id: `low-${i}`,
      score: i % 50,
    })),
  ];
  let tieBreakerCalls = 0;
  let totalCompareCalls = 0;
  const result = topK(items, 3, (a, b) => {
    totalCompareCalls++;
    const diff = b.score - a.score;
    if (diff !== 0) return diff;
    tieBreakerCalls++;
    return a.id.localeCompare(b.id);
  });
  expect(result.map((item) => item.id)).toEqual(['top-1', 'top-2', 'top-3']);
  expect(tieBreakerCalls).toBe(0);
  // 2 comparisons to insert top-2 and top-3 into the initial buffer + 1 threshold check per 100 low items.
  expect(totalCompareCalls).toBe(102);
});
