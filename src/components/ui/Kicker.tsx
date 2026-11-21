import type { ReactNode } from 'react';
import { cx } from './classes';

/** The small uppercase label that sits over a title. */
export function Kicker({
  as: Tag = 'p',
  className,
  children,
}: {
  as?: 'p' | 'span' | 'div';
  className?: string;
  children: ReactNode;
}) {
  return <Tag className={cx('ui-kicker', className)}>{children}</Tag>;
}
