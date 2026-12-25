import { useEffect, useRef, type RefObject } from 'react';

/**
 * Moves keyboard focus to `target` when it is still mounted in the document
 * and not disabled. Returns `true` when focus was requested.
 */
export function focusRecoveryTarget(
  target: HTMLElement | null | undefined,
): boolean {
  if (!target || !target.isConnected) return false;
  if (
    ('disabled' in target &&
      Boolean((target as HTMLButtonElement | HTMLInputElement).disabled)) ||
    target.matches?.(':disabled') ||
    target.getAttribute('aria-disabled') === 'true'
  ) {
    return false;
  }
  target.focus();
  return true;
}

/**
 * Moves focus to `targetRef` only when `active` transitions from `false` to
 * `true` (never on initial mount, and never when `active` returns to `false`).
 * Skips focusing if the target is unmounted or disabled.
 */
export function useFocusOnTransition(
  active: boolean,
  targetRef: RefObject<HTMLElement | null>,
) {
  const wasActive = useRef(active);
  useEffect(() => {
    const transitioned = !wasActive.current && active;
    wasActive.current = active;
    if (transitioned) {
      focusRecoveryTarget(targetRef.current);
    }
  }, [active, targetRef]);
}
