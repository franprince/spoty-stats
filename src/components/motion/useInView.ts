import { useCallback } from 'react';

/** Stable ref callback that marks a node `data-offscreen` while it is out of view. */
export function useInView<T extends Element>() {
  return useCallback((node: T | null) => {
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (entry)
          node.toggleAttribute('data-offscreen', !entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
}
