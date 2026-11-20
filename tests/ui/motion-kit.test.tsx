import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Equalizer } from '../../src/components/motion/Equalizer';
import {
  barShapes,
  litBars,
  sizedHeights,
} from '../../src/components/motion/equalizer-bars';
import { Flaps } from '../../src/components/motion/Flaps';
import { Odometer } from '../../src/components/motion/Odometer';
import { Record } from '../../src/components/motion/Record';

const vars = (nodes: Iterable<Element>, name: string) =>
  [...nodes].map((node) => (node as HTMLElement).style.getPropertyValue(name));

function stubObserver() {
  const spies = {
    callback: (() => {}) as IntersectionObserverCallback,
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
  };
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        spies.callback = callback;
      }
      observe = spies.observe;
      unobserve = spies.unobserve;
      disconnect = spies.disconnect;
    },
  );
  return spies;
}

const leaveView = (io: ReturnType<typeof stubObserver>) =>
  act(() =>
    io.callback(
      [{ isIntersecting: false }] as IntersectionObserverEntry[],
      {} as IntersectionObserver,
    ),
  );

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('barShapes, litBars and sizedHeights', () => {
  expect(barShapes(32).slice(0, 3)).toEqual([
    { height: 30, tempo: 380 },
    { height: 87, tempo: 517 },
    { height: 36, tempo: 654 },
  ]);
  expect(barShapes(32)[31]).toEqual({ height: 74, tempo: 427 });
  expect(litBars(0.34)).toBe(11);
  expect(litBars(0.8458)).toBe(27);
  expect(litBars(0.75, 12)).toBe(9);
  expect(litBars(-1)).toBe(0);
  expect(litBars(2)).toBe(32);
  expect(sizedHeights([0, 5, 10])).toEqual([4, 50, 100]);
  expect(sizedHeights([0, 0])).toEqual([4, 4]);
});

it('Odometer reads its value once and draws digits from their values', () => {
  const { container } = render(<Odometer value="12,345" />);
  expect(container.textContent).toBe('12,345');
  const digits = container.querySelectorAll('.kit-odo-digit');
  expect(vars(digits, '--n')).toEqual(['1', '2', '3', '4', '5']);
  expect(vars(digits, '--i')).toEqual(['0', '1', '3', '4', '5']);
  expect(container.querySelector('.kit-odo-sep')).toHaveAttribute(
    'data-char',
    ',',
  );
  expect(container.querySelector('.kit-odo-roll')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
});

it('Flaps and Odometer cap their stagger, so a moment ends within MOMENT_MS', () => {
  for (const file of ['flaps', 'odometer']) {
    const css = readFileSync(`src/components/motion/${file}.css`, 'utf8');
    const delays = [...css.matchAll(/animation-delay:([^;]+);/g)].map(
      (m) => m[1],
    );
    expect(delays.length).toBeGreaterThan(0);
    for (const delay of delays)
      expect(delay).toMatch(/min\(var\(--i\) \* \d+ms, 800ms\)/);
  }
});

it('Flaps are decorative tiles, one per character', () => {
  const { container } = render(<Flaps text="13" />);
  const root = container.firstElementChild!;
  expect(root).toHaveClass('kit-flaps');
  expect(root).toHaveAttribute('aria-hidden', 'true');
  expect(
    [...root.querySelectorAll('.kit-flap')].map((flap) =>
      flap.getAttribute('data-char'),
    ),
  ).toEqual(['1', '3']);
  expect(container.textContent).toBe('');
});

it('Equalizer lights to a share and ends on a head bar', () => {
  const { container } = render(<Equalizer share={0.34} />);
  const root = container.firstElementChild!;
  expect(root).toHaveClass('kit-eq');
  expect(root).not.toHaveClass('is-fast');
  expect(root).toHaveAttribute('aria-hidden', 'true');
  const bars = [...root.children];
  expect(bars).toHaveLength(32);
  expect(bars.every((bar) => bar.tagName === 'SPAN')).toBe(true);
  const lit = root.querySelectorAll('.is-lit');
  expect(lit).toHaveLength(11);
  expect([...lit].at(-1)).toHaveClass('is-head');
  expect(root.querySelectorAll('.is-head')).toHaveLength(1);
  expect(vars([bars[1]], '--h')).toEqual(['87']);
  expect(vars([bars[1]], '--tempo')).toEqual(['517']);
  expect(container.textContent).toBe('');

  const { container: none } = render(<Equalizer share={0} />);
  expect(none.querySelector('.is-lit')).toBeNull();
  expect(none.querySelector('.is-head')).toBeNull();

  const { container: fast } = render(
    <Equalizer share={0.75} bars={12} fast className="extra" />,
  );
  const quick = fast.firstElementChild!;
  expect(quick).toHaveClass('kit-eq', 'is-fast', 'extra');
  expect(quick.children).toHaveLength(12);
  expect(quick.querySelectorAll('.is-lit')).toHaveLength(9);
});

it('Equalizer keeps one dance phase as a moment ends', () => {
  const css = readFileSync('src/components/motion/equalizer.css', 'utf8');
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rule = (selector: string) =>
    css.match(new RegExp(`(?:^|\\n)${escape(selector)} \\{([^}]*)\\}`))?.[1] ??
    '';
  const dance = (body: string) =>
    body
      .match(/kit-eq-dance[^,;]*/)?.[0]
      .replace(/\s+/g, ' ')
      .trim();
  // Leaving 'play' must not change the running dance, or it jumps mid-loop.
  const still = dance(rule('.kit-eq > .is-lit'));
  expect(still).toMatch(/^kit-eq-dance /);
  expect(dance(rule("[data-moment='play'] .kit-eq > .is-lit"))).toBe(still);
  // The rise scales on its own property, so it adds to the dance.
  const rise = css.match(/@keyframes kit-eq-rise \{([\s\S]*?)\n\}/)?.[1];
  expect(rise).toMatch(/\bscale:/);
  expect(rise).not.toMatch(/transform/);
});

it('Equalizer sizes bars by values', () => {
  const { container } = render(<Equalizer values={[0, 5, 10]} />);
  const bars = container.querySelectorAll('.kit-eq > span');
  expect(bars).toHaveLength(3);
  expect(container.querySelectorAll('.kit-eq > .is-lit')).toHaveLength(3);
  expect(container.querySelector('.is-head')).toBeNull();
  expect(vars(bars, '--h')).toEqual(['4', '50', '100']);
});

it('Record carries its label, tier, progress and spin', () => {
  const { container } = render(
    <Record label={<span>L</span>} tier="gold" progress={1.4} spin />,
  );
  const root = container.firstElementChild as HTMLElement;
  expect(root).toHaveClass('kit-record', 'tier-gold');
  expect(root).not.toHaveAttribute('aria-hidden');
  expect(root).toHaveAttribute('data-spin');
  expect(root.style.getPropertyValue('--progress')).toBe('1');
  expect(root.querySelector('.kit-record-progress')).not.toBeNull();
  expect(root.querySelector('.kit-record-label')).toHaveTextContent('L');
  expect(root.querySelectorAll('*:not(span)')).toHaveLength(0);

  const { container: other } = render(<Record label="L" />);
  const plain = other.firstElementChild as HTMLElement;
  expect(plain).toHaveClass('kit-record');
  expect(plain).not.toHaveAttribute('data-spin');
  expect(plain.querySelector('.kit-record-progress')).toBeNull();
  expect(plain.className).not.toMatch(/tier-/);
  expect(plain.style.getPropertyValue('--record-size')).toBe('100%');
});

it('Record pauses its spin off-screen', () => {
  const io = stubObserver();
  const { container } = render(<Record label="L" spin />);
  const root = container.querySelector('.kit-record')!;
  expect(io.observe).toHaveBeenCalledWith(root);
  leaveView(io);
  expect(root).toHaveAttribute('data-offscreen');
});

it('Equalizer pauses its dance off-screen', () => {
  const io = stubObserver();
  const { container } = render(<Equalizer share={0.5} />);
  const root = container.querySelector('.kit-eq')!;
  expect(io.observe).toHaveBeenCalledWith(root);
  leaveView(io);
  expect(root).toHaveAttribute('data-offscreen');
});
