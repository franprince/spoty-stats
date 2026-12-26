import { useCallback, useId, useRef } from 'react';
import {
  CalendarDays,
  ChevronDown,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import {
  allFilters,
  hasAnyFilter,
  type FilterCapabilities,
} from '../../navigation';
import type { ParsedChapter } from '../../shared/chapters';
import type { Filters } from '../../shared/types';
import {
  MoreFilters,
  changedFilterCount,
  hasActiveFilters,
} from './MoreFilters';
import { PeriodPicker, type CustomDateDraftSeed } from './PeriodPicker';
import { selectedChapter } from './period-chapters';
import type { RecordedSpan } from './period-years';
import { datedPeriod } from './selection-label';
import { Button, useControllableOpen, usePopoverDismiss } from '../ui';
import './filters.css';

type Update = <K extends keyof Filters>(key: K, value: Filters[K]) => void;

const ranges: Record<Filters['range'], string> = {
  all: 'All history',
  '12m': 'Last 12 months',
  '6m': '6 months',
  '28d': '28 days',
  custom: 'Custom dates',
};
const contents: Record<Filters['content'], string> = {
  music: 'Music',
  podcast: 'Podcasts',
  audiobook: 'Audiobooks',
  all: 'All content',
  unknown: 'Unidentified',
};

/** The selection in a few words, naming only the dimensions the active view uses. */
// eslint-disable-next-line react-refresh/only-export-components -- shared with its test
export function periodSummary(
  filters: Filters,
  capabilities: FilterCapabilities = allFilters,
  chapters: readonly ParsedChapter[] = [],
) {
  const parts: string[] = [];
  if (capabilities.period)
    parts.push(
      selectedChapter(filters, chapters)?.title ??
        datedPeriod(filters) ??
        ranges[filters.range],
    );
  if (capabilities.content) parts.push(contents[filters.content]);
  if (parts.length > 0) return parts.join(' · ');
  if (capabilities.timezone) return filters.timezone;
  return 'Filters';
}

/**
 * One compact control for what the active view counts: the button names the
 * current selection for enabled dimensions and opens only the relevant filters.
 */
export function PeriodControl({
  filters,
  defaultTimezone,
  update,
  onApplyCustom,
  onReset,
  initialDraft,
  archive,
  chapters = [],
  capabilities = allFilters,
  open: controlledOpen,
  onOpenChange,
}: {
  filters: Filters;
  defaultTimezone: string;
  update: Update;
  onApplyCustom?: (from: string, to: string) => void;
  onReset?: () => void;
  initialDraft?: CustomDateDraftSeed | null;
  archive?: RecordedSpan;
  chapters?: readonly ParsedChapter[];
  capabilities?: FilterCapabilities;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useControllableOpen(controlledOpen, onOpenChange);
  const id = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const enabled = hasAnyFilter(capabilities);

  // Closing goes through setOpen so a controlled header panel hears it too.
  const close = useCallback(() => setOpen(false), [setOpen]);
  usePopoverDismiss(open && enabled, panelRef, toggleRef, close);

  if (!enabled) return null;

  // Dimensions already named in the summary are excluded from the +N badge.
  const timezoneInSummary =
    !capabilities.period && !capabilities.content && capabilities.timezone;
  const others =
    changedFilterCount(filters, defaultTimezone, capabilities) -
    (capabilities.content && filters.content !== 'music' ? 1 : 0) -
    (timezoneInSummary && filters.timezone !== defaultTimezone ? 1 : 0);
  const label = capabilities.period ? 'Period and filters' : 'Filters';
  const canReset =
    Boolean(onReset) &&
    hasActiveFilters(filters, defaultTimezone, capabilities);
  const handleReset = () => {
    onReset?.();
    close();
    toggleRef.current?.focus();
  };
  return (
    <>
      <Button
        ref={toggleRef}
        size="large"
        className="period-toggle"
        aria-expanded={open}
        aria-controls={id}
        title={label}
        onClick={() => setOpen(!open)}
      >
        {capabilities.period ? (
          <CalendarDays size={16} aria-hidden />
        ) : (
          <SlidersHorizontal size={16} aria-hidden />
        )}
        <span className="sr-only">{label}:</span>{' '}
        <span className="period-toggle-label">
          {periodSummary(filters, capabilities, chapters)}
        </span>
        {others > 0 && (
          <span className="filter-badge">
            <span aria-hidden="true">+{others}</span>
            <span className="sr-only">
              , {others} more {others === 1 ? 'filter' : 'filters'} changed
            </span>
          </span>
        )}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      {/* Stays mounted while closed so MoreFilters state and aria-controls stay intact. */}
      <div
        ref={panelRef}
        id={id}
        className="view-filters period-panel"
        hidden={!open}
      >
        {capabilities.period && (
          <PeriodPicker
            filters={filters}
            update={update}
            onApplyCustom={onApplyCustom}
            onClose={close}
            initialDraft={initialDraft}
            archive={archive}
            chapters={chapters}
            open={open}
          />
        )}
        <MoreFilters
          filters={filters}
          defaultTimezone={defaultTimezone}
          update={update}
          capabilities={capabilities}
          alwaysOpen={!capabilities.period}
        />
        {canReset && (
          <Button
            variant="quiet"
            size="compact"
            className="period-reset"
            onClick={handleReset}
          >
            <RotateCcw size={15} aria-hidden="true" /> Reset filters
          </Button>
        )}
      </div>
    </>
  );
}
