import { Moon, Sun } from 'lucide-react';
import type { Theme } from '../theme';

export function ThemeToggle({
  theme,
  toggleTheme,
}: {
  theme: Theme;
  toggleTheme: () => void;
}) {
  return (
    <button
      className="theme-toggle"
      role="switch"
      aria-checked={theme === 'dark'}
      aria-label="Dark mode"
      title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
      onClick={toggleTheme}
    >
      <Sun size={16} aria-hidden="true" />
      <span className="theme-track">
        <span />
      </span>
      <Moon size={15} aria-hidden="true" />
    </button>
  );
}
