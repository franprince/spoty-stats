import type { CSSProperties, ReactNode } from 'react';
import type { Tier } from './certification';
import { Vinyl } from './Vinyl';
import './sleeve.css';

/** Where a sleeve's record is: behind the case, peeking, or half out. */
export type SleeveRecord = 'in' | 'peek' | 'out';

/**
 * A record sleeve: the caller's `art` in a square case, with, when asked, the
 * record inside it. `record="in"` keeps the record wholly behind the case,
 * `"peek"` shows its edge beside the case, and `"out"` slides it half out and
 * turns it (paused off-screen). The record moves between the three without
 * moving anything else, so a Countdown holds it `'in'` until #1, then pulls
 * it `'out'`. `label` and `tier` are the record's, as on `Vinyl`.
 *
 * `size` is the side of the case, any CSS length; 160px by default, a length
 * so a shrink-to-fit host (a flex item, an inline-block) can't fold the
 * sleeve to nothing. With a record (any of the three) the sleeve is half
 * again as wide, `calc(size * 1.5)` by `size`, the room the record slides
 * into, so the case never shrinks. A percentage `size` is a share of the
 * host, so a sleeve with a record is 1.5 times that share.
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
  size = '160px',
  className = '',
}: {
  art: ReactNode;
  record?: SleeveRecord;
  label?: ReactNode;
  tier?: Tier;
  index?: number;
  enter?: boolean;
  /** The case's side, any CSS length. */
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
