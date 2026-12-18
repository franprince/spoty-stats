import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus } from 'lucide-react';
import { api } from '../../api';
import { jobFailed } from '../metadata-job';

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

  async function findArtwork() {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api<{
        job: { status: string; error: string | null };
      }>('/api/metadata/resolve', {
        method: 'POST',
        body: JSON.stringify({ kind, id, provider: 'spotify-oembed' }),
      });
      if (result.job.status === 'done') {
        setMessage('Artwork updated.');
      } else if (jobFailed(result.job.status)) {
        setError(result.job.error || `Artwork ${result.job.status}.`);
      } else {
        // Queued for a retry or unavailable at the provider reads as status.
        setMessage(result.job.error || `Artwork ${result.job.status}.`);
      }
      await client.invalidateQueries();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Artwork lookup failed.',
      );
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
