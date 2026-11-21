import type { ReactNode } from 'react';
import { cx } from './classes';

/** Nothing to show: a title, a sentence on why, and the way out. */
export function Empty({
  title,
  action,
  className,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section className={cx('ui-empty', className)}>
      <h2 className="ui-title">{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </section>
  );
}

/** A message that needs reading. An error is announced at once. */
export function Notice({
  tone = 'warning',
  className,
  children,
}: {
  tone?: 'warning' | 'error';
  className?: string;
  children: ReactNode;
}) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx('ui-notice', tone === 'error' && 'is-error', className)}
    >
      {children}
    </p>
  );
}
