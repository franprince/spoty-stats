import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { useQuery } from '@tanstack/react-query';
import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser';
import { PasskeyPanel } from '../../src/components/PasskeyPanel';
import App from '../../src/App';
import type { SavedPasskey } from '../../src/shared/auth';
import { api } from '../../src/api';
import { emptyTimeline } from './fixtures/home-timeline';
import { createQueryClient, renderWithQuery } from './fixtures/query-harness';

vi.mock('@simplewebauthn/browser', () => ({
  browserSupportsWebAuthn: vi.fn(() => true),
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));
const saved: SavedPasskey = {
  id: 'test-credential',
  name: 'My phone',
  rp_id: 'localhost',
  created_at: '2026-09-12T12:00:00Z',
  last_used_at: null,
};
const options = {
  challenge: 'server-challenge',
  rp: { id: 'localhost' },
  user: { id: 'owner' },
};
function SessionBoundary() {
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => api<{ authenticated: boolean }>('/api/session'),
  });
  if (session.isPending) return <p>Loading session…</p>;
  return session.data?.authenticated ? <PasskeyPanel /> : <p>Sign in again</p>;
}
beforeEach(() => {
  vi.stubGlobal('isSecureContext', true);
  vi.mocked(browserSupportsWebAuthn).mockReturnValue(true);
  vi.mocked(startRegistration).mockResolvedValue({ id: saved.id } as Awaited<
    ReturnType<typeof startRegistration>
  >);
  vi.mocked(startAuthentication).mockResolvedValue({ id: saved.id } as Awaited<
    ReturnType<typeof startAuthentication>
  >);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, '', '/');
});
function setup({
  authenticated = true,
  existing = false,
  enabled = true,
  revokeCurrent = false,
} = {}) {
  let loggedIn = authenticated;
  let passkeys: SavedPasskey[] = existing ? [saved] : [];
  const calls = vi.fn(async (url: string, init?: RequestInit) => {
    let body: unknown;
    const input = init?.body ? JSON.parse(String(init.body)) : {};
    if (url === '/api/session') {
      if (init?.method === 'POST')
        loggedIn = input.password === 'recovery-password';
      body = {
        authenticated: loggedIn,
        password_required: true,
        passkeys: {
          enabled,
          available: existing || passkeys.length > 0,
          rp_id: 'localhost',
          reason: enabled
            ? null
            : 'Set APP_PASSWORD on the server to enable passkeys.',
        },
      };
    } else if (url === '/api/passkeys') {
      if (init?.method === 'DELETE') {
        passkeys = [];
        if (revokeCurrent) loggedIn = false;
      }
      body = {
        status: {
          enabled,
          available: passkeys.length > 0,
          rp_id: 'localhost',
          reason: enabled
            ? null
            : 'Set APP_PASSWORD on the server to enable passkeys.',
        },
        passkeys,
      };
    } else if (url.endsWith('/options')) body = options;
    else if (url === '/api/passkeys/register/verify') {
      passkeys = [saved];
      body = { verified: true };
    } else if (url === '/api/passkeys/authenticate/verify') {
      loggedIn = true;
      body = { authenticated: true };
    } else if (url.startsWith('/api/home-timeline')) body = emptyTimeline;
    else
      body = {
        coverage: { last: null, first: null, review: 0 },
        summary: { events: 0 },
        period: { from: null, to: null },
      };
    return new Response(JSON.stringify(body), {
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', calls);
  const client = createQueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return {
    calls,
    client,
    mount: (element = <PasskeyPanel />) => renderWithQuery(element, { client }),
  };
}

it('signs in with a passkey and opens the archive only after server verification', async () => {
  const user = userEvent.setup();
  const f = setup({ authenticated: false, existing: true });
  f.mount(<App />);
  await user.click(
    await screen.findByRole('button', { name: 'Sign in with a passkey' }),
  );
  await screen.findByRole('heading', { level: 1, name: 'Home' });
  expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: options });
  expect(f.calls).toHaveBeenCalledWith(
    '/api/passkeys/authenticate/verify',
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ response: { id: saved.id } }),
    }),
  );
});

it('keeps password recovery usable after passkey cancellation', async () => {
  const user = userEvent.setup();
  const f = setup({ authenticated: false, existing: true });
  vi.mocked(startAuthentication).mockRejectedValueOnce(
    new DOMException('Cancelled', 'NotAllowedError'),
  );
  f.mount(<App />);
  await user.click(
    await screen.findByRole('button', { name: 'Sign in with a passkey' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'cancelled or timed out',
  );
  expect(
    f.calls.mock.calls.some(
      ([url]) => url === '/api/passkeys/authenticate/verify',
    ),
  ).toBe(false);
  await user.type(
    screen.getByLabelText('Archive password'),
    'recovery-password',
  );
  await user.click(screen.getByRole('button', { name: 'Open archive' }));
  await screen.findByRole('heading', { level: 1, name: 'Home' });
});

it('does not open the archive if the server rejects a passkey assertion', async () => {
  const user = userEvent.setup();
  const f = setup({ authenticated: false, existing: true });
  const original = f.calls.getMockImplementation()!;
  f.calls.mockImplementation(async (url, init) =>
    url === '/api/passkeys/authenticate/verify'
      ? new Response(JSON.stringify({ error: 'Passkey sign-in failed.' }), {
          status: 401,
        })
      : original(url, init),
  );
  f.mount(<App />);
  await user.click(
    await screen.findByRole('button', { name: 'Sign in with a passkey' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Passkey sign-in failed.',
  );
  expect(screen.getByLabelText('Archive password')).toBeEnabled();
});

it('explains unsupported browsers while preserving the password form', async () => {
  vi.mocked(browserSupportsWebAuthn).mockReturnValue(false);
  const f = setup({ authenticated: false, existing: true });
  f.mount(<App />);
  expect(
    await screen.findByRole('button', { name: 'Sign in with a passkey' }),
  ).toBeDisabled();
  expect(
    screen.getByText(/This browser does not support passkeys/),
  ).toBeVisible();
  expect(screen.getByLabelText('Archive password')).toBeEnabled();
});

it('enrolls a named passkey after password confirmation and clears the password', async () => {
  const user = userEvent.setup();
  const f = setup();
  f.mount();
  await user.type(await screen.findByLabelText('Passkey name'), 'My phone');
  await user.type(
    screen.getByLabelText('Confirm archive password'),
    'recovery-password',
  );
  await user.click(screen.getByRole('button', { name: 'Add passkey' }));
  expect(await screen.findByText(/Passkey added/)).toBeVisible();
  expect(screen.getByText('My phone')).toBeVisible();
  expect(screen.getByLabelText('Confirm archive password')).toHaveValue('');
  expect(startRegistration).toHaveBeenCalledWith({ optionsJSON: options });
  expect(f.calls).toHaveBeenCalledWith(
    '/api/passkeys/register/options',
    expect.objectContaining({
      body: JSON.stringify({ name: 'My phone', password: 'recovery-password' }),
    }),
  );
});

it('requires confirmation before removing a passkey and refreshes session state', async () => {
  const user = userEvent.setup();
  const f = setup({ existing: true, revokeCurrent: true });
  f.mount(<SessionBoundary />);
  await user.click(
    await screen.findByRole('button', { name: 'Remove My phone' }),
  );
  expect(
    screen.getByRole('heading', { name: 'Remove “My phone”?' }),
  ).toBeVisible();
  expect(f.calls.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(
    false,
  );
  await user.type(
    screen.getByLabelText('Confirm archive password'),
    'recovery-password',
  );
  await user.click(
    screen.getByRole('button', { name: 'Remove passkey', exact: true }),
  );
  await waitFor(() =>
    expect(f.client.getQueryData(['session'])).toMatchObject({
      authenticated: false,
    }),
  );
  expect(await screen.findByText('Sign in again')).toBeVisible();
  expect(
    screen.queryByRole('heading', { name: 'Passkeys', exact: true }),
  ).not.toBeInTheDocument();
  expect(f.calls).toHaveBeenCalledWith(
    '/api/passkeys',
    expect.objectContaining({
      method: 'DELETE',
      body: JSON.stringify({ id: saved.id, password: 'recovery-password' }),
    }),
  );
});

it('shows registration failures without saving a credential or retaining the password', async () => {
  const user = userEvent.setup();
  const f = setup();
  vi.mocked(startRegistration).mockRejectedValueOnce(
    new DOMException('Cancelled', 'NotAllowedError'),
  );
  f.mount();
  await user.type(await screen.findByLabelText('Passkey name'), 'My phone');
  await user.type(
    screen.getByLabelText('Confirm archive password'),
    'recovery-password',
  );
  await user.click(screen.getByRole('button', { name: 'Add passkey' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'cancelled or timed out',
  );
  expect(screen.getByLabelText('Confirm archive password')).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Add passkey' })).toBeEnabled();
  expect(
    f.calls.mock.calls.some(([url]) => url === '/api/passkeys/register/verify'),
  ).toBe(false);
});

it('explains disabled setup without offering enrollment', async () => {
  const f = setup({ enabled: false });
  f.mount();
  expect(await screen.findByText(/Set APP_PASSWORD/)).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Add passkey' }),
  ).not.toBeInTheDocument();
});

it('explains insecure origins without invoking WebAuthn', async () => {
  vi.stubGlobal('isSecureContext', false);
  const f = setup();
  f.mount();
  expect(await screen.findByText(/Open this archive over HTTPS/)).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Add passkey' }),
  ).not.toBeInTheDocument();
  expect(startRegistration).not.toHaveBeenCalled();
});

it('shows removal copy without a device prompt while removing a passkey, including during cleanup', async () => {
  const user = userEvent.setup();
  const f = setup({ existing: true });
  const original = f.calls.getMockImplementation()!;
  let resolveDelete!: () => void;
  let resolveSession!: () => void;
  f.calls.mockImplementation(async (url, init) => {
    if (url === '/api/passkeys' && init?.method === 'DELETE') {
      await new Promise<void>((resolve) => {
        resolveDelete = resolve;
      });
    } else if (url === '/api/session') {
      await new Promise<void>((resolve) => {
        resolveSession = resolve;
      });
    }
    return original(url, init);
  });
  f.mount();
  await user.click(
    await screen.findByRole('button', { name: 'Remove My phone' }),
  );
  await user.type(
    screen.getByLabelText('Confirm archive password'),
    'recovery-password',
  );
  await user.click(
    screen.getByRole('button', { name: 'Remove passkey', exact: true }),
  );

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Removing passkey…',
  );
  expect(
    screen.queryByText('Complete the request on your device…'),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Removing passkey…' }),
  ).toBeDisabled();

  // After DELETE finishes and setRemoving(null) runs, session refresh is still in flight.
  resolveDelete();
  await waitFor(() => expect(resolveSession).toBeTypeOf('function'));
  expect(screen.getByRole('status')).toHaveTextContent('Removing passkey…');
  expect(
    screen.queryByText('Complete the request on your device…'),
  ).not.toBeInTheDocument();

  resolveSession();
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(
      'Passkey removed. It can no longer open this archive.',
    ),
  );
});

it('shows the device prompt while adding a passkey', async () => {
  const user = userEvent.setup();
  const f = setup();
  let resolveRegistration!: (
    value: Awaited<ReturnType<typeof startRegistration>>,
  ) => void;
  vi.mocked(startRegistration).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveRegistration = resolve;
      }),
  );
  f.mount();
  await user.type(await screen.findByLabelText('Passkey name'), 'My phone');
  await user.type(
    screen.getByLabelText('Confirm archive password'),
    'recovery-password',
  );
  await user.click(screen.getByRole('button', { name: 'Add passkey' }));

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Complete the request on your device…',
  );
  expect(screen.getByRole('button', { name: 'Waiting…' })).toBeDisabled();

  resolveRegistration({ id: saved.id } as Awaited<
    ReturnType<typeof startRegistration>
  >);
  await waitFor(() =>
    expect(screen.getByRole('status')).toHaveTextContent(/Passkey added/),
  );
});

it('highlights passkey removal in danger styling, scrolls and focuses password, and restores focus on Cancel and Escape', async () => {
  const user = userEvent.setup();
  const second: SavedPasskey = {
    ...saved,
    id: 'second-credential',
    name: 'Work laptop',
  };
  const scrollIntoView = vi.fn();
  const originalScrollIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scrollIntoView;
  try {
    const f = setup({ existing: true });
    const original = f.calls.getMockImplementation()!;
    f.calls.mockImplementation(async (url, init) => {
      if (url === '/api/passkeys' && !init?.method) {
        return new Response(
          JSON.stringify({
            status: {
              enabled: true,
              available: true,
              rp_id: 'localhost',
              reason: null,
            },
            passkeys: [saved, second],
          }),
          { headers: { 'Content-Type': 'application/json' } },
        );
      }
      return original(url, init);
    });
    f.mount();

    const removeSecond = await screen.findByRole('button', {
      name: 'Remove Work laptop',
    });
    expect(removeSecond).toHaveClass('ui-button', 'is-destructive');

    await user.click(removeSecond);
    const passwordInput = screen.getByLabelText('Confirm archive password');
    const form = passwordInput.closest('form')!;
    expect(form).toHaveClass('passkey-form', 'is-removing');
    expect(scrollIntoView).toHaveBeenCalled();
    expect(passwordInput).toHaveFocus();
    const submitButton = screen.getByRole('button', {
      name: 'Remove passkey',
      exact: true,
    });
    expect(submitButton).toHaveClass('is-destructive', 'passkey-remove-commit');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(form).not.toHaveClass('is-removing');
    expect(removeSecond).toHaveFocus();

    await user.click(removeSecond);
    expect(passwordInput).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(form).not.toHaveClass('is-removing');
    expect(removeSecond).toHaveFocus();
    expect(
      f.calls.mock.calls.some(([, init]) => init?.method === 'DELETE'),
    ).toBe(false);
  } finally {
    Element.prototype.scrollIntoView = originalScrollIntoView;
  }
});
