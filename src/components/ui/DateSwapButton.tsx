import {
  useEffect,
  useEffectEvent,
  useRef,
  type ComponentProps,
  type RefObject,
} from 'react';
import { Button } from './Button';
import { cx } from './classes';
import { focusRecoveryTarget } from './recovery-focus';

export interface DateSwapButtonProps extends Omit<
  ComponentProps<typeof Button>,
  'onClick' | 'type'
> {
  /** Control that should receive focus once activating the swap unmounts this button. */
  focusTargetRef: RefObject<HTMLElement | null>;
  /** Called when the user activates the swap button. */
  onSwap: () => void;
}

/**
 * Inline date-swap recovery button that hands keyboard focus to
 * `focusTargetRef` when activating the swap causes the button to unmount.
 * Unmounting for any other reason (for example fixing dates by typing) leaves
 * focus untouched.
 */
export function DateSwapButton({
  className,
  focusTargetRef,
  onSwap,
  size = 'compact',
  ...rest
}: DateSwapButtonProps) {
  const handoffPending = useRef(false);
  const handoffFocus = useEffectEvent(() => {
    if (!handoffPending.current) return;
    handoffPending.current = false;
    focusRecoveryTarget(focusTargetRef.current);
  });

  useEffect(() => () => handoffFocus(), []);

  return (
    <Button
      type="button"
      size={size}
      className={cx('ui-date-swap', className)}
      {...rest}
      onClick={() => {
        handoffPending.current = true;
        onSwap();
      }}
    />
  );
}
