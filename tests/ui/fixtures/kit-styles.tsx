import { readFileSync } from 'node:fs';
import { render } from '@testing-library/react';

// jsdom parses @layer but ignores it in getComputedStyle. Apply just this
// part's rules, scoped to the test by Testing Library's normal cleanup.
export function renderKitStyles(part: string) {
  const css = readFileSync(`src/components/motion/${part}.css`, 'utf8');
  render(
    <style>{css.slice(css.indexOf('{') + 1, css.lastIndexOf('}'))}</style>,
  );
}
