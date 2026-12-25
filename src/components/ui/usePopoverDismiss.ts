import {
  useCallback,
  useEffect,
  useEffectEvent,
  useState,
  type RefObject,
} from 'react';
import { dialogOpen, insideDialog } from './dialog-layer';

/**
 * Dismisses an open popover on Escape (preventing default and returning focus
 * to `triggerRef`) or on a `pointerdown` outside both `panelRef` and
 * `triggerRef` (without refocusing). Leaves Escape and taps to any open
 * `<dialog>` above the popover.
 */
export function usePopoverDismiss(
  open: boolean,
  panelRef: RefObject<HTMLElement | null>,
  triggerRef: RefObject<HTMLElement | null>,
  onDismiss: () => void,
) {
  // A modal dialog above the popover owns its Escape and taps; only an
  // Escape nothing else handled closes the popover.
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (dialogOpen()) return;
    event.preventDefault();
    onDismiss();
    triggerRef.current?.focus();
  });
  const onPointerDown = useEffectEvent((event: PointerEvent) => {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (
      panelRef.current?.contains(target) ||
      triggerRef.current?.contains(target) ||
      insideDialog(target)
    )
      return;
    onDismiss();
  });

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => onKeyDown(event);
    const handlePointerDown = (event: PointerEvent) => onPointerDown(event);
    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [open]);
}

/**
 * Manages a boolean open state that works either uncontrolled (defaulting to
 * `false`) or controlled via `controlledOpen`, invoking `onOpenChange` in both
 * modes.
 */
export function useControllableOpen(
  controlledOpen?: boolean,
  onOpenChange?: (open: boolean) => void,
): [boolean, (next: boolean) => void] {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );
  return [open, setOpen];
}
