import type { CSSProperties } from 'react';
import './flaps.css';

/**
 * Split-flap tiles, one per character, that flip in one after another under a
 * playing moment. Decorative: the caller says the same thing in words.
 */
export function Flaps({ text }: { text: string }) {
  return (
    <span className="kit-flaps" aria-hidden="true">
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
