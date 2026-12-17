import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Medal } from '../../src/components/motion/Medal';
import { noteVectors } from '../../src/components/motion/medal-notes';
import { Plaque } from '../../src/components/motion/Plaque';
import { MOMENT_MS } from '../../src/components/motion/useMoment';

afterEach(cleanup);

it('Medal is decorative, names its tier on a pill and spells no tier by omission', () => {
  const { container } = render(
    <Medal tier="gold" text="10K" label="Gold" burst />,
  );
  const medal = container.firstChild as HTMLElement;
  expect(medal).toHaveClass('kit-medal');
  expect(medal).toHaveAttribute('aria-hidden', 'true');
  expect(medal).toHaveAttribute('data-tier', 'gold');
  expect(medal).not.toHaveAttribute('data-enter');
  expect(medal.style.getPropertyValue('--medal-size')).toBe('120px');
  expect(medal.style.getPropertyValue('--medal-tier')).toBe('var(--tier-gold)');
  expect(medal.querySelector('.kit-pill')).toHaveTextContent('Gold');
  expect(medal.querySelector('.kit-pill')).toHaveAttribute('data-tier', 'gold');
  expect(medal.querySelector('.kit-medal-coin')).toHaveTextContent(/^10K$/);
  expect(medal.querySelectorAll('.kit-medal-note')).toHaveLength(14);
  // Every element is a span, or a note's svg: a medal may sit in a button.
  expect(medal.querySelectorAll(':not(span):not(svg):not(svg *)')).toHaveLength(
    0,
  );

  const { container: plain } = render(
    <Medal text="1K" label="Plain" enter size="64px" />,
  );
  const bare = plain.firstChild as HTMLElement;
  expect(bare).not.toHaveAttribute('data-tier');
  expect(bare.style.getPropertyValue('--medal-tier')).toBe('');
  expect(bare.querySelector('.kit-pill')).not.toHaveAttribute('data-tier');
  expect(bare).toHaveAttribute('data-enter');
  expect(bare.style.getPropertyValue('--medal-size')).toBe('64px');
  expect(bare.querySelectorAll('.kit-medal-note')).toHaveLength(0);
});

it('noteVectors is deterministic and every note lands within MOMENT_MS', () => {
  const notes = noteVectors(14);
  expect(notes).toHaveLength(14);
  expect(noteVectors(14)).toEqual(notes);
  for (const v of notes) {
    expect(v.delay).toBeGreaterThanOrEqual(0);
    expect(v.delay + 1000).toBeLessThanOrEqual(MOMENT_MS);
    expect([0, 1, 2, 3]).toContain(v.shape);
    expect(Math.hypot(v.dx, v.dy)).toBeGreaterThan(0.5);
  }
  expect(notes.filter((v) => v.dy < 0).length).toBeGreaterThanOrEqual(10);
  expect(noteVectors(0)).toEqual([]);
});

it('Medal flips in, glints and bursts within MOMENT_MS, however late it starts', () => {
  const css = readFileSync('src/components/motion/medal.css', 'utf8')
    .replace(/\s+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')');
  // Each entrance's delay is capped so that, with its duration, it ends by
  // 2000ms even when a page sets a long --medal-delay.
  expect(css).toContain(
    'animation-delay: min(var(--medal-delay, 0ms), calc(2000ms - 2.5 * var(--motion-base)));',
  );
  expect(css).toContain(
    'animation-delay: min(calc(var(--medal-delay, 0ms) + var(--note-delay)), 1000ms);',
  );
  expect(css).toMatch(
    /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.kit-medal\[data-enter\] \.kit-medal-coin[^{]*\{ animation: none; \}/,
  );
});

it('Plaque reads its tier, figure, unit and name as one heading', () => {
  render(
    <Plaque
      tier="gold"
      art={<span />}
      figure="10,000"
      unit="counted listens of"
      name="植田真梨恵"
      spoken="Gold milestone:"
      headingId="h"
      foot="Recorded since Sep 6, 2015"
    >
      Reached on Sep 4, 2025.
    </Plaque>,
  );
  const heading = screen.getByRole('heading', { level: 2 });
  expect(heading).toHaveAccessibleName(
    'Gold milestone: 10,000 counted listens of 植田真梨恵',
  );
  expect(heading).toHaveAttribute('id', 'h');
  const article = screen.getByRole('article', {
    name: 'Gold milestone: 10,000 counted listens of 植田真梨恵',
  });
  expect(article).toHaveClass('kit-plaque');
  expect(article).toHaveAttribute('data-tier', 'gold');
  expect(article.style.getPropertyValue('--plaque-tier')).toBe(
    'var(--tier-gold)',
  );
  expect(screen.getByText('Music Stats')).toBeInTheDocument();
  expect(screen.getByText('Recorded since Sep 6, 2015')).toBeInTheDocument();
  expect(screen.getByRole('paragraph')).toHaveTextContent(
    'Reached on Sep 4, 2025.',
  );
  // The bars are decorative and lit all the way.
  const bars = article.querySelectorAll('.kit-plaque-eq .kit-eq > span');
  expect(bars.length).toBeGreaterThan(0);
  expect(article.querySelectorAll('.kit-plaque-eq .is-lit')).toHaveLength(
    bars.length,
  );
});

it("Plaque keeps a page's own paragraphs, a suffix and a by line", () => {
  render(
    <Plaque
      tier="archive"
      art={<span />}
      figure="100,000"
      suffix="th"
      unit="counted listen"
      name="Black"
      by="by Pearl Jam"
      spoken="Archive milestone:"
      headingLevel={3}
    >
      <p id="line">Played on Mar 2, 2024.</p>
      <p>412 days after the 50,000th.</p>
    </Plaque>,
  );
  expect(screen.getByRole('heading', { level: 3 })).toHaveAccessibleName(
    'Archive milestone: 100,000th counted listen Black',
  );
  expect(screen.getAllByRole('paragraph').map((p) => p.textContent)).toEqual([
    'by Pearl Jam',
    'Played on Mar 2, 2024.',
    '412 days after the 50,000th.',
  ]);
  expect(document.getElementById('line')?.parentElement).toHaveClass(
    'kit-plaque-lines',
  );
});

it('Plaque without a tier wears the surface', () => {
  const { container } = render(
    <Plaque art={<span />} figure="250" unit="counted listens of" name="Ran" />,
  );
  const article = container.querySelector('article.kit-plaque')!;
  expect(article).not.toHaveAttribute('data-tier');
  expect(article).not.toHaveAttribute('style');
  expect(screen.getByRole('heading', { level: 2 })).toHaveAccessibleName(
    '250 counted listens of Ran',
  );
  expect(container.querySelector('.kit-plaque-lines')).toBeNull();
});

it('Plaque omits .kit-plaque-lines when all children are null, undefined, or booleans', () => {
  const { container } = render(
    <Plaque art={<span />} figure="250" unit="counted listens of" name="Ran">
      {false}
      {true}
      {null}
      {undefined}
      {[false, [null, undefined]]}
    </Plaque>,
  );
  expect(container.querySelector('.kit-plaque-lines')).toBeNull();
});

it('Plaque flattens nested arrays, preserves numeric 0, and mixes strings with elements without key warnings', () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const { container } = render(
      <Plaque art={<span />} figure="250" unit="counted listens of" name="Ran">
        {false}
        {'Plain lead line.'}
        {[
          null,
          <p key="k1">From nested array.</p>,
          [0, true, <div id="mixed-div">Extra block</div>],
        ]}
        <p id="direct-p">Trailing paragraph.</p>
      </Plaque>,
    );

    const lines = container.querySelector('.kit-plaque-lines');
    expect(lines).not.toBeNull();
    expect(Array.from(lines!.children).map((el) => el.tagName)).toEqual([
      'P',
      'P',
      'P',
      'DIV',
      'P',
    ]);
    expect(Array.from(lines!.children).map((el) => el.textContent)).toEqual([
      'Plain lead line.',
      'From nested array.',
      '0',
      'Extra block',
      'Trailing paragraph.',
    ]);
    expect(document.getElementById('mixed-div')?.parentElement).toBe(lines);
    expect(document.getElementById('direct-p')?.parentElement).toBe(lines);
    expect(consoleError).not.toHaveBeenCalled();
  } finally {
    consoleError.mockRestore();
  }
});
