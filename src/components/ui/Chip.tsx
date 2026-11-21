import type { ComponentProps } from 'react';
import { cx } from './classes';

/** A named group of chips. */
export function Chips({
  label,
  className,
  ...rest
}: Omit<ComponentProps<'div'>, 'role' | 'aria-label'> & { label: string }) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cx('ui-chips', className)}
      {...rest}
    />
  );
}

/** One choice. `selected` marks it as the chosen one. */
export function Chip({
  selected,
  className,
  type = 'button',
  ...rest
}: ComponentProps<'button'> & { selected?: boolean }) {
  return (
    <button
      type={type}
      aria-pressed={selected ?? false}
      className={cx('ui-chip', className)}
      {...rest}
    />
  );
}
