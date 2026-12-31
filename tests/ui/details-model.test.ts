// @vitest-environment node
import { expect, it } from 'vitest';
import {
  artistKeyOf,
  busiestMonth,
  certification,
  chartPeak,
  detailsIdentity,
  monthBars,
  numberOneRuns,
  waveSummary,
} from '../../src/components/details/deck-model';
import type { EntityMonth } from '../../src/shared/types';

const month = (
  m: string,
  events: number,
  rank: number | null = events ? 2 : null,
): EntityMonth => ({ month: m, events, measured_ms: events * 1000, rank });

const MONTHS = [
  month('2018-11', 4, 3),
  month('2018-12', 0),
  month('2019-01', 30, 1),
  month('2019-02', 41, 1),
  month('2019-03', 41, 2),
  month('2019-04', 12, 1),
];

it('lights an artist by its own key, and a song by its artist’s', () => {
  expect(detailsIdentity('artist', { key: 'pearl jam', artist: 'x' })).toBe(
    'pearl jam',
  );
  expect(
    detailsIdentity('track', { key: 'spotify:track:1', artist: ' Pearl Jam' }),
  ).toBe('pearl jam');
  expect(artistKeyOf('ＢＩＳＨ')).toBe('ｂｉｓｈ');
});

it('draws a bar per month: gaps disabled, years ticked, places spoken', () => {
  const bars = monthBars(MONTHS, 'red');
  expect(bars.map((b) => [b.key, b.value, b.tick, !!b.disabled])).toEqual([
    ['2018-11', 4, '2018', false],
    ['2018-12', 0, undefined, true],
    ['2019-01', 30, '2019', false],
    ['2019-02', 41, undefined, false],
    ['2019-03', 41, undefined, false],
    ['2019-04', 12, undefined, false],
  ]);
  expect(bars[0].label).toBe('November 2018: 4 listens, number 3 that month');
  expect(bars[1].label).toBe('December 2018: no listens');
  // An episode has listens but no chart place.
  expect(monthBars([month('2019-05', 3, null)], 'red')[0].label).toBe(
    'May 2019: 3 listens',
  );
  expect(bars.every((b) => b.color === 'red')).toBe(true);
});

it('bands each run at number one', () => {
  expect(numberOneRuns(MONTHS, 'red')).toEqual([
    {
      start: 2,
      span: 2,
      color: 'red',
      label: 'Number one',
      detail: ', 2 months',
    },
    { start: 5, span: 1, color: 'red', label: 'Number one' },
  ]);
  expect(numberOneRuns([month('2019-01', 3, 2)], 'red')).toEqual([]);
});

it('finds the busiest month (the earlier on a tie) and the chart peak', () => {
  expect(busiestMonth(MONTHS)?.month).toBe('2019-02');
  expect(busiestMonth([month('2019-01', 0)])).toBeNull();
  expect(chartPeak(MONTHS)).toEqual({ rank: 1, first: '2019-01', months: 3 });
  expect(chartPeak([month('2019-05', 2, 7), month('2019-06', 1, 9)])).toEqual({
    rank: 7,
    first: '2019-05',
    months: 1,
  });
  expect(chartPeak([month('2019-01', 0)])).toBeNull();
});

it('summarises the wave in words', () => {
  expect(waveSummary(MONTHS)).toBe(
    'Counted listens per month, November 2018 to April 2019. Most in February 2019: 41.',
  );
  expect(waveSummary([month('2019-03', 1234)])).toBe(
    'Counted listens in March 2019: 1,234.',
  );
  expect(waveSummary([])).toBe('No counted listens per month.');
});

it('certifies artists and albums at 1,000, 5,000 and 10,000, songs at 250, 500 and 1,000', () => {
  expect(certification('artist', 999, true)).toEqual({
    rule: 'artist',
    tier: null,
    mark: null,
    next: 1000,
    progress: 0.999,
  });
  expect(certification('artist', 6000, true)).toMatchObject({
    tier: 'silver',
    mark: 5000,
    next: 10000,
    progress: 0.2,
  });
  expect(certification('album', 12000, true)).toMatchObject({
    tier: 'gold',
    mark: 10000,
    next: null,
    progress: 1,
  });
  expect(certification('track', 260, true)).toMatchObject({
    rule: 'song',
    tier: 'bronze',
    mark: 250,
    next: 500,
  });
  expect(certification('track', 1000, true)).toMatchObject({
    tier: 'gold',
    next: null,
  });
});

it('outside All history keeps what was reached, with no next mark (R16)', () => {
  expect(certification('artist', 6000, false)).toEqual({
    rule: 'artist',
    tier: 'silver',
    mark: 5000,
    next: null,
    progress: undefined,
  });
  expect(certification('track', 100, false)).toMatchObject({
    tier: null,
    mark: null,
    next: null,
  });
});
