import {
  useCallback,
  useEffect,
  useRef,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { IconButton } from './Button';
import { cx } from './classes';

function isBackdropClick(
  dialog: HTMLDialogElement,
  event: MouseEvent<HTMLDialogElement>,
) {
  if (event.target !== dialog) return false;
  const rect = dialog.getBoundingClientRect();
  // jsdom reports an all-zero bounding box; treat direct clicks on <dialog> as backdrop clicks.
  if (rect.width === 0 && rect.height === 0) return true;
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

/**
 * A portalled modal dialog. Traps focus in the top layer, dismisses on Escape
 * or the close button (and on a backdrop click when `closeOnBackdrop` is set),
 * and restores focus to its opener. Escape that a control inside the dialog
 * already handled (its keydown default prevented) leaves the dialog open.
 *
 * With `floatingClose` the close control is the poster-style round button
 * (`.ui-dialog-close-floating`, 20px icon) floating in a zero-height sticky row
 * (`.ui-dialog-close-row`) over the content; otherwise it is the quiet icon
 * button. A `header` (anything but `null`/`undefined`) renders a sticky bar
 * that carries the close control.
 */
export function Dialog({
  labelledBy,
  label,
  describedBy,
  onClose,
  closeLabel = 'Close',
  closeClassName,
  floatingClose = false,
  hideClose = false,
  closeOnBackdrop = false,
  header,
  returnFocusTo,
  restoreFocus = true,
  className,
  children,
  onClick,
  ...rest
}: Omit<
  ComponentProps<'dialog'>,
  'ref' | 'onClose' | 'aria-labelledby' | 'aria-label' | 'aria-describedby'
> & {
  labelledBy?: string;
  label?: string;
  describedBy?: string;
  onClose: () => void;
  closeLabel?: string;
  closeClassName?: string;
  floatingClose?: boolean;
  hideClose?: boolean;
  closeOnBackdrop?: boolean;
  header?: ReactNode;
  returnFocusTo?: RefObject<HTMLElement | null>;
  restoreFocus?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const closing = useRef(false);
  const onCloseRef = useRef(onClose);
  const returnFocusToRef = useRef(returnFocusTo);
  const restoreFocusRef = useRef(restoreFocus);
  useEffect(() => {
    onCloseRef.current = onClose;
    returnFocusToRef.current = returnFocusTo;
    restoreFocusRef.current = restoreFocus;
  }, [onClose, returnFocusTo, restoreFocus]);

  const dismiss = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const node = ref.current;
    if (node?.open) {
      if (typeof node.close === 'function') node.close();
      else node.open = false;
    }
    onCloseRef.current();
    if (restoreFocusRef.current) {
      const target = returnFocusToRef.current?.current ?? opener.current;
      if (target?.isConnected && document.activeElement !== target) {
        target.focus();
      }
    }
  }, []);

  useEffect(() => {
    closing.current = false;
    if (!opener.current) {
      opener.current =
        returnFocusToRef.current?.current ??
        (document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null);
    }
    const node = ref.current;
    if (node && !node.open) {
      if (typeof node.showModal === 'function') node.showModal();
      else node.open = true;
    }
    if (node && !node.contains(document.activeElement)) {
      node.querySelector<HTMLElement>('button')?.focus();
    }
    return () => {
      const alreadyClosing = closing.current;
      closing.current = true;
      if (node?.open) {
        if (typeof node.close === 'function') node.close();
        else node.open = false;
      }
      if (!alreadyClosing && restoreFocusRef.current) {
        const target = returnFocusToRef.current?.current ?? opener.current;
        if (target?.isConnected && document.activeElement !== target) {
          target.focus();
        }
      }
    };
  }, []);

  const closeControl = hideClose ? null : floatingClose ? (
    <button
      type="button"
      className={cx('ui-dialog-close-floating', closeClassName)}
      aria-label={closeLabel}
      onClick={dismiss}
    >
      <X size={20} aria-hidden="true" />
    </button>
  ) : (
    <IconButton
      label={closeLabel}
      variant="quiet"
      className={cx('ui-dialog-close', closeClassName)}
      onClick={dismiss}
    >
      <X size={16} aria-hidden="true" />
    </IconButton>
  );

  const content = (
    <dialog
      {...rest}
      ref={ref}
      className={cx('ui-dialog', className)}
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : label}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClose={(event) => {
        if (event.currentTarget.open) return;
        dismiss();
      }}
      onKeyDown={(event) => {
        rest.onKeyDown?.(event);
        // A control inside (a combobox, an inline confirmation) that handled
        // Escape itself prevents its default; only an unhandled Escape closes.
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          dismiss();
        }
      }}
      onClick={(event) => {
        onClick?.(event);
        if (closeOnBackdrop && !event.defaultPrevented && ref.current) {
          if (isBackdropClick(ref.current, event)) dismiss();
        }
      }}
    >
      {header != null ? (
        <div className="ui-dialog-header">
          <div className="ui-dialog-header-lead">{header}</div>
          {closeControl}
        </div>
      ) : floatingClose && closeControl ? (
        <div className="ui-dialog-close-row">{closeControl}</div>
      ) : (
        closeControl
      )}
      {children}
    </dialog>
  );

  return typeof document === 'undefined'
    ? content
    : createPortal(content, document.body);
}
