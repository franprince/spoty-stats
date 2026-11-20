import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { clamp01 } from '../../src/components/motion/clamp';
import { Turntable } from '../../src/components/motion/Turntable';
import {
  grooveRings,
  litGrooves,
  needleReach,
  TURN,
} from '../../src/components/motion/turntable-geometry';
import { leaveView, stubObserver } from './fixtures/observer';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('clamp01 and the groove geometry', () => {
  expect([clamp01(-1), clamp01(0.4), clamp01(2), clamp01(NaN)]).toEqual([
    0, 0.4, 1, 0,
  ]);
  expect(grooveRings(0)).toEqual([]);
  expect(grooveRings(2)).toEqual([
    { r: 45.33, stroke: 2.67 },
    { r: 42, stroke: 2.67 },
  ]);
  const forty = grooveRings(40);
  expect([forty[0], forty[39]]).toEqual([
    { r: 46.75, stroke: 0.4 },
    { r: 27.25, stroke: 0.4 },
  ]);
  expect([
    litGrooves(0, 4),
    litGrooves(0.01, 40),
    litGrooves(0.5, 2),
    litGrooves(1, 4),
    litGrooves(NaN, 4),
  ]).toEqual([0, 1, 1, 4, 0]);
  expect(needleReach(1, 4)).toBeCloseTo(2 / 3);
  expect([
    needleReach(0.5, 40),
    needleReach(2, 40),
    needleReach(-1, 4),
    needleReach(0.5, 0),
  ]).toEqual([0.5, 1, 0, 0.5]);
  expect(TURN).toEqual({ 33: '1800ms', 45: '1333ms' });
});

it('Turntable plays a record with its grooves', () => {
  const grooves = [
    { share: 0.5, color: 'var(--identity-1)' },
    { share: 1.4, color: 'var(--identity-2)' },
  ];
  const { container } = render(
    <Turntable
      label={<span>L</span>}
      tier="gold"
      grooves={grooves}
      progress={0.5}
      playing
      rpm={45}
      enter
      size="240px"
    />,
  );
  const root = container.firstElementChild as HTMLElement;
  expect(root).toHaveClass('kit-tt');
  expect(root).toHaveAttribute('aria-hidden', 'true');
  expect(root).toHaveAttribute('data-playing');
  expect(root).toHaveAttribute('data-enter');
  expect(root).not.toHaveAttribute('data-empty');
  expect(root.style.getPropertyValue('--tt-size')).toBe('240px');
  expect(Number(root.style.getPropertyValue('--tt-reach'))).toBeCloseTo(
    needleReach(0.5, 2),
  );
  const record = root.querySelector('.kit-tt-record .kit-vinyl') as HTMLElement;
  expect(record).toHaveAttribute('data-tier', 'gold');
  expect(record).toHaveAttribute('data-spin');
  expect(record.style.getPropertyValue('--vinyl-turn')).toBe('1333ms');
  const rings = [
    ...record.querySelectorAll(
      '.kit-vinyl-face svg.kit-tt-grooves circle.kit-tt-groove',
    ),
  ] as SVGElement[];
  expect(record.querySelectorAll('circle')).toHaveLength(2);
  expect(rings.map((c) => c.getAttribute('r'))).toEqual(['45.33', '42']);
  expect(rings.map((c) => c.getAttribute('stroke-width'))).toEqual([
    '2.67',
    '2.67',
  ]);
  expect(rings.map((c) => c.getAttribute('stroke-dasharray'))).toEqual([
    '0.5 1',
    '1 1',
  ]);
  expect(rings.every((c) => c.getAttribute('pathLength') === '1')).toBe(true);
  expect(rings.map((c) => c.hasAttribute('data-lit'))).toEqual([true, false]);
  expect(rings[0].style.getPropertyValue('--groove')).toBe('var(--identity-1)');
  expect(root.querySelector('.kit-tt-arm > .kit-tt-head')).not.toBeNull();
  expect(root.querySelectorAll(':not(span):not(svg):not(circle)')).toHaveLength(
    0,
  );
});

it('Turntable rests its arm when stopped, and holds an empty platter', () => {
  const io = stubObserver();
  const { container } = render(<Turntable label="L" />);
  const root = container.firstElementChild as HTMLElement;
  expect(root).not.toHaveAttribute('data-playing');
  const vinyl = root.querySelector('.kit-vinyl') as HTMLElement;
  expect(vinyl).not.toHaveAttribute('data-spin');
  expect(vinyl.style.getPropertyValue('--vinyl-turn')).toBe('1800ms');
  expect(root.querySelector('.kit-tt-grooves')).toBeNull();
  expect(io.instances).toBe(0);
  const { container: empty } = render(<Turntable playing />);
  const bare = empty.firstElementChild as HTMLElement;
  expect(bare).toHaveAttribute('data-empty');
  expect(bare).not.toHaveAttribute('data-playing');
  expect(bare.querySelector('.kit-tt-record')).toBeNull();
  expect(bare.style.getPropertyValue('--tt-size')).toBe('100%');
});

it('Turntable pauses its turning record off-screen', () => {
  const io = stubObserver();
  const { container } = render(<Turntable label="L" playing />);
  const vinyl = container.querySelector('.kit-vinyl')!;
  expect(io.observe).toHaveBeenCalledWith(vinyl);
  leaveView(io, vinyl);
  expect(vinyl).toHaveAttribute('data-offscreen');
});

it('Turntable drops the record, then swings the arm on, within MOMENT_MS', () => {
  const css = readFileSync(
    'src/components/motion/turntable.css',
    'utf8',
  ).replace(/\s+/g, ' ');
  // 640ms drop; the arm runs 560ms after it: 1200ms in all. Neither holds its
  // end (backwards, not both), so after an enter the arm's rotate transition
  // still glides it to each new progress.
  expect(css).toContain(
    "[data-moment='play'] .kit-tt-record, .kit-tt[data-enter] .kit-tt-record { animation: kit-tt-drop calc(2 * var(--motion-base)) var(--ease-out) backwards; }",
  );
  expect(css).toContain(
    "[data-moment='play'] .kit-tt[data-playing] .kit-tt-arm, .kit-tt[data-enter][data-playing] .kit-tt-arm { animation: kit-tt-arm calc(var(--motion-moment) - 2 * var(--motion-base)) var(--ease-spring) calc(2 * var(--motion-base)) backwards; }",
  );
  expect(css).toMatch(
    /\.kit-tt-arm \{[^}]*transition: rotate var\(--motion-base\) var\(--ease-out\);/,
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-tt\[data-enter\] \.kit-tt-record[^{]*\{ animation: none; \}/,
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-tt-arm[^{]*\{ transition: none; \}/,
  );
});
