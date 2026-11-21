import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type TabItem = { id: string; label: string; hint?: string };

/**
 * A row of tabs that scrolls when it does not fit. The current tab is kept
 * in view, and an edge that hides more tabs fades.
 */
export function Tabs({
  label,
  items,
  current,
  onSelect,
}: {
  label: string;
  items: TabItem[];
  current: string;
  onSelect: (id: string) => void;
}) {
  const row = useRef<HTMLElement>(null);
  const [more, setMore] = useState({ start: false, end: false });

  // Scroll the row itself, never the page, so the current tab is on screen.
  useLayoutEffect(() => {
    const nav = row.current;
    const tab = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !tab) return;
    const frame = nav.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    if (box.left >= frame.left && box.right <= frame.right) return;
    const left = box.left - frame.left + nav.scrollLeft;
    nav.scrollTo?.({ left: Math.max(0, left - (frame.width - box.width) / 2) });
  }, [current, items.length]);

  useEffect(() => {
    const nav = row.current;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      const start = nav.scrollLeft > 1;
      const end = nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1;
      setMore((was) =>
        was.start === start && was.end === end ? was : { start, end },
      );
    };
    // The observer reports once on observe, and again when the row resizes.
    const observer = new ResizeObserver(read);
    observer.observe(nav);
    nav.addEventListener('scroll', read, { passive: true });
    return () => {
      observer.disconnect();
      nav.removeEventListener('scroll', read);
    };
  }, [items.length]);

  return (
    <nav
      ref={row}
      className="ui-tabs"
      aria-label={label}
      data-more-start={more.start ? '' : undefined}
      data-more-end={more.end ? '' : undefined}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="ui-tab"
          aria-label={item.label}
          aria-current={current === item.id ? 'page' : undefined}
          title={item.hint}
          onClick={() => onSelect(item.id)}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}
