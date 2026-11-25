import type { CSSProperties, ReactNode } from 'react';
import type { Tier } from './certification';
import { useInView } from './useInView';
import './vinyl.css';

/**
 * A vinyl record with a round picture label. A tier rings it in that tier's
 * colour, `progress` (0 to 1) draws an outer band of the way to the next
 * mark, and `band` leaves room for that band without drawing one, so a row of
 * records with and without progress lines up. `spin` turns the record's
 * face (the label, and `face`, drawn on the record under it) while the record
 * is in view, one turn per `turn`; the sheen and the tier's ring stay put.
 * `pressing` presses the record in a colour (any CSS colour): its grooves
 * take that colour, and an empty label becomes plain paper with a spindle
 * hole. The tier is the record's own (`data-tier`), never one inherited from
 * around it. Every element is a span (`face` may add an `aria-hidden` svg),
 * so a record can sit inside a button; the caller decides whether it is read.
 */
export function Vinyl({
  label,
  size = '100%',
  tier,
  progress,
  band = false,
  spin = false,
  face,
  turn,
  pressing,
  className = '',
}: {
  label: ReactNode;
  /** The record's width, any CSS length; it is always round. */
  size?: string;
  tier?: Tier;
  progress?: number;
  /** Reserve the progress band's room even without `progress`. */
  band?: boolean;
  spin?: boolean;
  /** Drawn on the record, under the label, and turns with it. */
  face?: ReactNode;
  /** One turn's duration while spinning, such as '1800ms'; 12s by default. */
  turn?: string;
  /** Press the record in this colour, any CSS colour. */
  pressing?: string;
  className?: string;
}) {
  const inView = useInView<HTMLSpanElement>();
  const style = {
    '--vinyl-size': size,
    ...(turn && { '--vinyl-turn': turn }),
    ...(pressing && { '--vinyl-pressing': pressing }),
    ...(tier && { '--vinyl-tier': `var(--tier-${tier})` }),
    ...(progress !== undefined && {
      '--progress': Math.min(Math.max(progress, 0), 1),
    }),
  } as CSSProperties;
  return (
    <span
      ref={spin ? inView : undefined}
      className={['kit-vinyl', className].filter(Boolean).join(' ')}
      data-tier={tier}
      data-band={band || progress !== undefined ? '' : undefined}
      data-spin={spin ? '' : undefined}
      data-pressing={pressing ? '' : undefined}
      style={style}
    >
      <span className="kit-vinyl-disc">
        <span className="kit-vinyl-face">
          {face}
          <span className="kit-vinyl-label">{label}</span>
        </span>
      </span>
      <span className="kit-vinyl-sheen" />
      {progress !== undefined && <span className="kit-vinyl-progress" />}
    </span>
  );
}
