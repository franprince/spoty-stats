import { useEffect, useRef, type RefObject } from 'react';

/**
 * Dismisses an open popover on Escape (preventing default and returning focus
 * to `triggerRef`) or on a `pointerdown` outside both `panelRef` and
 * `triggerRef` (without refocusing).
 */
export function usePopoverDismiss(
  open: boolean,
  panelRef: RefObject<HTMLElement | null>,
  triggerRef: RefObject<HTMLElement | null>,
  onDismiss: () => void,
) {
  const panelRefLatest = useRef(panelRef);
  const triggerRefLatest = useRef(triggerRef);
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    panelRefLatest.current = panelRef;
    triggerRefLatest.current = triggerRef;
    onDismissRef.current = onDismiss;
  }, [panelRef, triggerRef, onDismiss]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onDismissRef.current();
      triggerRefLatest.current.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (
        panelRefLatest.current.current?.contains(target) ||
        triggerRefLatest.current.current?.contains(target)
      )
        return;
      onDismissRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);
}
