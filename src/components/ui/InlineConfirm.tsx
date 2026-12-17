import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { cx } from './classes';

export interface InlineConfirmProps {
  /** Content shown on the initial trigger button. */
  triggerLabel: ReactNode;
  /** Accessible name for the trigger button when it differs from the visible label. */
  triggerAriaLabel?: string;
  /** Optional extra classes on the trigger button. */
  triggerClassName?: string;
  /** Concise confirmation question shown once the trigger is clicked. */
  prompt: string;
  /** Optional short explanation of the consequences. */
  description?: string;
  /** Label for the final destructive commit button. */
  confirmLabel: string;
  /** Label shown on the commit button while the action is running. */
  pendingLabel?: string;
  /** Label for the cancel button. Defaults to `Cancel`. */
  cancelLabel?: string;
  /**
   * Disables the trigger and both confirmation controls (for example while
   * another action is running) without showing the pending label.
   */
  disabled?: boolean;
  /** Marks the confirmation action as in-flight and disables both confirmation controls. */
  pending?: boolean;
  /** Changing this value dismisses an open confirmation without moving focus. */
  resetKey?: unknown;
  /** Optional extra classes on the confirmation container. */
  className?: string;
  /** Called only when the listener clicks the second-step confirm button. */
  onConfirm: () => void | Promise<unknown>;
}

/**
 * Two-step inline confirmation for destructive actions. Clicking the trigger
 * expands a red-tinted confirmation block in place without opening a modal.
 */
export function InlineConfirm({
  triggerLabel,
  triggerAriaLabel,
  triggerClassName,
  prompt,
  description,
  confirmLabel,
  pendingLabel,
  cancelLabel = 'Cancel',
  disabled = false,
  pending = false,
  resetKey,
  className,
  onConfirm,
}: InlineConfirmProps) {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const headingId = useId();
  const descriptionId = useId();

  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey);
    if (open) setOpen(false);
  }

  const isPending = pending || submitting;

  useEffect(() => {
    if (open) {
      cancelRef.current?.focus();
      return;
    }
    if (restoreFocus.current) {
      restoreFocus.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  function cancel() {
    if (isPending) return;
    restoreFocus.current = true;
    setOpen(false);
  }

  async function commit() {
    if (isPending) return;
    setSubmitting(true);
    try {
      await onConfirm();
    } finally {
      // The block is about to close. If focus was still inside it (or was
      // dropped to the page because its buttons were disabled), hand it back
      // to the trigger so it does not fall to <body> and escape a dialog's
      // focus trap. If the trigger is gone by then, there is nothing to do.
      const active = document.activeElement;
      restoreFocus.current =
        !active ||
        active === document.body ||
        !!groupRef.current?.contains(active);
      setSubmitting(false);
      setOpen(false);
    }
  }

  if (!open) {
    return (
      <Button
        ref={triggerRef}
        variant="destructive"
        className={triggerClassName}
        aria-label={triggerAriaLabel}
        disabled={disabled || isPending}
        onClick={() => setOpen(true)}
      >
        {triggerLabel}
      </Button>
    );
  }

  return (
    <div
      ref={groupRef}
      role="group"
      aria-labelledby={headingId}
      aria-describedby={description ? descriptionId : undefined}
      className={cx('ui-confirm', className)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !isPending) {
          event.preventDefault();
          event.stopPropagation();
          cancel();
        }
      }}
    >
      <strong id={headingId} className="ui-confirm-prompt">
        {prompt}
      </strong>
      {description && (
        <span id={descriptionId} className="ui-confirm-description">
          {description}
        </span>
      )}
      <div className="ui-confirm-actions">
        <Button
          variant="destructive"
          className="ui-confirm-commit"
          disabled={isPending || disabled}
          onClick={() => void commit()}
        >
          {isPending && pendingLabel ? pendingLabel : confirmLabel}
        </Button>
        <Button
          ref={cancelRef}
          variant="secondary"
          className="ui-confirm-cancel"
          disabled={isPending || disabled}
          onClick={cancel}
        >
          {cancelLabel}
        </Button>
      </div>
    </div>
  );
}
