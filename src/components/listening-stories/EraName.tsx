import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import type { ParsedChapter } from '../../shared/chapters';
import type { LifeChapter } from '../../shared/explore';

type EraNameAction = { kind: 'save'; name: string } | { kind: 'delete' };

function lastDayOf(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

export function EraName({
  month,
  endMonth,
  initial,
  chapter,
}: {
  month: string;
  endMonth?: string;
  initial: string;
  chapter?: ParsedChapter | null;
}) {
  const [name, setName] = useState(initial);
  const [savedChapter, setSavedChapter] = useState<ParsedChapter | null>(null);
  const [deletedChapter, setDeletedChapter] = useState(false);
  const client = useQueryClient();
  const activeChapter = deletedChapter
    ? null
    : (savedChapter ?? chapter ?? null);
  const trimmedName = name.trim();
  const hasInitial =
    initial.trim().length > 0 || Boolean(activeChapter?.title.trim());
  const isRemoving = hasInitial && !trimmedName;
  const canSubmit = Boolean(trimmedName) || hasInitial;
  const save = useMutation({
    mutationFn: async (action: EraNameAction) => {
      if (action.kind === 'save') {
        const saved = await api<LifeChapter>('/api/chapters', {
          method: 'POST',
          body: JSON.stringify({
            ...(activeChapter ? { id: activeChapter.id } : {}),
            title: action.name,
            note: activeChapter?.note ?? '',
            from_day: activeChapter?.from_day ?? `${month}-01`,
            to_day: activeChapter?.to_day ?? lastDayOf(endMonth ?? month),
          }),
        });
        return { kind: 'save' as const, saved };
      }
      if (activeChapter) {
        await api('/api/chapters', {
          method: 'DELETE',
          body: JSON.stringify({ id: activeChapter.id }),
        });
      } else {
        await api('/api/listening-era-names', {
          method: 'DELETE',
          body: JSON.stringify({ month, name: '' }),
        });
      }
      return { kind: 'delete' as const, saved: null };
    },
    onSuccess: (result) => {
      if (result.kind === 'save' && result.saved?.id) {
        setSavedChapter({
          id: result.saved.id,
          title: result.saved.title,
          note: result.saved.note,
          from_day: result.saved.from_day,
          to_day: result.saved.to_day,
        });
        setDeletedChapter(false);
      } else if (result.kind === 'delete') {
        setSavedChapter(null);
        setDeletedChapter(true);
        setName((current) => (current.trim() ? current : ''));
      }
      return Promise.all([
        client.invalidateQueries({ queryKey: ['chapters'] }),
        client.invalidateQueries({ queryKey: ['listening-stories'] }),
        // Home lists era names from their own small request.
        client.invalidateQueries({ queryKey: ['era-names'] }),
      ]);
    },
  });
  return (
    <form
      className="story-fields"
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending || !canSubmit) return;
        save.mutate(
          trimmedName
            ? { kind: 'save', name: trimmedName }
            : { kind: 'delete' },
        );
      }}
    >
      <label>
        Your name for this observed era
        <input
          maxLength={100}
          value={name}
          placeholder="Optional personal title"
          onChange={(event) => {
            if (save.isSuccess || save.isError) save.reset();
            setName(event.target.value);
          }}
        />
      </label>
      <button disabled={save.isPending || !canSubmit}>
        {isRemoving ? 'Remove era name' : 'Save era name'}
      </button>
      {save.error && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && (
        <span role="status">
          {save.data.kind === 'delete'
            ? 'Era name removed.'
            : 'Era name saved.'}
        </span>
      )}
    </form>
  );
}
