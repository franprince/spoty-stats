import type { HomeMonth } from '../../shared/home-timeline';
import { hours, number } from '../../api';

/** Measured time only. Nothing measured is Unknown, never zero. */
export function cardMeasured(month: HomeMonth) {
  if (month.measured_events === 0)
    return { value: 'Unknown', note: 'no listen has a measured time' };
  return {
    value:
      month.measured_ms < 3600000
        ? `${number(Math.round(month.measured_ms / 60000))} min`
        : `${hours(month.measured_ms)} h`,
    note:
      month.measured_events >= month.events
        ? 'every listen measured'
        : `measured on ${number(month.measured_events)} of ${number(month.events)} listens`,
  };
}
/** The same evidence wording as the month's bar and the month detail. */
export function cardEvidence(month: HomeMonth) {
  return month.partial
    ? {
        flag: 'PARTIAL MONTH',
        note: 'Partial month: the selection or archive starts or ends inside it.',
      }
    : !month.supported
      ? {
          flag: 'FEW LISTENS',
          note: 'Fewer than 40 listens on 7 days: shares can swing on a few plays.',
        }
      : null;
}
