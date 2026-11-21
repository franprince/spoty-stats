import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './Button';
import { cx } from './classes';

/**
 * A modal dialog. The browser's own dialog traps focus, closes on Escape and
 * gives focus back to what opened it; `onClose` runs for every way out.
 */
export function Dialog({
  labelledBy,
  onClose,
  closeLabel = 'Close',
  className,
  children,
}: {
  labelledBy: string;
  onClose: () => void;
  closeLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal?.();
    return () => dialog?.close?.();
  }, []);
  return (
    <dialog
      ref={ref}
      className={cx('ui-dialog', className)}
      aria-labelledby={labelledBy}
      onClose={onClose}
    >
      <IconButton
        label={closeLabel}
        variant="quiet"
        className="ui-dialog-close"
        onClick={() => ref.current?.close()}
      >
        <X size={16} aria-hidden="true" />
      </IconButton>
      {children}
    </dialog>
  );
}
