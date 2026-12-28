import { useLayoutEffect, type KeyboardEvent } from 'react';
import { useHorizontalOverflow } from './useHorizontalOverflow';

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
  const { ref, node, more } = useHorizontalOverflow<HTMLDivElement>(
    items.length,
  );

  // Scroll the row itself, never the page, so the current tab is on screen.
  useLayoutEffect(() => {
    const tab = node?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!node || !tab) return;
    const frame = node.getBoundingClientRect();
    const box = tab.getBoundingClientRect();
    if (box.left >= frame.left && box.right <= frame.right) return;
    const left = box.left - frame.left + node.scrollLeft;
    node.scrollTo?.({
      left: Math.max(0, left - (frame.width - box.width) / 2),
    });
  }, [node, current, items.length]);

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
    const tabs = node?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs?.[nextIndex]?.focus();
    const nextItem = items[nextIndex];
    if (nextItem && nextItem.id !== current) {
      onSelect(nextItem.id);
    }
  };

  return (
    <div
      ref={ref}
      role="tablist"
      className="ui-tabs ui-overflow-fade"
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
