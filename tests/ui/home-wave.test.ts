import { expect, it } from 'vitest';
import { shortMonthName, tileLabel } from '../../src/components/home/format';
import {
  monthBars,
  monthReigns,
  monthTag,
  restTag,
} from '../../src/components/home/month-wave';
import type { TimelineNames } from '../../src/components/home/names-types';
import { identityColor } from '../../src/components/motion/identityColor';
import type { HomeMonth } from '../../src/shared/home-timeline';
import { oneMonthTimeline } from './fixtures/home-panels';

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
// The timeline of home.test.tsx: a partial month, a gap, a month with few
// listens and a partial month led by someone else.
const months: HomeMonth[] = [
  month('2024-11', { partial: true }),
  month('2024-12', {
    events: 0,
    leaders: [],
    songs: [],
    active_days: 0,
    supported: false,
  }),
  month('2025-01', { supported: false, events: 12 }),
  month('2025-02', { partial: true, leaders: [leader('gamma', 9, 0.6)] }),
];

it('draws each month as a bar: sized by listens, coloured by its leader', () => {
  const bars = monthBars(months);
  expect(
    bars.map(({ key, disabled, hollow, faded, tick, color }) => ({
      key,
      disabled,
      hollow,
      faded,
      tick,
      color,
    })),
  ).toEqual([
    {
      key: '2024-11',
      disabled: false,
      hollow: true,
      faded: false,
      tick: '2024',
      color: identityColor('alpha'),
    },
    {
      key: '2024-12',
      disabled: true,
      hollow: false,
      faded: false,
      tick: undefined,
      color: undefined,
    },
    {
      key: '2025-01',
      disabled: false,
      hollow: false,
      faded: true,
      tick: '2025',
      color: identityColor('alpha'),
    },
    {
      key: '2025-02',
      disabled: false,
      hollow: true,
      faded: false,
      tick: undefined,
      color: identityColor('gamma'),
    },
  ]);
  expect(bars.map((bar) => bar.value)).toEqual([50, 0, 12, 50]);
  expect(bars.map((bar) => bar.label)).toEqual([
    tileLabel(months[0]),
    'December 2024: no recorded listening',
    tileLabel(months[2]),
    tileLabel(months[3]),
  ]);
});

it('orders the bars by month whatever order the months arrive in', () => {
  expect(monthBars([...months].reverse())).toEqual(monthBars(months));
  expect(monthBars([...months].reverse()).map((bar) => bar.key)).toEqual([
    '2024-11',
    '2024-12',
    '2025-01',
    '2025-02',
  ]);
});

it('adds the chapters to a bar’s label', () => {
  const names = {
    label: (m: string) => (m === '2025-01' ? ', chapter: Berlin' : ''),
  } as TimelineNames;
  const bars = monthBars(months, names);
  expect(bars[2].label).toBe(tileLabel(months[2]) + ', chapter: Berlin');
  expect(bars[2].label.endsWith(', chapter: Berlin')).toBe(true);
  expect(bars[0].label).toBe(tileLabel(months[0]));
});

it('mutes a month with no leader and still marks its year', () => {
  const [bar] = monthBars(oneMonthTimeline.months);
  expect(bar.color).toBeUndefined();
  expect(bar.tick).toBe('2025');
  expect(bar.label).toBe('February 2025: artist unknown, 50 listens');
});

it('runs a band under the months one artist kept the lead, broken by gaps', () => {
  expect(monthReigns(months)).toEqual([
    { start: 0, span: 1, label: 'ALPHA', color: identityColor('alpha') },
    { start: 2, span: 1, label: 'ALPHA', color: identityColor('alpha') },
    { start: 3, span: 1, label: 'GAMMA', color: identityColor('gamma') },
  ]);
  // Two alpha months in a row are one band.
  expect(
    monthReigns([month('2025-03'), month('2025-04'), ...months].reverse()),
  ).toEqual([
    { start: 0, span: 1, label: 'ALPHA', color: identityColor('alpha') },
    { start: 2, span: 1, label: 'ALPHA', color: identityColor('alpha') },
    { start: 3, span: 1, label: 'GAMMA', color: identityColor('gamma') },
    {
      start: 4,
      span: 2,
      label: 'ALPHA',
      color: identityColor('alpha'),
      detail: ', 2 months in a row',
    },
  ]);
  expect(
    monthReigns([month('2025-01'), month('2025-02')]).map((band) => band.span),
  ).toEqual([2]);
  // A month with listening but no leader breaks the run too.
  expect(
    monthReigns([
      month('2025-01'),
      month('2025-02', { leaders: [] }),
      month('2025-03'),
    ]),
  ).toEqual([
    { start: 0, span: 1, label: 'ALPHA', color: identityColor('alpha') },
    { start: 2, span: 1, label: 'ALPHA', color: identityColor('alpha') },
  ]);
  expect(monthReigns(oneMonthTimeline.months)).toEqual([]);
});

it('marks the latest month live and tags the playhead', () => {
  expect(monthBars(months).map((bar) => !!bar.live)).toEqual([
    false,
    false,
    false,
    true,
  ]);
  expect(restTag('2025-02-14')).toEqual({
    title: 'Last listen',
    text: 'Feb 14, 2025',
  });
  expect(monthTag(months[3])).toEqual({
    title: 'Feb 2025',
    text: 'GAMMA 60%',
    color: identityColor('gamma'),
  });
  expect(monthTag(month('2025-03', { leaders: [] }))).toEqual({
    title: 'Mar 2025',
  });
  expect(shortMonthName('2025-02')).toBe('Feb 2025');
});
