import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { ArtistFramesProvider } from './components/artwork/ArtistFramesProvider';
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
            <ArtistFramesProvider>
              <App
                initialHome={Home}
                initialTimezone={initial.timezone}
                initialMonth={initial.month}
              />
            </ArtistFramesProvider>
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
            <ArtistFramesProvider readOnly>
              <PublicHome initial={initial} />
            </ArtistFramesProvider>
          </QueryClientProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
  } finally {
    client.clear();
  }
}
