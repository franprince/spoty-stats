import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';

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
  tabId,
  panelId,
}: {
  label: string;
  items: TabItem[];
  current: string;
  onSelect: (id: string) => void;
  tabId?: (id: string) => string;
  panelId?: (id: string) => string;
}) {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ start: false, end: false });

  // Scroll the row itself, never the page, so the current tab is on screen.
  useLayoutEffect(() => {
    const list = row.current;
    const tab = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!list || !tab) return;
    const frame = list.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    if (box.left >= frame.left && box.right <= frame.right) return;
    const left = box.left - frame.left + list.scrollLeft;
    list.scrollTo?.({
      left: Math.max(0, left - (frame.width - box.width) / 2),
    });
  }, [current, items.length]);

  useEffect(() => {
    const list = row.current;
    if (!list || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      const start = list.scrollLeft > 1;
      const end = list.scrollLeft + list.clientWidth < list.scrollWidth - 1;
      setMore((was) =>
        was.start === start && was.end === end ? was : { start, end },
      );
    };
    // The observer reports once on observe, and again when the row resizes.
    const observer = new ResizeObserver(read);
    observer.observe(list);
    list.addEventListener('scroll', read, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener('scroll', read);
    };
  }, [items.length]);

  const currentIndex = items.findIndex((item) => item.id === current);
  const focusableIndex = currentIndex >= 0 ? currentIndex : 0;

  const handleKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    // Held with a modifier, the keys belong to the browser (e.g. Alt+Left is Back).
    if (items.length <= 1 || event.altKey || event.ctrlKey || event.metaKey)
      return;
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (index + 1) % items.length;
        break;
      case 'ArrowLeft':
        nextIndex = (index - 1 + items.length) % items.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = items.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const tabs =
      row.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs?.[nextIndex]?.focus();
    const nextItem = items[nextIndex];
    if (nextItem && nextItem.id !== current) {
      onSelect(nextItem.id);
    }
  };

  return (
    <div
      ref={row}
      role="tablist"
      className="ui-tabs"
      aria-label={label}
      aria-orientation="horizontal"
      data-more-start={more.start ? '' : undefined}
      data-more-end={more.end ? '' : undefined}
    >
      {items.map((item, index) => (
        <button
          key={item.id}
          id={tabId?.(item.id)}
          type="button"
          role="tab"
          className="ui-tab"
          aria-label={item.label}
          aria-selected={current === item.id}
          aria-controls={panelId?.(item.id)}
          tabIndex={index === focusableIndex ? 0 : -1}
          title={item.hint}
          onClick={() => onSelect(item.id)}
          onKeyDown={(event) => handleKeyDown(event, index)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
