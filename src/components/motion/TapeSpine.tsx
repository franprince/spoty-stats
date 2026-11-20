import type { CSSProperties, ReactNode } from 'react';
import './tape-spine.css';

/**
 * A tape's spine in a rack: an identity stripe in `color`, a `title` and a
 * `sub` line, and whatever the page adds as `children` (a count, a bar). It
 * is read, so it sits inside the page's own button and names it "title sub
 * body"; every element is a span. A `blank` tape (no records) has a dashed
 * stripe and a muted title.
 *
 * `current` pulls the tape out of the rack. A page that marks a spine current
 * also puts `aria-current` on its button, so colour and offset are never the
 * only signal. Under a playing moment the spines slide into the rack one
 * after another, in `index` order. A spine never loops, so it watches nothing.
 */
export function TapeSpine({
  title,
  sub,
  color,
  blank = false,
  current = false,
  index = 0,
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
  children?: ReactNode;
  className?: string;
}) {
  const body = children !== undefined && children !== null && children !== '';
  return (
    <span
      className={['kit-spine', className].filter(Boolean).join(' ')}
      data-blank={blank ? '' : undefined}
      data-current={current ? '' : undefined}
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
      {body && (
        <>
          {' '}
          <span className="kit-spine-body">{children}</span>
        </>
      )}
    </span>
  );
}
