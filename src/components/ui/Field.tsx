import { useId, useRef, type ComponentProps, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';
import { cx } from './classes';

/** A label over its control, with optional help and error text. */
export function Field({
  label,
  labelSuffix,
  help,
  error,
  htmlFor,
  errorId,
  errorLive = 'assertive',
  className,
  children,
}: {
  label: ReactNode;
  labelSuffix?: ReactNode;
  help?: ReactNode;
  error?: ReactNode;
  htmlFor?: string;
  errorId?: string;
  errorLive?: 'polite' | 'assertive';
  className?: string;
  children: ReactNode;
}) {
  const errorEl = error ? (
    <span
      id={errorId}
      className="ui-field-error"
      role={errorLive === 'polite' ? undefined : 'alert'}
      aria-live={errorLive === 'polite' ? 'polite' : undefined}
    >
      {error}
    </span>
  ) : null;

  if (htmlFor) {
    return (
      <div className={cx('ui-field', className)}>
        {labelSuffix ? (
          <span className="ui-field-label">
            <label htmlFor={htmlFor}>{label}</label>
            {labelSuffix}
          </span>
        ) : (
          <label htmlFor={htmlFor}>{label}</label>
        )}
        {children}
        {help && <span className="ui-field-help">{help}</span>}
        {errorEl}
      </div>
    );
  }

  return (
    <label className={cx('ui-field', className)}>
      <span>{label}</span>
      {children}
      {help && <span className="ui-field-help">{help}</span>}
      {errorEl}
    </label>
  );
}

export function Input({ className, ...rest }: ComponentProps<'input'>) {
  return <input className={cx('ui-input', className)} {...rest} />;
}

export function Select({ className, ...rest }: ComponentProps<'select'>) {
  return <select className={cx('ui-input', className)} {...rest} />;
}

export function Textarea({ className, ...rest }: ComponentProps<'textarea'>) {
  return <textarea className={cx('ui-input', className)} {...rest} />;
}

/** A tick box with its label beside it. */
export function Checkbox({
  label,
  className,
  ...rest
}: Omit<ComponentProps<'input'>, 'type'> & { label: ReactNode }) {
  return (
    <label className={cx('ui-check', className)}>
      <input type="checkbox" {...rest} />
      <span>{label}</span>
    </label>
  );
}

/** A search input with a sibling label, leading icon, and inline clear button. */
export function SearchField({
  label,
  value,
  onChange,
  id,
  className,
  ...rest
}: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'className' | 'id'> & {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  className?: string;
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className={cx('ui-search', className)}>
      <label htmlFor={inputId}>{label}</label>
      <span className="ui-search-field">
        <Search size={17} aria-hidden="true" />
        <input
          {...rest}
          ref={inputRef}
          id={inputId}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {value && (
          <button
            type="button"
            className="ui-search-clear"
            aria-label="Clear search"
            onClick={() => {
              onChange('');
              inputRef.current?.focus();
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </span>
    </div>
  );
}
