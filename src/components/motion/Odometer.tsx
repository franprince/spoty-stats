import type { CSSProperties } from 'react';
import './odometer.css';

/**
 * A number that rolls into place digit by digit under a playing moment. The
 * rolling digits are drawn by CSS from their values, so the number is read
 * once, from the hidden copy. With `roll`, a changed value also rolls each
 * digit along 0–9 to its new place, as a tape counter does; without it, a new
 * value simply shows.
 */
export function Odometer({
  value,
  roll = false,
}: {
  value: string;
  roll?: boolean;
}) {
  return (
    <span className="kit-odo" data-roll={roll ? '' : undefined}>
      <span className="kit-odo-roll" aria-hidden="true">
        {[...value].map((char, i) =>
          /\d/.test(char) ? (
            <span
              key={i}
              className="kit-odo-digit"
              style={{ '--n': Number(char), '--i': i } as CSSProperties}
            />
          ) : (
            <span key={i} className="kit-odo-sep" data-char={char} />
          ),
        )}
      </span>
      <span className="sr-only">{value}</span>
    </span>
  );
}
