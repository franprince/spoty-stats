import type { RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { number } from '../../api';
import { Button } from './Button';
import { cx } from './classes';

export interface PaginationProps {
  /** Accessible landmark label describing which list is paginated. */
  ariaLabel: string;
  /** Current zero-based item offset. */
  offset: number;
  /** Optional settled offset for the range readout while the next page loads. */
  displayOffset?: number;
  /** Maximum number of items per page. */
  pageSize: number;
  /**
   * Total matching items:
   * - `number`: known total
   * - `null`: unknown total (e.g. report-seeded first page); Next stays enabled
   * - `undefined`: no data yet or the page failed; Next stays disabled, while
   *   Previous still leads back from a later page
   */
  total: number | null | undefined;
  /** Called with the next zero-based offset. */
  onPageChange: (nextOffset: number) => void;
  /** Optional list container scrolled to the top on page change. */
  scrollTargetRef?: RefObject<HTMLElement | null>;
  /** Disables both controls (for example while a mutation is pending). */
  disabled?: boolean;
  /** Shows `loadingLabel` while `total` is `undefined`. */
  loading?: boolean;
  /** Fallback text while initial data is fetching. */
  loadingLabel?: string;
  /** Hide when at offset 0 and all items fit on one page. Defaults to true. */
  hideOnSinglePage?: boolean;
  className?: string;
}

export function Pagination({
  ariaLabel,
  offset,
  displayOffset,
  pageSize,
  total,
  onPageChange,
  scrollTargetRef,
  disabled = false,
  loading = false,
  loadingLabel = 'Loading results…',
  hideOnSinglePage = true,
  className,
}: PaginationProps) {
  if (
    hideOnSinglePage &&
    offset === 0 &&
    typeof total === 'number' &&
    total <= pageSize
  ) {
    return null;
  }

  const shownOffset = displayOffset ?? offset;
  const previousDisabled = disabled || offset <= 0;
  const nextDisabled =
    disabled ||
    total === undefined ||
    (total !== null && offset + pageSize >= total);

  const rangeText =
    total === undefined
      ? loading
        ? loadingLabel
        : '—'
      : total === null
        ? `${number(shownOffset + 1)}–${number(shownOffset + pageSize)}`
        : total === 0
          ? '0 results'
          : `${number(Math.min(shownOffset + 1, total))}–${number(Math.min(shownOffset + pageSize, total))} of ${number(total)}`;

  const changePage = (nextOffset: number) => {
    onPageChange(nextOffset);
    scrollTargetRef?.current?.scrollIntoView?.({ block: 'start' });
  };

  return (
    <nav className={cx('ui-pagination', className)} aria-label={ariaLabel}>
      <Button
        disabled={previousDisabled}
        onClick={() => changePage(Math.max(0, offset - pageSize))}
      >
        <ChevronLeft size={16} aria-hidden="true" />
        Previous
      </Button>
      <span className="ui-pagination-status">{rangeText}</span>
      <Button
        disabled={nextDisabled}
        onClick={() => changePage(offset + pageSize)}
      >
        Next
        <ChevronRight size={16} aria-hidden="true" />
      </Button>
    </nav>
  );
}
