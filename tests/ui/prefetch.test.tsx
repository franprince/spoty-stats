import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from '../../src/App';

vi.mock('../../src/components/home/RecordWall', () => ({
  RecordWall: () => null,
}));

// The destination chunks render nothing here, so any data request comes from App.
vi.mock('../../src/components/home/Home', () => ({ Home: () => null }));
vi.mock('../../src/components/Explore', () => ({ Explore: () => null }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  history.replaceState(null, '', '/');
});

function mount() {
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      return new Response(
        JSON.stringify(
          url === '/api/session' ? { authenticated: true } : { revision: 1 },
        ),
      );
    }),
  );
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <App />
    </QueryClientProvider>,
  );
  return calls;
}

it('requests the Home timeline while the Home chunk is still loading', async () => {
  const calls = mount();
  await waitFor(() =>
    expect(calls.some((u) => u.startsWith('/api/home-timeline?'))).toBe(true),
  );
  expect(calls.some((u) => u.startsWith('/api/listening-stories'))).toBe(false);
});

it('requests Stories while the Explore chunks are still loading', async () => {
  history.replaceState(null, '', '/?tab=explore&section=stories');
  const calls = mount();
  await waitFor(() =>
    expect(calls.some((u) => u.startsWith('/api/listening-stories?'))).toBe(
      true,
    ),
  );
  expect(calls.some((u) => u.startsWith('/api/home-timeline'))).toBe(false);
});
