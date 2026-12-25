import { useState } from 'react';
import type { ListeningPatterns } from '../../shared/insights';
import { number } from '../../api';
import type { ArtistName } from './types';
import { fixed } from './format';
import { Field, Select } from '../ui';

export function TasteShifts({
  taste_shifts,
  name,
}: {
  taste_shifts: ListeningPatterns['taste_shifts'];
  name: ArtistName;
}) {
  const [shiftKey, setShiftKey] = useState('');
  const [selectedYear, setSelectedYear] = useState('');
  const [selectedType, setSelectedType] = useState('');
  const types = [...new Set(taste_shifts.map((s) => s.content_type))];
  const type = types.includes(selectedType as (typeof types)[number])
    ? selectedType
    : types[0];
  const years = [
    ...new Set(
      taste_shifts
        .filter((s) => s.content_type === type)
        .map((s) => s.to.slice(0, 4)),
    ),
  ].reverse();
  const year = years.includes(selectedYear) ? selectedYear : years[0];
  const shifts = taste_shifts.filter(
    (s) => s.content_type === type && s.to.startsWith(year),
  );
  const shift =
    shifts.find((s) => s.to === shiftKey) ??
    shifts.toSorted((a, b) => b.distance - a.distance)[0];

  return (
    <section className="ui-panel pattern-panel">
      <span className="ui-kicker is-row">03 / TASTE TECTONICS</span>
      <h2>When your musical world moves</h2>
      <p>
        How much your artist mix changes from one calendar month to the next.
        Same proportions: 0%. Entirely different artists: 100%.
      </p>
      {shift ? (
        <>
          <div className="pattern-controls">
            <Field label="Content">
              <Select
                aria-label="Taste shift content"
                value={type}
                onChange={(e) => setSelectedType(e.target.value)}
              >
                {types.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="Year">
              <Select
                aria-label="Taste shift year"
                value={year}
                onChange={(e) => setSelectedYear(e.target.value)}
              >
                {years.map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </Select>
            </Field>
          </div>
          <div
            className="shift-chart"
            role="group"
            aria-label="Monthly taste shifts, fixed scale from 0 to 100 percent"
          >
            {Array.from({ length: 12 }, (_, i) => {
              const month = `${year}-${String(i + 1).padStart(2, '0')}`;
              const item = shifts.find((s) => s.to === month);
              return item ? (
                <button
                  key={month}
                  className="shift-column"
                  aria-label={`${month}: ${fixed(item.distance)}% taste shift`}
                  aria-pressed={shift.to === month}
                  onClick={() => setShiftKey(month)}
                >
                  <span className="shift-track">
                    <span style={{ height: `${item.distance}%` }} />
                  </span>
                  <span>{month.slice(5)}</span>
                </button>
              ) : (
                <div
                  key={month}
                  className="shift-column shift-missing"
                  aria-label={`${month}: insufficient consecutive-month evidence`}
                >
                  <span className="shift-track">·</span>
                  <span>{month.slice(5)}</span>
                </div>
              );
            })}
          </div>
          <div className="pattern-legend">
            <span>Bar height: 0–100% shift</span>
            <span>· = insufficient evidence</span>
          </div>
          <div className="pattern-evidence" aria-live="polite">
            <strong>
              {fixed(shift.distance)}% <span>artist-mix shift</span>
            </strong>
            <p>
              {shift.from} → {shift.to} · {number(shift.previous_events)} →{' '}
              {number(shift.current_events)} identified {shift.content_type}{' '}
              events.
            </p>
            <div className="shift-movers">
              {shift.rising && (
                <p>
                  <span className="ui-table-subtext">Biggest rise</span>
                  {name(shift.rising.entity)}{' '}
                  <b>+{fixed(shift.rising.change)} pp</b>
                </p>
              )}
              {shift.fading && (
                <p>
                  <span className="ui-table-subtext">Biggest fall</span>
                  {name(shift.fading.entity)}{' '}
                  <b>{fixed(shift.fading.change)} pp</b>
                </p>
              )}
            </div>
            {!shift.rising && (
              <p>The artist proportions are identical in these two months.</p>
            )}
          </div>
        </>
      ) : (
        <p className="insight-empty">
          Taste shifts need two consecutive calendar months with at least 20
          identified events each, within the same content type.
        </p>
      )}
      <p className="pattern-method">
        Half the sum of absolute changes in all artist event shares (total
        variation distance). “pp” means percentage points. Missing months break
        comparisons; selected boundary months can be partial. This measures
        recorded artist mix, not genres or mood.
      </p>
    </section>
  );
}
