import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, expect, it, vi, type Mock } from 'vitest';
import {
  barAt,
  keyTarget,
  nearestEnabled,
} from '../../src/components/motion/wave-geometry';
import {
  Waveform,
  type WaveBand,
  type WaveBar,
} from '../../src/components/motion/Waveform';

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
  onSelect: spy = vi.fn(),
}: {
  initial?: string | null;
  bars?: WaveBar[];
  bands?: WaveBand[];
  onSelect?: Mock;
}) {
  const [selected, setSelected] = useState<string | null>(initial);
  return (
    <Waveform
      bars={bars}
      bands={bands}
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
  // Already there: nothing to move to.
  expect(keyTarget(edges, 1, 'Home')).toBeNull();
  expect(keyTarget(edges, 2, 'End')).toBeNull();
  expect(keyTarget([true, true], 0, 'End')).toBeNull();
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
  await user.keyboard('{Home}');
  expect(spy).toHaveBeenCalledTimes(4);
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
