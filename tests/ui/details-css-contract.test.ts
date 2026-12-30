// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// The details dialog keeps the bold poster look it had before the dialogs
// shared one contract: nothing about it may become smaller or plainer.
const readCss = (path: string) =>
  readFileSync(path, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ');
const detailsCss = readCss('src/components/details/details.css');
const dialogCss = readCss('src/components/ui/dialog.css');
const rule = (css: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return (
    css.match(new RegExp(`(?:^|\\}) ?${escaped} \\{([^}]*)\\}`))?.[1] ?? ''
  );
};

it('floats the close button in a zero-height sticky row over the deck', () => {
  const row = rule(dialogCss, '.ui-dialog-close-row');
  expect(row).toContain('position: sticky;');
  expect(row).toContain('top: 0;');
  expect(row).toContain('height: 0;');
  expect(row).toContain('justify-content: flex-end;');
  const close = rule(dialogCss, '.ui-dialog-close-floating');
  expect(close).toContain('margin: var(--space-12) var(--space-12) 0 0;');
  expect(close).toContain('padding: var(--space-8);');
  expect(close).toContain('backdrop-filter: blur(6px);');
  expect(
    rule(dialogCss, '.ui-dialog-header .ui-dialog-close-floating'),
  ).toContain('margin: 0;');
});

it('keeps list rows as tall as the plain rows they replaced', () => {
  const button = rule(detailsCss, '.entity-list-button');
  // 12px above and below, as the rows had before they became buttons.
  expect(button).toContain('padding: var(--space-12) var(--space-8);');
  expect(button).toMatch(/margin: 0 calc\(-1 \* var\(--space-8\)\);/);
  expect(rule(detailsCss, '.entity-list li')).not.toMatch(/padding/);
});

it('uses a non-sticky anchor above the sticky tab bar for tab-switch scrolling', () => {
  const anchor = rule(detailsCss, '.details-tabs-anchor');
  expect(anchor).toContain('height: 0;');
  expect(anchor).not.toMatch(/position:\s*(?:sticky|fixed)/);
  const drilledAnchor = rule(
    detailsCss,
    '.details-dialog:has(.ui-dialog-header) .details-tabs-anchor',
  );
  expect(drilledAnchor).toContain('scroll-margin-top: var(--space-56);');
  const tabs = rule(detailsCss, '.details-tabs');
  expect(tabs).toContain('position: sticky;');
  expect(tabs).toContain('top: calc(-1 * var(--space-12));');
  expect(tabs).toContain('bottom: calc(-1 * var(--space-12));');
});

it('docks the drilled-in tabs below the taller touch header', () => {
  const touch = detailsCss.split(
    '@media (max-width: 750px), (pointer: coarse) {',
  )[1];
  expect(touch).toContain(
    'scroll-margin-top: calc(var(--space-56) + var(--space-8));',
  );
  expect(touch).toContain('top: calc(var(--space-40) + var(--space-12));');
  expect(touch).toContain('top: var(--space-56);');
});

it('truncates the top-level sticky header title with ellipsis', () => {
  const title = rule(detailsCss, '.details-header-title');
  expect(title).toContain('min-width: 0;');
  expect(title).toContain('overflow: hidden;');
  expect(title).toContain('color: var(--muted);');
  expect(title).toContain('font-size: var(--fs-meta);');
  expect(title).toContain('text-overflow: ellipsis;');
  expect(title).toContain('white-space: nowrap;');
});
