import type { Filters } from '../../shared/types';
import './filters.css';

type Update = <K extends keyof Filters>(key: K, value: Filters[K]) => void;
const choices: [Filters['range'], string][] = [
  ['all', 'All history'],
  ['12m', 'Last 12 months'],
  ['6m', '6 months'],
  ['28d', '28 days'],
  ['custom', 'Custom dates'],
];

export function PeriodPicker({
  filters,
  update,
}: {
  filters: Filters;
  update: Update;
}) {
  return (
    <div className="period-picker">
      <div className="segmented period-chips" role="group" aria-label="Period">
        {choices.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filters.range === value}
            className={filters.range === value ? 'selected' : ''}
            onClick={() => update('range', value)}
          >
            {label}
          </button>
        ))}
      </div>
      {filters.range === 'custom' && (
        <div className="period-dates">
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
        </div>
      )}
    </div>
  );
}
