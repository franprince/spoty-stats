import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import type { ArchiveData, ReviewData } from './types';

export type SpotifyPendingAction =
  'connect' | 'sync' | 'disconnect' | 'polling';

type FailedSpotifyAction =
  | { kind: 'action'; action: 'connect' | 'sync' | 'disconnect' }
  | { kind: 'polling'; enabled: boolean };

const pendingLabels: Record<'connect' | 'sync' | 'disconnect', string> = {
  connect: 'Connecting to Spotify…',
  sync: 'Syncing recent activity…',
  disconnect: 'Disconnecting Spotify…',
};

export function useArchive() {
  const client = useQueryClient();
  const [busy, setBusy] = useState('');
  const [pendingAction, setPendingAction] =
    useState<SpotifyPendingAction | null>(null);
  const [error, setError] = useState('');
  const [lastFailedAction, setLastFailedAction] =
    useState<FailedSpotifyAction | null>(null);
  const [review, setReview] = useState(false);
  const {
    data,
    error: queryError,
    isPending,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['archive'],
    queryFn: () => api<ArchiveData>('/api/archive'),
    refetchInterval: 30000,
  });
  const reviewQuery = useQuery({
    queryKey: ['review'],
    queryFn: () => api<ReviewData>('/api/review'),
    enabled: review,
  });
  async function spotifyAction(action: 'connect' | 'sync' | 'disconnect') {
    setPendingAction(action);
    setBusy(pendingLabels[action]);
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
      setPendingAction(null);
      await client.invalidateQueries();
    }
  }
  async function togglePolling(enabled: boolean) {
    setPendingAction('polling');
    setBusy(enabled ? 'Pausing history polling…' : 'Enabling history polling…');
    setError('');
    setLastFailedAction(null);
    try {
      await api('/api/spotify/polling', {
        method: 'POST',
        body: JSON.stringify({ enabled: !enabled }),
      });
      await client.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Polling update failed.');
      setLastFailedAction({ kind: 'polling', enabled });
    } finally {
      setBusy('');
      setPendingAction(null);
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
  function clearError() {
    setError('');
    setLastFailedAction(null);
  }
  return {
    data,
    queryError,
    isPending,
    isFetching,
    refetch,
    busy,
    pendingAction,
    error,
    retrySpotifyAction: lastFailedAction ? retrySpotifyAction : undefined,
    clearError,
    review,
    setReview,
    reviewQuery,
    spotifyAction,
    togglePolling,
  };
}
