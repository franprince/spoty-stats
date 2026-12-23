import { useCallback, useRef, useState, type KeyboardEvent } from 'react';

export interface UseRovingGridOptions {
  /** Total number of cells in the grid. */
  count: number;
  /**
   * Column stride used by ArrowUp and ArrowDown: a fixed count, or a reader
   * called with the focused cell at keydown time for a grid whose column
   * count follows its width (see `liveGridColumns`).
   */
  columns: number | ((cell: HTMLButtonElement) => number);
  /**
   * The run of cells the arrows stay inside, as `[start, end)` for a cell:
   * a month of days, say, so the arrows never flow into the next month.
   * Without it the whole grid is one run.
   */
  segment?: (index: number) => readonly [number, number];
  /** Initial active cell index (clamped to the grid bounds). */
  initialIndex?: number;
  /** When this value changes, the active index resets to initialIndex. */
  resetKey?: string | number;
  /** Optional handler for PageUp (-1) and PageDown (+1) navigation. */
  onPageMove?: (index: number, direction: -1 | 1) => number;
}

export interface RovingCellHandlers {
  ref: (node: HTMLButtonElement | null) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onFocus: () => void;
}

export interface RovingCellProps extends RovingCellHandlers {
  tabIndex: 0 | -1;
}

const clamp = (index: number, count: number) =>
  count <= 0 ? 0 : Math.max(0, Math.min(count - 1, index));

/** How many tracks a computed `grid-template-columns` value lists. */
export function trackCount(template: string) {
  // Line names do not count; what is left splits on spaces outside brackets.
  const value = template.replace(/\[[^\]]*\]/g, ' ').trim();
  if (!value || value === 'none') return 0;
  const tracks: string[] = [];
  let depth = 0;
  let token = '';
  for (const char of value) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (depth === 0 && /\s/.test(char)) {
      if (token) tracks.push(token);
      token = '';
    } else token += char;
  }
  if (token) tracks.push(token);
  return tracks.reduce((sum, track) => {
    const repeat = /^repeat\(\s*(\d+)/.exec(track);
    return sum + (repeat ? Number(repeat[1]) : 1);
  }, 0);
}

/**
 * The column count a cell's grid shows right now, read from the computed
 * `grid-template-columns` of its parent. Falls back to `fallback` where
 * there is no layout (a test DOM) or the parent is not a grid.
 */
export function liveGridColumns(cell: HTMLElement, fallback = 7) {
  const grid = cell.parentElement;
  if (!grid) return fallback;
  const count = trackCount(getComputedStyle(grid).gridTemplateColumns || '');
  return count > 0 ? count : fallback;
}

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
  segment,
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
      const [start, end] = segment ? segment(index) : [0, count];
      const stride = () =>
        Math.max(
          1,
          typeof columns === 'number' ? columns : columns(event.currentTarget),
        );
      switch (event.key) {
        case 'ArrowRight':
          next = Math.min(end - 1, index + 1);
          break;
        case 'ArrowLeft':
          next = Math.max(start, index - 1);
          break;
        case 'ArrowDown': {
          const by = stride();
          next = index + by < end ? index + by : index;
          break;
        }
        case 'ArrowUp': {
          const by = stride();
          next = index - by >= start ? index - by : index;
          break;
        }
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
    [columns, count, moveFocusTo, onPageMove, segment],
  );

  const getCellHandlers = useCallback(
    (index: number): RovingCellHandlers => ({
      ref: (node) => {
        if (node) cellsRef.current.set(index, node);
        else cellsRef.current.delete(index);
      },
      onKeyDown: (event) => handleKeyDown(index, event),
      onFocus: () => setActiveIndex(index),
    }),
    [handleKeyDown, setActiveIndex],
  );

  const getCellProps = useCallback(
    (index: number): RovingCellProps => ({
      ...getCellHandlers(index),
      tabIndex: index === activeIndex ? 0 : -1,
    }),
    [activeIndex, getCellHandlers],
  );

  return {
    activeIndex,
    setActiveIndex,
    getCellHandlers,
    getCellProps,
  };
}
