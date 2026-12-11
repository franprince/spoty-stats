import { useId, useState } from 'react';
import { CalendarDays, ChevronDown } from 'lucide-react';
import type { Filters } from '../../shared/types';
import { MoreFilters, changedFilterCount } from './MoreFilters';
import { PeriodPicker } from './PeriodPicker';
import type { RecordedSpan } from './period-years';
import { datedPeriod } from './selection-label';
import { Button } from '../ui';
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

/** The selection in a few words, e.g. "All history · Music" or "2023 · Podcasts". */
// eslint-disable-next-line react-refresh/only-export-components -- shared with its test
export function periodSummary(filters: Filters) {
  const period = datedPeriod(filters) ?? ranges[filters.range];
  return `${period} · ${contents[filters.content]}`;
}

/**
 * One compact control for what every view counts: the button names the current
 * selection and opens the period, calendar year and remaining filters under it.
 */
export function PeriodControl({
  filters,
  defaultTimezone,
  update,
  archive,
}: {
  filters: Filters;
  defaultTimezone: string;
  update: Update;
  archive?: RecordedSpan;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  // Content is already named in the summary; the rest only shows as a count.
  const others =
    changedFilterCount(filters, defaultTimezone) -
    (filters.content === 'music' ? 0 : 1);
  return (
    <>
      <Button
        size="large"
        className="period-toggle"
        aria-expanded={open}
        aria-controls={id}
        title="Period and filters"
        onClick={() => setOpen((value) => !value)}
      >
        <CalendarDays size={16} aria-hidden />
        <span className="sr-only">Period and filters: </span>
        {periodSummary(filters)}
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
      <div id={id} className="view-filters period-panel" hidden={!open}>
        <PeriodPicker filters={filters} update={update} archive={archive} />
        <MoreFilters
          filters={filters}
          defaultTimezone={defaultTimezone}
          update={update}
        />
      </div>
    </>
  );
}
