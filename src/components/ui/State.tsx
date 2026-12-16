import type { ReactNode } from 'react';
import { Button } from './Button';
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

/**
 * A message that needs reading. An error is announced at once; `role` says
 * so for a warning that must interrupt too.
 */
export function Notice({
  tone = 'warning',
  role = tone === 'error' ? 'alert' : 'status',
  className,
  children,
}: {
  tone?: 'warning' | 'error';
  role?: 'alert' | 'status';
  className?: string;
  children: ReactNode;
}) {
  return (
    <p
      role={role}
      className={cx('ui-notice', tone === 'error' && 'is-error', className)}
    >
      {children}
    </p>
  );
}

/**
 * An inline error banner with optional recovery and dismiss actions, matching
 * the layout of QueryFeedback.
 */
export function InlineError({
  title,
  message,
  onRetry,
  retryLabel = 'Try again',
  retryDisabled = false,
  onDismiss,
  dismissLabel = 'Dismiss',
  className,
}: {
  title?: ReactNode;
  message: ReactNode;
  onRetry?: () => unknown;
  retryLabel?: string;
  retryDisabled?: boolean;
  onDismiss?: () => void;
  dismissLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cx('ui-notice is-error ui-inline-error', className)}
    >
      <div className="ui-inline-error-body">
        {title && <strong>{title}</strong>}
        <span>{message}</span>
      </div>
      {(onRetry || onDismiss) && (
        <div className="ui-inline-error-actions">
          {onRetry && (
            <Button
              size="compact"
              disabled={retryDisabled}
              onClick={() => void onRetry()}
            >
              {retryLabel}
            </Button>
          )}
          {onDismiss && (
            <Button variant="quiet" size="compact" onClick={onDismiss}>
              {dismissLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
