import { useState, type SubmitEvent } from 'react';
import { Textarea } from '../../ui';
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
  const [problem, setProblem] = useState('');
  const set = (field: keyof ChapterDraft) => (value: string) =>
    onChange({ ...draft, [field]: value });
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draft.from_day > draft.to_day) {
      setProblem('Choose a start date on or before the end date.');
      return;
    }
    setProblem('');
    onSubmit({ ...draft, title: draft.title.trim() });
  };
  return (
    <form className="disco-form" onSubmit={submit}>
      <label>
        Chapter name{' '}
        <input
          maxLength={100}
          value={draft.title}
          onChange={(event) => set('title')(event.target.value)}
          placeholder="A new city, a new soundtrack"
        />
      </label>
      <div className="disco-form-dates">
        <label>
          From{' '}
          <input
            type="date"
            value={draft.from_day}
            onChange={(event) => set('from_day')(event.target.value)}
          />
        </label>
        <label>
          Through{' '}
          <input
            type="date"
            value={draft.to_day}
            onChange={(event) => set('to_day')(event.target.value)}
          />
        </label>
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
      {problem && (
        <p role="alert" className="ui-notice is-error">
          {problem}
        </p>
      )}
      <div className="disco-form-row">
        <button
          className="disco-button is-primary"
          type="submit"
          disabled={
            saving || !draft.title.trim() || !draft.from_day || !draft.to_day
          }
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
