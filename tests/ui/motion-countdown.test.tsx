import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  Countdown,
  type CountdownEntry,
} from '../../src/components/motion/Countdown';
import {
  countdownMs,
  PULL_MS,
  rankWeight,
  ROLL_MS,
  stepMs,
} from '../../src/components/motion/countdown-timing';
import {
  useCountdown,
  type CountdownState,
} from '../../src/components/motion/useCountdown';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('keeps the lower half quick and the top three slow', () => {
  expect([19, 10, 9, 3, 2, 1].map(stepMs)).toEqual([
    400, 400, 720, 720, 1400, 2300,
  ]);
  expect(countdownMs(20)).toBe(10 * 400 + 7 * 720 + 1400 + 2300 + ROLL_MS);
  expect(countdownMs(20)).toBe(15140);
  expect(countdownMs(1)).toBe(ROLL_MS);
  expect(countdownMs(0)).toBe(0);
});

it('starts finished, then counts from the last entry to number one', () => {
  vi.useFakeTimers();
  const { result } = renderHook(() => useCountdown(20));
  expect(result.current).toMatchObject({
    at: 0,
    phase: 'one',
    playing: false,
    reveal: 0,
  });
  act(() => result.current.play());
  const seen: number[] = [result.current.at];
  while (result.current.phase === 'count') {
    act(() => vi.advanceTimersByTime(stepMs(result.current.at)));
    if (result.current.phase === 'count') seen.push(result.current.at);
  }
  expect(seen).toEqual(Array.from({ length: 19 }, (_, i) => 19 - i));
  expect(result.current).toMatchObject({ phase: 'roll', playing: true });
  act(() => vi.advanceTimersByTime(ROLL_MS - 1));
  expect(result.current.phase).toBe('roll');
  act(() => vi.advanceTimersByTime(1));
  expect(result.current).toMatchObject({
    at: 0,
    phase: 'one',
    playing: false,
    reveal: 1,
    run: 1,
  });
});

it('finishes on number one at once, with or without the drop', () => {
  vi.useFakeTimers();
  const { result } = renderHook(() => useCountdown(5));
  act(() => result.current.play());
  act(() => vi.advanceTimersByTime(stepMs(4)));
  expect(result.current.at).toBe(3);
  act(() => result.current.finish());
  expect(result.current).toMatchObject({
    phase: 'one',
    playing: false,
    reveal: 1,
  });
  // The clock is stopped: nothing moves on.
  act(() => vi.advanceTimersByTime(countdownMs(5)));
  expect(result.current.reveal).toBe(1);
  act(() => result.current.finish(false));
  expect(result.current.reveal).toBe(1);
});

it('goes straight to the drum roll for one entry, and stays put for none', () => {
  vi.useFakeTimers();
  const one = renderHook(() => useCountdown(1));
  act(() => one.result.current.play());
  expect(one.result.current).toMatchObject({ phase: 'roll', playing: true });
  act(() => vi.advanceTimersByTime(ROLL_MS));
  expect(one.result.current).toMatchObject({ phase: 'one', reveal: 1 });
  const none = renderHook(() => useCountdown(0));
  act(() => none.result.current.play());
  expect(none.result.current).toMatchObject({ phase: 'one', playing: false });
});

it('replays from the top when played again mid-count', () => {
  vi.useFakeTimers();
  const { result } = renderHook(() => useCountdown(6));
  act(() => result.current.play());
  // Each step's timer starts once the step before it is drawn.
  act(() => vi.advanceTimersByTime(stepMs(5)));
  act(() => vi.advanceTimersByTime(stepMs(4)));
  expect(result.current.at).toBe(3);
  act(() => result.current.play());
  expect(result.current).toMatchObject({ at: 5, run: 2, playing: true });
});

it('weighs the numeral from light at the bottom to heavy at the top', () => {
  expect(rankWeight(20, 20)).toBe(260);
  expect(rankWeight(1, 20)).toBe(800);
  expect(rankWeight(1, 1)).toBe(800);
});

const entries: CountdownEntry[] = ['A', 'B', 'C', 'D'].map((name, i) => ({
  key: name,
  rank: i + 1,
  value: 40 - i * 10,
  art: <span>{name} art</span>,
  thumb: <span>{name} thumb</span>,
}));
const at = (state: Partial<CountdownState>): CountdownState => ({
  at: 0,
  phase: 'one',
  playing: false,
  reveal: 0,
  run: 0,
  ...state,
});
const stage = (state: CountdownState) => (
  <Countdown
    entries={entries}
    state={state}
    head={<h2>Head</h2>}
    callout={<p>Callout</p>}
    controls={<button type="button">Control</button>}
  />
);

it('shows the entry on the podium, and reveals the rack from the bottom', () => {
  const { container } = render(
    stage(at({ at: 2, phase: 'count', playing: true, run: 1 })),
  );
  const root = container.querySelector('.kit-countdown')!;
  expect(root).toHaveAttribute('data-phase', 'count');
  expect(root.querySelector('.kit-countdown-podium')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(root.querySelector('.kit-countdown-rack')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(root.querySelector('.kit-countdown-rank')).toHaveTextContent('3');
  const sleeve = root.querySelector('.kit-countdown-slot .kit-sleeve')!;
  expect(sleeve).toHaveTextContent('C art');
  expect(sleeve).toHaveAttribute('data-enter');
  expect(sleeve).not.toHaveAttribute('data-record');
  const cols = [...root.querySelectorAll('.kit-countdown-col')];
  expect(cols.map((col) => col.hasAttribute('data-lit'))).toEqual([
    false,
    false,
    true,
    true,
  ]);
  expect(cols[2]).toHaveAttribute('data-current');
  // The bars run from the last entry: two are lit, the newest the head.
  const bars = [...root.querySelectorAll('.kit-eq > span')];
  expect(bars.map((bar) => bar.className)).toEqual([
    'is-lit',
    'is-lit is-head',
    '',
    '',
  ]);
  expect(root.querySelector('.kit-countdown-eq')).toHaveAttribute('dir', 'rtl');
  // Readers get the head, the callout and the controls; the stage is shown.
  expect(root).toHaveTextContent('Head');
  expect(root).toHaveTextContent('Callout');
});

it('shakes a blank sleeve in the roll, then drops number one with its record out', () => {
  vi.useFakeTimers();
  const { container, rerender } = render(
    stage(at({ phase: 'roll', playing: true, run: 1 })),
  );
  const slot = () => container.querySelector('.kit-countdown-slot')!;
  expect(slot().querySelector('.kit-countdown-shake')).toHaveTextContent('?');
  expect(
    container.querySelectorAll('.kit-countdown-col[data-lit]'),
  ).toHaveLength(3);
  rerender(stage(at({ reveal: 1, run: 1 })));
  expect(slot().querySelector('.kit-countdown-drop')).toHaveAttribute(
    'data-drop',
  );
  expect(slot().querySelector('.kit-countdown-burst')).not.toBeNull();
  // The record waits in the sleeve, then slides out.
  expect(slot().querySelector('.kit-sleeve')).toHaveAttribute(
    'data-record',
    'in',
  );
  act(() => vi.advanceTimersByTime(PULL_MS));
  expect(slot().querySelector('.kit-sleeve')).toHaveAttribute(
    'data-record',
    'out',
  );
  expect(
    container.querySelectorAll('.kit-countdown-col[data-lit]'),
  ).toHaveLength(4);
});

it('opens finished with number one out and nothing dropping', () => {
  const { container } = render(stage(at({})));
  const slot = container.querySelector('.kit-countdown-slot')!;
  expect(slot.querySelector('.kit-sleeve')).toHaveAttribute(
    'data-record',
    'out',
  );
  expect(slot.querySelector('[data-drop]')).toBeNull();
  expect(slot.querySelector('.kit-countdown-burst')).toBeNull();
  expect(container.querySelector('.kit-countdown')).not.toHaveAttribute(
    'data-live',
  );
});

it('draws nothing for an empty chart', () => {
  const { container } = render(
    <Countdown
      entries={[]}
      state={at({})}
      head={null}
      callout={null}
      controls={null}
    />,
  );
  expect(container).toBeEmptyDOMElement();
});
