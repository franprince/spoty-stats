import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Equalizer } from '../../src/components/motion/Equalizer';
import {
  barShapes,
  litBars,
  sizedHeights,
} from '../../src/components/motion/equalizer-bars';
import { Flaps } from '../../src/components/motion/Flaps';
import { Odometer } from '../../src/components/motion/Odometer';
import { TierPill } from '../../src/components/motion/TierPill';
import { Vinyl } from '../../src/components/motion/Vinyl';
import { leaveView, stubObserver } from './fixtures/observer';

const vars = (nodes: Iterable<Element>, name: string) =>
  [...nodes].map((node) => (node as HTMLElement).style.getPropertyValue(name));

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
  // Every bar only at a whole share; short of it, one stays dark.
  expect(litBars(1)).toBe(32);
  expect(litBars(1, 12)).toBe(12);
  expect(litBars(0.99)).toBe(31);
  expect(litBars(0.99, 4)).toBe(3);
  expect(litBars(0.999, 12)).toBe(11);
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

it('staggered parts cap their stagger, so a moment ends within MOMENT_MS', () => {
  for (const file of ['flaps', 'odometer', 'tape-spine', 'sleeve']) {
    const css = readFileSync(`src/components/motion/${file}.css`, 'utf8');
    const delays = [...css.matchAll(/animation-delay:([^;]+);/g)].map(
      (m) => m[1],
    );
    expect(delays.length).toBeGreaterThan(0);
    for (const delay of delays)
      expect(delay).toMatch(/min\(var\(--i\) \* \d+ms, 800ms\)/);
  }
});

it('Odometer rolls a changed value in place only when asked', () => {
  const { container, rerender } = render(<Odometer value="2016" roll />);
  expect(container.firstElementChild).toHaveAttribute('data-roll');
  const before = container.querySelectorAll('.kit-odo-digit')[3];
  rerender(<Odometer value="2015" roll />);
  const after = container.querySelectorAll('.kit-odo-digit')[3] as HTMLElement;
  expect(after).toBe(before);
  expect(after.style.getPropertyValue('--n')).toBe('5');
  const { container: home } = render(<Odometer value="12" />);
  expect(home.firstElementChild).not.toHaveAttribute('data-roll');
  expect(readFileSync('src/components/motion/odometer.css', 'utf8')).toMatch(
    /\.kit-odo\[data-roll\] \.kit-odo-digit::before \{\s*transition: transform var\(--motion-base\) var\(--ease-roll\);\s*\}/,
  );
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

it('Flaps re-flip on enter whenever the text changes, keyed on it', () => {
  const { container, rerender } = render(<Flaps text="12" enter />);
  const first = container.firstElementChild!;
  expect(first).toHaveAttribute('data-enter');
  rerender(<Flaps text="12" enter />);
  // The same text keeps its tiles; a new one is a new row, flipped in anew.
  expect(container.firstElementChild).toBe(first);
  rerender(<Flaps text="13" enter />);
  const second = container.firstElementChild!;
  expect(second).not.toBe(first);
  expect(second).toHaveAttribute('data-enter');
  expect(
    [...second.querySelectorAll('.kit-flap')].map((flap) =>
      flap.getAttribute('data-char'),
    ),
  ).toEqual(['1', '3']);
  // Without enter, tiles stay put: they flip only under the page's moment.
  const { container: still, rerender: again } = render(<Flaps text="12" />);
  const tiles = still.querySelector('.kit-flaps')!;
  expect(tiles).not.toHaveAttribute('data-enter');
  again(<Flaps text="13" />);
  expect(still.querySelector('.kit-flaps')).toBe(tiles);

  const css = readFileSync('src/components/motion/flaps.css', 'utf8').replace(
    /\s+/g,
    ' ',
  );
  expect(css).toContain(
    "[data-moment='play'] .kit-flap::before, .kit-flaps[data-enter] .kit-flap::before { animation: kit-flap-flip calc(2 * var(--motion-base)) var(--ease-spring) both;",
  );
  // A flip that answers the user starts at once.
  expect(css).toContain(
    '.kit-flaps[data-enter] .kit-flap::before { animation-delay: min(var(--i) * 120ms, 800ms); }',
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-flaps\[data-enter\] \.kit-flap::before \{ animation: none; \}/,
  );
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
    css.match(
      new RegExp(`(?:^|\\n)\\s*${escape(selector)} \\{([^}]*)\\}`),
    )?.[1] ?? '';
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
  const rise = css.match(/@keyframes kit-eq-rise \{([\s\S]*?)\n {2}\}/)?.[1];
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

it('Equalizer lights only the first bars of values when told how many', () => {
  const lit = (node: Element) =>
    [...node.querySelectorAll('.kit-eq > span')].map((bar) => bar.className);
  const { container } = render(<Equalizer values={[3, 9, 4, 12, 7]} lit={3} />);
  expect(lit(container)).toEqual([
    'is-lit',
    'is-lit',
    'is-lit is-head',
    '',
    '',
  ]);
  // Every bar keeps its height, lit or not.
  expect(vars(container.querySelectorAll('.kit-eq > span'), '--h')).toEqual([
    '25',
    '75',
    '33',
    '100',
    '58',
  ]);
  const { container: all } = render(<Equalizer values={[1, 2]} lit={2} />);
  expect(lit(all)).toEqual(['is-lit', 'is-lit is-head']);
  const { container: none } = render(<Equalizer values={[1, 2]} lit={0} />);
  expect(lit(none)).toEqual(['', '']);
  // Clamped and rounded; omitted, every bar is lit with no head, as before.
  const { container: over } = render(<Equalizer values={[1, 2]} lit={9.4} />);
  expect(lit(over)).toEqual(['is-lit', 'is-lit is-head']);
  const { container: odd } = render(<Equalizer values={[1, 2]} lit={NaN} />);
  expect(lit(odd)).toEqual(['', '']);
  const { container: today } = render(<Equalizer values={[1, 2]} />);
  expect(lit(today)).toEqual(['is-lit', 'is-lit']);
});

it('Vinyl carries its label, tier, progress and spin', () => {
  const { container } = render(
    <Vinyl label={<span>L</span>} tier="gold" progress={1.4} spin />,
  );
  const root = container.firstElementChild as HTMLElement;
  expect(root).toHaveClass('kit-vinyl');
  expect(root).toHaveAttribute('data-tier', 'gold');
  // The tier is the record's own, set on it rather than inherited.
  expect(root.style.getPropertyValue('--vinyl-tier')).toBe('var(--tier-gold)');
  expect(root.className).not.toMatch(/tier-/);
  expect(root).not.toHaveAttribute('aria-hidden');
  expect(root).toHaveAttribute('data-spin');
  expect(root).toHaveAttribute('data-band');
  expect(root.style.getPropertyValue('--progress')).toBe('1');
  expect(root.querySelector('.kit-vinyl-progress')).not.toBeNull();
  expect(root.querySelector('.kit-vinyl-label')).toHaveTextContent('L');
  expect(root.querySelectorAll('*:not(span)')).toHaveLength(0);

  const { container: other } = render(<Vinyl label="L" />);
  const plain = other.firstElementChild as HTMLElement;
  expect(plain).toHaveClass('kit-vinyl');
  expect(plain).not.toHaveAttribute('data-spin');
  expect(plain).not.toHaveAttribute('data-tier');
  expect(plain).not.toHaveAttribute('data-band');
  expect(plain.querySelector('.kit-vinyl-progress')).toBeNull();
  expect(plain.style.getPropertyValue('--vinyl-tier')).toBe('');
  expect(plain.style.getPropertyValue('--vinyl-size')).toBe('100%');
});

it('Vinyl turns its face, label and all, at its own speed', () => {
  const { container } = render(
    <Vinyl label="L" spin turn="1800ms" face={<svg data-testid="face" />} />,
  );
  const root = container.firstElementChild as HTMLElement;
  expect(root.style.getPropertyValue('--vinyl-turn')).toBe('1800ms');
  const face = root.querySelector('.kit-vinyl-disc > .kit-vinyl-face')!;
  expect(face.querySelector('[data-testid="face"]')).not.toBeNull();
  expect(face.querySelector('.kit-vinyl-label')).toHaveTextContent('L');
  const css = readFileSync('src/components/motion/vinyl.css', 'utf8');
  expect(css).toMatch(/\.kit-vinyl \{[^}]*--vinyl-turn: 12s;/);
  expect(css).toMatch(
    /\.kit-vinyl\[data-spin\] \.kit-vinyl-face \{\s*animation: kit-vinyl-spin var\(--vinyl-turn\) linear infinite;/,
  );
  expect(css).not.toMatch(/\[data-spin\] \.kit-vinyl-label/);
  // The label stays above the sheen while it turns: the z-index is on the turning layer.
  expect(css).toMatch(/\.kit-vinyl-face \{[^}]*z-index: 1;/);
  expect(css).not.toMatch(/\.kit-vinyl-label \{[^}]*z-index/);
  const { container: still } = render(<Vinyl label="L" />);
  expect(
    (still.firstElementChild as HTMLElement).style.getPropertyValue(
      '--vinyl-turn',
    ),
  ).toBe('');
});

it('Vinyl is pressed in a colour only when asked', () => {
  const { container, rerender } = render(<Vinyl label={null} />);
  const plain = container.firstElementChild as HTMLElement;
  expect(plain).not.toHaveAttribute('data-pressing');
  expect(plain.style.getPropertyValue('--vinyl-pressing')).toBe('');
  rerender(<Vinyl label={null} pressing="var(--identity-2, #765b9e)" />);
  const pressed = container.firstElementChild as HTMLElement;
  expect(pressed).toHaveAttribute('data-pressing', '');
  expect(pressed.style.getPropertyValue('--vinyl-pressing')).toBe(
    'var(--identity-2, #765b9e)',
  );
});

it('draws a pressing from its colour and the object tokens only', () => {
  const css = readFileSync('src/components/motion/vinyl.css', 'utf8');
  const rules = css.slice(css.indexOf('[data-pressing]'));
  expect(rules).toContain('var(--vinyl-pressing)');
  expect(rules).toContain('var(--mix-dark)');
  expect(rules).toContain('var(--object-paper)');
  expect(css).toMatch(/\[data-pressing\][^{]*\.kit-vinyl-label:empty/);
});

it('Vinyl holds room for a band without drawing one', () => {
  const { container } = render(<Vinyl label="L" band />);
  const root = container.firstElementChild as HTMLElement;
  expect(root).toHaveAttribute('data-band');
  expect(root.querySelector('.kit-vinyl-progress')).toBeNull();
});

it('Vinyl keys its ring and band on its own tier', () => {
  const css = readFileSync('src/components/motion/vinyl.css', 'utf8');
  // No hard-coded tier list, and nothing read from an ancestor's --tier.
  expect(css).not.toMatch(/\.tier-/);
  expect(css).not.toMatch(/var\(--tier[,)]/);
  expect(css).toMatch(/\.kit-vinyl\[data-tier\] > \.kit-vinyl-disc \{/);
  expect(css).toMatch(/\.kit-vinyl\[data-band\] \{\s*--vinyl-inset: 8px;/);
  // An untiered band is the accent, set on the record itself.
  expect(css).toMatch(/\.kit-vinyl \{[^}]*--vinyl-band: var\(--accent\);/);
  expect(css).toMatch(
    /\.kit-vinyl\[data-tier\] \{\s*--vinyl-band: var\(--vinyl-tier\);/,
  );
});

it('Vinyl pauses its spin off-screen', () => {
  const io = stubObserver();
  const { container } = render(<Vinyl label="L" spin />);
  const root = container.querySelector('.kit-vinyl')!;
  expect(io.observe).toHaveBeenCalledWith(root);
  leaveView(io, root);
  expect(root).toHaveAttribute('data-offscreen');
});

it('TierPill shows its short text and speaks its words', () => {
  const { container } = render(
    <TierPill
      tier="silver"
      text="5K"
      spoken="Certified at 5,000 counted listens"
      className="here"
    />,
  );
  const pill = container.firstElementChild as HTMLElement;
  expect(pill).toHaveClass('kit-pill', 'here');
  expect(pill).toHaveAttribute('data-tier', 'silver');
  expect(pill.style.getPropertyValue('--pill-tier')).toBe('var(--tier-silver)');
  expect(pill.querySelector('[aria-hidden="true"]')).toHaveTextContent('5K');
  expect(pill.querySelector('.sr-only')).toHaveTextContent(
    'Certified at 5,000 counted listens',
  );
  expect(pill.querySelectorAll('*:not(span)')).toHaveLength(0);

  const { container: bare } = render(<TierPill text="250" />);
  const untiered = bare.firstElementChild as HTMLElement;
  expect(untiered).not.toHaveAttribute('data-tier');
  expect(untiered.style.getPropertyValue('--pill-tier')).toBe('');
  expect(untiered.querySelector('.sr-only')).toBeNull();
  expect(untiered).toHaveTextContent('250');
});

it('TierPill comes large, and wears the surface without a tier', () => {
  const { container } = render(
    <TierPill tier="gold" text="10K" size="large" />,
  );
  expect(container.firstElementChild).toHaveAttribute('data-size', 'large');
  const { container: small } = render(<TierPill tier="gold" text="10K" />);
  expect(small.firstElementChild).not.toHaveAttribute('data-size');
  const css = readFileSync('src/components/motion/tier-pill.css', 'utf8');
  expect(css).toMatch(
    /\.kit-pill\[data-size='large'\] \{\s*padding: 3px 10px;\s*font-size: 15px;\s*\}/,
  );
  expect(css).toMatch(
    /\.kit-pill:not\(\[data-tier\]\) \{\s*background: var\(--surface-soft\);\s*color: var\(--text\);\s*\}/,
  );
  expect(css).not.toMatch(/plain/);
});

it('Equalizer pauses its dance off-screen', () => {
  const io = stubObserver();
  const { container } = render(<Equalizer share={0.5} />);
  const root = container.querySelector('.kit-eq')!;
  expect(io.observe).toHaveBeenCalledWith(root);
  leaveView(io, root);
  expect(root).toHaveAttribute('data-offscreen');
});
