import { ArrowRight } from 'lucide-react';
import {
  isPlainLeftClick,
  isValidIsoDate,
  locationSearch,
} from '../../navigation';
import { ButtonLink } from './Button';

export type ActivityDayLinkProps = {
  /** Local ISO calendar day (`YYYY-MM-DD`). Invalid dates render nothing. */
  day: string;
  /** Handles plain left-clicks via in-app history navigation. */
  onOpenActivityDay?: (day: string) => void;
  /** Visible link label. Defaults to `View in Activity`. */
  label?: string;
  /**
   * Appends the ISO date to the accessible name (`${label} for ${day}`)
   * so repeated links stay distinct while preserving the visible label at the
   * start (WCAG 2.5.3 Label in Name).
   */
  includeDayInAccessibleName?: boolean;
  className?: string;
};

/**
 * Compact link that opens Your data -> Activity scoped to a single local day
 * with all content types and minimum duration set to zero.
 */
export function ActivityDayLink({
  day,
  onOpenActivityDay,
  label = 'View in Activity',
  includeDayInAccessibleName = false,
  className,
}: ActivityDayLinkProps) {
  if (!isValidIsoDate(day)) return null;
  const href = locationSearch({
    tab: 'data',
    section: 'activity',
    filters: {
      range: 'custom',
      from: day,
      to: day,
      content: 'all',
      minimum_ms: 0,
    },
  });
  const ariaLabel = includeDayInAccessibleName
    ? `${label} for ${day}`
    : undefined;
  return (
    <ButtonLink
      variant="link"
      size="compact"
      className={className}
      href={href}
      aria-label={ariaLabel}
      onClick={(event) => {
        if (!onOpenActivityDay || !isPlainLeftClick(event.nativeEvent)) {
          return;
        }
        event.preventDefault();
        onOpenActivityDay(day);
      }}
    >
      {label}
      <ArrowRight size={14} aria-hidden="true" />
    </ButtonLink>
  );
}
