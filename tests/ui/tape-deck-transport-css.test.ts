// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The shared transport draws each deck exactly as its page did before the
// extraction: Coverage's look is the kit default and On this day restores
// its own wider pill keys, base label and base focus ring on top of it.
const sheet = (path: string) => {
  const css = readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
  return (selector: string) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return (
      css.match(new RegExp(`(?:^|[{}]) ?${escaped} \\{([^}]*)\\}`))?.[1] ?? ''
    );
  };
};
const kit = sheet('src/components/motion/tape-deck.css');
const otd = sheet('src/components/moments/time-machine.css');

it('keeps the kit transport as Coverage drew it', () => {
  const keys = kit('.kit-deck-keys');
  expect(keys).toContain('flex: 1 1 200px;');
  expect(keys).toContain('gap: var(--space-8);');
  expect(keys).not.toContain('padding');
  const key = kit('.kit-deck-key');
  expect(key).toContain('margin-bottom: var(--space-6);');
  expect(key).toContain('border-radius: var(--radius-control);');
  const label = kit('.kit-deck-scrub-label');
  expect(label).toContain('display: block;');
  expect(label).toContain('font-weight: 400;');
  // The range keeps the base pill, so its focus ring stays a pill.
  expect(kit('.kit-deck-scrub-range')).not.toContain('border-radius');
  expect(kit('.kit-deck-key:focus-visible')).toContain(
    'outline: 2px solid var(--deck-ink);',
  );
  expect(kit('.kit-deck-scrub-range:focus-visible')).toContain(
    'outline-offset: 2px;',
  );
});

it('keeps On this day’s wider pill keys, label and focus ring', () => {
  const keys = otd('.otd-deck .kit-deck-keys');
  expect(keys).toContain('flex: 1 1 220px;');
  expect(keys).toContain('row-gap: var(--space-12);');
  const key = otd('.otd-deck .kit-deck-key');
  expect(key).toContain('margin-bottom: 0;');
  expect(key).toContain('border-radius: var(--radius-pill);');
  expect(otd('.otd-deck .kit-deck-key:focus-visible')).toContain(
    'outline-color: var(--accent);',
  );
  const label = otd('.otd-deck .kit-deck-scrub-label');
  expect(label).toContain('display: flex;');
  expect(label).toContain('font-weight: 500;');
  expect(otd('.otd-deck .kit-deck-scrub-range')).toContain('border-radius: 0;');
  const ring = otd('.otd-deck .kit-deck-scrub-range:focus-visible');
  expect(ring).toContain('outline-color: var(--accent);');
  expect(ring).toContain('outline-offset: 3px;');
});
