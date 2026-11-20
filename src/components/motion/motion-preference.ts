import { useSyncExternalStore } from 'react';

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

/**
 * The visitor's motion preference: `appReduced` is the in-app "Reduce graph
 * motion" choice, and `reducedMotion` is that or the system's reduced-motion
 * setting.
 */
export function useMotionPreference() {
  const appReduced = useSyncExternalStore(
    subscribe,
    readPreference,
    () => false,
  );
  const reducedMotion = useSyncExternalStore(
    subscribe,
    () => readPreference() || Boolean(window.matchMedia?.(systemQuery).matches),
    () => true,
  );
  const setAppReduced = (value: boolean) => {
    try {
      localStorage.setItem(preferenceKey, String(value));
    } catch {
      /* Storage may be unavailable. */
    }
    window.dispatchEvent(new Event(preferenceEvent));
  };
  return { appReduced, reducedMotion, setAppReduced };
}
