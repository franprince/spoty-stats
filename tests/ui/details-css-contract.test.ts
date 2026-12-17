import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The details dialog keeps the bold poster look it had before the dialogs
// shared one contract: nothing about it may become smaller or plainer.
const css = readFileSync('src/components/details/details.css', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\s+/g, ' ');
const rule = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (
    css.match(new RegExp(`(?:^|\\}) ?${escaped} \\{([^}]*)\\}`))?.[1] ?? ''
  );
};

it('floats the close button in a zero-height sticky row over the deck', () => {
  const row = rule('.details-close-row');
  expect(row).toContain('position: sticky;');
  expect(row).toContain('top: 0;');
  expect(row).toContain('height: 0;');
  expect(row).toContain('justify-content: flex-end;');
  const close = rule('.details-dialog .dialog-close');
  expect(close).toContain('margin: var(--space-12) var(--space-12) 0 0;');
  expect(close).toContain('backdrop-filter: blur(6px);');
  expect(rule('.dialog-close')).toContain('padding: var(--space-8);');
});

it('keeps list rows as tall as the plain rows they replaced', () => {
  const button = rule('.entity-list-button');
  // 12px above and below, as the rows had before they became buttons.
  expect(button).toContain('padding: var(--space-12) var(--space-8);');
  expect(button).toMatch(/margin: 0 calc\(-1 \* var\(--space-8\)\);/);
  expect(rule('.entity-list li')).not.toMatch(/padding/);
});
