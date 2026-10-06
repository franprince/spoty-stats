import { useId, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { rollingRanges, type Filters } from '../../shared/types';
import './filters.css';

type Update = <K extends keyof Filters>(key: K, value: Filters[K]) => void;

const isRolling = (range: Filters['range']) =>
  (rollingRanges as readonly string[]).includes(range);

// eslint-disable-next-line react-refresh/only-export-components -- exported by the task interface
export function changedFilterCount(filters: Filters, defaultTimezone: string) {
  return [
    filters.content !== 'music',
    filters.minimum_ms !== 0,
    isRolling(filters.range) && filters.anchor !== 'latest',
    filters.timezone !== defaultTimezone,
  ].filter(Boolean).length;
}

export function MoreFilters({
  filters,
  defaultTimezone,
  update,
}: {
  filters: Filters;
  defaultTimezone: string;
  update: Update;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const changed = changedFilterCount(filters, defaultTimezone);
  return (
    <div className="more-filters">
      <button
        type="button"
        className="more-filters-toggle"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <SlidersHorizontal size={15} aria-hidden="true" /> More filters
        {changed > 0 && (
          <span className="filter-badge" aria-label={`${changed} changed`}>
            {changed}
          </span>
        )}
      </button>
      {open && (
        <div id={id} className="filters">
          {isRolling(filters.range) && (
            <label>
              Window ends
              <select
                aria-label="Window ends"
                value={filters.anchor}
                onChange={(e) =>
                  update('anchor', e.target.value as Filters['anchor'])
                }
              >
                <option value="latest">Latest recorded day</option>
                <option value="today">Today</option>
              </select>
            </label>
          )}
          <label>
            Content
            <select
              aria-label="Content"
              value={filters.content}
              onChange={(e) =>
                update('content', e.target.value as Filters['content'])
              }
            >
              <option value="music">Music</option>
              <option value="podcast">Podcasts</option>
              <option value="audiobook">Audiobooks</option>
              <option value="all">All content</option>
              <option value="unknown">Unidentified</option>
            </select>
          </label>
          <label>
            Count
            <select
              aria-label="Count"
              value={filters.minimum_ms}
              onChange={(e) => update('minimum_ms', Number(e.target.value))}
            >
              <option value={0}>Every event</option>
              <option value={30000}>Measured listens ≥30s</option>
            </select>
          </label>
          <label>
            Timezone
            <select
              aria-label="Timezone"
              value={filters.timezone}
              onChange={(e) => update('timezone', e.target.value)}
            >
              {[
                ...new Set([
                  'UTC',
                  defaultTimezone,
                  ...Intl.supportedValuesOf('timeZone'),
                ]),
              ].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
      )}
    </div>
  );
}
