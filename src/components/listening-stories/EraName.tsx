import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
export function EraName({
  month,
  initial,
}: {
  month: string;
  initial: string;
}) {
  const [name, setName] = useState(initial);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      api('/api/listening-era-names', {
        method: name.trim() ? 'POST' : 'DELETE',
        body: JSON.stringify({ month, name: name.trim() }),
      }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: ['listening-stories'] }),
        // Home lists era names from their own small request.
        client.invalidateQueries({ queryKey: ['era-names'] }),
      ]),
  });
  return (
    <form
      className="story-fields"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label>
        Your name for this observed era
        <input
          maxLength={100}
          value={name}
          placeholder="Optional personal title"
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <button disabled={save.isPending}>Save era name</button>
      {save.error && <p role="alert">{save.error.message}</p>}
      {save.isSuccess && <span role="status">Era name saved.</span>}
    </form>
  );
}
