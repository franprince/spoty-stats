import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { Home } from './components/home/Home';
import { PublicHome } from './components/public/PublicHome';
import { createPublicClient } from './components/public/public-client';
import type { PublicHomeBootstrap } from './shared/public-page';
import { createQueryClient, type HomeBootstrap } from './home-bootstrap';
import { ErrorBoundary } from './components/ui';

export function renderHome(initial: HomeBootstrap) {
  const client = createQueryClient(initial);
  try {
    return renderToString(
      <StrictMode>
        <ErrorBoundary tier="app">
          <QueryClientProvider client={client}>
            <App
              initialHome={Home}
              initialTimezone={initial.timezone}
              initialMonth={initial.month}
            />
          </QueryClientProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
  } finally {
    client.clear();
  }
}

export function renderPublicHome(initial: PublicHomeBootstrap) {
  const client = createPublicClient(initial);
  try {
    return renderToString(
      <StrictMode>
        <ErrorBoundary tier="app">
          <QueryClientProvider client={client}>
            <PublicHome initial={initial} />
          </QueryClientProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
  } finally {
    client.clear();
  }
}
