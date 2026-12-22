import type { ReactNode } from 'react';
import { afterEach } from 'vitest';
import { cleanup, render, type RenderOptions } from '@testing-library/react';
import {
  QueryClient,
  QueryClientProvider,
  type QueryClientConfig,
} from '@tanstack/react-query';

const clients: QueryClient[] = [];

function trackQueryClient(client: QueryClient) {
  if (!clients.includes(client)) clients.push(client);
  return client;
}

export function createQueryClient(options: QueryClientConfig = {}) {
  return trackQueryClient(
    new QueryClient({
      ...options,
      defaultOptions: {
        ...options.defaultOptions,
        queries: {
          retry: false,
          ...options.defaultOptions?.queries,
        },
      },
    }),
  );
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

export interface RenderWithQueryOptions extends Omit<RenderOptions, 'wrapper'> {
  client?: QueryClient;
  config?: QueryClientConfig;
}

export function renderWithQuery(
  ui: ReactNode,
  options: QueryClient | QueryClientConfig | RenderWithQueryOptions = {},
) {
  let client: QueryClient;
  let renderOptions: Omit<RenderOptions, 'wrapper'> | undefined;

  if (options instanceof QueryClient) {
    client = trackQueryClient(options);
  } else if ('client' in options || 'config' in options) {
    const { client: existing, config, ...rest } = options;
    client = existing ? trackQueryClient(existing) : createQueryClient(config);
    renderOptions = rest;
  } else if (
    'defaultOptions' in options ||
    'queryCache' in options ||
    'mutationCache' in options
  ) {
    client = createQueryClient(options);
  } else {
    client = createQueryClient();
    renderOptions = options;
  }

  const view = render(ui, {
    ...renderOptions,
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { ...view, client };
}
