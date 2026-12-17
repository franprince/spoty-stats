import { useEffect, useId, useRef, type ReactNode } from 'react';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import './tape-deck.css';

/** How a year on the scrub strip reads: recorded, blank, unread, or off tape. */
export type TapeYearState = 'recorded' | 'blank' | 'unread' | 'off';

export type TapeYearMarker = {
  year: number;
  state: TapeYearState;
};

/**
 * Bring the deck into view when it sits outside the top half of the viewport
 * (for example, above the tower on a narrow screen), respecting reduced motion.
 */
// eslint-disable-next-line react-refresh/only-export-components -- shared deck scroll helper
export function scrollDeckIntoView(
  element: HTMLElement | null,
  reducedMotion: boolean,
) {
  const box = element?.getBoundingClientRect();
  if (box && (box.top < 0 || box.top > window.innerHeight * 0.5))
    element?.scrollIntoView?.({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
}

/**
 * Cassette transport keys: Earlier and Later, plus optional extra actions
 * (such as Rewind from today). When pressing either key reaches a boundary
 * and disables that key, focus moves to the opposite key after render.
 */
export function TapeDeckTransport({
  disableEarlier,
  disableLater,
  onEarlier,
  onLater,
  children,
}: {
  disableEarlier: boolean;
  disableLater: boolean;
  onEarlier: () => void;
  onLater: () => void;
  /** Optional extra action key(s) placed in the transport group. */
  children?: ReactNode;
}) {
  const earlier = useRef<HTMLButtonElement>(null);
  const later = useRef<HTMLButtonElement>(null);
  // A key that disables itself hands focus to the other one, after render.
  const refocus = useRef<'earlier' | 'later' | null>(null);
  useEffect(() => {
    if (refocus.current === 'earlier' && disableEarlier) {
      later.current?.focus();
    } else if (refocus.current === 'later' && disableLater) {
      earlier.current?.focus();
    }
    refocus.current = null;
  });

  return (
    <span className="kit-deck-keys" role="group" aria-label="Transport">
      <button
        ref={earlier}
        type="button"
        className="kit-deck-key"
        disabled={disableEarlier}
        onClick={() => {
          refocus.current = 'earlier';
          onEarlier();
        }}
      >
        <ChevronsLeft size={18} aria-hidden="true" />
        Earlier
      </button>
      <button
        ref={later}
        type="button"
        className="kit-deck-key"
        disabled={disableLater}
        onClick={() => {
          refocus.current = 'later';
          onLater();
        }}
      >
        Later
        <ChevronsRight size={18} aria-hidden="true" />
      </button>
      {children}
    </span>
  );
}

/**
 * Wind straight to a year; dots mark the years with records, rings the blank
 * ones, and a faint point a year not read (or off the tape).
 */
export function TapeYearScrub({
  items,
  year,
  valueText,
  onPick,
}: {
  /** Newest first. */
  items: readonly TapeYearMarker[];
  year: number;
  valueText: string;
  onPick: (year: number) => void;
}) {
  const id = useId();
  if (items.length === 0) return null;
  // Oldest on the left, as the counter runs.
  const last = items.length - 1;
  const index = Math.max(
    0,
    items.findIndex((item) => item.year === year),
  );
  const oldestFirst = [...items].reverse();
  return (
    <span className="kit-deck-scrub">
      <label className="kit-deck-scrub-label" htmlFor={id}>
        Wind to a year
      </label>
      <input
        id={id}
        className="kit-deck-scrub-range"
        type="range"
        min={0}
        max={last}
        step={1}
        value={last - index}
        aria-valuetext={valueText}
        disabled={last === 0}
        onChange={(event) => {
          const picked = oldestFirst[Number(event.target.value)];
          if (picked) onPick(picked.year);
        }}
      />
      <span className="kit-deck-scrub-dots" aria-hidden="true">
        {oldestFirst.map((item) => (
          <span key={item.year} data-state={item.state} />
        ))}
      </span>
      <span className="kit-deck-scrub-ends" aria-hidden="true">
        <span>{oldestFirst[0].year}</span>
        <span>{items[0].year}</span>
      </span>
    </span>
  );
}
