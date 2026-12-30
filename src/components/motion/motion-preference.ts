import { useLayoutEffect, useSyncExternalStore } from 'react';

import {
  MOTION_EVENT,
  MOTION_KEY,
  syncStoredPreference,
} from '../../preference-storage';
import { usePreferences } from '../../preferences';
const systemQuery = '(prefers-reduced-motion: reduce)';
const readPreference = () => {
  try {
    return localStorage.getItem(MOTION_KEY) === 'true';
  } catch {
    return false;
  }
};
const subscribe = (notify: () => void) => {
  const media = window.matchMedia?.(systemQuery);
  media?.addEventListener('change', notify);
  window.addEventListener(MOTION_EVENT, notify);
  window.addEventListener('storage', notify);
  return () => {
    media?.removeEventListener('change', notify);
    window.removeEventListener(MOTION_EVENT, notify);
    window.removeEventListener('storage', notify);
  };
};

/**
 * The visitor's motion preference: `appReduced` is the in-app "Reduce graph
 * motion" choice, and `reducedMotion` is that or the system's reduced-motion
 * setting.
 */
export function useMotionPreference() {
  const preferences = usePreferences();
  const local = useSyncExternalStore(subscribe, readPreference, () => false);
  const appReduced = preferences?.values.reducedMotion ?? local;
  const reducedMotion = useSyncExternalStore(
    subscribe,
    () => appReduced || Boolean(window.matchMedia?.(systemQuery).matches),
    () => true,
  );
  const setAppReduced = (value: boolean) => {
    if (!preferences) {
      syncStoredPreference({ reducedMotion: value });
      return;
    }
    void preferences.save({ reducedMotion: value }).then(
      () => {
        if (!preferences.syncsStorage) {
          syncStoredPreference({ reducedMotion: value });
        }
      },
      () => {
        /* useArchivePreferences restores the confirmed session value and storage. */
      },
    );
  };
  return { appReduced, reducedMotion, setAppReduced };
}

/**
 * Mirrors the in-app choice onto `<html data-reduce-motion>`, so the kit's
 * CSS loops and moments stop for it as they do for the system setting. The
 * app root calls it once.
 */
export function useReduceMotionAttribute() {
  const { appReduced } = useMotionPreference();
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-reduce-motion', appReduced);
    return () => root.removeAttribute('data-reduce-motion');
  }, [appReduced]);
}
