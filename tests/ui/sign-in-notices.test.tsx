import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
import App from '../../src/App';
import type { SavedPasskey } from '../../src/shared/auth';
import { emptyTimeline } from './fixtures/home-timeline';
import { report } from './fixtures/report';

vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: vi.fn(() => true),
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

const savedPasskey: SavedPasskey = {
  id: 'active-passkey',
  name: 'MacBook Touch ID',
  rp_id: 'localhost',
  created_at: '2026-09-12T12:00:00Z',
  last_used_at: '2026-10-01T08:00:00Z',
};

const clients: QueryClient[] = [];

beforeEach(() => {
  vi.stubGlobal('isSecureContext', true);
  vi.mocked(browserSupportsWebAuthn).mockReturnValue(true);
});

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

function createHarness({
  authenticated = true,
  passkeys = [savedPasskey],
  revokeCurrent = false,
}: {
  authenticated?: boolean;
  passkeys?: SavedPasskey[];
  revokeCurrent?: boolean;
} = {}) {
  let loggedIn = authenticated;
  let expireNextProtected = false;
  let storedPasskeys = [...passkeys];

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });

  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const input = init?.body ? JSON.parse(String(init.body)) : {};
    if (url === '/api/session') {
      if (init?.method === 'POST') {
        if (input.password !== 'correct-password')
          return json(
            { error: 'Incorrect password.', code: 'invalid_password' },
            401,
          );
        loggedIn = true;
        expireNextProtected = false;
        return json({ authenticated: true });
      }
      if (init?.method === 'DELETE') {
        loggedIn = false;
        return json({ authenticated: false });
      }
      return json({
        authenticated: loggedIn,
        password_required: true,
        passkeys: {
          enabled: true,
          available: storedPasskeys.length > 0,
          rp_id: 'localhost',
          reason: null,
        },
      });
    }

    if (!loggedIn || expireNextProtected) {
      loggedIn = false;
      expireNextProtected = false;
      return json({ error: 'Sign in to your archive.' }, 401);
    }

    if (url === '/api/passkeys') {
      if (init?.method === 'DELETE') {
        if (input.password !== 'correct-password')
          return json(
            { error: 'Incorrect password.', code: 'invalid_password' },
            401,
          );
        storedPasskeys = storedPasskeys.filter((p) => p.id !== input.id);
        if (revokeCurrent) loggedIn = false;
        return json({ removed: true });
      }
      return json({
        status: {
          enabled: true,
          available: storedPasskeys.length > 0,
          rp_id: 'localhost',
          reason: null,
        },
        passkeys: storedPasskeys,
      });
    }

    if (url === '/api/passkeys/register/options') {
      if (input.password !== 'correct-password')
        return json(
          { error: 'Incorrect password.', code: 'invalid_password' },
          401,
        );
      return json({
        challenge: 'c',
        rp: { id: 'localhost' },
        user: { id: 'u' },
      });
    }

    if (url.startsWith('/api/analytics/revision'))
      return json({
        revision: 1,
        catalog_revision: 0,
        version: 'v1',
        instance: 'i1',
        day: '2026-10-01',
      });
    if (url.startsWith('/api/home-timeline')) return json(emptyTimeline);
    if (url.startsWith('/api/rankings'))
      return json({
        kind: 'artists',
        total: 0,
        offset: 0,
        limit: 50,
        items: [],
      });
    if (url.startsWith('/api/imports')) return json({ imports: [], total: 0 });
    if (url === '/api/archive')
      return json({
        coverage: { first: null, last: null, review: 0, revision: 1 },
        batches: [],
        imports: [],
      });
    return json(report);
  });

  vi.stubGlobal('fetch', fetchMock);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);

  return {
    client,
    fetchMock,
    expireNext: () => {
      expireNextProtected = true;
    },
    mount: () =>
      render(
        <QueryClientProvider client={client}>
          <App />
        </QueryClientProvider>,
      ),
  };
}

it('shows no contextual notice on a fresh unauthenticated visit, even after a wrong password', async () => {
  const user = userEvent.setup();
  const h = createHarness({ authenticated: false });
  h.mount();

  expect(
    await screen.findByText('Sign in to your personal listening archive.'),
  ).toBeVisible();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();

  await user.type(screen.getByLabelText('Archive password'), 'wrong-password');
  await user.click(screen.getByRole('button', { name: 'Open archive' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Incorrect password.',
  );
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(
    screen.getByText('Sign in to your personal listening archive.'),
  ).toBeVisible();
});

it('shows session-expired notice on 401, clears caches, and restores route after signing back in', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '/?tab=favorites&section=top');
  const h = createHarness({ authenticated: true });
  h.mount();

  await screen.findByRole('heading', { level: 1, name: 'Top lists' });
  h.client.setQueryData(['listening-stories', 'private'], { secret: true });

  // Trigger a protected request that returns 401 by navigating to Your data.
  h.expireNext();
  await user.click(screen.getByRole('button', { name: 'Your data' }));

  const notice = await screen.findByText(
    'Your session expired. Sign in again to return to your archive.',
    {},
    { timeout: 5000 },
  );
  expect(notice.closest('[role="status"]')).toBeVisible();
  expect(
    screen.queryByText('Sign in to your personal listening archive.'),
  ).not.toBeInTheDocument();
  expect(
    h.client.getQueryData(['listening-stories', 'private']),
  ).toBeUndefined();
  expect(window.location.search).toBe('?tab=data&section=import');

  await user.type(
    screen.getByLabelText('Archive password'),
    'correct-password',
  );
  await user.click(screen.getByRole('button', { name: 'Open archive' }));

  await screen.findByRole('heading', { level: 1, name: 'Import & backup' });
  expect(window.location.search).toBe('?tab=data&section=import');
});

it('shows signed-out confirmation notice when clicking Sign out', async () => {
  const user = userEvent.setup();
  const h = createHarness({ authenticated: true });
  h.mount();

  await screen.findByRole('heading', { level: 1, name: 'Home' });
  await user.click(screen.getByRole('button', { name: 'Sign out' }));

  const notice = await screen.findByRole('status');
  expect(notice).toHaveTextContent(
    'You signed out. Sign in again to return to your archive.',
  );
  expect(
    screen.queryByText('Sign in to your personal listening archive.'),
  ).not.toBeInTheDocument();
});

it('shows passkey-removed notice on SignIn when removing the active passkey', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '/?tab=data&section=access');
  const h = createHarness({ authenticated: true, revokeCurrent: true });
  h.mount();

  await user.click(
    await screen.findByRole('button', { name: 'Remove MacBook Touch ID' }),
  );
  await user.type(
    screen.getByLabelText('Confirm archive password'),
    'correct-password',
  );
  await user.click(
    screen.getByRole('button', { name: 'Remove passkey', exact: true }),
  );

  const notice = await screen.findByRole('status');
  expect(notice).toHaveTextContent(
    'Passkey “MacBook Touch ID” was removed and this session ended. Your archive password still works.',
  );
  expect(
    screen.queryByRole('heading', { name: 'Passkeys', exact: true }),
  ).not.toBeInTheDocument();
});

it('keeps the user signed in with an inline error when confirmation password is wrong in PasskeyPanel', async () => {
  const user = userEvent.setup();
  history.replaceState(null, '', '/?tab=data&section=access');
  const h = createHarness({ authenticated: true, revokeCurrent: true });
  h.mount();

  // Mistyped password when adding a passkey.
  await user.type(await screen.findByLabelText('Passkey name'), 'My phone');
  await user.type(
    screen.getByLabelText('Confirm archive password'),
    'wrong-password',
  );
  await user.click(screen.getByRole('button', { name: 'Add passkey' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Incorrect password.',
  );
  expect(
    screen.getByRole('heading', { name: 'Passkeys', exact: true }),
  ).toBeVisible();

  // Mistyped password when removing a passkey.
  await user.click(
    screen.getByRole('button', { name: 'Remove MacBook Touch ID' }),
  );
  await user.type(
    screen.getByLabelText('Confirm archive password'),
    'wrong-password',
  );
  await user.click(
    screen.getByRole('button', { name: 'Remove passkey', exact: true }),
  );

  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('Incorrect password.'),
  );
  expect(
    screen.getByRole('heading', { name: 'Passkeys', exact: true }),
  ).toBeVisible();
  expect(screen.queryByLabelText('Archive password')).not.toBeInTheDocument();
});

it('disables sign-out controls while signing out and re-enables them after a failed attempt', async () => {
  const user = userEvent.setup();
  const h = createHarness({ authenticated: true });
  const original = h.fetchMock.getMockImplementation()!;
  let resolveFirstDelete!: (response: Response) => void;
  let resolveSecondDelete!: (response: Response) => void;
  let deleteCalls = 0;
  h.fetchMock.mockImplementation(async (url, init) => {
    if (url === '/api/session' && init?.method === 'DELETE') {
      deleteCalls += 1;
      if (deleteCalls === 1) {
        return new Promise<Response>((resolve) => {
          resolveFirstDelete = resolve;
        });
      }
      return new Promise<Response>((resolve) => {
        resolveSecondDelete = resolve;
      });
    }
    return original(url, init);
  });
  h.mount();

  await screen.findByRole('heading', { level: 1, name: 'Home' });
  await user.click(screen.getByRole('button', { name: 'Sign out' }));

  const pendingButton = screen.getByRole('button', { name: 'Signing out…' });
  expect(pendingButton).toBeDisabled();
  expect(deleteCalls).toBe(1);

  resolveFirstDelete(
    new Response(JSON.stringify({ error: 'Temporary outage.' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(
    'Could not sign out. Check your connection and try again.',
  );
  const retryButton = screen.getByRole('button', { name: 'Try again' });
  expect(retryButton).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Sign out' })).toBeEnabled();

  await user.click(retryButton);
  expect(screen.getByRole('button', { name: 'Signing out…' })).toBeDisabled();
  expect(deleteCalls).toBe(2);

  resolveSecondDelete(await original('/api/session', { method: 'DELETE' }));
  const notice = await screen.findByText(
    'You signed out. Sign in again to return to your archive.',
  );
  expect(notice.closest('[role="status"]')).toBeVisible();
});
