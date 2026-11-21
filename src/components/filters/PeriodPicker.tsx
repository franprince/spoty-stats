import { useId, useState } from 'react';
import type { Filters } from '../../shared/types';
import {
  selectedYear,
  yearChoices,
  yearDates,
  type RecordedSpan,
} from './period-years';
import './filters.css';
import { Chip, Field, Input, Select } from '../ui';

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
      <div className="ui-chips is-segmented period-chips">
        {choices.map(([value, label]) => (
          <Chip
            key={value}
            selected={pressed(value)}
            onClick={() => {
              setEditingDates(value === 'custom');
              update('range', value);
            }}
          >
            {label}
          </Chip>
        ))}
      </div>
      <Select
        className={`period-year is-compact${year === null ? '' : ' is-chosen'}`}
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
      </Select>
      {filters.range === 'custom' && year === null && (
        <div className="period-dates">
          <Field label="From">
            <Input
              type="date"
              value={filters.from}
              onChange={(e) => update('from', e.target.value)}
            />
          </Field>
          <Field label="Through">
            <Input
              type="date"
              value={filters.to}
              onChange={(e) => update('to', e.target.value)}
            />
          </Field>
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
