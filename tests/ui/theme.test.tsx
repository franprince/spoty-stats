import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { useQuery } from '@tanstack/react-query';
import App from '../../src/App';
import { api } from '../../src/api';
import { MotionPreference } from '../../src/components/motion/StoryControls';
import { useReduceMotionAttribute } from '../../src/components/motion/motion-preference';
import { InlineError } from '../../src/components/ui';
import {
  PreferenceContext,
  useArchivePreferences,
  usePreferences,
} from '../../src/preferences';
import type { SessionStatus } from '../../src/shared/auth';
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
  document.querySelector('meta[name="theme-color"]')?.remove();
  history.replaceState(null, '', '/');
});
function mount(authenticated = true, preferences?: object) {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify(
            url === '/api/session'
              ? {
                  authenticated,
                  password_required: !authenticated,
                  preferences,
                }
              : url.startsWith('/api/home-timeline')
                ? emptyTimeline
                : {
                    coverage: { last: null, first: null, review: 0 },
                    summary: { events: 0 },
                    period: { from: null, to: null },
                  },
          ),
          { headers: { 'Content-Type': 'application/json' } },
        ),
    ),
  );
  return renderWithQuery(<App />);
}

it('uses signed-in settings before local choices and sends only the changed field', async () => {
  const user = userEvent.setup();
  mount(true, { theme: 'light', reducedMotion: true, timezone: 'UTC' });
  await screen.findByRole('heading', { level: 1, name: 'Home' });
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(document.documentElement).toHaveAttribute('data-reduce-motion');
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));
  expect(fetch).toHaveBeenCalledWith(
    '/api/preferences',
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ theme: 'dark' }),
    }),
  );
});
it('starts in dark mode and exposes an accessible keyboard-operated dark switch', async () => {
  const user = userEvent.setup();
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Home' });
  const toggle = screen.getByRole('switch', { name: 'Dark mode' });
  expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  // Nothing is saved until the visitor chooses.
  expect(localStorage.getItem('spotystats-theme')).toBeNull();
  toggle.focus();
  await user.keyboard(' ');
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(localStorage.getItem('spotystats-theme')).toBe('light');
  await user.click(
    await screen.findByRole('link', { name: 'Favorites', exact: true }),
  );
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(window.location.search).toBe('?tab=favorites&section=top');
});

it('marks <html> when the in-app motion preference is on', async () => {
  localStorage.setItem('spotystats-reduced-motion', 'true');
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Home' });
  expect(document.documentElement).toHaveAttribute('data-reduce-motion');
});

it('applies a saved dark preference before React renders and keeps it across remounts', async () => {
  const user = userEvent.setup();
  localStorage.setItem('spotystats-theme', 'dark');
  document.head.insertAdjacentHTML(
    'beforeend',
    '<meta name="theme-color" content="#f5f3ee">',
  );
  const html = readFileSync('index.html', 'utf8');
  const bootstrap = html.match(/<script>([\s\S]*?)<\/script>/)![1];
  new Function(bootstrap)();
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute(
    'content',
    '#0c0b0d',
  );
  const first = mount();
  await screen.findByRole('heading', { level: 1, name: 'Home' });
  expect(screen.getByRole('switch', { name: 'Dark mode' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));
  expect(localStorage.getItem('spotystats-theme')).toBe('light');
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute(
    'content',
    '#f5f3ee',
  );
  first.unmount();
  mount();
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
});

it('allows choosing the appearance on the sign-in screen', async () => {
  const user = userEvent.setup();
  mount(false);
  await screen.findByLabelText('Archive password');
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(screen.getByLabelText('Archive password')).toHaveAttribute(
    'type',
    'password',
  );
  expect(screen.getByRole('button', { name: 'Open archive' })).toBeEnabled();
});

it('keeps the switch usable when browser storage is blocked', async () => {
  const user = userEvent.setup();
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Storage blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('Storage blocked');
  });
  mount();
  await screen.findByRole('heading', { level: 1, name: 'Home' });
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
});

it('falls back to dark for an invalid saved appearance', () => {
  localStorage.setItem('spotystats-theme', 'invalid');
  mount();
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
});

it('honours a saved light choice, also in the script that runs before React', () => {
  localStorage.setItem('spotystats-theme', 'light');
  document.head.insertAdjacentHTML(
    'beforeend',
    '<meta name="theme-color" content="#0c0b0d">',
  );
  const html = readFileSync('index.html', 'utf8');
  new Function(html.match(/<script>([\s\S]*?)<\/script>/)![1])();
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute(
    'content',
    '#f5f3ee',
  );
  mount();
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
});

function createDeferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function mountPreferenceApp(options: {
  initialPreferences: Preferences;
  patchHandler: (
    change: PreferenceChange,
    attempt: number,
  ) => Promise<Response> | Response;
}) {
  let serverPrefs: Preferences = { ...options.initialPreferences };
  let patchCount = 0;
  const patchPayloads: PreferenceChange[] = [];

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
        patchCount += 1;
        const change = JSON.parse(String(init.body)) as PreferenceChange;
        patchPayloads.push(change);
        const response = await options.patchHandler(change, patchCount);
        if (response.ok) serverPrefs = applyPreference(serverPrefs, change);
        return response;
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

  const rendered = renderWithQuery(<App />);
  return { rendered, patchPayloads, getServerPrefs: () => serverPrefs };
}

it('shows a top-of-workspace error banner when Dark mode fails to save, keeps localStorage aligned, and recovers on retry', async () => {
  const user = userEvent.setup();
  localStorage.setItem('spotystats-theme', 'light');
  const retryGate = createDeferred<Response>();
  const { patchPayloads } = mountPreferenceApp({
    initialPreferences: {
      theme: 'light',
      reducedMotion: false,
      timezone: 'UTC',
    },
    patchHandler: (_change, attempt) => {
      if (attempt === 1) {
        return new Response(JSON.stringify({ error: 'Database busy' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return retryGate.promise;
    },
  });

  await screen.findByRole('heading', { level: 1, name: 'Home' });
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');

  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not save Dark mode');
  expect(alert).toHaveTextContent(
    'Your previous setting was restored because the server could not save the change.',
  );
  // Banner is rendered at the top of <main> (first child), not in the footer.
  const main = screen.getByRole('main');
  expect(main.firstElementChild).toBe(alert);
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(localStorage.getItem('spotystats-theme')).toBe('light');

  const retryButton = within(alert).getByRole('button', { name: 'Try again' });
  await user.click(retryButton);

  expect(retryButton).toBeDisabled();
  expect(patchPayloads).toEqual([{ theme: 'dark' }, { theme: 'dark' }]);

  retryGate.resolve(
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

  await waitFor(() => {
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(localStorage.getItem('spotystats-theme')).toBe('dark');
});

it('dismisses the preference error banner without altering saved preferences', async () => {
  const user = userEvent.setup();
  localStorage.setItem('spotystats-theme', 'light');
  mountPreferenceApp({
    initialPreferences: {
      theme: 'light',
      reducedMotion: false,
      timezone: 'UTC',
    },
    patchHandler: () =>
      new Response(JSON.stringify({ error: 'Unavailable' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
  });

  await screen.findByRole('heading', { level: 1, name: 'Home' });
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not save Dark mode');

  await user.click(within(alert).getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(localStorage.getItem('spotystats-theme')).toBe('light');
});

it('shows the error banner for failed Timezone saves, keeps archive-filters aligned, and retries', async () => {
  const user = userEvent.setup();
  localStorage.setItem('archive-filters', JSON.stringify({ timezone: 'UTC' }));
  const { patchPayloads } = mountPreferenceApp({
    initialPreferences: {
      theme: 'dark',
      reducedMotion: false,
      timezone: 'UTC',
    },
    patchHandler: (_change, attempt) =>
      attempt === 1
        ? new Response(JSON.stringify({ error: 'Failed' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          })
        : new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
  });

  await screen.findByRole('heading', { level: 1, name: 'Home' });
  await user.click(
    screen.getByRole('button', { name: /^Period and filters:/ }),
  );
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  const timezoneSelect = screen.getByRole('combobox', { name: 'Timezone' });
  await user.selectOptions(timezoneSelect, 'Asia/Tokyo');

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not save Timezone');
  expect(JSON.parse(localStorage.getItem('archive-filters') || '{}')).toEqual({
    timezone: 'UTC',
  });
  await waitFor(() => {
    expect(timezoneSelect).toHaveValue('UTC');
  });

  await user.click(within(alert).getByRole('button', { name: 'Try again' }));
  await waitFor(() => {
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  expect(patchPayloads).toEqual([
    { timezone: 'Asia/Tokyo' },
    { timezone: 'Asia/Tokyo' },
  ]);
  expect(JSON.parse(localStorage.getItem('archive-filters') || '{}')).toEqual({
    timezone: 'Asia/Tokyo',
  });
});

it('handles failed Reduce graph motion saves with retry and ignores frame preference errors', async () => {
  const user = userEvent.setup();
  localStorage.setItem('spotystats-reduced-motion', 'false');
  let serverPrefs: Preferences = {
    theme: 'dark',
    reducedMotion: false,
    timezone: 'UTC',
  };
  let motionAttempts = 0;
  const patchPayloads: PreferenceChange[] = [];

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
        patchPayloads.push(change);
        if ('artistKey' in change) {
          return new Response(JSON.stringify({ error: 'Frame error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        motionAttempts += 1;
        if (motionAttempts === 1) {
          return new Response(JSON.stringify({ error: 'Motion error' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        serverPrefs = applyPreference(serverPrefs, change);
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({}), {
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );

  function HarnessInner() {
    useReduceMotionAttribute();
    const preferences = usePreferences();
    return (
      <>
        {preferences?.failedChange && (
          <InlineError
            title={`Could not save ${preferences.failedChange.label}`}
            message="Your previous setting was restored because the server could not save the change."
            onRetry={preferences.retry}
            retryDisabled={Boolean(preferences.retrying)}
            onDismiss={preferences.dismiss}
          />
        )}
        <MotionPreference />
        <button
          type="button"
          onClick={() => {
            void preferences
              ?.save({ artistKey: 'artist-1', frame: null })
              .catch(() => {});
          }}
        >
          Save frame
        </button>
      </>
    );
  }

  function Harness() {
    const session = useQuery({
      queryKey: ['session'],
      queryFn: () => api<SessionStatus>('/api/session'),
    });
    const settings = useArchivePreferences(session.data);
    return (
      <PreferenceContext value={settings}>
        <HarnessInner />
      </PreferenceContext>
    );
  }

  renderWithQuery(<Harness />);
  const motionCheckbox = await screen.findByLabelText('Reduce graph motion');
  await waitFor(() => {
    expect(motionCheckbox).not.toBeChecked();
  });

  // Frame errors are handled inline by FrameEditor and do not show a top-level banner.
  await user.click(screen.getByRole('button', { name: 'Save frame' }));
  await waitFor(() => {
    expect(patchPayloads).toEqual([{ artistKey: 'artist-1', frame: null }]);
  });
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  // Failed reduced-motion save shows banner and keeps localStorage aligned.
  await user.click(motionCheckbox);
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not save Reduce graph motion');
  expect(document.documentElement).not.toHaveAttribute('data-reduce-motion');
  expect(localStorage.getItem('spotystats-reduced-motion')).toBe('false');

  // Retry succeeds, clears banner, and updates attribute + localStorage.
  await user.click(within(alert).getByRole('button', { name: 'Try again' }));
  await waitFor(() => {
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  expect(document.documentElement).toHaveAttribute('data-reduce-motion');
  expect(localStorage.getItem('spotystats-reduced-motion')).toBe('true');
});

it('reverts to the last confirmed preference and keeps localStorage clean when overlapping saves of the same setting both fail', async () => {
  const user = userEvent.setup();
  localStorage.setItem('spotystats-theme', 'light');
  localStorage.setItem('archive-filters', JSON.stringify({ timezone: 'UTC' }));
  const firstThemeGate = createDeferred<Response>();
  const secondThemeGate = createDeferred<Response>();
  const firstTzGate = createDeferred<Response>();
  const secondTzGate = createDeferred<Response>();
  let themeAttempts = 0;
  let tzAttempts = 0;

  const { patchPayloads } = mountPreferenceApp({
    initialPreferences: {
      theme: 'light',
      reducedMotion: false,
      timezone: 'UTC',
    },
    patchHandler: (change) => {
      if ('theme' in change) {
        themeAttempts += 1;
        return themeAttempts === 1
          ? firstThemeGate.promise
          : secondThemeGate.promise;
      }
      tzAttempts += 1;
      return tzAttempts === 1 ? firstTzGate.promise : secondTzGate.promise;
    },
  });

  await screen.findByRole('heading', { level: 1, name: 'Home' });
  const darkSwitch = screen.getByRole('switch', { name: 'Dark mode' });
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');

  // Toggle Dark mode twice while the first PATCH is still pending.
  await user.click(darkSwitch);
  await waitFor(() => {
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });
  await user.click(darkSwitch);
  await waitFor(() => {
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });

  firstThemeGate.resolve(
    new Response(JSON.stringify({ error: 'First failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  secondThemeGate.resolve(
    new Response(JSON.stringify({ error: 'Second failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

  const themeAlert = await screen.findByRole('alert');
  expect(themeAlert).toHaveTextContent('Could not save Dark mode');
  await waitFor(() => {
    expect(patchPayloads).toEqual([{ theme: 'dark' }, { theme: 'light' }]);
  });
  // Must revert to server-confirmed 'light', never the unconfirmed optimistic 'dark'.
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(localStorage.getItem('spotystats-theme')).toBe('light');

  // Also verify overlapping failed Timezone changes (UTC -> Asia/Tokyo -> America/New_York).
  await user.click(
    screen.getByRole('button', { name: /^Period and filters:/ }),
  );
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  const timezoneSelect = screen.getByRole('combobox', { name: 'Timezone' });
  await user.selectOptions(timezoneSelect, 'Asia/Tokyo');
  await user.selectOptions(timezoneSelect, 'America/New_York');

  firstTzGate.resolve(
    new Response(JSON.stringify({ error: 'First tz failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  secondTzGate.resolve(
    new Response(JSON.stringify({ error: 'Second tz failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

  await waitFor(() => {
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not save Timezone',
    );
  });
  await waitFor(() => {
    expect(timezoneSelect).toHaveValue('UTC');
  });
  expect(JSON.parse(localStorage.getItem('archive-filters') || '{}')).toEqual({
    timezone: 'UTC',
  });
});

it('keeps an existing preference error banner when a different setting saves successfully, and clears it only when the failed setting succeeds', async () => {
  const user = userEvent.setup();
  localStorage.setItem('spotystats-theme', 'light');
  localStorage.setItem('archive-filters', JSON.stringify({ timezone: 'UTC' }));
  let themeAttempts = 0;

  mountPreferenceApp({
    initialPreferences: {
      theme: 'light',
      reducedMotion: false,
      timezone: 'UTC',
    },
    patchHandler: (change) => {
      if ('theme' in change) {
        themeAttempts += 1;
        if (themeAttempts === 1) {
          return new Response(JSON.stringify({ error: 'Theme save failed' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  await screen.findByRole('heading', { level: 1, name: 'Home' });
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not save Dark mode');
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(localStorage.getItem('spotystats-theme')).toBe('light');

  // Saving a different setting (Timezone) must succeed without dismissing the Dark mode error banner.
  await user.click(
    screen.getByRole('button', { name: /^Period and filters:/ }),
  );
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  const timezoneSelect = screen.getByRole('combobox', { name: 'Timezone' });
  await user.selectOptions(timezoneSelect, 'Asia/Tokyo');

  await waitFor(() => {
    expect(JSON.parse(localStorage.getItem('archive-filters') || '{}')).toEqual(
      { timezone: 'Asia/Tokyo' },
    );
  });
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Could not save Dark mode',
  );
  expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  expect(localStorage.getItem('spotystats-theme')).toBe('light');

  // Retrying the failed Dark mode setting clears the banner on success.
  await user.click(
    within(screen.getByRole('alert')).getByRole('button', {
      name: 'Try again',
    }),
  );
  await waitFor(() => {
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(localStorage.getItem('spotystats-theme')).toBe('dark');
  expect(JSON.parse(localStorage.getItem('archive-filters') || '{}')).toEqual({
    timezone: 'Asia/Tokyo',
  });
});

it('reverts a failed Timezone save immediately while a Dark mode save is still pending, without discarding the pending theme change', async () => {
  const user = userEvent.setup();
  localStorage.setItem('spotystats-theme', 'light');
  localStorage.setItem('archive-filters', JSON.stringify({ timezone: 'UTC' }));
  const tzGate = createDeferred<Response>();
  const themeGate = createDeferred<Response>();

  mountPreferenceApp({
    initialPreferences: {
      theme: 'light',
      reducedMotion: false,
      timezone: 'UTC',
    },
    patchHandler: (change) => {
      if ('timezone' in change) return tzGate.promise;
      return themeGate.promise;
    },
  });

  await screen.findByRole('heading', { level: 1, name: 'Home' });
  await user.click(
    screen.getByRole('button', { name: /^Period and filters:/ }),
  );
  await user.click(screen.getByRole('button', { name: /More filters/ }));
  const timezoneSelect = screen.getByRole('combobox', { name: 'Timezone' });
  await user.selectOptions(timezoneSelect, 'Asia/Tokyo');
  expect(timezoneSelect).toHaveValue('Asia/Tokyo');

  // Queue a Dark mode change while the Timezone PATCH is still in flight.
  await user.click(screen.getByRole('switch', { name: 'Dark mode' }));
  await waitFor(() => {
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  // Fail Timezone while Dark mode is still pending.
  tzGate.resolve(
    new Response(JSON.stringify({ error: 'Timezone save failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent('Could not save Timezone');
  // Before Dark mode completes, Timezone must revert while Dark mode stays pending.
  await waitFor(() => {
    expect(timezoneSelect).toHaveValue('UTC');
  });
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(JSON.parse(localStorage.getItem('archive-filters') || '{}')).toEqual({
    timezone: 'UTC',
  });
  expect(localStorage.getItem('spotystats-theme')).toBe('light');

  // Now complete the pending Dark mode save.
  themeGate.resolve(
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

  await waitFor(() => {
    expect(localStorage.getItem('spotystats-theme')).toBe('dark');
  });
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(timezoneSelect).toHaveValue('UTC');
  expect(JSON.parse(localStorage.getItem('archive-filters') || '{}')).toEqual({
    timezone: 'UTC',
  });
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Could not save Timezone',
  );
});

it('keeps settings changed on another device when a later save is pending or fails', async () => {
  const user = userEvent.setup();
  localStorage.setItem('spotystats-theme', 'light');
  const secondSave = createDeferred<Response>();
  let serverPrefs = (): Preferences => ({});
  const app = mountPreferenceApp({
    initialPreferences: {
      theme: 'light',
      reducedMotion: false,
      timezone: 'UTC',
    },
    patchHandler: (_change, attempt) => {
      if (attempt > 1) return secondSave.promise;
      // Another device turned on reduced motion before this save.
      Object.assign(serverPrefs(), { reducedMotion: true });
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });
  serverPrefs = app.getServerPrefs;

  await screen.findByRole('heading', { level: 1, name: 'Home' });
  const darkSwitch = screen.getByRole('switch', { name: 'Dark mode' });
  await user.click(darkSwitch);
  await waitFor(() => {
    expect(document.documentElement).toHaveAttribute('data-reduce-motion');
  });

  await user.click(darkSwitch);
  await waitFor(() => {
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });
  expect(document.documentElement).toHaveAttribute('data-reduce-motion');

  secondSave.resolve(
    new Response(JSON.stringify({ error: 'Unavailable' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not save Dark mode',
  );
  expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  expect(document.documentElement).toHaveAttribute('data-reduce-motion');
});
