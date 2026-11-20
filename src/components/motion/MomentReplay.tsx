import { RotateCcw } from 'lucide-react';
import type { Moment } from './useMoment';

export function MomentReplay({
  moment,
  label = 'Replay',
}: {
  moment: Moment;
  label?: string;
}) {
  if (!moment.canReplay) return null;
  return (
    <button type="button" className="kit-replay" onClick={moment.replay}>
      <RotateCcw aria-hidden size={14} />
      {label}
    </button>
  );
}
