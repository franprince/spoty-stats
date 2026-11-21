import type { ReactNode } from 'react';
import { cx } from './classes';
import { Kicker } from './Kicker';

/** A figure with its label and an optional note. */
export function Metric({
  label,
  value,
  note,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  note?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('ui-metric', className)}>
      <Kicker as="span">{label}</Kicker>
      <strong className="ui-metric-figure">{value}</strong>
      {note && <span className="ui-metric-note">{note}</span>}
    </div>
  );
}
