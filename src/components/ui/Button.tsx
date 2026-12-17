import type { ComponentProps } from 'react';
import { cx } from './classes';

type Look = {
  /** `secondary` is the default. Use one `primary` per view. */
  variant?: 'secondary' | 'primary' | 'destructive' | 'quiet' | 'text' | 'link';
  /** `large` is the height of the app bar's controls. */
  size?: 'default' | 'compact' | 'large';
};

const look = ({ variant = 'secondary', size = 'default' }: Look) =>
  cx(
    'ui-button',
    variant !== 'secondary' && `is-${variant}`,
    size !== 'default' && `is-${size}`,
  );

/** A button in the shared look. */
export function Button({
  variant,
  size,
  className,
  type = 'button',
  ...rest
}: ComponentProps<'button'> & Look) {
  return (
    <button
      type={type}
      className={cx(look({ variant, size }), className)}
      {...rest}
    />
  );
}

/** A round button that shows only an icon; `label` is what it is called. */
export function IconButton({
  label,
  variant,
  size,
  className,
  type = 'button',
  ...rest
}: Omit<ComponentProps<'button'>, 'aria-label'> & Look & { label: string }) {
  return (
    <button
      type={type}
      aria-label={label}
      className={cx(look({ variant, size }), 'is-icon', className)}
      {...rest}
    />
  );
}

/** A link that looks like a button. */
export function ButtonLink({
  variant,
  size,
  className,
  ...rest
}: ComponentProps<'a'> & Look) {
  return <a className={cx(look({ variant, size }), className)} {...rest} />;
}
