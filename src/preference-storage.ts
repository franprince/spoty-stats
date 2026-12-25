import type { PreferenceChange } from './shared/preferences';

export const THEME_KEY = 'spotystats-theme';
export const MOTION_KEY = 'spotystats-reduced-motion';
export const MOTION_EVENT = 'spotystats-motion-change';
export const FILTERS_KEY = 'archive-filters';

export function syncStoredPreference(change: PreferenceChange) {
  try {
    if ('theme' in change) {
      localStorage.setItem(THEME_KEY, change.theme);
    } else if ('reducedMotion' in change) {
      localStorage.setItem(MOTION_KEY, String(change.reducedMotion));
    } else if ('timezone' in change) {
      localStorage.setItem(
        FILTERS_KEY,
        JSON.stringify({ timezone: change.timezone }),
      );
    }
  } catch {
    /* Browser storage may be unavailable. */
  }
  if ('reducedMotion' in change) {
    try {
      if (
        typeof window !== 'undefined' &&
        typeof window.dispatchEvent === 'function'
      ) {
        window.dispatchEvent(new Event(MOTION_EVENT));
      }
    } catch {
      /* Event dispatch may be unavailable in restricted runtimes. */
    }
  }
}
