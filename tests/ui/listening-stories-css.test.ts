// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import postcss, { type AtRule, type Rule } from 'postcss';

const css = readFileSync('src/components/listening-stories.css', 'utf8');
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

it('keeps .story-panel > .story-fields > label inline with auto-width select above 480px', () => {
  const label = declarationsFor('.story-panel > .story-fields > label');
  expect(label['flex-direction']).toBe('row');
  expect(label['align-items']).toBe('center');

  const select = declarationsFor(
    '.story-panel > .story-fields > label > select',
  );
  expect(select['width']).toBe('auto');
});

it('stacks .story-panel > .story-fields > label and expands its select to full width on mobile', () => {
  const mobile = '(max-width: 480px)';

  const fields = declarationsFor('.story-fields', mobile);
  expect(fields['flex-direction']).toBe('column');
  expect(fields['align-items']).toBe('stretch');

  const label = declarationsFor('.story-panel > .story-fields > label', mobile);
  expect(label['flex-direction']).toBe('column');
  expect(label['align-items']).toBe('stretch');

  const select = declarationsFor(
    '.story-panel > .story-fields > label > select',
    mobile,
  );
  expect(select['width']).toBe('100%');
});
