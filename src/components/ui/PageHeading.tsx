import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from './classes';
import { Kicker } from './Kicker';

/**
 * The heading of a view. The eyebrow says where the view lives, the title
 * names it. `quiet` keeps the title for screen readers only.
 */
export function PageHeading({
  icon: Icon,
  compact,
  eyebrow,
  title,
  line,
  aside,
  quiet,
}: {
  icon?: LucideIcon;
  compact?: boolean;
  eyebrow?: ReactNode;
  title: ReactNode;
  line?: ReactNode;
  aside?: ReactNode;
  quiet?: boolean;
}) {
  return (
    <header
      className={cx(
        'ui-page-heading',
        Icon && !quiet && 'ui-orbit-heading',
        compact && 'ui-orbit-compact',
        quiet && 'sr-only',
      )}
    >
      {aside}
      {Icon && !quiet && (
        <span className="ui-orbit-vinyl" aria-hidden="true">
          <Icon />
        </span>
      )}
      <div>
        {eyebrow && (
          <Kicker as="span">
            {Icon && <Icon size={17} aria-hidden="true" />}
            {eyebrow}
          </Kicker>
        )}
        <h1 className="ui-page-title">{title}</h1>
        {line && <p className="ui-page-line">{line}</p>}
      </div>
    </header>
  );
}
