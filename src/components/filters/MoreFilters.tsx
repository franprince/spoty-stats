import { useId, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { allFilters, type FilterCapabilities } from '../../navigation';
import { defaultFilters } from '../../home-bootstrap';
import { rollingRanges, type Filters } from '../../shared/types';
import { Button, Field, Select } from '../ui';
import './filters.css';

type Update = <K extends keyof Filters>(key: K, value: Filters[K]) => void;

const isRolling = (range: Filters['range']) =>
  (rollingRanges as readonly string[]).includes(range);

// eslint-disable-next-line react-refresh/only-export-components -- exported by the task interface
export function changedFilterCount(
  filters: Filters,
  defaultTimezone: string,
  capabilities: FilterCapabilities = allFilters,
) {
  return [
    capabilities.content && filters.content !== 'music',
    capabilities.count && filters.minimum_ms !== 0,
    capabilities.period &&
      isRolling(filters.range) &&
      filters.anchor !== 'latest',
    capabilities.timezone && filters.timezone !== defaultTimezone,
  ].filter(Boolean).length;
}

// eslint-disable-next-line react-refresh/only-export-components -- shared with PeriodControl and its tests
export function hasActiveFilters(
  filters: Filters,
  defaultTimezone: string,
  capabilities: FilterCapabilities = allFilters,
) {
  const defaults = defaultFilters(defaultTimezone);
  return (
    (capabilities.period &&
      (filters.range !== defaults.range ||
        (isRolling(filters.range) && filters.anchor !== defaults.anchor))) ||
    (capabilities.content && filters.content !== defaults.content) ||
    (capabilities.count && filters.minimum_ms !== defaults.minimum_ms) ||
    (capabilities.timezone && filters.timezone !== defaults.timezone)
  );
}

export function MoreFilters({
  filters,
  defaultTimezone,
  update,
  capabilities = allFilters,
  alwaysOpen = false,
}: {
  filters: Filters;
  defaultTimezone: string;
  update: Update;
  capabilities?: FilterCapabilities;
  alwaysOpen?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const hasAny =
    capabilities.content ||
    capabilities.count ||
    capabilities.timezone ||
    (capabilities.period && isRolling(filters.range));
  if (!hasAny) return null;
  const changed = changedFilterCount(filters, defaultTimezone, capabilities);
  const expanded = alwaysOpen || open;
  return (
    <div className="more-filters">
      {!alwaysOpen && (
        <Button
          size="compact"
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
        </Button>
      )}
      {expanded && (
        <div id={id} className="more-filters-fields">
          {capabilities.period && isRolling(filters.range) && (
            <Field label="Window ends">
              <Select
                aria-label="Window ends"
                value={filters.anchor}
                onChange={(e) =>
                  update('anchor', e.target.value as Filters['anchor'])
                }
              >
                <option value="latest">Latest recorded day</option>
                <option value="today">Today</option>
              </Select>
            </Field>
          )}
          {capabilities.content && (
            <Field label="Content">
              <Select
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
              </Select>
            </Field>
          )}
          {capabilities.count && (
            <Field label="Count">
              <Select
                aria-label="Count"
                value={filters.minimum_ms}
                onChange={(e) => update('minimum_ms', Number(e.target.value))}
              >
                <option value={0}>Every event</option>
                <option value={30000}>Measured listens ≥30s</option>
              </Select>
            </Field>
          )}
          {capabilities.timezone && (
            <Field label="Timezone">
              <Select
                aria-label="Timezone"
                value={filters.timezone}
                onChange={(e) => update('timezone', e.target.value)}
              >
                {[
                  ...new Set([
                    'UTC',
                    defaultTimezone,
                    filters.timezone,
                    ...Intl.supportedValuesOf('timeZone'),
                  ]),
                ].map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
          )}
        </div>
      )}
    </div>
  );
}
