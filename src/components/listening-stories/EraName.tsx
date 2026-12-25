import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { Field, Input } from '../ui';

type EraNameAction =
  | { kind: 'save'; name: string; input: string }
  | { kind: 'delete'; input: string };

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
  const nameRef = useRef(name);
  const client = useQueryClient();

  useEffect(() => {
    nameRef.current = name;
  }, [name]);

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
    onSuccess: (kind, action) => {
      if (nameRef.current === action.input) {
        setDirty(false);
        if (kind === 'delete') {
          nameRef.current = '';
          setName('');
        }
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
            ? { kind: 'save', name: trimmedName, input: name }
            : { kind: 'delete', input: name },
        );
      }}
    >
      <Field label="Your name for this observed era">
        <Input
          maxLength={100}
          value={name}
          placeholder="Optional personal title"
          onChange={(event) => {
            if (save.isSuccess || save.isError) save.reset();
            const next = event.target.value;
            nameRef.current = next;
            setDirty(true);
            setName(next);
          }}
        />
      </Field>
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
