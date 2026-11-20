import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TapeDeck } from '../../src/components/motion/TapeDeck';
import { TapeSpine } from '../../src/components/motion/TapeSpine';
import { leaveView, stubObserver } from './fixtures/observer';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('TapeDeck draws a counter, a labelled cassette, reels and a level', () => {
  const io = stubObserver();
  const { container } = render(
    <TapeDeck
      title="2016"
      subtitle="Saturday · Pearl Jam"
      picture={<span>P</span>}
      color="var(--identity-4)"
      counter="2016"
      reels="rewind"
      progress={0.25}
      level={0.4}
    />,
  );
  const root = container.firstElementChild as HTMLElement;
  const v = (name: string) => root.style.getPropertyValue(name);
  expect(root).toHaveClass('kit-deck');
  expect(root).toHaveAttribute('aria-hidden', 'true');
  expect(root).toHaveAttribute('data-reels', 'rewind');
  expect(root).not.toHaveAttribute('data-blank');
  expect([
    v('--deck-left'),
    v('--deck-right'),
    v('--deck-level'),
    v('--deck-color'),
  ]).toEqual(['0.75', '0.25', '0.4', 'var(--identity-4)']);
  expect(root.querySelector('.kit-deck-counter .kit-odo')).toHaveAttribute(
    'data-roll',
  );
  expect(root.querySelector('.kit-deck-counter')).toHaveTextContent('2016');
  expect(root.querySelector('.kit-deck-photo')).toHaveTextContent('P');
  expect(root.querySelector('.kit-deck-title')).toHaveTextContent('2016');
  expect(root.querySelector('.kit-deck-subtitle')).toHaveTextContent(
    'Saturday · Pearl Jam',
  );
  expect(root.querySelectorAll('.kit-deck-reel > .kit-deck-hub')).toHaveLength(
    2,
  );
  expect(
    root.querySelector('.kit-deck-meter > .kit-deck-needle'),
  ).not.toBeNull();
  expect(root.querySelectorAll('*:not(span)')).toHaveLength(0);
  expect(io.observe).toHaveBeenCalledWith(root);
  leaveView(io, root);
  expect(root).toHaveAttribute('data-offscreen');
});

it("TapeDeck keeps a blank tape's slots and clamps its numbers", () => {
  const io = stubObserver();
  const { container } = render(
    <TapeDeck
      title="2019"
      subtitle="No records on this date"
      color="var(--identity-1)"
      blank
      progress={NaN}
      level={2}
    />,
  );
  const root = container.firstElementChild as HTMLElement;
  expect(root).toHaveAttribute('data-blank');
  expect(root).toHaveAttribute('data-reels', 'still');
  expect(root.style.getPropertyValue('--deck-color')).toBe('');
  expect(root.querySelector('.kit-deck-photo')).toBeEmptyDOMElement();
  expect(root.querySelector('.kit-deck-stripe')).not.toBeNull();
  expect(root.style.getPropertyValue('--deck-right')).toBe('0');
  expect(root.style.getPropertyValue('--deck-level')).toBe('1');
  expect(root.querySelector('.kit-deck-counter')).toBeNull();
  expect(io.instances).toBe(0);
  const { container: bare } = render(<TapeDeck title="Import" reels="wind" />);
  expect(bare.querySelector('.kit-deck-meter')).toBeNull();
  expect(
    (bare.firstElementChild as HTMLElement).style.getPropertyValue(
      '--deck-right',
    ),
  ).toBe('0.5');
});

it('TapeDeck turns its hubs by mode and wraps long names', () => {
  const css = readFileSync(
    'src/components/motion/tape-deck.css',
    'utf8',
  ).replace(/\s+/g, ' ');
  expect(css).toContain(
    ".kit-deck[data-reels='play'] .kit-deck-hub { animation: kit-deck-turn 2400ms linear infinite; }",
  );
  expect(css).toContain(
    ".kit-deck[data-reels='wind'] .kit-deck-hub, .kit-deck[data-reels='rewind'] .kit-deck-hub { animation: kit-deck-turn 480ms linear infinite; }",
  );
  expect(css).toContain(
    ".kit-deck[data-reels='rewind'] .kit-deck-hub { animation-direction: reverse; }",
  );
  expect(css).toMatch(/\.kit-deck-subtitle \{[^}]*-webkit-line-clamp: 2;/);
  expect(css).toMatch(/\.kit-deck-subtitle \{[^}]*overflow-wrap: anywhere;/);
  // As specific as the turning rules ([data-reels='…']) and after them, so the OS setting stops the hubs too.
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-deck\[data-reels\] \.kit-deck-hub \{ animation: none; \}/,
  );
  expect(
    css.indexOf('@media (prefers-reduced-motion: reduce)'),
  ).toBeGreaterThan(
    css.lastIndexOf(".kit-deck[data-reels='rewind'] .kit-deck-hub {"),
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-deck-pack, \.kit-deck-needle \{ transition: none; \}/,
  );
});

it('TapeSpine labels a tape and is read inside a button', () => {
  render(
    <button type="button" aria-current="true">
      <TapeSpine
        title="2016"
        sub="Saturday, 10 years ago"
        color="var(--identity-3)"
        current
        index={2}
      >
        97 listens
      </TapeSpine>
    </button>,
  );
  const button = screen.getByRole('button', {
    name: '2016 Saturday, 10 years ago 97 listens',
  });
  const spine = button.firstElementChild as HTMLElement;
  expect(spine).toHaveClass('kit-spine');
  expect(spine).toHaveAttribute('data-current');
  expect(spine).not.toHaveAttribute('aria-hidden');
  expect(spine.style.getPropertyValue('--spine-color')).toBe(
    'var(--identity-3)',
  );
  expect(spine.style.getPropertyValue('--i')).toBe('2');
  expect(spine.querySelector('.kit-spine-stripe')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
  expect(spine.querySelector('.kit-spine-body')).toHaveTextContent(
    '97 listens',
  );
  expect(spine.querySelectorAll('*:not(span)')).toHaveLength(0);
});

it('TapeSpine marks blanks, keeps long names whole, and 300 spines observe nothing', () => {
  const io = stubObserver();
  const long =
    'ずっと真夜中でいいのに。と植田真梨恵とハンバート ハンバートの夜';
  render(
    <ol>
      {Array.from({ length: 300 }, (_, i) => (
        <li key={i}>
          <TapeSpine
            title={i === 0 ? long : String(2000 + i)}
            blank={i === 1}
            color={i === 1 ? 'var(--identity-1)' : undefined}
            index={i}
          />
        </li>
      ))}
    </ol>,
  );
  const spines = [...document.querySelectorAll('.kit-spine')] as HTMLElement[];
  expect(spines).toHaveLength(300);
  expect(spines[0].querySelector('.kit-spine-title')).toHaveTextContent(long);
  expect(spines[1]).toHaveAttribute('data-blank');
  expect(spines[1].style.getPropertyValue('--spine-color')).toBe('');
  expect(spines[299].style.getPropertyValue('--i')).toBe('299');
  expect(io.instances).toBe(0);
  const css = readFileSync('src/components/motion/tape-spine.css', 'utf8');
  expect(css).toMatch(/\.kit-spine-title \{[^}]*overflow-wrap: anywhere;/);
  expect(css).toMatch(/\.kit-spine-title \{[^}]*-webkit-line-clamp: 2;/);
  expect(css).toMatch(
    /\.kit-spine\[data-blank\] \.kit-spine-stripe \{[^}]*repeating-linear-gradient/,
  );
});

it('TapeSpine slides in from the left, so a rack needs no clip', () => {
  const css = readFileSync('src/components/motion/tape-spine.css', 'utf8');
  expect(css).toMatch(
    /@keyframes kit-spine-in \{\s*from \{\s*opacity: 0;\s*translate: -24px 0;/,
  );
});

it("TapeDeck draws a blank tape's rules in the label's ink, in both themes", () => {
  const css = readFileSync('src/components/motion/tape-deck.css', 'utf8');
  // The label is paper in both themes, so the theme's --line can vanish on it.
  expect(css).not.toContain('var(--line)');
  const rule = (selector: string) =>
    css.match(
      new RegExp(`\\n${selector.replace(/[.[\]]/g, '\\$&')} \\{([^}]*)\\}`),
    )?.[1] ?? '';
  expect(rule('.kit-deck-label')).toMatch(
    /--deck-rule: color-mix\(\s*in srgb,\s*var\(--object-paper-ink\) \d+%,\s*var\(--object-paper\)\s*\);/,
  );
  expect(rule('.kit-deck-stripe')).toContain(
    'background: var(--deck-color, var(--deck-rule));',
  );
  expect(rule('.kit-deck[data-blank] .kit-deck-stripe')).toContain(
    'var(--deck-rule) 0 6px',
  );
  expect(rule('.kit-deck[data-blank] .kit-deck-photo')).toContain(
    'border: 1.5px dashed var(--deck-rule);',
  );
});
