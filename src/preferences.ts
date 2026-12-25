import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type { SessionStatus } from './shared/auth';
import {
  applyPreference,
  type PreferenceChange,
  type Preferences,
} from './shared/preferences';

export type FailedPreference = {
  change: PreferenceChange;
  label: string;
};

type Settings = {
  values: Preferences;
  save: (change: PreferenceChange) => Promise<void>;
  failed: boolean;
  failedChange?: FailedPreference | null;
  retrying?: boolean;
  retry?: () => Promise<void>;
  dismiss?: () => void;
};

const THEME_KEY = 'spotystats-theme';
const MOTION_KEY = 'spotystats-reduced-motion';
const MOTION_EVENT = 'spotystats-motion-change';
const FILTERS_KEY = 'archive-filters';

function preferenceLabel(change: PreferenceChange): string | null {
  if ('theme' in change) return 'Dark mode';
  if ('reducedMotion' in change) return 'Reduce graph motion';
  if ('timezone' in change) return 'Timezone';
  return null;
}

function syncStoredPreference(change: PreferenceChange) {
  try {
    if ('theme' in change) {
      localStorage.setItem(THEME_KEY, change.theme);
    } else if ('reducedMotion' in change) {
      localStorage.setItem(MOTION_KEY, String(change.reducedMotion));
      window.dispatchEvent(new Event(MOTION_EVENT));
    } else if ('timezone' in change) {
      localStorage.setItem(
        FILTERS_KEY,
        JSON.stringify({ timezone: change.timezone }),
      );
    }
  } catch {
    /* Browser storage may be unavailable. */
  }
}

function syncStoredConfirmed(
  confirmed: Preferences | undefined,
  change: PreferenceChange,
) {
  if (!confirmed) return;
  if ('theme' in change && confirmed.theme !== undefined) {
    syncStoredPreference({ theme: confirmed.theme });
  } else if (
    'reducedMotion' in change &&
    confirmed.reducedMotion !== undefined
  ) {
    syncStoredPreference({ reducedMotion: confirmed.reducedMotion });
  } else if ('timezone' in change && confirmed.timezone !== undefined) {
    syncStoredPreference({ timezone: confirmed.timezone });
  }
}

export const PreferenceContext = createContext<Settings | null>(null);
export const usePreferences = () => useContext(PreferenceContext);
export function useArchivePreferences(
  session?: SessionStatus,
): Settings | null {
  const client = useQueryClient();
  const confirmedRef = useRef<Preferences | undefined>(undefined);
  const [failedChange, setFailedChange] = useState<FailedPreference | null>(
    null,
  );
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!session?.authenticated) {
      confirmedRef.current = undefined;
      return;
    }
    if (
      session.preferences &&
      client.isMutating({ mutationKey: ['preferences'] }) === 0
    ) {
      confirmedRef.current = session.preferences;
    }
  }, [client, session?.authenticated, session?.preferences]);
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
      if (confirmedRef.current === undefined) {
        confirmedRef.current = client.getQueryData<SessionStatus>([
          'session',
        ])?.preferences;
      }
      client.setQueryData<SessionStatus>(['session'], (s) =>
        s?.authenticated && s.preferences
          ? { ...s, preferences: applyPreference(s.preferences, change) }
          : s,
      );
    },
    onSuccess: (_data, change) => {
      const base =
        confirmedRef.current ??
        client.getQueryData<SessionStatus>(['session'])?.preferences ??
        {};
      const confirmed = applyPreference(base, change);
      confirmedRef.current = confirmed;
      if (client.isMutating({ mutationKey: ['preferences'] }) <= 1) {
        client.setQueryData<SessionStatus>(['session'], (s) =>
          s?.authenticated ? { ...s, preferences: confirmed } : s,
        );
      }
      const label = preferenceLabel(change);
      if (label !== null) {
        syncStoredPreference(change);
        setFailedChange((current) =>
          current && current.label === label ? null : current,
        );
      }
    },
    onError: (_error, change) => {
      if (!client.getQueryData<SessionStatus>(['session'])?.authenticated) {
        confirmedRef.current = undefined;
        setFailedChange(null);
        return;
      }
      const confirmed = confirmedRef.current;
      if (
        confirmed &&
        client.isMutating({ mutationKey: ['preferences'] }) <= 1
      ) {
        client.setQueryData<SessionStatus>(['session'], (s) =>
          s?.authenticated ? { ...s, preferences: confirmed } : s,
        );
      }
      syncStoredConfirmed(confirmed, change);
      const label = preferenceLabel(change);
      if (label !== null) setFailedChange({ change, label });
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
  const retry = async () => {
    if (!failedChange || retrying) return;
    setRetrying(true);
    try {
      await write.mutateAsync(failedChange.change);
    } catch {
      /* onError retains the banner for another retry. */
    } finally {
      setRetrying(false);
    }
  };
  const dismiss = () => {
    setFailedChange(null);
    write.reset();
  };
  return session?.authenticated && session.preferences
    ? {
        values: session.preferences,
        save: write.mutateAsync,
        failed: Boolean(failedChange),
        failedChange,
        retrying,
        retry,
        dismiss,
      }
    : null;
}
