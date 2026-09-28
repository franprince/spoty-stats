import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus } from 'lucide-react';
import { api } from '../../api';

export function ArtworkLookup({
  kind,
  id,
}: {
  kind: 'track' | 'artist';
  id: string | null;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!id || !/^[a-zA-Z0-9]{22}$/.test(id)) return null;

  async function findArtwork() {
    setBusy(true);
    setMessage('');
    try {
      const result = await api<{
        job: { status: string; error: string | null };
      }>('/api/metadata/resolve', {
        method: 'POST',
        body: JSON.stringify({ kind, id, provider: 'spotify-oembed' }),
      });
      setMessage(
        result.job.status === 'done'
          ? 'Artwork updated.'
          : result.job.error || `Artwork ${result.job.status}.`,
      );
      await client.invalidateQueries();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : 'Artwork lookup failed.',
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
      {message && <span role="status">{message}</span>}
    </span>
  );
}
