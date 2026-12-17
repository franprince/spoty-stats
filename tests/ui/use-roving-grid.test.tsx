import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { useRovingGrid } from '../../src/components/use-roving-grid';

afterEach(cleanup);

function GridHarness({
  count,
  columns,
  initialIndex = 0,
  resetKey,
  onPageMove,
}: {
  count: number;
  columns: number;
  initialIndex?: number;
  resetKey?: string | number;
  onPageMove?: (index: number, direction: -1 | 1) => number;
}) {
  const { getCellProps } = useRovingGrid({
    count,
    columns,
    initialIndex,
    resetKey,
    onPageMove,
  });
  return (
    <div>
      <button type="button">Before</button>
      <div>
        {Array.from({ length: count }, (_, index) => (
          <button key={index} type="button" {...getCellProps(index)}>
            Cell {index}
          </button>
        ))}
      </div>
      <button type="button">After</button>
    </div>
  );
}

describe('useRovingGrid', () => {
  it('exposes a single Tab stop and moves DOM focus with arrows, Home, and End', async () => {
    const user = userEvent.setup();
    render(<GridHarness count={9} columns={3} initialIndex={4} />);

    const cell = (i: number) =>
      screen.getByRole('button', { name: `Cell ${i}` });
    expect(cell(4)).toHaveAttribute('tabindex', '0');
    for (let i = 0; i < 9; i++) {
      if (i !== 4) expect(cell(i)).toHaveAttribute('tabindex', '-1');
    }

    await user.tab();
    expect(screen.getByRole('button', { name: 'Before' })).toHaveFocus();
    await user.tab();
    expect(cell(4)).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(cell(5)).toHaveFocus();
    expect(cell(5)).toHaveAttribute('tabindex', '0');
    expect(cell(4)).toHaveAttribute('tabindex', '-1');

    await user.keyboard('{ArrowLeft}');
    expect(cell(4)).toHaveFocus();

    await user.keyboard('{ArrowDown}');
    expect(cell(7)).toHaveFocus();

    // Already on the bottom row: ArrowDown stays on cell 7.
    await user.keyboard('{ArrowDown}');
    expect(cell(7)).toHaveFocus();

    await user.keyboard('{ArrowUp}');
    expect(cell(4)).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(cell(1)).toHaveFocus();
    // Already on the top row: ArrowUp stays on cell 1.
    await user.keyboard('{ArrowUp}');
    expect(cell(1)).toHaveFocus();

    await user.keyboard('{End}');
    expect(cell(8)).toHaveFocus();

    await user.keyboard('{Home}');
    expect(cell(0)).toHaveFocus();

    // Tab exits the grid in 1 stop.
    await user.tab();
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus();
  });

  it('supports PageUp and PageDown via onPageMove and resets active index when resetKey changes', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <GridHarness
        count={12}
        columns={3}
        initialIndex={0}
        resetKey="year-1"
        onPageMove={(index, direction) => index + direction * 6}
      />,
    );

    const cell = (i: number) =>
      screen.getByRole('button', { name: `Cell ${i}` });
    act(() => cell(0).focus());
    await user.keyboard('{PageDown}');
    expect(cell(6)).toHaveFocus();
    await user.keyboard('{PageUp}');
    expect(cell(0)).toHaveFocus();

    await user.keyboard('{End}');
    expect(cell(11)).toHaveFocus();
    expect(cell(11)).toHaveAttribute('tabindex', '0');

    // Shrinking count and changing resetKey resets to a valid tabIndex={0} cell.
    rerender(
      <GridHarness
        count={6}
        columns={3}
        initialIndex={0}
        resetKey="year-2"
        onPageMove={(index, direction) => index + direction * 6}
      />,
    );
    expect(cell(0)).toHaveAttribute('tabindex', '0');
    for (let i = 1; i < 6; i++) {
      expect(cell(i)).toHaveAttribute('tabindex', '-1');
    }
  });
});
