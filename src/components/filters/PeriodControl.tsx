import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, SlidersHorizontal } from 'lucide-react';
import {
  allFilters,
  hasAnyFilter,
  type FilterCapabilities,
} from '../../navigation';
import type { Filters } from '../../shared/types';
import { MoreFilters, changedFilterCount } from './MoreFilters';
import { PeriodPicker } from './PeriodPicker';
import type { RecordedSpan } from './period-years';
import { datedPeriod } from './selection-label';
import { Button, dialogOpen, insideDialog } from '../ui';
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
) {
  const parts: string[] = [];
  if (capabilities.period)
    parts.push(datedPeriod(filters) ?? ranges[filters.range]);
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
  archive,
  capabilities = allFilters,
  open: controlledOpen,
  onOpenChange,
}: {
  filters: Filters;
  defaultTimezone: string;
  update: Update;
  archive?: RecordedSpan;
  capabilities?: FilterCapabilities;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (controlledOpen === undefined) setUncontrolledOpen(next);
      onOpenChange?.(next);
    },
    [controlledOpen, onOpenChange],
  );
  const id = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const enabled = hasAnyFilter(capabilities);

  useEffect(() => {
    if (!open || !enabled) return;
    // A modal dialog above the panel owns its Escape and taps; only an
    // Escape nothing else handled closes the panel.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (dialogOpen()) return;
      event.preventDefault();
      setOpen(false);
      toggleRef.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (
        panelRef.current?.contains(target) ||
        toggleRef.current?.contains(target) ||
        insideDialog(target)
      )
        return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, enabled, setOpen]);

  if (!enabled) return null;

  // Dimensions already named in the summary are excluded from the +N badge.
  const timezoneInSummary =
    !capabilities.period && !capabilities.content && capabilities.timezone;
  const others =
    changedFilterCount(filters, defaultTimezone, capabilities) -
    (capabilities.content && filters.content !== 'music' ? 1 : 0) -
    (timezoneInSummary && filters.timezone !== defaultTimezone ? 1 : 0);
  const label = capabilities.period ? 'Period and filters' : 'Filters';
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
          {periodSummary(filters, capabilities)}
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
      {/* Stays mounted while closed so date editing survives a toggle. */}
      <div
        ref={panelRef}
        id={id}
        className="view-filters period-panel"
        hidden={!open}
      >
        {capabilities.period && (
          <PeriodPicker filters={filters} update={update} archive={archive} />
        )}
        <MoreFilters
          filters={filters}
          defaultTimezone={defaultTimezone}
          update={update}
          capabilities={capabilities}
          alwaysOpen={!capabilities.period}
        />
      </div>
    </>
  );
}
