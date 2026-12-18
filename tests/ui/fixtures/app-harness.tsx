import type { ReactNode } from 'react';
import { afterEach, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  type QueryClientConfig,
} from '@tanstack/react-query';
import App from '../../../src/App';

const clients: QueryClient[] = [];

export function createQueryClient(options: QueryClientConfig = {}) {
  const client = new QueryClient({
    ...options,
    defaultOptions: {
      ...options.defaultOptions,
      queries: {
        retry: false,
        ...options.defaultOptions?.queries,
      },
    },
  });
  clients.push(client);
  return client;
}

export function clearTrackedClients() {
  for (const client of clients.splice(0)) client.clear();
}

afterEach(() => {
  cleanup();
  clearTrackedClients();
});

export const json = (value: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

export const defaultSession = {
  authenticated: true,
  password_required: false,
};

export const defaultRevision = {
  revision: 3,
  catalog_revision: 1,
  version: 'test',
  instance: 'test',
  day: '2026-06-15',
  first_day: '2024-01-01',
  last_day: '2026-06-15',
};

export const defaultCoverage = {
  observations: 10,
  effective: 8,
  reconciled: 2,
  review: 0,
  rejected: 0,
  revision: 3,
  first: '2024-01-01T00:00:00.000Z',
  last: '2026-06-15T00:00:00.000Z',
  sources: [
    {
      source: 'extended',
      count: 8,
      first: '2024-01-01T00:00:00.000Z',
      last: '2026-06-15T00:00:00.000Z',
    },
  ],
};

export const emptySpokenSide = (kind: 'podcast' | 'audiobook') => ({
  kind,
  events: 0,
  measured_ms: 0,
  measured_events: 0,
  days: 0,
  first_day: null,
  last_day: null,
  episodes: 0,
  shows_total: 0,
  shows: [],
  months: [],
  recent: [],
});

export const spokenSide = (kind: 'podcast' | 'audiobook', name: string) => ({
  kind,
  events: 2,
  measured_ms: 3600000,
  measured_events: 2,
  days: 1,
  first_day: '2025-01-01',
  last_day: '2025-01-01',
  episodes: 1,
  shows_total: 1,
  shows: [
    {
      key: name.toLowerCase(),
      name,
      events: 2,
      measured_ms: 3600000,
      measured_events: 2,
      episodes: 1,
      days: 1,
      first_day: '2025-01-01',
      last_day: '2025-01-01',
    },
  ],
  months: [],
  recent: [],
});

export const emptySpoken = {
  period: { from: null, to: null },
  minimum_ms: 0,
  podcast: emptySpokenSide('podcast'),
  audiobook: emptySpokenSide('audiobook'),
};

export interface MountAppOptions {
  path?: string;
  responder?: (url: string) => unknown;
  staleTime?: number;
  session?: unknown;
  revision?: unknown;
  element?: ReactNode;
}

export function mountApp(options: MountAppOptions = {}) {
  const {
    path,
    responder,
    staleTime,
    session = defaultSession,
    revision = defaultRevision,
    element = <App />,
  } = options;
  if (path !== undefined) history.replaceState(null, '', path);
  const calls: string[] = [];
  if (responder) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        calls.push(input);
        if (input === '/api/session') return json(session);
        if (input.startsWith('/api/analytics/revision')) return json(revision);
        const reply = responder(input);
        return reply instanceof Response ? reply : json(reply);
      }),
    );
  }
  const client = createQueryClient(
    staleTime === undefined
      ? {}
      : { defaultOptions: { queries: { staleTime } } },
  );
  const view = render(
    <QueryClientProvider client={client}>{element}</QueryClientProvider>,
  );
  return { ...view, calls, client };
}
