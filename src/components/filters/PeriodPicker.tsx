import { useId, useMemo, useRef, useState } from 'react';
import type { ParsedChapter } from '../../shared/chapters';
import type { Filters } from '../../shared/types';
import { orderPeriodChapters, selectedChapter } from './period-chapters';
import {
  selectedYear,
  yearChoices,
  yearDates,
  type RecordedSpan,
} from './period-years';
import './filters.css';
import { Button, Chip, DateSwapButton, Input, Select } from '../ui';

type Update = <K extends keyof Filters>(key: K, value: Filters[K]) => void;
export type CustomDateDraftSeed = {
  from: string;
  to: string;
  nonce: number;
};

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
  chapters = [],
  onApplyCustom,
  onClose,
  initialDraft,
  open = true,
}: {
  filters: Filters;
  update: Update;
  /** Recorded span of the whole archive; the year list waits for it. */
  archive?: RecordedSpan;
  /** Saved life chapters offered as custom-date presets when present. */
  chapters?: readonly ParsedChapter[];
  /** Atomic commit for a validated custom date range. */
  onApplyCustom?: (from: string, to: string) => void;
  /** Optional callback to close the enclosing popover after applying or cancelling. */
  onClose?: () => void;
  /** Optional external seed to open Custom dates editing with specific values. */
  initialDraft?: CustomDateDraftSeed | null;
  /** Whether the enclosing popover is open; closing clears uncommitted draft edits. */
  open?: boolean;
}) {
  const noteId = useId();
  const errorId = useId();
  const fromInputRef = useRef<HTMLInputElement>(null);
  // Local uncommitted custom date draft; null means no active draft edits.
  const [draft, setDraft] = useState<{ from: string; to: string } | null>(null);
  // Keep the last known span while a timezone change reloads it.
  const [span, setSpan] = useState(archive);
  if (archive && archive !== span) setSpan(archive);

  // Reset local draft when the committed period changes externally.
  const periodKey = `${filters.range}:${filters.from}:${filters.to}`;
  const [prevPeriodKey, setPrevPeriodKey] = useState(periodKey);
  if (periodKey !== prevPeriodKey) {
    setPrevPeriodKey(periodKey);
    setDraft(null);
  }

  // Open custom date editing when seeded externally (e.g. from URL recovery notice).
  const seedNonce = initialDraft?.nonce ?? 0;
  const [prevSeedNonce, setPrevSeedNonce] = useState(seedNonce);
  if (seedNonce !== prevSeedNonce) {
    setPrevSeedNonce(seedNonce);
    if (initialDraft) {
      setDraft({ from: initialDraft.from, to: initialDraft.to });
    }
  }

  // Clear uncommitted draft edits when the enclosing popover closes.
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (prevOpen && !open) {
      setDraft(null);
    }
  }

  const editingDates = draft !== null;
  const orderedChapters = useMemo(
    () => orderPeriodChapters(chapters),
    [chapters],
  );
  const chapter = editingDates
    ? null
    : selectedChapter(filters, orderedChapters);
  const year = editingDates || chapter !== null ? null : selectedYear(filters);
  const years = yearChoices(archive ?? span, year);
  const note = years.find((choice) => choice.year === year)?.note;
  const showDates =
    editingDates ||
    (filters.range === 'custom' && year === null && chapter === null);

  const effectiveFrom = draft ? draft.from : filters.from;
  const effectiveTo = draft ? draft.to : filters.to;
  const inverted = Boolean(
    effectiveFrom && effectiveTo && effectiveFrom > effectiveTo,
  );
  const canApply = Boolean(effectiveFrom && effectiveTo && !inverted);

  const pressed = (value: Filters['range']) =>
    editingDates
      ? value === 'custom'
      : filters.range === value &&
        (value !== 'custom' || (year === null && chapter === null));

  const openCustomDraft = () => {
    const knownSpan = archive ?? span;
    const hasExisting = Boolean(filters.from || filters.to);
    setDraft({
      from: hasExisting ? filters.from : (knownSpan?.first_day ?? ''),
      to: hasExisting ? filters.to : (knownSpan?.last_day ?? ''),
    });
  };

  const commitCustomDates = () => {
    if (!canApply) return;
    setDraft(null);
    if (onApplyCustom) {
      onApplyCustom(effectiveFrom, effectiveTo);
    } else {
      update('from', effectiveFrom);
      update('to', effectiveTo);
      update('range', 'custom');
    }
    onClose?.();
  };

  const cancelCustomDates = () => {
    setDraft(null);
    if (
      filters.range === 'custom' &&
      selectedYear(filters) === null &&
      selectedChapter(filters, orderedChapters) === null
    ) {
      onClose?.();
    }
  };

  return (
    <div className="period-picker" role="group" aria-label="Period">
      <div className="ui-chips is-segmented period-chips">
        {choices.map(([value, label]) => (
          <Chip
            key={value}
            selected={pressed(value)}
            onClick={() => {
              if (value === 'custom') {
                openCustomDraft();
                return;
              }
              setDraft(null);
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
          setDraft(null);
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
      {orderedChapters.length > 0 && (
        <Select
          className={`is-compact${chapter === null ? '' : ' is-chosen'}`}
          aria-label="Chapter"
          value={chapter?.id ?? ''}
          onChange={(e) => {
            const picked = orderedChapters.find(
              (item) => item.id === e.target.value,
            );
            if (!picked) return;
            setDraft(null);
            if (onApplyCustom) {
              onApplyCustom(picked.from_day, picked.to_day);
            } else {
              update('from', picked.from_day);
              update('to', picked.to_day);
              update('range', 'custom');
            }
            onClose?.();
          }}
        >
          <option value="" disabled>
            Chapter
          </option>
          {orderedChapters.map((item) => (
            <option key={item.id} value={item.id}>
              {item.title}
            </option>
          ))}
        </Select>
      )}
      {showDates && (
        <form
          className="period-custom"
          onSubmit={(e) => {
            e.preventDefault();
            commitCustomDates();
          }}
        >
          <div className="period-dates">
            <label className="period-date-field">
              <span className="period-date-label">From</span>
              <Input
                ref={fromInputRef}
                className="period-date-input"
                type="date"
                value={effectiveFrom}
                aria-invalid={inverted || undefined}
                aria-describedby={inverted ? errorId : undefined}
                onChange={(e) =>
                  setDraft({ from: e.target.value, to: effectiveTo })
                }
              />
            </label>
            <label
              className={`period-date-field${inverted ? ' is-invalid' : ''}`}
            >
              <span className="period-date-label">Through</span>
              <Input
                className="period-date-input"
                type="date"
                value={effectiveTo}
                aria-invalid={inverted || undefined}
                aria-describedby={inverted ? errorId : undefined}
                onChange={(e) =>
                  setDraft({ from: effectiveFrom, to: e.target.value })
                }
              />
            </label>
            <div className="period-actions">
              <Button type="submit" size="compact" disabled={!canApply}>
                Apply
              </Button>
              <Button
                type="button"
                variant="quiet"
                size="compact"
                className="period-cancel"
                onClick={cancelCustomDates}
              >
                Cancel
              </Button>
            </div>
          </div>
          {inverted && (
            <div className="period-validation">
              <span
                className="period-validation-text"
                id={errorId}
                role="alert"
              >
                Start date must be on or before end date.
              </span>
              <DateSwapButton
                className="period-swap"
                focusTargetRef={fromInputRef}
                onSwap={() =>
                  setDraft({ from: effectiveTo, to: effectiveFrom })
                }
              >
                Swap dates
              </DateSwapButton>
            </div>
          )}
        </form>
      )}
      {note && (
        <p className="period-note" id={noteId}>
          {note}
        </p>
      )}
    </div>
  );
}
