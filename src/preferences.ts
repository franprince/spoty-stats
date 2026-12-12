import { createContext, useContext } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { SessionStatus } from './shared/auth';
import {
  applyPreference,
  type PreferenceChange,
  type Preferences,
} from './shared/preferences';

type Settings = {
  values: Preferences;
  save: (change: PreferenceChange) => Promise<void>;
  failed: boolean;
};
export const PreferenceContext = createContext<Settings | null>(null);
export const usePreferences = () => useContext(PreferenceContext);
export function useArchivePreferences(
  session?: SessionStatus,
): Settings | null {
  const client = useQueryClient();
  const write = useMutation({
    scope: { id: 'preferences' },
    mutationFn: async (change: PreferenceChange) => {
      if (!client.getQueryData<SessionStatus>(['session'])?.authenticated)
        throw new Error('Session ended.');
      await api('/api/preferences', {
        method: 'PATCH',
        body: JSON.stringify(change),
      });
    },
    onMutate: (change) => {
      client.setQueryData<SessionStatus>(['session'], (s) =>
        s?.authenticated && s.preferences
          ? { ...s, preferences: applyPreference(s.preferences, change) }
          : s,
      );
    },
    onSettled: () => {
      if (
        client.isMutating({ mutationKey: ['preferences'] }) === 1 &&
        client.getQueryData<SessionStatus>(['session'])?.authenticated
      )
        return client.invalidateQueries({ queryKey: ['session'] });
    },
    mutationKey: ['preferences'],
  });
  return session?.authenticated && session.preferences
    ? {
        values: session.preferences,
        save: write.mutateAsync,
        failed: write.isError,
      }
    : null;
}
