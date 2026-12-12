import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Sleeve } from '../../src/components/motion/Sleeve';
import { renderKitStyles } from './fixtures/kit-styles';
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
  // A length, not a share, so a shrink-to-fit host can't fold it to 0.
  expect(root.style.getPropertyValue('--sleeve-size')).toBe('160px');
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
  renderKitStyles('sleeve');
  const { container, rerender } = render(<Sleeve art="A" enter />);
  const style = () => getComputedStyle(container.firstElementChild!);
  const flip = style().animation;
  expect(flip).toContain('kit-sleeve-flip calc(2 * var(--motion-base))');
  expect(style().animationDelay).toContain('min(var(--i)');
  rerender(<Sleeve art="A" />);
  expect(style().animation).toBe('');
  container.dataset.moment = 'play';
  expect(style().animation).toBe(flip);
  rerender(<Sleeve art="A" record="up" />);
  expect(style().animation).toBe('');
  const css = sleeveCss();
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

const sleeveCss = () =>
  readFileSync('src/components/motion/sleeve.css', 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');

it('Sleeve keeps its case at size, with or without a record', () => {
  const css = sleeveCss();
  // Alone, the sleeve is the case: size square.
  expect(css).toMatch(
    /\.kit-sleeve \{[^}]*width: var\(--sleeve-size\); aspect-ratio: 1;/,
  );
  // With any record, the sleeve is half again as wide and the case keeps
  // two-thirds of it: still size, so a record never shrinks the case.
  expect(css).toContain(
    '.kit-sleeve[data-record] { width: calc(var(--sleeve-size) * 1.5); aspect-ratio: 3 / 2; }',
  );
  expect(css).toContain(
    '.kit-sleeve[data-record] .kit-sleeve-art { width: calc(100% * 2 / 3); }',
  );
  const { container } = render(<Sleeve art="A" record="peek" size="96px" />);
  expect(
    (container.firstElementChild as HTMLElement).style.getPropertyValue(
      '--sleeve-size',
    ),
  ).toBe('96px');
});

it("Sleeve's record 'in' sits wholly behind the case, its room kept", () => {
  render(<Sleeve art={<span>Art</span>} record="in" label="L" />);
  const sleeve = screen.getByText('Art').closest('.kit-sleeve')!;
  expect(sleeve).toHaveAttribute('data-record', 'in');
  const record = sleeve.querySelector('.kit-sleeve-record')!;
  expect(record).toHaveAttribute('aria-hidden', 'true');
  expect(record.querySelector('.kit-vinyl')).not.toHaveAttribute('data-spin');
  const css = sleeveCss();
  // Unmoved, the record (92% of the side, inset 4%) is inside the case.
  expect(css).toMatch(
    /\.kit-sleeve-record \{ position: absolute; top: 4%; left: calc\(100% \* 2 \/ 75\); width: calc\(100% \* 46 \/ 75\);[^}]*translate: 0 0;/,
  );
  expect(css).not.toMatch(/\[data-record='in'\][^{]*\{[^}]*translate/);
});

it("Sleeve slides its record from 'in' to 'out' without moving anything else", () => {
  stubObserver();
  const { container, rerender } = render(
    <Sleeve art="A" record="in" size="120px" />,
  );
  const sleeve = container.firstElementChild as HTMLElement;
  const record = sleeve.querySelector('.kit-sleeve-record');
  rerender(<Sleeve art="A" record="out" size="120px" />);
  // The same nodes, so the record's translate transitions; the same size.
  expect(container.firstElementChild).toBe(sleeve);
  expect(sleeve.querySelector('.kit-sleeve-record')).toBe(record);
  expect(sleeve).toHaveAttribute('data-record', 'out');
  expect(sleeve.style.getPropertyValue('--sleeve-size')).toBe('120px');
  expect(sleeve.querySelector('.kit-vinyl')).toHaveAttribute('data-spin');
  // Only the record's translate differs between in, peek and out: the box
  // is set once for any record. A standing record (`up`) has its own box.
  const css = sleeveCss();
  for (const m of css.matchAll(/\[data-record='(?!up)\w+'\][^{]*\{([^}]*)\}/g))
    expect(m[1].trim()).toMatch(/^translate: [\d%]+ 0;$/);
});

it('Sleeve stands its record above the case by a share', () => {
  const sleeve = (rise: number) => {
    const { container } = render(
      <Sleeve
        art={<span>A</span>}
        record="up"
        rise={rise}
        pressing="red"
        size="100%"
      />,
    );
    return container.firstElementChild as HTMLElement;
  };
  const half = sleeve(0.5);
  expect(half).toHaveAttribute('data-record', 'up');
  expect(half.style.getPropertyValue('--sleeve-rise')).toBe('0.5');
  const record = half.querySelector('.kit-vinyl')!;
  expect(record).toHaveAttribute('data-pressing', '');
  expect(record).not.toHaveAttribute('data-spin');
  expect(sleeve(1.7).style.getPropertyValue('--sleeve-rise')).toBe('1');
  expect(sleeve(-1).style.getPropertyValue('--sleeve-rise')).toBe('0');
  expect(sleeve(Number.NaN).style.getPropertyValue('--sleeve-rise')).toBe('0');
  expect(sleeve(0.004).style.getPropertyValue('--sleeve-rise')).toBe('0.004');
});

it('keeps a standing sleeve square, and out of the page moment', () => {
  const css = readFileSync('src/components/motion/sleeve.css', 'utf8');
  const up = css.match(/\.kit-sleeve\[data-record='up'\]\s*\{[^}]*\}/)![0];
  expect(up).toContain('width: var(--sleeve-size)');
  expect(up).toContain('aspect-ratio: 1');
  // The case keeps the whole width: no room is held beside it.
  expect(css).toMatch(
    /\[data-record='up'\]\s+\.kit-sleeve-art\s*\{[^}]*width:\s*100%/,
  );
  expect(css).toMatch(
    /\[data-record='up'\]\s+\.kit-sleeve-record\s*\{[^}]*top:\s*calc\(var\(--sleeve-rise\) \* -92%\)/,
  );
});
