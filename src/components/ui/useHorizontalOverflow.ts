import { useEffect, useState } from 'react';

export type HorizontalOverflow = {
  start: boolean;
  end: boolean;
};

/**
 * Tracks whether a horizontally scrollable element has hidden content beyond
 * its start or end edge, using a 1px threshold plus the container's inline
 * padding. Re-measures on resize, scroll, element mount/remount, and whenever
 * `measureKey` changes, and degrades safely when `ResizeObserver` is
 * unavailable.
 */
export function useHorizontalOverflow<T extends HTMLElement = HTMLDivElement>(
  measureKey?: unknown,
) {
  const [node, ref] = useState<T | null>(null);
  const [more, setMore] = useState<HorizontalOverflow>({
    start: false,
    end: false,
  });

  useEffect(() => {
    if (!node || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      const style =
        typeof getComputedStyle === 'function' ? getComputedStyle(node) : null;
      const rawLeft = style ? parseFloat(style.paddingLeft) : 0;
      const rawRight = style ? parseFloat(style.paddingRight) : 0;
      const padLeft = Number.isFinite(rawLeft) ? rawLeft : 0;
      const padRight = Number.isFinite(rawRight) ? rawRight : 0;
      const start = node.scrollLeft > padLeft + 1;
      const end =
        node.scrollLeft + node.clientWidth < node.scrollWidth - (padRight + 1);
      setMore((was) =>
        was.start === start && was.end === end ? was : { start, end },
      );
    };
    // The observer reports once on observe, and again when the element resizes.
    const observer = new ResizeObserver(read);
    observer.observe(node);
    node.addEventListener('scroll', read, { passive: true });
    return () => {
      observer.disconnect();
      node.removeEventListener('scroll', read);
    };
  }, [node, measureKey]);

  return { ref, node, more };
}
