import type { CSSProperties } from 'react';
import './odometer.css';

/**
 * A number that rolls into place digit by digit under a playing moment. The
 * rolling digits are drawn by CSS from their values, so the number is read
 * once, from the hidden copy.
 */
export function Odometer({ value }: { value: string }) {
  return (
    <span className="kit-odo">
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
