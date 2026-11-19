import { useEffect, useRef, useState } from 'react';

/**
 * True once the element is about to scroll into view, or holds focus, so a
 * section below the first screen fetches its data only when it is wanted.
 */
export function useShown<T extends Element>() {
  const ref = useRef<T>(null);
  const [shown, setShown] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  useEffect(() => {
    if (shown || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setShown(true);
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [shown]);
  return { ref, shown, show: () => setShown(true) };
}
