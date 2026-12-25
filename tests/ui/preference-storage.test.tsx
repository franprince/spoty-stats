import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import App from '../../src/App';
import {
  FILTERS_KEY,
  MOTION_EVENT,
  MOTION_KEY,
  THEME_KEY,
  syncStoredPreference,
} from '../../src/preference-storage';
import { PreferenceContext } from '../../src/preferences';
import { THEME_KEY as reexportedThemeKey, useTheme } from '../../src/theme';
import { useMotionPreference } from '../../src/components/motion/motion-preference';
import {
  applyPreference,
  type PreferenceChange,
  type Preferences,
} from '../../src/shared/preferences';
import { emptyTimeline } from './fixtures/home-timeline';
import { renderWithQuery } from './fixtures/query-harness';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  document.documentElement.removeAttribute('data-reduce-motion');
  history.replaceState(null, '', '/');
});

describe('preference-storage', () => {
  it('exports canonical keys and re-exports THEME_KEY from src/theme.ts', () => {
    expect(THEME_KEY).toBe('spotystats-theme');
    expect(MOTION_KEY).toBe('spotystats-reduced-motion');
    expect(MOTION_EVENT).toBe('spotystats-motion-change');
    expect(FILTERS_KEY).toBe('archive-filters');
    expect(reexportedThemeKey).toBe(THEME_KEY);
  });

  it('writes theme, reducedMotion, and timezone payloads in their exact formats', () => {
    const onMotion = vi.fn();
    window.addEventListener(MOTION_EVENT, onMotion);
    try {
      syncStoredPreference({ theme: 'light' });
      expect(localStorage.getItem(THEME_KEY)).toBe('light');

      syncStoredPreference({ reducedMotion: true });
      expect(localStorage.getItem(MOTION_KEY)).toBe('true');
      expect(onMotion).toHaveBeenCalledTimes(1);

      syncStoredPreference({ timezone: 'Europe/Madrid' });
      expect(localStorage.getItem(FILTERS_KEY)).toBe(
        JSON.stringify({ timezone: 'Europe/Madrid' }),
      );

      syncStoredPreference({ artistKey: 'a1', frame: null });
      expect(onMotion).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(MOTION_EVENT, onMotion);
    }
  });

  it('still dispatches MOTION_EVENT without throwing when localStorage.setItem throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage blocked');
    });
    const onMotion = vi.fn();
    window.addEventListener(MOTION_EVENT, onMotion);
    try {
      expect(() => syncStoredPreference({ reducedMotion: true })).not.toThrow();
      expect(onMotion).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener(MOTION_EVENT, onMotion);
    }
  });

  it('does not throw when window.dispatchEvent throws or window is unavailable', () => {
    vi.spyOn(window, 'dispatchEvent').mockImplementation(() => {
      throw new Error('Dispatch failed');
    });
    expect(() => syncStoredPreference({ reducedMotion: false })).not.toThrow();
    expect(localStorage.getItem(MOTION_KEY)).toBe('false');

    vi.stubGlobal('window', undefined);
    expect(() => syncStoredPreference({ reducedMotion: true })).not.toThrow();
  });

  it('writes localStorage once per authenticated save through useArchivePreferences', async () => {
    const user = userEvent.setup();
    let serverPrefs: Preferences = {
      theme: 'dark',
      reducedMotion: false,
      timezone: 'UTC',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/session') {
          return new Response(
            JSON.stringify({
              authenticated: true,
              password_required: false,
              preferences: serverPrefs,
            }),
            { headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (url === '/api/preferences' && init?.method === 'PATCH') {
          const change = JSON.parse(String(init.body)) as PreferenceChange;
          serverPrefs = applyPreference(serverPrefs, change);
          return new Response(JSON.stringify({ ok: true }), {
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url.startsWith('/api/home-timeline')) {
          return new Response(JSON.stringify(emptyTimeline), {
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            coverage: { last: null, first: null, review: 0 },
            summary: { events: 0 },
            period: { from: null, to: null },
          }),
          { headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    renderWithQuery(<App />);
    await screen.findByRole('heading', { level: 1, name: 'Home' });
    setItemSpy.mockClear();

    await user.click(screen.getByRole('switch', { name: 'Dark mode' }));
    await waitFor(() => {
      expect(localStorage.getItem(THEME_KEY)).toBe('light');
    });
    expect(
      setItemSpy.mock.calls.filter(([key]) => key === THEME_KEY),
    ).toHaveLength(1);

    setItemSpy.mockClear();
    await user.click(
      screen.getByRole('button', { name: /^Period and filters:/ }),
    );
    await user.click(screen.getByRole('button', { name: /More filters/ }));
    const timezoneSelect = screen.getByRole('combobox', { name: 'Timezone' });
    await user.selectOptions(timezoneSelect, 'Asia/Tokyo');
    await waitFor(() => {
      expect(localStorage.getItem(FILTERS_KEY)).toBe(
        JSON.stringify({ timezone: 'Asia/Tokyo' }),
      );
    });
    expect(
      setItemSpy.mock.calls.filter(([key]) => key === FILTERS_KEY),
    ).toHaveLength(1);
  });

  it('syncs storage on save resolve for stubbed PreferenceContext providers without syncsStorage', async () => {
    const user = userEvent.setup();
    const save = vi.fn(async () => undefined);

    function Harness() {
      const { toggleTheme } = useTheme();
      const { setAppReduced } = useMotionPreference();
      return (
        <div>
          <button type="button" onClick={toggleTheme}>
            Toggle theme
          </button>
          <button type="button" onClick={() => setAppReduced(true)}>
            Reduce motion
          </button>
        </div>
      );
    }

    render(
      <PreferenceContext.Provider value={{ values: {}, save, failed: false }}>
        <Harness />
      </PreferenceContext.Provider>,
    );

    await user.click(screen.getByRole('button', { name: 'Toggle theme' }));
    await waitFor(() => {
      expect(localStorage.getItem(THEME_KEY)).toBe('light');
    });

    await user.click(screen.getByRole('button', { name: 'Reduce motion' }));
    await waitFor(() => {
      expect(localStorage.getItem(MOTION_KEY)).toBe('true');
    });
  });
});
