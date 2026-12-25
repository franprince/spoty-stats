import { useLayoutEffect, useState } from 'react';

import { useHydrating } from './hydration';
import { THEME_KEY, syncStoredPreference } from './preference-storage';
import { usePreferences } from './preferences';
export { THEME_KEY } from './preference-storage';
export type Theme = 'light' | 'dark';
export function readTheme(): Theme {
  try {
    // Dark is the default; only a saved light choice changes it.
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}
export function useTheme() {
  const preferences = usePreferences();
  const [localTheme, setTheme] = useState<Theme>(readTheme);
  const hydrating = useHydrating();
  const theme = preferences?.values.theme ?? (hydrating ? 'dark' : localTheme);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#0c0b0d' : '#f5f3ee');
  }, [theme]);
  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    if (!preferences) {
      setTheme(next);
      syncStoredPreference({ theme: next });
      return;
    }
    void preferences.save({ theme: next }).then(
      () => {
        setTheme(next);
        if (!preferences.syncsStorage) {
          syncStoredPreference({ theme: next });
        }
      },
      () => {
        /* useArchivePreferences restores the confirmed session value and storage. */
      },
    );
  }
  return { theme, toggleTheme };
}
