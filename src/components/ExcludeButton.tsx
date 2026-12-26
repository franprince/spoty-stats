import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { EyeOff } from 'lucide-react';
import { refreshAfterExclusion } from '../analytics-queries';
import { api } from '../api';
import type { ExclusionKind, ListeningExclusion } from '../shared/exclusions';
import { InlineConfirm } from './ui';

export function ExcludeButton({
  kind,
  identity,
  name,
  excluded,
}: {
  kind: ExclusionKind;
  identity: string;
  name: string;
  excluded: (exclusion: ListeningExclusion) => void;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function exclude() {
    setBusy(true);
    setError('');
    let rule: ListeningExclusion;
    try {
      rule = await api<ListeningExclusion>('/api/exclusions', {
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
    excluded(rule);
    await refreshAfterExclusion(client);
  }
  return (
    <section className="catalog-note" aria-label="Calculation preferences">
      <InlineConfirm
        triggerLabel={
          <>
            <EyeOff size={16} aria-hidden="true" /> Exclude
          </>
        }
        triggerClassName="catalog-note-exclude"
        triggerAriaLabel={`Exclude ${kind === 'track' ? 'song' : 'artist'} ${name}`}
        prompt={`Exclude ${name} from all listening calculations?`}
        confirmLabel="Confirm exclude"
        pendingLabel="Excluding…"
        pending={busy}
        resetKey={`${kind}:${identity}`}
        onConfirm={exclude}
      />
      <p className="ui-muted">
        Ignore this {kind === 'track' ? 'song' : 'artist'} in all listening
        calculations, including future listens and{' '}
        {kind === 'track' ? 'versions' : 'artist names'} already grouped with
        this entry. Restore it in Your data → Library.
      </p>
      {error && (
        <p className="ui-notice is-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
