import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import type { ArchiveData } from './types';

export function useArchive() {
  const client = useQueryClient();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const {
    data,
    error: queryError,
    isPending,
  } = useQuery({
    queryKey: ['archive'],
    queryFn: () => api<ArchiveData>('/api/archive'),
    refetchInterval: 30000,
  });
  async function spotifyAction(action: string) {
    setBusy('Updating Spotify connection…');
    setError('');
    try {
      const result = await api<{ url?: string }>(`/api/spotify/${action}`, {
        method: 'POST',
      });
      if (result.url) window.location.assign(result.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Spotify request failed.');
    } finally {
      setBusy('');
      await client.invalidateQueries();
    }
  }
  async function togglePolling(enabled: boolean) {
    setBusy('Updating polling…');
    try {
      await api('/api/spotify/polling', {
        method: 'POST',
        body: JSON.stringify({ enabled: !enabled }),
      });
      await client.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Polling update failed.');
    } finally {
      setBusy('');
    }
  }
  return {
    data,
    queryError,
    isPending,
    busy,
    error,
    spotifyAction,
    togglePolling,
  };
}
