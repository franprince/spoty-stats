import { useLayoutEffect, useSyncExternalStore } from 'react';

import { usePreferences } from '../../preferences';
const preferenceKey = 'spotystats-reduced-motion';
const preferenceEvent = 'spotystats-motion-change';
const systemQuery = '(prefers-reduced-motion: reduce)';
const readPreference = () => {
  try {
    return localStorage.getItem(preferenceKey) === 'true';
  } catch {
    return false;
  }
};
const subscribe = (notify: () => void) => {
  const media = window.matchMedia?.(systemQuery);
  media?.addEventListener('change', notify);
  window.addEventListener(preferenceEvent, notify);
  window.addEventListener('storage', notify);
  return () => {
    media?.removeEventListener('change', notify);
    window.removeEventListener(preferenceEvent, notify);
    window.removeEventListener('storage', notify);
  };
};

const writePreference = (value: boolean) => {
  try {
    localStorage.setItem(preferenceKey, String(value));
  } catch {
    /* Storage may be unavailable. */
  }
  window.dispatchEvent(new Event(preferenceEvent));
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
      writePreference(value);
      return;
    }
    const savedReduced = preferences.values.reducedMotion;
    void preferences.save({ reducedMotion: value }).then(
      () => {
        writePreference(value);
      },
      () => {
        if (savedReduced !== undefined) writePreference(savedReduced);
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
