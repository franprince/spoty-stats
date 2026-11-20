import { useCallback } from 'react';

type Shared = { observer: IntersectionObserver; count: number };

// One observer for every node on the page, made when the first node comes and
// dropped when the last one goes.
let shared: Shared | null = null;

const mark: IntersectionObserverCallback = (entries) => {
  // In order, so a node's last entry in a batch wins.
  for (const entry of entries)
    entry.target.toggleAttribute('data-offscreen', !entry.isIntersecting);
};

function watch(node: Element) {
  if (typeof IntersectionObserver === 'undefined') return;
  const mine = (shared ??= {
    observer: new IntersectionObserver(mark, { threshold: 0 }),
    count: 0,
  });
  mine.observer.observe(node);
  mine.count++;
  return () => {
    mine.observer.unobserve(node);
    // Unwatched, nothing would clear the mark, and it would pause the node's
    // later animations.
    node.removeAttribute('data-offscreen');
    if (--mine.count > 0) return;
    mine.observer.disconnect();
    if (shared === mine) shared = null;
  };
}

/**
 * Stable ref callback that marks a node `data-offscreen` while it is out of
 * view, and clears the mark when it lets the node go. Every node shares one
 * `IntersectionObserver`.
 */
export function useInView<T extends Element>() {
  return useCallback((node: T | null) => (node ? watch(node) : undefined), []);
}
