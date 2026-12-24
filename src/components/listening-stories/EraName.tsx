import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';

type EraNameAction = { kind: 'save'; name: string } | { kind: 'delete' };

export function EraName({
  month,
  initial,
}: {
  month: string;
  initial: string;
}) {
  const [name, setName] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [prevInitial, setPrevInitial] = useState(initial);
  const client = useQueryClient();

  if (initial !== prevInitial) {
    setPrevInitial(initial);
    if (!dirty) {
      setName(initial);
    }
  }

  const trimmedName = name.trim();
  const hasInitial = initial.trim().length > 0;
  const isRemoving = hasInitial && !trimmedName;
  const canSubmit = Boolean(trimmedName) || hasInitial;
  const save = useMutation({
    mutationFn: async (action: EraNameAction) => {
      await api('/api/listening-era-names', {
        method: action.kind === 'save' ? 'POST' : 'DELETE',
        body: JSON.stringify(
          action.kind === 'save'
            ? { month, name: action.name }
            : { month, name: '' },
        ),
      });
      return action.kind;
    },
    onSuccess: (kind) => {
      setDirty(false);
      if (kind === 'delete') {
        setName((current) => (current.trim() ? current : ''));
      }
      return Promise.all([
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
          {save.data === 'delete' ? 'Era name removed.' : 'Era name saved.'}
        </span>
      )}
    </form>
  );
}
