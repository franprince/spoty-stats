import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus } from 'lucide-react';
import { resolveMetadataJob } from '../metadata-job';

export function ArtworkLookup({
  kind,
  id,
}: {
  kind: 'track' | 'artist';
  id: string | null;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  if (!id || !/^[a-zA-Z0-9]{22}$/.test(id)) return null;
  const entityId = id;

  async function findArtwork() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await resolveMetadataJob({
        kind,
        id: entityId,
        provider: 'spotify-oembed',
        queryClient: client,
        doneMessage: 'Artwork updated.',
        statusPrefix: 'Artwork',
        fallbackError: 'Artwork lookup failed.',
        onOutcome(outcome) {
          if (outcome.kind === 'error') setError(outcome.message);
          else setMessage(outcome.message);
        },
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="explore-artwork-lookup">
      <button type="button" disabled={busy} onClick={() => void findArtwork()}>
        <ImagePlus size={14} aria-hidden="true" />
        {busy
          ? 'Finding artwork…'
          : kind === 'artist'
            ? 'Find portrait'
            : 'Find cover'}
      </button>
      {error && (
        <span className="ui-notice is-error" role="alert">
          {error}
        </span>
      )}
      {message && <span role="status">{message}</span>}
    </span>
  );
}
