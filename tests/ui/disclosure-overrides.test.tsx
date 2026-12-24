import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readdirSync, readFileSync } from 'node:fs';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DisclosureOverrideBadge,
  DisclosureResetFooter,
  formatDisclosureOverrides,
} from '../../src/components/ui';

afterEach(() => {
  cleanup();
});

describe('DisclosureOverrides primitives', () => {
  it('keeps UI primitive component modules free of react-refresh ESLint disables', () => {
    const uiDir = 'src/components/ui';
    const tsxFiles = readdirSync(uiDir)
      .filter((name) => name.endsWith('.tsx'))
      .map((name) => `${uiDir}/${name}`);

    const offenders = tsxFiles.filter((filePath) =>
      /eslint-disable[^\n]*react-refresh\/only-export-components/.test(
        readFileSync(filePath, 'utf8'),
      ),
    );
    expect(offenders).toEqual([]);

    const disclosureSource = readFileSync(
      'src/components/ui/DisclosureOverrides.tsx',
      'utf8',
    );
    expect(disclosureSource).not.toMatch(/eslint-disable/);
    expect(disclosureSource).not.toMatch(
      /export\s+function\s+formatDisclosureOverrides\b/,
    );
  });

  it('formats disclosure overrides with count and middle-dot summary', () => {
    expect(formatDisclosureOverrides([])).toEqual({ count: 0, summary: '' });
    expect(formatDisclosureOverrides(['Since 2022', 'Top 10'])).toEqual({
      count: 2,
      summary: 'Since 2022 · Top 10',
    });
  });

  it('renders DisclosureOverrideBadge only when count is positive', () => {
    const { container, rerender } = render(
      <DisclosureOverrideBadge count={0} />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(<DisclosureOverrideBadge count={2} />);
    const badge = container.querySelector('.ui-disclosure-badge');
    expect(badge).toHaveTextContent('2 changed');
  });

  it('invokes onReset and restores focus to summaryRef from DisclosureResetFooter', async () => {
    const user = userEvent.setup();
    const onReset = vi.fn();
    const summaryRef = createRef<HTMLElement>();

    const { rerender } = render(
      <details open>
        <summary ref={summaryRef}>Fine print</summary>
        <DisclosureResetFooter
          count={0}
          onReset={onReset}
          summaryRef={summaryRef}
        />
      </details>,
    );
    expect(
      screen.queryByRole('button', { name: 'Reset to defaults' }),
    ).toBeNull();

    rerender(
      <details open>
        <summary ref={summaryRef}>Fine print</summary>
        <DisclosureResetFooter
          count={1}
          onReset={onReset}
          summaryRef={summaryRef}
        />
      </details>,
    );

    const button = screen.getByRole('button', { name: 'Reset to defaults' });
    await user.click(button);

    expect(onReset).toHaveBeenCalledTimes(1);
    expect(summaryRef.current).toHaveFocus();
  });
});
