import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';
import { emptyTimeline } from './fixtures/home-timeline';

afterEach(() => {
  cleanup();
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
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <App />
    </QueryClientProvider>,
  );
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
    await screen.findByRole('button', { name: 'Favorites', exact: true }),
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
