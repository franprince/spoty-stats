import { useLayoutEffect, useState } from 'react';

import { useHydrating } from './hydration';
import { usePreferences } from './preferences';
export type Theme = 'light' | 'dark';
export const THEME_KEY = 'spotystats-theme';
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
    setTheme(next);
    void preferences?.save({ theme: next }).catch(() => {});
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* The toggle also works without storage. */
    }
  }
  return { theme, toggleTheme };
}
