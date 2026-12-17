import type { MouseEvent } from 'react';
import { useReadOnly } from '../read-only';

export function Brand({ onNavigate }: { onNavigate?: () => void }) {
  const readOnly = useReadOnly();
  const Mark = readOnly ? 'span' : 'a';
  const handleClick =
    !readOnly && onNavigate
      ? (event: MouseEvent<HTMLAnchorElement>) => {
          // Keep new-tab/window and non-primary clicks working; otherwise stay inside the app.
          if (
            event.defaultPrevented ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          onNavigate();
        }
      : undefined;
  return (
    <Mark
      {...(Mark === 'a' && { href: '/', onClick: handleClick })}
      className="app-brand"
    >
      <svg width="34" height="32" viewBox="0 0 36 32" aria-hidden="true">
        <path
          d="M4 14l-1 5m9-11L9 24M20.5 4 15.5 28M27 9l-3 14m9-10-1.5 6"
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </svg>
      Music Stats
    </Mark>
  );
}
