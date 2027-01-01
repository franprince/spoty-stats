import { afterEach, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import App from '../../src/App';
import { renderWithQuery } from './fixtures/query-harness';

// The destination chunks render nothing here, so any data request comes from App.
vi.mock('../../src/components/home/Home', () => ({ Home: () => null }));
vi.mock('../../src/components/Explore', () => ({ Explore: () => null }));

afterEach(() => {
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
  renderWithQuery(<App />);
  return calls;
}

it('requests the Home timeline while the Home chunk is still loading', async () => {
  const calls = mount();
  await waitFor(() =>
    expect(calls.some((u) => u.startsWith('/api/home-timeline?'))).toBe(true),
  );
  expect(calls.some((u) => u.startsWith('/api/listening-stories'))).toBe(false);
});

it('includes the active URL month when prefetching the Home timeline overview', async () => {
  history.replaceState(null, '', '/?tab=home&month=2025-02');
  const calls = mount();
  await waitFor(() =>
    expect(calls.some((u) => u.startsWith('/api/home-timeline?'))).toBe(true),
  );
  const timelineUrl = calls.find((u) => u.startsWith('/api/home-timeline?'))!;
  const params = new URL(timelineUrl, 'http://localhost').searchParams;
  expect(params.get('view')).toBe('overview');
  expect(params.get('month')).toBe('2025-02');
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

it('aborts the Home timeline prefetch when cancelled via QueryClient', async () => {
  let timelineSignal: AbortSignal | null | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/api/home-timeline?')) {
        timelineSignal = init?.signal;
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      }
      return Promise.resolve(
        new Response(
          JSON.stringify(
            url === '/api/session' ? { authenticated: true } : { revision: 1 },
          ),
        ),
      );
    }),
  );

  const { client } = renderWithQuery(<App />);
  await waitFor(() => expect(timelineSignal).toBeInstanceOf(AbortSignal));
  expect(timelineSignal?.aborted).toBe(false);

  await client.cancelQueries({ queryKey: ['home-timeline'] });
  expect(timelineSignal?.aborted).toBe(true);
});

it('aborts the Stories prefetch when cancelled via QueryClient', async () => {
  history.replaceState(null, '', '/?tab=explore&section=stories');
  let storiesSignal: AbortSignal | null | undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (url.startsWith('/api/listening-stories?')) {
        storiesSignal = init?.signal;
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      }
      return Promise.resolve(
        new Response(
          JSON.stringify(
            url === '/api/session' ? { authenticated: true } : { revision: 1 },
          ),
        ),
      );
    }),
  );

  const { client } = renderWithQuery(<App />);
  await waitFor(() => expect(storiesSignal).toBeInstanceOf(AbortSignal));
  expect(storiesSignal?.aborted).toBe(false);

  await client.cancelQueries({ queryKey: ['listening-stories'] });
  expect(storiesSignal?.aborted).toBe(true);
});
