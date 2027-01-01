import { afterEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import App from '../../src/App';
import {
  createQueryClient,
  json,
  renderWithQuery,
} from './fixtures/app-harness';

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  localStorage.clear();
  history.replaceState(null, '', '/');
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

it('hides the development server hint and shows plain recovery guidance in production mode', async () => {
  vi.stubEnv('DEV', false);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/session') {
        return json(
          { error: 'Could not reach your listening archive right now.' },
          503,
        );
      }
      return json({}, 404);
    }),
  );

  renderWithQuery(<App />, createQueryClient());

  expect(
    await screen.findByRole('heading', {
      level: 1,
      name: 'Archive unavailable',
    }),
  ).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Could not reach your listening archive right now.',
  );
  expect(
    screen.getByText(
      'Check your connection and try again, or reload the page if the problem continues.',
    ),
  ).toBeVisible();
  expect(screen.queryByText(/Vite/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/Bun/i)).not.toBeInTheDocument();
});

it('shows the Vite and Bun development server hint in development mode', async () => {
  vi.stubEnv('DEV', true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/session') {
        return json({ error: 'Connection refused.' }, 503);
      }
      return json({}, 404);
    }),
  );

  renderWithQuery(<App />, createQueryClient());

  expect(
    await screen.findByRole('heading', {
      level: 1,
      name: 'Archive unavailable',
    }),
  ).toBeVisible();
  expect(
    screen.getByText('In development, start both the Vite and Bun servers.'),
  ).toBeVisible();
  expect(
    screen.queryByText(/Check your connection and try again/i),
  ).not.toBeInTheDocument();
});

it('disables Try again with aria-busy and pending copy during retry, then re-enables on failure', async () => {
  vi.stubEnv('DEV', false);
  const user = userEvent.setup();
  const retryReply = deferred<Response>();
  let sessionCalls = 0;

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/session') {
        sessionCalls += 1;
        if (sessionCalls === 1) {
          return json({ error: 'Service temporarily unavailable.' }, 503);
        }
        return retryReply.promise;
      }
      return json({}, 404);
    }),
  );

  renderWithQuery(<App />, createQueryClient());

  const retryButton = await screen.findByRole('button', { name: 'Try again' });
  expect(retryButton).toBeEnabled();
  expect(retryButton).not.toHaveAttribute('aria-busy');

  await user.click(retryButton);

  const pendingButton = await screen.findByRole('button', {
    name: 'Trying again…',
  });
  expect(pendingButton).toBeDisabled();
  expect(pendingButton).toHaveAttribute('aria-busy', 'true');
  expect(sessionCalls).toBe(2);

  retryReply.resolve(json({ error: 'Still unreachable.' }, 503));

  await waitFor(() => {
    const button = screen.getByRole('button', { name: 'Try again' });
    expect(button).toBeEnabled();
    expect(button).not.toHaveAttribute('aria-busy');
  });
  expect(screen.getByRole('alert')).toHaveTextContent('Still unreachable.');
});

it('recovers from the session outage poster when retrying succeeds', async () => {
  vi.stubEnv('DEV', false);
  const user = userEvent.setup();
  let sessionCalls = 0;

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/session') {
        sessionCalls += 1;
        if (sessionCalls === 1) {
          return json({ error: 'Archive offline.' }, 503);
        }
        return json({
          authenticated: false,
          password_required: true,
        });
      }
      return json({}, 404);
    }),
  );

  renderWithQuery(<App />, createQueryClient());

  const retryButton = await screen.findByRole('button', { name: 'Try again' });
  await user.click(retryButton);

  expect(
    await screen.findByText('Sign in to your personal listening archive.'),
  ).toBeVisible();
  expect(
    screen.queryByRole('heading', { name: 'Archive unavailable' }),
  ).not.toBeInTheDocument();
});
