import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import type { ArchiveData } from './types';

type FailedSpotifyAction =
  | { kind: 'action'; action: 'connect' | 'sync' | 'disconnect' }
  | { kind: 'polling'; enabled: boolean };

export function useArchive() {
  const client = useQueryClient();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [lastFailedAction, setLastFailedAction] =
    useState<FailedSpotifyAction | null>(null);
  const defaultStaleTime = client.getDefaultOptions().queries?.staleTime;
  const {
    data,
    error: queryError,
    isPending,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['archive'],
    queryFn: ({ signal }) => api<ArchiveData>('/api/archive', { signal }),
    staleTime: typeof defaultStaleTime === 'number' ? defaultStaleTime : 1_000,
    refetchInterval: (current) =>
      current.state.data?.spotify?.syncing ? 2000 : false,
  });
  async function spotifyAction(action: 'connect' | 'sync' | 'disconnect') {
    setBusy('Updating Spotify connection…');
    setError('');
    setLastFailedAction(null);
    try {
      const result = await api<{ url?: string }>(`/api/spotify/${action}`, {
        method: 'POST',
      });
      if (result.url) window.location.assign(result.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Spotify request failed.');
      setLastFailedAction({ kind: 'action', action });
    } finally {
      setBusy('');
      await Promise.all([
        client.invalidateQueries({ queryKey: ['archive'] }),
        client.invalidateQueries({ queryKey: ['metadata-status'] }),
      ]);
    }
  }
  async function togglePolling(enabled: boolean) {
    setBusy('Updating polling…');
    setError('');
    setLastFailedAction(null);
    try {
      await api('/api/spotify/polling', {
        method: 'POST',
        body: JSON.stringify({ enabled: !enabled }),
      });
      await client.invalidateQueries({ queryKey: ['archive'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Polling update failed.');
      setLastFailedAction({ kind: 'polling', enabled });
    } finally {
      setBusy('');
    }
  }
  function retrySpotifyAction() {
    if (!lastFailedAction) return;
    if (lastFailedAction.kind === 'action') {
      void spotifyAction(lastFailedAction.action);
    } else {
      void togglePolling(lastFailedAction.enabled);
    }
  }
  return {
    data,
    queryError,
    isPending,
    isFetching,
    refetch,
    busy,
    error,
    retrySpotifyAction: lastFailedAction ? retrySpotifyAction : undefined,
    spotifyAction,
    togglePolling,
  };
}
