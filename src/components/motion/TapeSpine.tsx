import type { CSSProperties, ReactNode } from 'react';
import { clamp01 } from './clamp';
import './tape-spine.css';

/**
 * A tape's spine in a rack: an identity stripe in `color`, a `title` and a
 * `sub` line, the page's `children` (the body: a count, names), a `side` at
 * the right end (a big count, an "In the deck" tag), and, with `level` (0 to
 * 1), a bar along the bottom in the stripe's colour. Every element is a span.
 * A `blank` tape (no records) has a dashed stripe and a muted title.
 *
 * `size="large"` is 02's tower: a 28px year over its sub line in a 148px
 * column, the body beside it. Below 361px wide either size puts the body
 * under the name; the spine sizes to its content, so a shrink-to-fit host
 * (a plain button) keeps it whole.
 *
 * Two ways to make a spine operable:
 * - Read whole: it sits inside the page's own button and names it "title sub
 *   body side".
 * - With buttons of its own, such as names in the body: the spine sits in no
 *   button. The names stay buttons in the body, and a separate load button,
 *   anywhere in the spine's slots (its own words, such as "Load 2016 into the
 *   deck", can be visually hidden), is laid over the whole spine
 *   (`position: absolute; inset: 0; z-index: 0`) with the name buttons above
 *   it (`position: relative; z-index: 1`), as 02's `.spine-load` and
 *   `.name-button`. The spine is the overlay's containing block and keeps
 *   that stacking to itself; it clips to its corners, so the load button
 *   draws its focus ring inside (a negative `outline-offset`).
 *
 * `current` pulls the tape out of the rack. A page that marks a spine current
 * also puts `aria-current` on its button (or load button), so colour and
 * offset are never the only signal. Under a playing moment the spines slide
 * into the rack from the left one after another, in `index` order. A spine
 * never loops, so it watches nothing.
 */
export function TapeSpine({
  title,
  sub,
  color,
  blank = false,
  current = false,
  index = 0,
  size = 'small',
  side,
  level,
  children,
  className = '',
}: {
  title: string;
  sub?: string;
  /** The stripe, any CSS colour, such as `identityColor(key)`. */
  color?: string;
  blank?: boolean;
  current?: boolean;
  index?: number;
  /** 'large' is 02's tower spine, with a 28px title. */
  size?: 'small' | 'large';
  /** At the right end: a big count, an "In the deck" tag. */
  side?: ReactNode;
  /** A bar along the bottom, 0 to 1 of the spine's width. */
  level?: number;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={['kit-spine', className].filter(Boolean).join(' ')}
      data-blank={blank ? '' : undefined}
      data-current={current ? '' : undefined}
      data-size={size === 'large' ? 'large' : undefined}
      style={
        {
          ...(color && !blank && { '--spine-color': color }),
          '--i': index,
        } as CSSProperties
      }
    >
      <span className="kit-spine-stripe" aria-hidden="true" />
      <span className="kit-spine-label">
        <span className="kit-spine-title">{title}</span>
        {sub && (
          <>
            {' '}
            <span className="kit-spine-sub">{sub}</span>
          </>
        )}
      </span>
      {filled(children) && (
        <>
          {' '}
          <span className="kit-spine-body">{children}</span>
        </>
      )}
      {filled(side) && (
        <>
          {' '}
          <span className="kit-spine-side">{side}</span>
        </>
      )}
      {level !== undefined && (
        <span
          className="kit-spine-level"
          aria-hidden="true"
          style={{ '--level': clamp01(level) } as CSSProperties}
        />
      )}
    </span>
  );
}

/** Whether a slot has anything to draw. */
const filled = (node: ReactNode) =>
  node !== undefined && node !== null && node !== false && node !== '';
