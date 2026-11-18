import { useId, useState } from 'react';
import type { Filters } from '../../shared/types';
import {
  selectedYear,
  yearChoices,
  yearDates,
  type RecordedSpan,
} from './period-years';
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
  archive,
}: {
  filters: Filters;
  update: Update;
  /** Recorded span of the whole archive; the year list waits for it. */
  archive?: RecordedSpan;
}) {
  const noteId = useId();
  // Custom dates stay open while they are being edited, even on a full year.
  const [editingDates, setEditingDates] = useState(false);
  // Keep the last known span while a timezone change reloads it.
  const [span, setSpan] = useState(archive);
  if (archive && archive !== span) setSpan(archive);
  const year = editingDates ? null : selectedYear(filters);
  const years = yearChoices(archive ?? span, year);
  const note = years.find((choice) => choice.year === year)?.note;
  const pressed = (value: Filters['range']) =>
    filters.range === value && (value !== 'custom' || year === null);
  return (
    <div className="period-picker" role="group" aria-label="Period">
      <div className="segmented period-chips">
        {choices.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={pressed(value)}
            className={pressed(value) ? 'selected' : ''}
            onClick={() => {
              setEditingDates(value === 'custom');
              update('range', value);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <select
        className={`period-year${year === null ? '' : ' selected'}`}
        aria-label="Calendar year"
        aria-describedby={note ? noteId : undefined}
        value={year ?? ''}
        disabled={!years.length}
        onChange={(e) => {
          const dates = yearDates(Number(e.target.value));
          setEditingDates(false);
          update('from', dates.from);
          update('to', dates.to);
          update('range', 'custom');
        }}
      >
        <option value="" disabled>
          Year
        </option>
        {years.map((choice) => (
          <option key={choice.year} value={choice.year}>
            {choice.label}
          </option>
        ))}
      </select>
      {filters.range === 'custom' && year === null && (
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
      {note && (
        <p className="period-note" id={noteId}>
          {note}
        </p>
      )}
    </div>
  );
}
