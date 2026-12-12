import { readFileSync } from 'node:fs';
import { parse } from 'postcss';
import { render } from '@testing-library/react';

// jsdom parses @layer but ignores it in getComputedStyle. Apply just this
// part's rules, scoped to the test by Testing Library's normal cleanup.
export function renderKitStyles(part: string) {
  const css = parse(readFileSync(`src/components/motion/${part}.css`, 'utf8'));
  css.walkAtRules('layer', (layer) => {
    if (layer.nodes) layer.replaceWith(...layer.nodes);
  });
  render(<style>{css.toString()}</style>);
}
