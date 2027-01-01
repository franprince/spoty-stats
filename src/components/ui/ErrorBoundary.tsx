import { Component, Fragment, type ReactNode, type RefObject } from 'react';
import { CircleAlert } from 'lucide-react';
import { Brand } from '../Brand';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { cx } from './classes';
import {
  LazyRetryContext,
  type LazyRetrySignal,
} from '../../lib/lazy-retry-signal';

export type ErrorBoundaryTier = 'app' | 'section' | 'widget' | 'dialog';

type ResetKey = string | number | boolean | null | undefined;

let nextErrorDialogId = 0;

export interface ErrorBoundaryProps {
  /** Presentation tier: full-page app poster, inline section card, modal dialog, or compact/silent widget. */
  tier?: ErrorBoundaryTier;
  /** Human-readable name of the route, section, tool, or widget (e.g. "Compare eras"). */
  name?: string;
  /** Subject phrase used in default body copy (e.g. "this tool" or "this section"). */
  subject?: string;
  /** Optional custom heading copy. */
  title?: string;
  /** Optional custom body copy. */
  description?: string;
  /** Optional helper line shown below the section recovery actions. */
  hint?: string | null;
  /**
   * When true in `widget` tier, failures degrade quietly to `null`, and a lazy
   * chunk that fails to load beneath it never reloads the page.
   */
  silent?: boolean;
  /** Automatic reset key: changing this clears a caught error without reloading. */
  resetKey?: ResetKey;
  /**
   * For kept-alive sibling tools (such as Explore), hides the fallback while
   * inactive and automatically resets the boundary when made active again.
   */
  active?: boolean;
  /** Optional dismiss handler (e.g. for modals/dialogs in dialog or widget tier). */
  onDismiss?: () => void;
  /** Opener element ref to restore keyboard focus to when a `dialog` tier fallback closes. */
  returnFocusTo?: RefObject<HTMLElement | null>;
  /** Accessible label for the top-right close button in `dialog` tier. */
  closeLabel?: string;
  /** Override reload action (used by tests). */
  onReload?: () => void;
  /** Override home navigation action for `app` tier (used by tests). */
  onGoHome?: () => void;
  className?: string;
  children: ReactNode;
}

interface ErrorBoundaryState {
  failed: boolean;
  attempt: number;
  prevResetKey: ResetKey;
  prevActive: boolean;
}

const defaultReload = () => {
  if (typeof window !== 'undefined') window.location.reload();
};

const defaultGoHome = () => {
  if (typeof window !== 'undefined') window.location.assign('/');
};

/** Standalone app-level recovery poster for catastrophic render or startup failures. */
export function AppErrorFallback({
  title = 'Music Stats couldn’t load',
  description = 'Something went wrong while opening your listening archive. Your listening data is safe.',
  onReload = defaultReload,
  onGoHome = defaultGoHome,
}: {
  title?: string;
  description?: string;
  onReload?: () => void;
  onGoHome?: () => void;
}) {
  return (
    <main className="ui-error-app">
      <header className="ui-error-app-bar">
        <Brand />
      </header>
      <section className="ui-error-app-poster" role="alert">
        <div className="ui-error-icon" aria-hidden="true">
          <CircleAlert size={24} />
        </div>
        <h1 className="ui-error-title">{title}</h1>
        <p className="ui-error-body">{description}</p>
        <div className="ui-error-actions">
          <Button variant="primary" onClick={onReload}>
            Reload app
          </Button>
          <Button variant="secondary" onClick={onGoHome}>
            Go to Home
          </Button>
        </div>
      </section>
    </main>
  );
}

/**
 * Shared tiered React error boundary.
 * - `app`: full-page branded recovery poster with Reload app and Go to Home.
 * - `section`: centered inline recovery card with Try again and Reload page.
 * - `dialog`: portalled modal recovery dialog with Try again and Close.
 * - `widget`: silent skip (`silent`) or compact inline alert with Try again.
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    failed: false,
    attempt: 0,
    prevResetKey: this.props.resetKey,
    prevActive: this.props.active ?? true,
  };

  private readonly dialogId = `ui-error-dialog-${++nextErrorDialogId}`;

  // A new signal per attempt: lazy children that failed load again only then.
  private signal: LazyRetrySignal | null = null;
  private signalAttempt = -1;

  private retrySignal(quiet: boolean): LazyRetrySignal {
    const { attempt } = this.state;
    if (
      !this.signal ||
      this.signalAttempt !== attempt ||
      this.signal.quiet !== quiet
    ) {
      this.signal = { token: {}, quiet };
      this.signalAttempt = attempt;
    }
    return this.signal;
  }

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { failed: true };
  }

  static getDerivedStateFromProps(
    props: ErrorBoundaryProps,
    state: ErrorBoundaryState,
  ): Partial<ErrorBoundaryState> | null {
    const nextActive = props.active ?? true;
    if (props.resetKey !== state.prevResetKey) {
      return {
        failed: false,
        attempt: state.failed ? state.attempt + 1 : state.attempt,
        prevResetKey: props.resetKey,
        prevActive: nextActive,
      };
    }
    if (nextActive !== state.prevActive) {
      if (nextActive && state.failed) {
        return {
          failed: false,
          attempt: state.attempt + 1,
          prevResetKey: props.resetKey,
          prevActive: nextActive,
        };
      }
      return {
        prevResetKey: props.resetKey,
        prevActive: nextActive,
      };
    }
    return null;
  }

  private handleReset = () => {
    this.setState((prev) => ({
      failed: false,
      attempt: prev.attempt + 1,
    }));
  };

  render() {
    const {
      tier = 'section',
      name = 'This section',
      subject = 'this section',
      title,
      description,
      hint = 'You can also switch to another section from the sidebar.',
      silent = false,
      active = true,
      onDismiss,
      returnFocusTo,
      closeLabel = 'Close dialog',
      onReload = defaultReload,
      onGoHome = defaultGoHome,
      className,
      children,
    } = this.props;

    if (!this.state.failed) {
      return (
        <LazyRetryContext value={this.retrySignal(tier === 'widget' && silent)}>
          <Fragment key={this.state.attempt}>{children}</Fragment>
        </LazyRetryContext>
      );
    }

    if (!active) return null;

    if (tier === 'app') {
      return (
        <AppErrorFallback
          title={title}
          description={description}
          onReload={onReload}
          onGoHome={onGoHome}
        />
      );
    }

    if (tier === 'dialog') {
      const headingText = title ?? `${name} couldn’t load`;
      const bodyText =
        description ??
        `Something went wrong while opening ${subject}. Your listening data is safe and the rest of Music Stats is unaffected.`;
      const titleId = `${this.dialogId}-title`;
      const bodyId = `${this.dialogId}-body`;
      return (
        <Dialog
          labelledBy={titleId}
          describedBy={bodyId}
          closeLabel={closeLabel}
          closeOnBackdrop
          returnFocusTo={returnFocusTo}
          onClose={onDismiss ?? this.handleReset}
          className={cx('ui-error-dialog', className)}
        >
          <div className="ui-error-dialog-body" role="alert">
            <div className="ui-error-icon" aria-hidden="true">
              <CircleAlert size={24} />
            </div>
            <h2 id={titleId} className="ui-error-title">
              {headingText}
            </h2>
            <p id={bodyId} className="ui-error-body">
              {bodyText}
            </p>
            <div className="ui-error-actions">
              <Button variant="primary" onClick={this.handleReset}>
                Try again
              </Button>
              {onDismiss && (
                <Button variant="secondary" onClick={onDismiss}>
                  Close
                </Button>
              )}
            </div>
          </div>
        </Dialog>
      );
    }

    if (tier === 'widget') {
      if (silent) return null;
      return (
        <div
          className={cx('ui-notice is-error ui-error-compact', className)}
          role="alert"
        >
          <span className="ui-error-compact-text">
            {title ?? `${name} couldn’t load.`}
          </span>
          <div className="ui-error-compact-actions">
            <Button size="compact" onClick={this.handleReset}>
              Try again
            </Button>
            {onDismiss && (
              <Button size="compact" variant="quiet" onClick={onDismiss}>
                Close
              </Button>
            )}
          </div>
        </div>
      );
    }

    const headingText = title ?? `${name} couldn’t load`;
    const bodyText =
      description ??
      `Something went wrong while loading ${subject}. Your listening data is safe and the rest of Music Stats is unaffected.`;

    return (
      <section className={cx('ui-error-recovery', className)}>
        <div className="ui-error-card" role="alert">
          <div className="ui-error-icon" aria-hidden="true">
            <CircleAlert size={24} />
          </div>
          <h2 className="ui-error-title">{headingText}</h2>
          <p className="ui-error-body">{bodyText}</p>
          <div className="ui-error-actions">
            <Button variant="primary" onClick={this.handleReset}>
              Try again
            </Button>
            <Button variant="secondary" onClick={onReload}>
              Reload page
            </Button>
          </div>
          {hint && <p className="ui-error-hint">{hint}</p>}
        </div>
      </section>
    );
  }
}
