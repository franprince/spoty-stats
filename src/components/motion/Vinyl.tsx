import type { CSSProperties, ReactNode } from 'react';
import type { Tier } from './certification';
import { useInView } from './useInView';
import './vinyl.css';

/**
 * A vinyl record with a round picture label. A tier rings it in that tier's
 * colour, `progress` (0 to 1) draws an outer band of the way to the next
 * mark, and `band` leaves room for that band without drawing one, so a row of
 * records with and without progress lines up. `spin` turns the label while
 * the record is in view. The tier is the record's own (`data-tier`), never
 * one inherited from around it. Every element is a span, so a record can sit
 * inside a button; the caller decides whether it is read.
 */
export function Vinyl({
  label,
  size = '100%',
  tier,
  progress,
  band = false,
  spin = false,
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
  className?: string;
}) {
  const inView = useInView<HTMLSpanElement>();
  const style = {
    '--vinyl-size': size,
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
      style={style}
    >
      <span className="kit-vinyl-disc">
        <span className="kit-vinyl-label">{label}</span>
      </span>
      <span className="kit-vinyl-sheen" />
      {progress !== undefined && <span className="kit-vinyl-progress" />}
    </span>
  );
}
