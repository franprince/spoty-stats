import { RotateCcw } from 'lucide-react';
import type { Moment } from './useMoment';

/**
 * The standard button that replays a page's moment, shown only while it can.
 * A page names it with `label` and places or dresses it with `className`.
 */
export function MomentReplay({
  moment,
  label = 'Replay',
  className,
}: {
  moment: Moment;
  label?: string;
  className?: string;
}) {
  if (!moment.canReplay) return null;
  return (
    <button
      type="button"
      className={className ? `kit-replay ${className}` : 'kit-replay'}
      onClick={moment.replay}
    >
      <RotateCcw aria-hidden size={14} />
      {label}
    </button>
  );
}
