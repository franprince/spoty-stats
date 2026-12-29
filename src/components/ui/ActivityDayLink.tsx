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
  /** Accessible name override when multiple links appear in a list. */
  ariaLabel?: string;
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
  ariaLabel,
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
