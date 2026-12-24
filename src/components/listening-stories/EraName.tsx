import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import {
  chapterMatchesEra,
  eraDateRange,
  type ParsedChapter,
} from '../../shared/chapters';
import type { LifeChapter } from '../../shared/explore';

type EraNameAction = { kind: 'save'; name: string } | { kind: 'delete' };

export function EraName({
  month,
  endMonth,
  initial,
  chapter,
  hasLegacyName = false,
}: {
  month: string;
  endMonth?: string;
  initial: string;
  chapter?: ParsedChapter | null;
  hasLegacyName?: boolean;
}) {
  const [name, setName] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [prevInitial, setPrevInitial] = useState(initial);
  const [savedChapter, setSavedChapter] = useState<ParsedChapter | null>(null);
  const [deletedChapterId, setDeletedChapterId] = useState<string | null>(null);
  const client = useQueryClient();

  if (initial !== prevInitial) {
    setPrevInitial(initial);
    if (!dirty) {
      setName(initial);
    }
  }

  const matchingPropChapter = chapterMatchesEra(chapter, month, endMonth)
    ? chapter
    : null;
  const activeChapter =
    savedChapter ??
    (matchingPropChapter && matchingPropChapter.id !== deletedChapterId
      ? matchingPropChapter
      : null);
  const trimmedName = name.trim();
  const hasInitial =
    initial.trim().length > 0 || Boolean(activeChapter?.title.trim());
  const isRemoving = hasInitial && !trimmedName;
  const canSubmit = Boolean(trimmedName) || hasInitial;
  const { from_day, to_day } = eraDateRange(month, endMonth);
  const save = useMutation({
    mutationFn: async (action: EraNameAction) => {
      if (action.kind === 'save') {
        const saved = await api<LifeChapter>('/api/chapters', {
          method: 'POST',
          body: JSON.stringify({
            ...(activeChapter ? { id: activeChapter.id } : {}),
            title: action.name,
            note: activeChapter?.note ?? '',
            from_day: activeChapter?.from_day ?? from_day,
            to_day: activeChapter?.to_day ?? to_day,
          }),
        });
        return { kind: 'save' as const, saved };
      }
      if (activeChapter) {
        await api('/api/chapters', {
          method: 'DELETE',
          body: JSON.stringify({ id: activeChapter.id }),
        });
        if (hasLegacyName) {
          await api('/api/listening-era-names', {
            method: 'DELETE',
            body: JSON.stringify({ month, name: '' }),
          });
        }
      } else {
        await api('/api/listening-era-names', {
          method: 'DELETE',
          body: JSON.stringify({ month, name: '' }),
        });
      }
      return {
        kind: 'delete' as const,
        deletedId: activeChapter?.id ?? null,
      };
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
        setDeletedChapterId(null);
        setDirty(false);
      } else if (result.kind === 'delete') {
        setSavedChapter(null);
        setDeletedChapterId(result.deletedId);
        setDirty(false);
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
            setDirty(true);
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
