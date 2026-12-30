import { useEffect, useState } from 'react';

export type HorizontalOverflow = {
  start: boolean;
  end: boolean;
};

/**
 * Tracks whether a horizontally scrollable element has hidden content beyond
 * its start or end edge, using a 1px threshold. Re-measures on resize,
 * scroll, element mount/remount, and whenever `measureKey` changes, and
 * degrades safely when `ResizeObserver` is unavailable.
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
      const start = node.scrollLeft > 1;
      const end = node.scrollLeft + node.clientWidth < node.scrollWidth - 1;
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
