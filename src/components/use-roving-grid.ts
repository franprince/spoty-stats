import { useCallback, useRef, useState, type KeyboardEvent } from 'react';

export interface UseRovingGridOptions {
  /** Total number of cells in the grid. */
  count: number;
  /** Column stride used by ArrowUp and ArrowDown. */
  columns: number;
  /** Initial active cell index (clamped to the grid bounds). */
  initialIndex?: number;
  /** When this value changes, the active index resets to initialIndex. */
  resetKey?: string | number;
  /** Optional handler for PageUp (-1) and PageDown (+1) navigation. */
  onPageMove?: (index: number, direction: -1 | 1) => number;
}

export interface RovingCellProps {
  ref: (node: HTMLButtonElement | null) => void;
  tabIndex: 0 | -1;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onFocus: () => void;
}

const clamp = (index: number, count: number) =>
  count <= 0 ? 0 : Math.max(0, Math.min(count - 1, index));

/**
 * Manages a single Tab stop (tabIndex={0}) across a grid of native buttons
 * with arrow, Home, End, and optional PageUp/PageDown keyboard navigation.
 */
export function useRovingGrid({
  count,
  columns,
  initialIndex = 0,
  resetKey,
  onPageMove,
}: UseRovingGridOptions) {
  const [state, setState] = useState<{
    index: number;
    resetKey: string | number | undefined;
  }>(() => ({
    index: clamp(initialIndex, count),
    resetKey,
  }));

  if (state.resetKey !== resetKey) {
    setState({ index: clamp(initialIndex, count), resetKey });
  }

  const activeIndex = clamp(
    state.resetKey !== resetKey ? initialIndex : state.index,
    count,
  );
  const cellsRef = useRef<Map<number, HTMLButtonElement>>(new Map());

  const setActiveIndex = useCallback(
    (index: number) => {
      const next = clamp(index, count);
      setState((prev) =>
        prev.index === next && prev.resetKey === resetKey
          ? prev
          : { index: next, resetKey },
      );
    },
    [count, resetKey],
  );

  const moveFocusTo = useCallback(
    (index: number) => {
      const next = clamp(index, count);
      setActiveIndex(next);
      cellsRef.current.get(next)?.focus();
    },
    [count, setActiveIndex],
  );

  const handleKeyDown = useCallback(
    (index: number, event: KeyboardEvent<HTMLButtonElement>) => {
      if (count <= 0 || event.altKey || event.ctrlKey || event.metaKey) return;
      let next: number | null = null;
      switch (event.key) {
        case 'ArrowRight':
          next = Math.min(count - 1, index + 1);
          break;
        case 'ArrowLeft':
          next = Math.max(0, index - 1);
          break;
        case 'ArrowDown':
          next = index + columns < count ? index + columns : index;
          break;
        case 'ArrowUp':
          next = index - columns >= 0 ? index - columns : index;
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = count - 1;
          break;
        case 'PageUp':
          if (!onPageMove) return;
          next = clamp(onPageMove(index, -1), count);
          break;
        case 'PageDown':
          if (!onPageMove) return;
          next = clamp(onPageMove(index, 1), count);
          break;
        default:
          return;
      }
      event.preventDefault();
      if (next !== index) {
        moveFocusTo(next);
      }
    },
    [columns, count, moveFocusTo, onPageMove],
  );

  const getCellProps = useCallback(
    (index: number): RovingCellProps => ({
      ref: (node) => {
        if (node) cellsRef.current.set(index, node);
        else cellsRef.current.delete(index);
      },
      tabIndex: index === activeIndex ? 0 : -1,
      onKeyDown: (event) => handleKeyDown(index, event),
      onFocus: () => setActiveIndex(index),
    }),
    [activeIndex, handleKeyDown, setActiveIndex],
  );

  return {
    activeIndex,
    setActiveIndex,
    getCellProps,
  };
}
