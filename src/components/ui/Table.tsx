import type { ComponentProps } from 'react';
import { cx } from './classes';

/**
 * A table in its own scroll frame. The frame is a named region that takes
 * keyboard focus, so a keyboard can scroll a table wider than the screen.
 */
export function Table({
  label,
  className,
  ...rest
}: ComponentProps<'table'> & { label: string }) {
  return (
    <div
      className="ui-table-scroll"
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      <table className={cx('ui-table', className)} {...rest} />
    </div>
  );
}
