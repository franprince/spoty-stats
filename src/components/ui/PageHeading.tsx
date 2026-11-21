import type { ReactNode } from 'react';
import { cx } from './classes';
import { Kicker } from './Kicker';

/**
 * The heading of a view. The eyebrow says where the view lives, the title
 * names it. `quiet` keeps the title for screen readers only.
 */
export function PageHeading({
  eyebrow,
  title,
  line,
  aside,
  quiet,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  line?: ReactNode;
  aside?: ReactNode;
  quiet?: boolean;
}) {
  return (
    <header className={cx('ui-page-heading', quiet && 'sr-only')}>
      {aside}
      <div>
        {eyebrow && <Kicker as="span">{eyebrow}</Kicker>}
        <h1 className="ui-page-title">{title}</h1>
        {line && <p className="ui-page-line">{line}</p>}
      </div>
    </header>
  );
}
