import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Sleeve } from '../../src/components/motion/Sleeve';
import { stubObserver } from './fixtures/observer';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('Sleeve holds its art, and a record when asked', () => {
  const { container } = render(<Sleeve art={<span>A</span>} />);
  const root = container.firstElementChild as HTMLElement;
  expect(root).toHaveClass('kit-sleeve');
  expect(root).not.toHaveAttribute('aria-hidden');
  expect(root).not.toHaveAttribute('data-record');
  expect(root).not.toHaveAttribute('data-enter');
  expect(root.querySelector('.kit-sleeve-art')).toHaveTextContent('A');
  expect(root.querySelector('.kit-vinyl')).toBeNull();
  expect(root.style.getPropertyValue('--sleeve-size')).toBe('100%');
  expect(root.style.getPropertyValue('--i')).toBe('0');

  const { container: peek } = render(
    <Sleeve
      art={<span>A</span>}
      record="peek"
      label={<span>L</span>}
      tier="gold"
      index={3}
      enter
      size="120px"
    />,
  );
  const sleeve = peek.firstElementChild as HTMLElement;
  expect(sleeve).toHaveAttribute('data-record', 'peek');
  expect(sleeve).toHaveAttribute('data-enter');
  expect(sleeve.style.getPropertyValue('--sleeve-size')).toBe('120px');
  expect(sleeve.style.getPropertyValue('--i')).toBe('3');
  const record = sleeve.querySelector('.kit-sleeve-record')!;
  expect(record).toHaveAttribute('aria-hidden', 'true');
  expect(record.querySelector('.kit-vinyl')).toHaveAttribute(
    'data-tier',
    'gold',
  );
  expect(record.querySelector('.kit-vinyl')).not.toHaveAttribute('data-spin');
  expect(record.querySelector('.kit-vinyl-label')).toHaveTextContent('L');
  expect(sleeve.querySelectorAll('*:not(span)')).toHaveLength(0);
});

it('Sleeve turns the record it has pulled out, paused off-screen', () => {
  const io = stubObserver();
  const { container } = render(<Sleeve art="A" record="out" />);
  const vinyl = container.querySelector('.kit-vinyl')!;
  expect(container.firstElementChild).toHaveAttribute('data-record', 'out');
  expect(vinyl).toHaveAttribute('data-spin');
  expect(io.observe).toHaveBeenCalledWith(vinyl);
});

it('Sleeve flips in under the moment or on enter, staggered within MOMENT_MS', () => {
  const css = readFileSync('src/components/motion/sleeve.css', 'utf8').replace(
    /\s+/g,
    ' ',
  );
  // 640ms flip after at most 800ms of stagger: 1440ms.
  expect(css).toContain(
    "[data-moment='play'] .kit-sleeve, .kit-sleeve[data-enter] { animation: kit-sleeve-flip calc(2 * var(--motion-base)) var(--ease-spring) both; animation-delay: min(var(--i) * 70ms, 800ms); }",
  );
  expect(css).toMatch(
    /\.kit-sleeve-record \{[^}]*transition: translate var\(--motion-base\) var\(--ease-out\);/,
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-sleeve\[data-enter\] \{ animation: none; \}/,
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-sleeve-record \{ transition: none; \}/,
  );
  // Slides are shares of the record's own width (92% of the case's side): 22% and 50% of the side.
  expect(css).toMatch(
    /\.kit-sleeve\[data-record='peek'\] \.kit-sleeve-record \{ translate: 24% 0; \}/,
  );
  expect(css).toMatch(
    /\.kit-sleeve\[data-record='out'\] \.kit-sleeve-record \{ translate: 54% 0; \}/,
  );
});
