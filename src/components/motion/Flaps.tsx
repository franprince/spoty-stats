import type { CSSProperties } from 'react';
import './flaps.css';

/**
 * Split-flap tiles, one per character, that flip in one after another under a
 * playing moment. `enter` flips them in now, outside the page's moment, and
 * again whenever `text` changes (the row is keyed on it), as when a user
 * steps to another week; reduced motion stops both. Decorative: the caller
 * says the same thing in words.
 */
export function Flaps({
  text,
  enter = false,
}: {
  text: string;
  /** Flip in now, and again on each new text: an answer to a user action. */
  enter?: boolean;
}) {
  return (
    <span
      key={enter ? text : undefined}
      className="kit-flaps"
      aria-hidden="true"
      data-enter={enter ? '' : undefined}
    >
      {[...text].map((char, i) => (
        <span
          key={i}
          className="kit-flap"
          data-char={char}
          style={{ '--i': i } as CSSProperties}
        />
      ))}
    </span>
  );
}
