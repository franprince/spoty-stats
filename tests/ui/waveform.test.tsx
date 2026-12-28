import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi, type Mock } from 'vitest';
import {
  barAt,
  goalRoom,
  keyTarget,
  nearestEnabled,
  spacedTicks,
  spanStep,
} from '../../src/components/motion/wave-geometry';
import {
  Waveform,
  type WaveBand,
  type WaveBar,
  type WaveGoal,
  type WaveSpan,
  type WaveTag,
} from '../../src/components/motion/Waveform';
import { stubObserver, stubResizeObserver } from './fixtures/observer';

const BARS: WaveBar[] = [
  { key: 'a', value: 10, label: 'A', color: 'red', tick: '2024' },
  { key: 'b', value: 0, label: 'B gap', disabled: true },
  { key: 'c', value: 5, label: 'C', color: 'blue', hollow: true, tick: '2025' },
  { key: 'd', value: 2, label: 'D', faded: true },
];

function Wave({
  initial = null,
  bars = BARS,
  bands,
  look,
  goal,
  tag,
  span,
  onSelect: spy = vi.fn(),
}: {
  initial?: string | null;
  bars?: WaveBar[];
  bands?: WaveBand[];
  look?: 'bars' | 'mirrored';
  goal?: WaveGoal;
  tag?: WaveTag;
  span?: WaveSpan;
  onSelect?: Mock;
}) {
  const [selected, setSelected] = useState<string | null>(initial);
  return (
    <Waveform
      bars={bars}
      bands={bands}
      look={look}
      goal={goal}
      tag={tag}
      span={span}
      selected={selected}
      label="Months"
      describedBy="key"
      onSelect={(key, how) => {
        spy(key, how);
        setSelected(key);
      }}
    />
  );
}

const vars = (nodes: Iterable<Element>, name: string) =>
  [...nodes].map((node) => (node as HTMLElement).style.getPropertyValue(name));
const group = () => screen.getByRole('group', { name: 'Months' });
const bars = () => within(group()).getAllByRole('button');
const wave = () => document.querySelector('.kit-wave') as HTMLElement;
const stops = () =>
  bars()
    .filter((bar) => bar.tabIndex === 0)
    .map((bar) => bar.getAttribute('aria-label'));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('wave geometry', () => {
  expect(barAt(0, 0, 400, 4)).toBe(0);
  expect(barAt(100, 0, 400, 4)).toBe(1);
  expect(barAt(399, 0, 400, 4)).toBe(3);
  expect(barAt(-5, 0, 400, 4)).toBe(0);
  expect(barAt(999, 0, 400, 4)).toBe(3);
  expect(barAt(50, 0, 0, 4)).toBe(0);
  expect(barAt(150, 100, 400, 4)).toBe(0);

  expect(nearestEnabled([false, true, false, false], 1)).toBe(2);
  expect(nearestEnabled([false, true, true, false], 1)).toBe(0);
  expect(nearestEnabled([false, true, false], 1)).toBe(2);
  expect(nearestEnabled([true, true], 0)).toBe(-1);

  const gap = [false, true, false, false];
  expect(keyTarget(gap, 0, 'ArrowRight')).toBe(2);
  expect(keyTarget(gap, 2, 'ArrowLeft')).toBe(0);
  expect(keyTarget(gap, 0, 'ArrowLeft')).toBeNull();
  expect(keyTarget(gap, 3, 'ArrowRight')).toBeNull();
  expect(keyTarget(gap, 0, 'Tab')).toBeNull();
  const edges = [true, false, false, true];
  expect(keyTarget(edges, 2, 'Home')).toBe(1);
  expect(keyTarget(edges, 1, 'End')).toBe(2);
  // Already there: the key picks the bar it is on.
  expect(keyTarget(edges, 1, 'Home')).toBe(1);
  expect(keyTarget(edges, 2, 'End')).toBe(2);
  expect(keyTarget([true, true], 0, 'End')).toBeNull();

  // Labels `width` bars wide stay `gap` bars apart, greedily from the
  // first. The last always shows; when it has less than `width` bars to the
  // end it is anchored at the right edge, and the earlier ones are spaced
  // from where it then starts.
  const T = true;
  const F = false;
  const years = [0, 5, 17, 29, 41, 53, 65, 77, 89];
  expect(spacedTicks(years, 0, 0, 100)).toEqual({
    shown: years.map(() => T),
    end: F,
  });
  expect(spacedTicks(years, 12, 2.7, 110)).toEqual({
    shown: [T, F, T, F, T, F, T, F, T],
    end: F,
  });
  expect(spacedTicks(years, 12, 2.7, 100)).toEqual({
    shown: [T, F, T, F, T, F, T, F, T],
    end: T,
  });
  expect(spacedTicks([0, 12, 24, 30], 10, 2, 42)).toEqual({
    shown: [T, T, F, T],
    end: F,
  });
  // Near the end, as on a phone: 138 months from a September, with each
  // January ticked and the last one 2 bars from the end. A 35px label at
  // 311px is about 15.5 bars, and the 8px gap 3.5. The last year is
  // anchored at the edge instead of cut, and 2024 still fits before it.
  const januaries = [0, 4, 16, 28, 40, 52, 64, 76, 88, 100, 112, 124, 136];
  const kept = [0, 28, 52, 76, 100, 136];
  expect(spacedTicks(januaries, 15.5, 3.5, 138)).toEqual({
    shown: januaries.map((start) => kept.includes(start)),
    end: T,
  });
  // A label at the edge takes the room a tick before it would need.
  expect(spacedTicks([0, 14, 20], 4, 2, 22)).toEqual({
    shown: [T, F, T],
    end: T,
  });
  // When only one of the first and last fits, the last (the latest) wins.
  expect(spacedTicks([0, 3], 4, 1, 10)).toEqual({ shown: [F, T], end: F });
  expect(spacedTicks([0, 8], 5, 2, 10)).toEqual({ shown: [F, T], end: T });
  expect(spacedTicks([0, 8], 4, 2, 10)).toEqual({ shown: [T, T], end: T });
  expect(spacedTicks([5], 10, 0, 8)).toEqual({ shown: [T], end: T });
  expect(spacedTicks([], 5, 1, 10)).toEqual({ shown: [], end: F });
});

it('one pressable, text-free bar per item, sized and coloured', () => {
  render(<Wave />);
  expect(bars()).toHaveLength(4);
  ['A', 'B gap', 'C', 'D'].forEach((name, i) =>
    expect(bars()[i]).toHaveAccessibleName(name),
  );
  expect(screen.getByRole('button', { name: 'B gap' })).toBeDisabled();
  for (const bar of bars()) {
    expect(bar.textContent).toBe('');
    expect(bar).toHaveAttribute('type', 'button');
    expect(bar.querySelector(':scope > .kit-wave-fill')).not.toBeNull();
  }
  expect(vars(bars(), '--h')).toEqual(['1', '0', '0.5', '0.2']);
  expect(vars(bars(), '--i')).toEqual(['0', '1', '2', '3']);
  const [a, , c, d] = bars();
  expect(a.style.getPropertyValue('--bar-color')).toBe('red');
  expect(c).toHaveClass('is-hollow');
  expect(d).toHaveClass('is-faded');
  expect(a).not.toHaveClass('is-hollow');
  expect(a).not.toHaveClass('is-faded');
  expect(group()).toHaveAttribute('aria-describedby', 'key');
  expect(bars().map((bar) => bar.getAttribute('aria-pressed'))).toEqual([
    'false',
    'false',
    'false',
    'false',
  ]);
  expect(wave().style.getPropertyValue('--count')).toBe('4');
  expect(wave()).not.toHaveClass('is-dense');
  expect(group().querySelector('.kit-wave-playhead')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
});

it('the tab stop and playhead sit on the selection, else the last enabled bar', () => {
  const { unmount } = render(<Wave />);
  expect(stops()).toEqual(['D']);
  expect(wave().style.getPropertyValue('--at')).toBe('3');
  unmount();

  const second = render(<Wave initial="a" />);
  expect(stops()).toEqual(['A']);
  expect(wave().style.getPropertyValue('--at')).toBe('0');
  second.unmount();

  // A selected gap can't take focus, so the last enabled bar keeps the stop.
  render(<Wave initial="b" />);
  expect(stops()).toEqual(['D']);
  expect(wave().style.getPropertyValue('--at')).toBe('1');
});

it('arrows skip gaps, Home and End jump, focus follows', async () => {
  const user = userEvent.setup();
  const spy = vi.fn();
  const prevented: Record<string, boolean> = {};
  const record = (event: KeyboardEvent) => {
    prevented[event.key] = event.defaultPrevented;
  };
  window.addEventListener('keydown', record);
  render(<Wave onSelect={spy} />);

  await user.click(screen.getByRole('button', { name: 'A' }));
  expect(spy).toHaveBeenLastCalledWith('a', 'pointer');

  await user.keyboard('{ArrowRight}');
  expect(spy).toHaveBeenLastCalledWith('c', 'keys');
  const c = screen.getByRole('button', { name: 'C' });
  expect(c).toHaveFocus();
  expect(c).toHaveAttribute('aria-pressed', 'true');
  expect(stops()).toEqual(['C']);

  await user.keyboard('{End}');
  expect(spy).toHaveBeenLastCalledWith('d', 'keys');
  expect(screen.getByRole('button', { name: 'D' })).toHaveFocus();

  await user.keyboard('{Home}');
  expect(spy).toHaveBeenLastCalledWith('a', 'keys');
  expect(screen.getByRole('button', { name: 'A' })).toHaveFocus();

  await user.keyboard('{ArrowLeft}');
  expect(spy).toHaveBeenCalledTimes(4);
  // Home on the first bar picks it again, in place.
  await user.keyboard('{Home}');
  expect(spy).toHaveBeenCalledTimes(5);
  expect(spy).toHaveBeenLastCalledWith('a', 'keys');
  expect(screen.getByRole('button', { name: 'A' })).toHaveFocus();
  // The four keys never scroll the page, even with nowhere to go.
  expect(prevented).toMatchObject({
    ArrowRight: true,
    End: true,
    Home: true,
    ArrowLeft: true,
  });

  await user.keyboard('{Tab}');
  expect(prevented.Tab).toBe(false);
  window.removeEventListener('keydown', record);
});

it('End on the tab stop, with nothing selected, picks that bar in place', async () => {
  const user = userEvent.setup();
  const spy = vi.fn();
  render(<Wave onSelect={spy} />);
  await user.tab();
  const d = screen.getByRole('button', { name: 'D' });
  expect(d).toHaveFocus();
  await user.keyboard('{End}');
  expect(spy.mock.calls).toEqual([['d', 'keys']]);
  expect(d).toHaveAttribute('aria-pressed', 'true');
  expect(d).toHaveFocus();
});

it('ticks and bands are hidden from the reading order and placed by index', () => {
  render(
    <Wave
      bands={[
        { start: 0, span: 1, color: 'red', label: 'ALPHA' },
        { start: 2, span: 2, color: 'blue', label: 'BETA' },
      ]}
    />,
  );
  const ticks = wave().querySelector('.kit-wave-ticks') as HTMLElement;
  expect(ticks).toHaveAttribute('aria-hidden', 'true');
  expect([...ticks.children].map((tick) => tick.textContent)).toEqual([
    '2024',
    '2025',
  ]);
  expect(vars(ticks.children, '--start')).toEqual(['0', '2']);

  expect(wave().querySelector('.kit-wave-bands')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  const bands = [...wave().querySelectorAll('.kit-wave-band')];
  expect(
    bands.map((band) => [
      band.textContent,
      (band as HTMLElement).style.getPropertyValue('--start'),
      (band as HTMLElement).style.getPropertyValue('--span'),
    ]),
  ).toEqual([
    ['ALPHA', '0', '1'],
    ['BETA', '2', '2'],
  ]);
  expect(bands.map((band) => band.getAttribute('title'))).toEqual([
    'ALPHA',
    'BETA',
  ]);
  expect(vars(bands, '--band-color')).toEqual(['red', 'blue']);
});

it('dragging selects the bar under the pointer without scrolling', async () => {
  const user = userEvent.setup();
  const spy = vi.fn();
  render(<Wave onSelect={spy} />);
  vi.spyOn(group(), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 400,
  } as DOMRect);

  // A press sets the baseline and selects nothing, nor does a move within it.
  await user.pointer({
    keys: '[MouseLeft>]',
    target: group(),
    coords: { clientX: 10 },
  });
  await user.pointer({ coords: { clientX: 60 } });
  expect(spy).not.toHaveBeenCalled();

  await user.pointer([{ coords: { clientX: 390 } }, { keys: '[/MouseLeft]' }]);
  expect(spy.mock.calls).toEqual([['d', 'keys']]);
  expect(screen.getByRole('button', { name: 'D' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Moving with the button up scrubs nothing.
  await user.pointer({ coords: { clientX: 10 } });
  expect(spy).toHaveBeenCalledTimes(1);

  // Over the gap, the nearest enabled bar wins, the later one on a tie.
  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 10 } },
    { coords: { clientX: 150 } },
    { coords: { clientX: 260 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(spy.mock.calls).toEqual([
    ['d', 'keys'],
    ['c', 'keys'],
  ]);
});

it('a drag ends with focus on its bar and no trailing click', async () => {
  const user = userEvent.setup();
  const spy = vi.fn();
  render(<Wave onSelect={spy} />);
  vi.spyOn(group(), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 400,
  } as DOMRect);

  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 10 } },
    { coords: { clientX: 390 } },
    { keys: '[/MouseLeft]' },
  ]);
  const d = screen.getByRole('button', { name: 'D' });
  expect(d).toHaveFocus();
  // The next arrow moves from the bar the drag chose.
  await user.keyboard('{ArrowLeft}');
  expect(spy).toHaveBeenLastCalledWith('c', 'keys');
  expect(screen.getByRole('button', { name: 'C' })).toHaveFocus();
  spy.mockClear();

  // Out and back onto the pressed bar: its click is the drag's, not a pick.
  const a = screen.getByRole('button', { name: 'A' });
  await user.pointer([
    { keys: '[MouseLeft>]', target: a, coords: { clientX: 10 } },
    { coords: { clientX: 390 } },
    { coords: { clientX: 10 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(spy.mock.calls).toEqual([
    ['d', 'keys'],
    ['a', 'keys'],
  ]);
  expect(a).toHaveFocus();

  // Keys still click a bar after a drag.
  await user.keyboard('{Enter}');
  expect(spy).toHaveBeenLastCalledWith('a', 'pointer');
});

it('a press that moves less than 4px is a click on the bar it began on', async () => {
  const user = userEvent.setup();
  const spy = vi.fn();
  render(<Wave onSelect={spy} />);
  // Dense bars: 2px each, so a small slip crosses into the next one.
  vi.spyOn(group(), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 8,
  } as DOMRect);

  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 1 } },
    { coords: { clientX: 3 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(spy.mock.calls).toEqual([['a', 'pointer']]);

  // Past 4px it is a drag, and the release adds nothing.
  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 1 } },
    { coords: { clientX: 7 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(spy.mock.calls).toEqual([
    ['a', 'pointer'],
    ['d', 'keys'],
  ]);

  // A slip that starts on a gap picks nothing.
  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 3 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(spy).toHaveBeenCalledTimes(2);
});

it('spaces year ticks so their labels never touch, the last one at the edge', () => {
  const ro = stubResizeObserver();
  let rowWidth = 300;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      // Each label is 36px wide; the row is as wide as the waveform.
      const width = this.classList.contains('kit-wave-ticks') ? rowWidth : 36;
      return { left: 0, width } as DOMRect;
    },
  );
  const starts = [0, 5, 17, 29, 41, 53, 65, 77, 89];
  const many = Array.from({ length: 100 }, (_, i) => ({
    key: String(i),
    value: 1,
    label: `Bar ${i}`,
    tick: starts.includes(i) ? String(2015 + starts.indexOf(i)) : undefined,
  }));
  render(<Wave bars={many} />);
  const row = wave().querySelector('.kit-wave-ticks') as HTMLElement;
  const shown = () =>
    [...row.children]
      .filter((tick) => !tick.hasAttribute('data-skip'))
      .map((tick) => tick.textContent);
  const anchored = () =>
    [...row.children]
      .filter((tick) => tick.hasAttribute('data-end'))
      .map((tick) => tick.textContent);
  expect(ro.observe).toHaveBeenCalledWith(row);
  for (const tick of row.children)
    expect(ro.observe).toHaveBeenCalledWith(tick);
  expect(shown()).toHaveLength(9);

  // 300px for 100 bars: a 36px label and an 8px gap need about 15 bars.
  // Only 11 bars follow the last tick, so its label sits at the right edge.
  ro.trigger();
  expect(shown()).toEqual(['2015', '2017', '2019', '2021', '2023']);
  expect(anchored()).toEqual(['2023']);

  rowWidth = 1200;
  ro.trigger();
  expect(shown()).toHaveLength(9);
  expect(anchored()).toEqual([]);
});

it('names a band only when its whole name fits, never cut', () => {
  const ro = stubResizeObserver();
  let barWidth = 20;
  // Every width is read before any band is marked, so the row lays out once.
  const log: string[] = [];
  const toggle = Element.prototype.toggleAttribute;
  vi.spyOn(Element.prototype, 'toggleAttribute').mockImplementation(function (
    this: Element,
    name: string,
    force?: boolean,
  ) {
    if (name === 'data-bare') log.push('write');
    return toggle.call(this, name, force);
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const el = this as HTMLElement;
      if (el.closest('.kit-wave-bands')) log.push('read');
      // A band is as wide as its bars; a name is 8px a character.
      const width = el.classList.contains('kit-wave-band')
        ? Number(el.style.getPropertyValue('--span')) * barWidth
        : el.classList.contains('kit-wave-band-name')
          ? (el.textContent ?? '').length * 8
          : 0;
      return { left: 0, width } as DOMRect;
    },
  );
  const many = Array.from({ length: 12 }, (_, i) => ({
    key: String(i),
    value: 1,
    label: `Bar ${i}`,
  }));
  const bands: WaveBand[] = [
    { start: 0, span: 1, color: 'red', label: 'ALPHA' },
    { start: 1, span: 2, color: 'blue', label: 'BETA' },
    { start: 3, span: 9, color: 'green', label: '植田真梨恵' },
  ];
  render(<Wave bars={many} bands={bands} />);
  const row = wave().querySelector('.kit-wave-bands') as HTMLElement;
  const named = () =>
    [...row.children]
      .filter((band) => !band.hasAttribute('data-bare'))
      .map((band) => band.textContent);
  const all = [...row.children];
  for (const band of all) {
    expect(ro.observe).toHaveBeenCalledWith(band);
    expect(ro.observe).toHaveBeenCalledWith(band.firstElementChild);
  }
  // Measured as soon as it is drawn: ALPHA (40px) is wider than its 20px
  // band. BETA (32px) fits 40px with its gap; the long run fits easily.
  expect(named()).toEqual(['BETA', '植田真梨恵']);
  // A bare band keeps its colour, its whole name and its title.
  expect(all.map((band) => band.textContent)).toEqual([
    'ALPHA',
    'BETA',
    '植田真梨恵',
  ]);
  expect(all.map((band) => band.getAttribute('title'))).toEqual([
    'ALPHA',
    'BETA',
    '植田真梨恵',
  ]);
  expect(vars(all, '--band-color')).toEqual(['red', 'blue', 'green']);

  // Narrower: only the long run still holds its name.
  log.length = 0;
  barWidth = 6;
  ro.trigger();
  expect(named()).toEqual(['植田真梨恵']);
  expect(log).toEqual([...Array(6).fill('read'), ...Array(3).fill('write')]);
  barWidth = 60;
  ro.trigger();
  expect(named()).toEqual(['ALPHA', 'BETA', '植田真梨恵']);
});

it('a band that cannot be measured stays bare, its name never clipped', () => {
  // jsdom lays nothing out: every band and name measures 0px wide.
  render(
    <Wave
      bands={[
        { start: 0, span: 1, color: 'red', label: 'ALPHA' },
        { start: 1, span: 3, color: 'blue', label: 'BETA' },
      ]}
    />,
  );
  const all = [...wave().querySelectorAll('.kit-wave-band')];
  expect(all.map((band) => band.hasAttribute('data-bare'))).toEqual([
    true,
    true,
  ]);
  expect(all.map((band) => band.getAttribute('title'))).toEqual([
    'ALPHA',
    'BETA',
  ]);
});

it('without ResizeObserver, bands are measured once as they are drawn', () => {
  vi.stubGlobal('ResizeObserver', undefined);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const el = this as HTMLElement;
      const width = el.classList.contains('kit-wave-band')
        ? Number(el.style.getPropertyValue('--span')) * 20
        : el.classList.contains('kit-wave-band-name')
          ? (el.textContent ?? '').length * 8
          : 0;
      return { left: 0, width } as DOMRect;
    },
  );
  render(
    <Wave
      bands={[
        { start: 0, span: 1, color: 'red', label: 'ALPHA' },
        { start: 1, span: 3, color: 'blue', label: 'BETA' },
      ]}
    />,
  );
  expect(
    [...wave().querySelectorAll('.kit-wave-band')].map((band) =>
      band.hasAttribute('data-bare'),
    ),
  ).toEqual([true, false]);
});

it('a single bar', () => {
  render(<Wave bars={[{ key: 'x', value: 0, label: 'X' }]} />);
  const bar = screen.getByRole('button', { name: 'X' });
  expect(bars()).toEqual([bar]);
  expect(bar).toBeEnabled();
  expect(bar.style.getPropertyValue('--h')).toBe('0');
  expect(wave().style.getPropertyValue('--at')).toBe('0');
  expect(bar.tabIndex).toBe(0);
  expect(bar.style.getPropertyValue('--bar-color')).toBe('');
  expect(wave().querySelector('.kit-wave-ticks')).toBeNull();
  expect(wave().querySelector('.kit-wave-bands')).toBeNull();
});

it('packs more than 120 bars without gaps', () => {
  const many = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      key: String(i),
      value: i,
      label: `Bar ${i}`,
    }));
  const { unmount } = render(<Wave bars={many(120)} />);
  expect(wave()).not.toHaveClass('is-dense');
  unmount();
  render(<Wave bars={many(121)} />);
  expect(wave()).toHaveClass('is-dense');
});

it('makes room for a goal past the last bar, and caps it', () => {
  expect(goalRoom(4, 5.2)).toEqual({ room: 2, at: 5.2, beyond: false });
  expect(goalRoom(4, 77.5)).toEqual({ room: 2, at: 5.5, beyond: true });
  expect(goalRoom(10, 9.5)).toEqual({ room: 1, at: 9.5, beyond: false });
  // 133 months and a mark 3.9 months past the last bar: five slots, as in 01.
  expect(goalRoom(133, 136.89)).toEqual({ room: 5, at: 136.89, beyond: false });
  expect(goalRoom(133, 160)).toEqual({ room: 6, at: 138.5, beyond: true });
  expect(goalRoom(240, 241)).toEqual({ room: 2, at: 241, beyond: false });
});

it('the mirrored look is a class on the same bars', () => {
  const { unmount } = render(<Wave />);
  expect(wave()).not.toHaveClass('is-mirrored');
  expect(wave().style.getPropertyValue('--slots')).toBe('4');
  unmount();
  render(<Wave look="mirrored" />);
  expect(wave()).toHaveClass('is-mirrored');
  expect(vars(bars(), '--h')).toEqual(['1', '0', '0.5', '0.2']);
});

it('draws a goal past the last bar, in room of its own, out of the reading order', () => {
  const { unmount } = render(
    <Wave goal={{ from: 3.4, at: 5.2, label: '150,000' }} />,
  );
  expect(wave().style.getPropertyValue('--count')).toBe('4');
  expect(wave().style.getPropertyValue('--slots')).toBe('6');
  const goal = wave().querySelector<HTMLElement>('.kit-wave-goal')!;
  expect(goal).toHaveAttribute('aria-hidden', 'true');
  expect(goal).toHaveTextContent('150,000');
  expect(goal.style.getPropertyValue('--goal-from')).toBe('3.4');
  expect(goal.style.getPropertyValue('--goal-at')).toBe('5.2');
  expect(goal).not.toHaveAttribute('data-beyond');
  expect(bars()).toHaveLength(4);
  unmount();
  render(<Wave goal={{ from: 3.5, at: 77.5, label: '1,000' }} />);
  const far = wave().querySelector<HTMLElement>('.kit-wave-goal')!;
  expect(far.style.getPropertyValue('--goal-at')).toBe('5.5');
  expect(far).toHaveAttribute('data-beyond');
});

it('with room for a goal, the pointer maps over the slots and the room picks the last bar', async () => {
  const user = userEvent.setup();
  const spy = vi.fn();
  render(<Wave onSelect={spy} goal={{ from: 3.4, at: 5.2, label: 'G' }} />);
  vi.spyOn(group(), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 600,
  } as DOMRect);
  // Six slots of 100px: bar C spans 200–300px, the room 400–600px.
  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 550 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(spy.mock.calls).toEqual([['d', 'pointer']]);
  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 550 } },
    { coords: { clientX: 250 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(spy.mock.calls).toEqual([
    ['d', 'pointer'],
    ['c', 'keys'],
  ]);
  // 350px is bar D of six slots, where four bars alone would put bar C.
  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 50 } },
    { coords: { clientX: 350 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(spy).toHaveBeenLastCalledWith('d', 'keys');
});

it('names the playhead in a tag that stays inside the wave', () => {
  const tagged = (selected: string | null, tag: WaveTag) => (
    <Waveform
      bars={BARS}
      selected={selected}
      label="Months"
      onSelect={vi.fn()}
      tag={tag}
    />
  );
  const { rerender } = render(
    tagged(null, { title: 'Last listen', text: 'Feb 14, 2025' }),
  );
  const tag = wave().querySelector<HTMLElement>('.kit-wave-tag')!;
  expect(wave()).toHaveClass('has-tag');
  // The page says it in words (the deck's heading and the bars' labels).
  expect(tag).toHaveAttribute('aria-hidden', 'true');
  expect(tag).toHaveTextContent('Last listen Feb 14, 2025');
  // Placed and anchored at the playhead's share of the width: bar D's middle is 3.5 of 4.
  expect(tag.style.getPropertyValue('--tag-at')).toBe('0.875');
  expect(tag.querySelector('.kit-wave-tag-swatch')).toBeNull();
  rerender(tagged('a', { title: 'Jan 2024', text: 'ALPHA 40%', color: 'red' }));
  expect(tag.style.getPropertyValue('--tag-at')).toBe('0.125');
  expect(tag).toHaveTextContent('Jan 2024 ALPHA 40%');
  const swatch = tag.querySelector<HTMLElement>('.kit-wave-tag-swatch')!;
  expect(swatch).toHaveAttribute('aria-hidden', 'true');
  expect(swatch.style.getPropertyValue('--tag-color')).toBe('red');
});

it('adds a band’s detail when it fits too, else keeps the name alone', () => {
  const ro = stubResizeObserver();
  let barWidth = 20;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: Element) {
      const el = this as HTMLElement;
      // A band is as wide as its bars; its text is 8px a character.
      const width = el.classList.contains('kit-wave-band')
        ? Number(el.style.getPropertyValue('--span')) * barWidth
        : el.closest('.kit-wave-band')
          ? (el.textContent ?? '').length * 8
          : 0;
      return { left: 0, width } as DOMRect;
    },
  );
  const many = Array.from({ length: 12 }, (_, i) => ({
    key: String(i),
    value: 1,
    label: `Bar ${i}`,
  }));
  render(
    <Wave
      bars={many}
      bands={[
        {
          start: 0,
          span: 3,
          color: 'red',
          label: 'ALPHA',
          detail: ', 3 in a row',
        },
        {
          start: 3,
          span: 9,
          color: 'blue',
          label: 'BETA',
          detail: ', 9 in a row',
        },
      ]}
    />,
  );
  const all = [...wave().querySelectorAll('.kit-wave-band')];
  const fit = () =>
    all.map((band) =>
      band.hasAttribute('data-bare')
        ? 'bare'
        : band.hasAttribute('data-short')
          ? 'name'
          : 'all',
    );
  // "ALPHA, 3 in a row" is 136px, or 40px without its detail, in 60px. BETA's 128px fits 180px.
  expect(fit()).toEqual(['name', 'all']);
  expect(all.map((band) => band.textContent)).toEqual([
    'ALPHA, 3 in a row',
    'BETA, 9 in a row',
  ]);
  expect(all.map((band) => band.getAttribute('title'))).toEqual([
    'ALPHA, 3 in a row',
    'BETA, 9 in a row',
  ]);
  barWidth = 10;
  ro.trigger();
  expect(fit()).toEqual(['bare', 'name']);
  barWidth = 60;
  ro.trigger();
  expect(fit()).toEqual(['all', 'all']);
});

it('a live bar breathes, and the wave watches the screen only while one does', () => {
  const io = stubObserver();
  const { unmount } = render(<Wave />);
  expect(io.observe).not.toHaveBeenCalled();
  unmount();
  render(
    <Wave
      bars={BARS.map((bar) => (bar.key === 'd' ? { ...bar, live: true } : bar))}
    />,
  );
  expect(screen.getByRole('button', { name: 'D' })).toHaveAttribute(
    'data-live',
  );
  expect(screen.getByRole('button', { name: 'A' })).not.toHaveAttribute(
    'data-live',
  );
  expect(io.observe).toHaveBeenCalledWith(wave());
});

it('a read-only wave is one described picture: no buttons, no tab stop, same marks', async () => {
  const user = userEvent.setup();
  render(
    <>
      <p id="key">Counted listens per month.</p>
      <Waveform
        readOnly
        look="mirrored"
        bars={BARS}
        bands={[{ start: 2, span: 2, color: 'blue', label: 'Number one' }]}
        selected="c"
        tag={{ title: 'Most listens', text: 'C' }}
        label="Listens per month, A to D. Most in A."
        describedBy="key"
      />
    </>,
  );
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(screen.queryByRole('group')).not.toBeInTheDocument();
  const picture = screen.getByRole('img', {
    name: 'Listens per month, A to D. Most in A.',
  });
  expect(picture).toHaveAccessibleDescription('Counted listens per month.');
  expect(wave()).toHaveClass('kit-wave', 'is-readonly', 'is-mirrored');
  // Every bar is still drawn, sized and coloured; the gap is marked as one.
  const drawn = [...picture.querySelectorAll('.kit-wave-bar')];
  expect(drawn.map((bar) => bar.tagName)).toEqual([
    'SPAN',
    'SPAN',
    'SPAN',
    'SPAN',
  ]);
  expect(vars(drawn, '--h')).toEqual(['1', '0', '0.5', '0.2']);
  expect(vars(drawn, '--bar-color')).toEqual(['red', '', 'blue', '']);
  expect(drawn.map((bar) => bar.hasAttribute('data-gap'))).toEqual([
    false,
    true,
    false,
    false,
  ]);
  expect(drawn[2]).toHaveClass('is-hollow');
  expect(drawn[3]).toHaveClass('is-faded');
  // `selected` only places the playhead and its tag.
  expect(wave().style.getPropertyValue('--at')).toBe('2');
  expect(wave().querySelector('.kit-wave-playhead')).toBeInTheDocument();
  expect(wave().querySelector('.kit-wave-tag')).toHaveTextContent(
    'Most listens C',
  );
  // Ticks and bands still draw, out of the reading order.
  expect(wave().querySelector('.kit-wave-ticks')).toHaveTextContent('20242025');
  expect(wave().querySelector('.kit-wave-band')).toHaveTextContent(
    'Number one',
  );
  // Nothing on it takes focus.
  await user.tab();
  expect(document.body).toHaveFocus();
});

const spanOf = (onSelect: Mock): WaveSpan => ({
  onSelect,
  describe: (from, to) => ({
    tag: { title: `${from} to ${to}` },
    spoken: `Span ${from} to ${to}.`,
  }),
});
const box = () =>
  vi.spyOn(group(), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 400,
  } as DOMRect);
const block = () => document.querySelector('.kit-wave-span') as HTMLElement;
const tagText = () => document.querySelector('.kit-wave-tag')?.textContent;

it('span steps move one bar at a time, gaps included', () => {
  expect(spanStep(4, 0, 'ArrowRight')).toBe(1);
  expect(spanStep(4, 3, 'ArrowRight')).toBe(3);
  expect(spanStep(4, 0, 'ArrowLeft')).toBe(0);
  expect(spanStep(4, 2, 'Home')).toBe(0);
  expect(spanStep(4, 2, 'End')).toBe(3);
  expect(spanStep(4, 2, 'Enter')).toBeNull();
  expect(spanStep(0, 0, 'End')).toBeNull();
});

it('with a span, a drag marks the bars and its release hands them over', async () => {
  const user = userEvent.setup();
  const select = vi.fn();
  const picked = vi.fn();
  render(
    <Wave onSelect={select} span={spanOf(picked)} tag={{ title: 'Rest' }} />,
  );
  box();

  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 10 } },
    { coords: { clientX: 250 } },
  ]);
  // Marked from A to C, named by the span, and nothing chosen yet.
  expect(vars([block()], '--span-start')).toEqual(['0']);
  expect(vars([block()], '--span-size')).toEqual(['3']);
  expect(tagText()).toBe('a to c');
  expect(wave()).toHaveAttribute('data-spanning');
  // The bars outside the span step back.
  expect(
    bars()
      .filter((bar) => bar.hasAttribute('data-outside'))
      .map((bar) => bar.getAttribute('aria-label')),
  ).toEqual(['D']);
  expect(picked).not.toHaveBeenCalled();

  await user.pointer([{ coords: { clientX: 390 } }, { keys: '[/MouseLeft]' }]);
  expect(picked.mock.calls).toEqual([['a', 'd']]);
  expect(select).not.toHaveBeenCalled();
  expect(block()).toBeNull();
  expect(tagText()).toBe('Rest');
  expect(wave()).not.toHaveAttribute('data-spanning');
});

it('a span reads the same dragged leftward, and applies outside the bars', async () => {
  const user = userEvent.setup();
  const picked = vi.fn();
  render(<Wave span={spanOf(picked)} />);
  box();

  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 390 } },
    { coords: { clientX: 110 } },
  ]);
  expect(tagText()).toBe('b to d');
  // The pointer leaves the bars and is released over the page.
  await user.pointer([
    { target: document.body, coords: { clientX: -40 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(picked.mock.calls).toEqual([['a', 'd']]);
});

it('Escape drops a dragged span, and a slip or a return picks none', async () => {
  const user = userEvent.setup();
  const select = vi.fn();
  const picked = vi.fn();
  render(<Wave onSelect={select} span={spanOf(picked)} />);
  box();

  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 10 } },
    { coords: { clientX: 390 } },
  ]);
  await user.keyboard('{Escape}');
  expect(block()).toBeNull();
  await user.pointer({ keys: '[/MouseLeft]' });
  expect(picked).not.toHaveBeenCalled();
  expect(select).not.toHaveBeenCalled();

  // Out and back onto the pressed bar: no span, and no click on the bar.
  const a = screen.getByRole('button', { name: 'A' });
  await user.pointer([
    { keys: '[MouseLeft>]', target: a, coords: { clientX: 10 } },
    { coords: { clientX: 390 } },
    { target: a, coords: { clientX: 10 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(picked).not.toHaveBeenCalled();
  expect(select).not.toHaveBeenCalled();

  // A plain click still opens its bar.
  await user.click(screen.getByRole('button', { name: 'C' }));
  expect(select.mock.calls).toEqual([['c', 'pointer']]);
});

it('Shift with the arrows marks a span, Enter hands it over', async () => {
  const user = userEvent.setup();
  const select = vi.fn();
  const picked = vi.fn();
  render(<Wave onSelect={select} span={spanOf(picked)} />);
  const a = screen.getByRole('button', { name: 'A' });
  a.focus();

  await user.keyboard('{Shift>}{ArrowRight}{ArrowRight}{/Shift}');
  expect(vars([block()], '--span-size')).toEqual(['3']);
  expect(screen.getByRole('status')).toHaveTextContent('Span a to c.');
  expect(a).toHaveFocus();
  expect(select).not.toHaveBeenCalled();

  await user.keyboard('{Enter}');
  expect(picked.mock.calls).toEqual([['a', 'c']]);
  // Enter did not also open the focused bar.
  expect(select).not.toHaveBeenCalled();
  expect(block()).toBeNull();
  expect(screen.getByRole('status')).toBeEmptyDOMElement();

  // Escape drops a span; so does a plain arrow, which browses as before.
  await user.keyboard('{Shift>}{End}{/Shift}');
  expect(vars([block()], '--span-size')).toEqual(['4']);
  await user.keyboard('{Escape}');
  expect(block()).toBeNull();
  await user.keyboard('{Shift>}{ArrowRight}{/Shift}{ArrowRight}');
  expect(block()).toBeNull();
  expect(select.mock.calls).toEqual([['c', 'keys']]);
  expect(picked).toHaveBeenCalledTimes(1);
});

it('240-month scrubbing and range sweeps reuse cached layout/styles and focus with preventScroll', async () => {
  const user = userEvent.setup();
  let derivedReads = 0;
  const makeTrackedBar = (i: number): WaveBar => {
    const isGap = i === 120;
    const value = isGap ? 0 : (i % 12) + 1;
    const tick = i % 12 === 0 ? String(2006 + i / 12) : undefined;
    const color = isGap ? undefined : i % 2 === 0 ? 'red' : 'blue';
    const hollow = i === 239;
    const faded = i === 1;
    const bar: WaveBar = {
      key: `m-${String(i).padStart(3, '0')}`,
      value,
      label: `Month ${i}`,
      disabled: isGap,
    };
    Object.defineProperties(bar, {
      value: {
        enumerable: true,
        get: () => {
          derivedReads++;
          return value;
        },
      },
      tick: {
        enumerable: true,
        get: () => {
          derivedReads++;
          return tick;
        },
      },
      color: {
        enumerable: true,
        get: () => {
          derivedReads++;
          return color;
        },
      },
      hollow: {
        enumerable: true,
        get: () => {
          derivedReads++;
          return hollow;
        },
      },
      faded: {
        enumerable: true,
        get: () => {
          derivedReads++;
          return faded;
        },
      },
    });
    return bar;
  };

  const archive = Array.from({ length: 240 }, (_, i) => makeTrackedBar(i));
  const select = vi.fn();
  const { unmount } = render(<Wave bars={archive} onSelect={select} />);
  expect(derivedReads).toBeGreaterThan(0);

  const initialButtons = bars();
  expect(initialButtons).toHaveLength(240);

  derivedReads = 0;
  const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus');

  // Clicking the inner .kit-wave-fill delegates cleanly to the owning bar button.
  const bar119 = initialButtons[119];
  const fill119 = bar119.querySelector('.kit-wave-fill') as HTMLElement;
  await user.click(fill119);
  expect(select).toHaveBeenLastCalledWith('m-119', 'pointer');
  expect(derivedReads).toBe(0);

  // Keyboard navigation skips the gap at 120 and focuses 121 without scrolling.
  focusSpy.mockClear();
  await user.keyboard('{ArrowRight}');
  expect(select).toHaveBeenLastCalledWith('m-121', 'keys');
  expect(initialButtons[121]).toHaveFocus();
  expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
  expect(derivedReads).toBe(0);

  // Non-span pointer drag release focuses the target bar without scrolling.
  vi.spyOn(group(), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 240,
  } as DOMRect);
  focusSpy.mockClear();
  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 10 } },
    { coords: { clientX: 50.5 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(select).toHaveBeenLastCalledWith('m-050', 'keys');
  expect(initialButtons[50]).toHaveFocus();
  expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
  expect(derivedReads).toBe(0);

  // Every bar DOM node remained attached in place.
  const afterButtons = bars();
  for (let i = 0; i < 240; i++) expect(afterButtons[i]).toBe(initialButtons[i]);

  unmount();

  // Range sweeps on the same 240-month archive also skip recomputing cached layout data.
  const picked = vi.fn();
  render(<Wave bars={archive} span={spanOf(picked)} />);
  vi.spyOn(group(), 'getBoundingClientRect').mockReturnValue({
    left: 0,
    width: 240,
  } as DOMRect);
  derivedReads = 0;

  await user.pointer([
    { keys: '[MouseLeft>]', target: group(), coords: { clientX: 10.5 } },
    { coords: { clientX: 30.5 } },
    { coords: { clientX: 60.5 } },
    { keys: '[/MouseLeft]' },
  ]);
  expect(picked).toHaveBeenLastCalledWith('m-010', 'm-060');
  expect(derivedReads).toBe(0);

  // Keyboard range sweep + Enter commit.
  const bar10 = bars()[10];
  bar10.focus();
  await user.keyboard('{Shift>}{ArrowRight}{ArrowRight}{/Shift}{Enter}');
  expect(picked).toHaveBeenLastCalledWith('m-010', 'm-012');
  expect(derivedReads).toBe(0);
});
