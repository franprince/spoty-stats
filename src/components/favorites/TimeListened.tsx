import type { Ranking } from '../../shared/types';
import { hours, number } from '../../api';

/**
 * Measured time first. Events without it show their track length as a labelled
 * estimate, never added to the measured figure; with neither, the time is Unknown.
 */
export function TimeListened({
  item,
  unit = 'events',
  format = number,
}: {
  item: Pick<
    Ranking,
    | 'count'
    | 'measured_ms'
    | 'measured_events'
    | 'estimated_ms'
    | 'estimated_events'
  >;
  /** What one counted entry is called in this list. */
  unit?: string;
  /** Formats a count; lists that split listens show fractions. */
  format?: (value: number) => string;
}) {
  const estimated = item.estimated_events ?? 0;
  const estimate = hours(item.estimated_ms ?? 0) + ' hrs';
  if (!item.measured_events)
    return estimated ? (
      <>
        <span aria-hidden="true">≈ </span>
        {estimate}
        <span className="ui-table-subtext">Track length, not measured</span>
        {estimated < item.count && (
          <span className="ui-table-subtext">
            Known for {format(estimated)} of {format(item.count)} {unit}
          </span>
        )}
      </>
    ) : (
      <>
        Unknown
        <span className="ui-table-subtext">0 measured {unit}</span>
      </>
    );
  return (
    <>
      {hours(item.measured_ms) + ' hrs'}
      {item.measured_events < item.count && (
        <span className="ui-table-subtext">
          {format(item.measured_events)} measured {unit}
        </span>
      )}
      {estimated > 0 && (
        <span className="ui-table-subtext">
          + about {estimate} track length for {format(estimated)} unmeasured
        </span>
      )}
    </>
  );
}
