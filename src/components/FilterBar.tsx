import { SlidersHorizontal } from 'lucide-react';
import type { Filters } from '../shared/types';

type FilterBarProps = {
  filters: Filters;
  defaultTimezone: string;
  update: <K extends keyof Filters>(key: K, value: Filters[K]) => void;
};

export function FilterBar({
  filters,
  defaultTimezone,
  update,
}: FilterBarProps) {
  return (
    <div className="filters">
      <div className="filter-caption">
        <SlidersHorizontal size={16} aria-hidden="true" />
        <span>Your view</span>
      </div>
      <label>
        Period
        <select
          aria-label="Period"
          value={filters.range}
          onChange={(e) => update('range', e.target.value as Filters['range'])}
        >
          <option value="all">All recorded history</option>
          <option value="28d">28 days</option>
          <option value="6m">6 months</option>
          <option value="custom">Custom dates</option>
        </select>
      </label>
      {filters.range !== 'all' && filters.range !== 'custom' && (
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
      {filters.range === 'custom' && (
        <>
          <label>
            From
            <input
              type="date"
              value={filters.from}
              onChange={(e) => update('from', e.target.value)}
            />
          </label>
          <label>
            Through
            <input
              type="date"
              value={filters.to}
              onChange={(e) => update('to', e.target.value)}
            />
          </label>
        </>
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
  );
}
