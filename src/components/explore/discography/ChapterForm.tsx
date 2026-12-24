import { useId, useRef, type SubmitEvent } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { isInvertedDateRange } from '../../../shared/calendar';
import { DateSwapButton, Textarea } from '../../ui';
import type { ChapterDraft } from './draft';

/**
 * A life chapter's fields: its name, inclusive local days and a private note
 * (kept in full archive backups). The page holds the draft, so it survives
 * switching tools.
 */
export function ChapterForm({
  draft,
  onChange,
  submitLabel,
  saving,
  onSubmit,
  onCancel,
}: {
  draft: ChapterDraft;
  onChange: (draft: ChapterDraft) => void;
  submitLabel: string;
  saving: boolean;
  onSubmit: (draft: ChapterDraft) => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const fromInputRef = useRef<HTMLInputElement>(null);
  const titleId = `${id}-title`;
  const fromId = `${id}-from`;
  const toId = `${id}-to`;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const inverted = isInvertedDateRange(draft.from_day, draft.to_day);
  const incomplete = !draft.title.trim() || !draft.from_day || !draft.to_day;
  const showHint = incomplete && !inverted;
  const set = (field: keyof ChapterDraft) => (value: string) =>
    onChange({ ...draft, [field]: value });
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || incomplete || inverted) return;
    onSubmit({ ...draft, title: draft.title.trim() });
  };
  return (
    <form className="disco-form" onSubmit={submit}>
      <div className="disco-form-field">
        <span className="disco-form-label">
          <label htmlFor={titleId}>Chapter name</label>
          <span className="disco-required" aria-hidden="true">
            *
          </span>
        </span>
        <input
          id={titleId}
          required
          maxLength={100}
          value={draft.title}
          onChange={(event) => set('title')(event.target.value)}
          placeholder="A new city, a new soundtrack"
        />
      </div>
      <div
        className={
          inverted ? 'disco-form-dates is-inverted' : 'disco-form-dates'
        }
      >
        <div className="disco-form-field">
          <span className="disco-form-label">
            <label htmlFor={fromId}>From</label>
            <span className="disco-required" aria-hidden="true">
              *
            </span>
          </span>
          <input
            ref={fromInputRef}
            id={fromId}
            required
            type="date"
            value={draft.from_day}
            aria-invalid={inverted || undefined}
            aria-describedby={inverted ? errorId : undefined}
            onChange={(event) => set('from_day')(event.target.value)}
          />
        </div>
        {inverted && (
          <DateSwapButton
            className="disco-form-swap"
            title="Swap start and end dates"
            focusTargetRef={fromInputRef}
            onSwap={() =>
              onChange({
                ...draft,
                from_day: draft.to_day,
                to_day: draft.from_day,
              })
            }
          >
            <ArrowLeftRight size={14} aria-hidden="true" />
            Swap
          </DateSwapButton>
        )}
        <div className="disco-form-field">
          <span className="disco-form-label">
            <label htmlFor={toId}>Through</label>
            <span className="disco-required" aria-hidden="true">
              *
            </span>
          </span>
          <input
            id={toId}
            required
            type="date"
            value={draft.to_day}
            aria-invalid={inverted || undefined}
            aria-describedby={inverted ? errorId : undefined}
            onChange={(event) => set('to_day')(event.target.value)}
          />
        </div>
      </div>
      <label>
        Private note{' '}
        <Textarea
          maxLength={2000}
          rows={3}
          value={draft.note}
          onChange={(event) => set('note')(event.target.value)}
        />
      </label>
      {inverted && (
        <p id={errorId} role="alert" className="ui-notice is-error">
          Choose a start date on or before the end date.
        </p>
      )}
      {showHint && (
        <p id={hintId} className="disco-form-hint">
          Add a chapter name and both dates to continue.
        </p>
      )}
      <div className="disco-form-row">
        <button
          className="disco-button is-primary"
          type="submit"
          aria-describedby={showHint ? hintId : inverted ? errorId : undefined}
          disabled={saving || incomplete || inverted}
        >
          {submitLabel}
        </button>
        {onCancel && (
          <button className="disco-button" type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
