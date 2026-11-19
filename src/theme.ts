import { useLayoutEffect, useState } from 'react';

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
  const [theme, setTheme] = useState<Theme>(readTheme);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#0c0b0d' : '#f5f3ee');
  }, [theme]);
  function toggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* The toggle also works without storage. */
    }
  }
  return { theme, toggleTheme };
}
