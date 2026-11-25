import { expect, it } from 'vitest';
import { coversWhole, wallYears } from '../../src/components/home/wall-data';
import { wallQuery } from '../../src/components/home/wall-query';
import type { HomeMonth } from '../../src/shared/home-timeline';

const leader = (key: string, events: number, share: number) => ({
  key,
  name: key.toUpperCase(),
  events,
  measured_ms: 0,
  share,
  time_share: 0,
});
const month = (m: string, extra: Partial<HomeMonth> = {}): HomeMonth => ({
  month: m,
  events: 50,
  measured_ms: 3600000,
  measured_events: 50,
  active_days: 9,
  partial: false,
  supported: true,
  leaders: [leader('alpha', 20, 0.4), leader('beta', 10, 0.2)],
  songs: [],
  albums: [],
  ...extra,
});

it('asks for all history and changes nothing else', () => {
  expect(
    wallQuery(
      'timezone=UTC&range=custom&anchor=latest&from=2025-01-01&to=2025-12-31&content=music&minimum_ms=0',
    ),
  ).toBe(
    'timezone=UTC&range=all&anchor=latest&from=2025-01-01&to=2025-12-31&content=music&minimum_ms=0',
  );
  const all =
    'timezone=America%2FBuenos_Aires&range=all&anchor=latest&from=&to=&content=music&minimum_ms=0';
  expect(wallQuery(all)).toBe(all);
});

it('rows years newest first and keeps each month in its column', () => {
  const years = wallYears([
    month('2024-12'),
    month('2025-01'),
    month('2025-03'),
  ]);
  expect(years.map((y) => y.year)).toEqual(['2025', '2024']);
  expect(years[1].months.map((m) => m.column)).toEqual([12]);
  expect(years[0].months.map((m) => m.column)).toEqual([1, 3]);
});

it('gives each month its state, share and tallest record', () => {
  const [year] = wallYears([
    month('2025-01', { leaders: [leader('a', 32, 0.64)] }),
    month('2025-02', { events: 0, leaders: [] }),
    month('2025-03', { leaders: [] }),
    month('2025-04', { partial: true, supported: false }),
    month('2025-05', { supported: false }),
    month('2025-06', { leaders: [leader('a', 1, 0.004)] }),
  ]);
  expect(year.months.map((m) => m.state)).toEqual([
    'full',
    'none',
    'unknown',
    'partial',
    'few',
    'full',
  ]);
  expect(year.months[0].share).toBe(0.64);
  expect(year.months[1].share).toBe(0);
  expect(year.months[5].share).toBe(0.004);
  expect(year.tallest).toBe(0.64);
  expect(year.counted).toBe(5);
});

it("names the year's leader, breaking ties by listens, then by the later month", () => {
  const led = (m: string, key: string, events: number) =>
    month(m, { leaders: [leader(key, events, 0.3)] });
  expect(
    wallYears([
      led('2025-01', 'a', 9),
      led('2025-02', 'a', 9),
      led('2025-03', 'b', 50),
    ])[0].leader,
  ).toEqual({ key: 'a', name: 'A', months: 2 });
  expect(
    wallYears([led('2025-01', 'a', 9), led('2025-02', 'b', 50)])[0].leader?.key,
  ).toBe('b');
  expect(
    wallYears([led('2025-01', 'a', 9), led('2025-02', 'b', 9)])[0].leader?.key,
  ).toBe('b');
  expect(
    wallYears([month('2025-01', { events: 0, leaders: [] })])[0].leader,
  ).toBeNull();
});

it('bands runs of one leader, split at June and at gaps', () => {
  const led = (m: string, key: string) =>
    month(m, { leaders: [leader(key, 9, 0.3)] });
  const [year] = wallYears([
    led('2025-04', 'a'),
    led('2025-05', 'a'),
    led('2025-06', 'a'),
    led('2025-07', 'a'),
    month('2025-08', { events: 0, leaders: [] }),
    led('2025-09', 'a'),
    led('2025-10', 'b'),
  ]);
  expect(year.bands).toEqual([
    { key: 'a', name: 'A', start: 4, span: 3, half: 1, joins: false },
    { key: 'a', name: 'A', start: 7, span: 1, half: 2, joins: true },
    { key: 'a', name: 'A', start: 9, span: 1, half: 2, joins: false },
    { key: 'b', name: 'B', start: 10, span: 1, half: 2, joins: false },
  ]);
});

it('says whether the period covers a month whole', () => {
  const whole = month('2025-02', { events: 50 });
  expect(coversWhole([month('2025-02', { events: 50 })], whole)).toBe(true);
  expect(coversWhole([month('2025-02', { events: 12 })], whole)).toBe(false);
  expect(coversWhole([month('2025-01')], whole)).toBe(false);
  expect(coversWhole([], whole)).toBe(false);
  expect(coversWhole(null, whole)).toBe(false);
});
