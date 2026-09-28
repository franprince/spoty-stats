import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { EyeOff } from 'lucide-react';
import { refreshAfterExclusion } from '../analytics-queries';
import { api } from '../api';
import type { ExclusionKind } from '../shared/exclusions';

export function ExcludeButton({
  kind,
  identity,
  name,
  excluded,
}: {
  kind: ExclusionKind;
  identity: string;
  name: string;
  excluded: () => void;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function exclude() {
    setBusy(true);
    setError('');
    try {
      await api('/api/exclusions', {
        method: 'POST',
        body: JSON.stringify({ kind, key: identity }),
      });
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not save the exclusion.',
      );
      setBusy(false);
      return;
    }
    // The entity disappears from analytics. Close before its query is refreshed.
    excluded();
    await refreshAfterExclusion(client);
  }
  return (
    <section className="catalog-note" aria-label="Calculation preferences">
      <button
        disabled={busy}
        onClick={() => void exclude()}
        aria-label={`Exclude ${kind === 'track' ? 'song' : 'artist'} ${name}`}
      >
        <EyeOff size={16} aria-hidden="true" />{' '}
        {busy ? 'Excluding…' : 'Exclude'}
      </button>
      <p className="muted">
        Ignore this {kind === 'track' ? 'song' : 'artist'} in all listening
        calculations, including future listens and{' '}
        {kind === 'track' ? 'versions' : 'artist names'} already grouped with
        this entry. Restore it in Your data → Exclusions.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
