// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import postcss, { type AtRule, type Rule } from 'postcss';

const css = readFileSync('src/components/favorites/rankings.css', 'utf8');
const root = postcss.parse(css);

function declarationsFor(selector: string, mediaParams?: string) {
  const decls: Record<string, string> = {};
  root.walkRules((rule: Rule) => {
    if (rule.selector.trim() !== selector) return;
    const parent = rule.parent;
    const inMedia =
      parent?.type === 'atrule' && (parent as AtRule).name === 'media'
        ? (parent as AtRule).params.trim()
        : undefined;
    if (inMedia !== mediaParams) return;
    rule.walkDecls((decl) => {
      decls[decl.prop] = decl.value.trim();
    });
  });
  return decls;
}

it('wraps .ranking-count text so long queries cannot overflow narrow viewports', () => {
  const count = declarationsFor('.ranking-count');
  expect(count['white-space']).toBe('normal');
  expect(count['overflow-wrap']).toBe('anywhere');
  expect(count['max-width']).toBe('100%');

  const empty = declarationsFor('.rankings-panel .ui-empty');
  expect(empty['grid-template-columns']).toBe('minmax(0, 1fr)');
  expect(empty['overflow-wrap']).toBe('anywhere');
  expect(
    declarationsFor('.rankings-panel .ui-empty > .ui-title')['max-width'],
  ).toBe('100%');
});

it('stacks .ranking-search-bar vertically and keeps the search input full-width on mobile', () => {
  const mobile = '(max-width: 750px)';
  const bar = declarationsFor('.ranking-search-bar', mobile);
  expect(bar['flex-direction']).toBe('column');
  expect(bar['align-items']).toBe('stretch');
  expect(bar['flex-wrap']).toBeUndefined();
  expect(bar['gap']).toBe('var(--space-8)');
  expect(bar['margin-bottom']).toBe('var(--space-8)');

  const search = declarationsFor('.ranking-search-bar > .ui-search', mobile);
  expect(search['flex']).toBe('none');
  expect(search['width']).toBe('100%');
  expect(search['max-width']).toBe('none');

  const count = declarationsFor('.ranking-search-bar > .ranking-count', mobile);
  expect(count['margin']).toBe('0');
});
