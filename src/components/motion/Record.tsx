import type { CSSProperties, ReactNode } from 'react';
import { useInView } from './useInView';
import './record.css';

export type Tier = 'bronze' | 'silver' | 'gold' | 'archive';

/**
 * A vinyl record with a round picture label. A tier rings it in that tier's
 * colour, `progress` (0 to 1) draws an outer band of the way to the next
 * mark, and `spin` turns the label while the record is in view. Every element
 * is a span, so a record can sit inside a button; the caller decides whether
 * it is read.
 */
export function Record({
  label,
  size = '100%',
  tier,
  progress,
  spin = false,
  className = '',
}: {
  label: ReactNode;
  /** The record's width, any CSS length; it is always round. */
  size?: string;
  tier?: Tier;
  progress?: number;
  spin?: boolean;
  className?: string;
}) {
  const inView = useInView<HTMLSpanElement>();
  const style = {
    '--record-size': size,
    ...(progress === undefined
      ? {}
      : { '--progress': Math.min(Math.max(progress, 0), 1) }),
  } as CSSProperties;
  return (
    <span
      ref={spin ? inView : undefined}
      className={['kit-record', tier && `tier-${tier}`, className]
        .filter(Boolean)
        .join(' ')}
      data-spin={spin ? '' : undefined}
      style={style}
    >
      <span className="kit-record-disc">
        <span className="kit-record-label">{label}</span>
      </span>
      <span className="kit-record-sheen" />
      {progress !== undefined && <span className="kit-record-progress" />}
    </span>
  );
}
