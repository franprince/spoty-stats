import type { CSSProperties, ReactNode } from 'react';
import type { Tier } from './certification';
import { Vinyl } from './Vinyl';
import './sleeve.css';

/**
 * A record sleeve: the caller's `art` in a square case, with, when asked, the
 * record inside it. `record="peek"` shows the record's edge beside the case,
 * and `"out"` slides it half out and turns it (paused off-screen); the record
 * moves between the two without moving anything else. `label` and `tier` are
 * the record's, as on `Vinyl`.
 *
 * `size` is the sleeve's whole width: the case alone, square, or, with a
 * record, the case and the room the record slides into (3 wide by 2 high, the
 * case two-thirds of it).
 *
 * Under a playing moment the sleeves flip in one after another, in `index`
 * order: the order of the reveal, so a Countdown passes it bottom-up. `enter`
 * flips the sleeve in now, outside the page's moment, as when a crate is
 * flipped; the page keys the sleeve to replay it. Reduced motion stops both.
 *
 * The sleeve is read as its art says; the record is a decorative duplicate,
 * hidden from screen readers. Every element is a span.
 */
export function Sleeve({
  art,
  record,
  label,
  tier,
  index = 0,
  enter = false,
  size = '100%',
  className = '',
}: {
  art: ReactNode;
  record?: 'peek' | 'out';
  label?: ReactNode;
  tier?: Tier;
  index?: number;
  enter?: boolean;
  size?: string;
  className?: string;
}) {
  return (
    <span
      className={['kit-sleeve', className].filter(Boolean).join(' ')}
      data-record={record}
      data-enter={enter ? '' : undefined}
      style={{ '--sleeve-size': size, '--i': index } as CSSProperties}
    >
      {record && (
        <span className="kit-sleeve-record" aria-hidden="true">
          <Vinyl label={label ?? null} tier={tier} spin={record === 'out'} />
        </span>
      )}
      <span className="kit-sleeve-art">{art}</span>
    </span>
  );
}
