import { expect, test } from 'bun:test';
import type { Observation } from '../../src/shared/types';
import { lowerBound, upperBound } from '../../src/server/observation-bounds';

function observationAt(occurredAt: number, index: number): Observation {
  return {
    id: `obs-${index}`,
    source: 'extended',
    content_type: 'music',
    occurred_at: occurredAt,
    timestamp_kind: 'end',
    precision: 'millisecond',
    title: `Track ${index}`,
    artist: 'Artist',
    album: null,
    uri: null,
    ms_played: 180_000,
    track_duration_ms: 180_000,
    skipped: 0,
    reason_end: 'trackdone',
    match_key: `match-${index}`,
    identity_key: `id-${index}`,
    occurrence: index,
    raw_json: '{}',
  };
}

function rowsAt(timestamps: readonly number[]): Observation[] {
  return timestamps.map((ts, index) => observationAt(ts, index));
}

test('lowerBound and upperBound return 0 for empty arrays', () => {
  const rows: Observation[] = [];
  expect(lowerBound(rows, Number.NEGATIVE_INFINITY)).toBe(0);
  expect(lowerBound(rows, 0)).toBe(0);
  expect(lowerBound(rows, 1_700_000_000_000)).toBe(0);
  expect(upperBound(rows, Number.NEGATIVE_INFINITY)).toBe(0);
  expect(upperBound(rows, 0)).toBe(0);
  expect(upperBound(rows, 1_700_000_000_000)).toBe(0);
});

test('lowerBound and upperBound handle targets before first and after last timestamp', () => {
  const rows = rowsAt([100, 200, 300]);

  expect(lowerBound(rows, 50)).toBe(0);
  expect(upperBound(rows, 50)).toBe(0);

  expect(lowerBound(rows, 350)).toBe(3);
  expect(upperBound(rows, 350)).toBe(3);
});

test('lowerBound and upperBound handle exact matches and gaps on unique timestamps', () => {
  const rows = rowsAt([100, 200, 300, 400]);

  expect(lowerBound(rows, 100)).toBe(0);
  expect(upperBound(rows, 100)).toBe(1);

  expect(lowerBound(rows, 200)).toBe(1);
  expect(upperBound(rows, 200)).toBe(2);

  expect(lowerBound(rows, 400)).toBe(3);
  expect(upperBound(rows, 400)).toBe(4);

  expect(lowerBound(rows, 250)).toBe(2);
  expect(upperBound(rows, 250)).toBe(2);
});

test('lowerBound and upperBound include all duplicate occurred_at boundary rows in [lo, hi)', () => {
  const rows = rowsAt([100, 200, 200, 200, 300, 300, 400]);

  expect(lowerBound(rows, 200)).toBe(1);
  expect(upperBound(rows, 200)).toBe(4);
  expect(
    rows
      .slice(lowerBound(rows, 200), upperBound(rows, 200))
      .map((row) => row.id),
  ).toEqual(['obs-1', 'obs-2', 'obs-3']);

  expect(lowerBound(rows, 300)).toBe(4);
  expect(upperBound(rows, 300)).toBe(6);

  expect(
    rows
      .slice(lowerBound(rows, 200), upperBound(rows, 300))
      .map((row) => row.id),
  ).toEqual(['obs-1', 'obs-2', 'obs-3', 'obs-4', 'obs-5']);
});

test('lowerBound and upperBound handle arrays where all timestamps are identical', () => {
  const rows = rowsAt([500, 500, 500]);

  expect(lowerBound(rows, 499)).toBe(0);
  expect(upperBound(rows, 499)).toBe(0);

  expect(lowerBound(rows, 500)).toBe(0);
  expect(upperBound(rows, 500)).toBe(3);

  expect(lowerBound(rows, 501)).toBe(3);
  expect(upperBound(rows, 501)).toBe(3);
});

test('lowerBound and upperBound accept partial rows with only occurred_at', () => {
  const empty: readonly Pick<Observation, 'occurred_at'>[] = [];
  expect(lowerBound(empty, 100)).toBe(0);
  expect(upperBound(empty, 100)).toBe(0);

  const partialRows: readonly Pick<Observation, 'occurred_at'>[] = [
    { occurred_at: 100 },
    { occurred_at: 200 },
    { occurred_at: 200 },
    { occurred_at: 300 },
  ];

  expect(lowerBound(partialRows, 50)).toBe(0);
  expect(upperBound(partialRows, 50)).toBe(0);

  expect(lowerBound(partialRows, 200)).toBe(1);
  expect(upperBound(partialRows, 200)).toBe(3);

  expect(lowerBound(partialRows, 250)).toBe(3);
  expect(upperBound(partialRows, 250)).toBe(3);

  expect(lowerBound(partialRows, 350)).toBe(4);
  expect(upperBound(partialRows, 350)).toBe(4);
});
