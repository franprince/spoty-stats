// @vitest-environment node
import { expect, it } from 'vitest';
import {
  landingYear,
  REWIND_LEAD_MS,
  stepDelay,
  tapeYears,
  woundShare,
  yearsAgo,
} from '../../src/components/moments/time-machine';
import { MOMENT_MS } from '../../src/components/motion/useMoment';
import type { OnThisDay, OnThisDayYear } from '../../src/shared/on-this-day';

const record = (year: number, monthDay = '11-20'): OnThisDayYear => ({
  year,
  day: `${year}-${monthDay}`,
  events: 10,
  measured_ms: 0,
  measured_events: 0,
  artists: [],
  songs: [],
});
const answer = (
  years: number[],
  extra: Partial<OnThisDay> = {},
): OnThisDay => ({
  day: '2026-11-20',
  today: true,
  content: 'music',
  first_day: '2015-09-06',
  years: years.map((year) => record(year)),
  media: {},
  ...extra,
});
const shape = (data: OnThisDay, whole = true) =>
  tapeYears(data, whole).map((tape) => [tape.year, !!tape.record]);

it('spans the first year on or after the first day to last year, with blanks', () => {
  expect(shape(answer([2025, 2021, 2016]))).toEqual([
    [2025, true],
    [2024, false],
    [2023, false],
    [2022, false],
    [2021, true],
    [2020, false],
    [2019, false],
    [2018, false],
    [2017, false],
    [2016, true],
    [2015, false],
  ]);
  expect(tapeYears(answer([2025]), true)[1].day).toBe('2024-11-20');
});

it('skips the first year when the date comes before the first day', () => {
  expect(
    shape(answer([2025, 2016], { first_day: '2015-12-01' })).at(-1),
  ).toEqual([2016, true]);
});

it('ends at the newest record outside All history', () => {
  expect(
    shape(answer([2021, 2019], { first_day: '2019-01-01' }), false),
  ).toEqual([
    [2021, true],
    [2020, false],
    [2019, true],
  ]);
});

it('lists only leap years for 29 February', () => {
  const data = answer([], {
    day: '2028-02-29',
    first_day: '2015-01-01',
    years: [record(2024, '02-29')],
  });
  expect(tapeYears(data, true).map((tape) => tape.year)).toEqual([
    2024, 2020, 2016,
  ]);
});

it('has no tower without records or without a first day', () => {
  expect(tapeYears(answer([]), true)).toEqual([]);
  expect(tapeYears(answer([2025], { first_day: null }), true)).toEqual([]);
});

it('lands on the oldest recorded year, or nothing', () => {
  expect(landingYear(tapeYears(answer([2025, 2021, 2016]), true))).toBe(2016);
  expect(landingYear([])).toBeNull();
});

it('says how long ago, and how much tape is wound', () => {
  expect(yearsAgo(2025, 2026)).toBe('a year ago');
  expect(yearsAgo(2016, 2026)).toBe('10 years ago');
  expect(woundShare(2015, 2015, 2026)).toBe(0);
  expect(woundShare(2026, 2015, 2026)).toBe(1);
  expect(woundShare(2020, 2020, 2020)).toBe(1);
});

it('rewinds within MOMENT_MS', () => {
  expect(stepDelay(5)).toBe(240);
  for (let steps = 1; steps <= 40; steps++)
    expect(REWIND_LEAD_MS + stepDelay(steps) * steps).toBeLessThanOrEqual(
      MOMENT_MS,
    );
});
