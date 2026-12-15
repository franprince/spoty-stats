import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { Home } from './components/home/Home';
import { PublicHome } from './components/public/PublicHome';
import { createPublicClient } from './components/public/public-client';
import type { PublicHomeBootstrap } from './shared/public-page';
import { createQueryClient, type HomeBootstrap } from './home-bootstrap';

export function renderHome(initial: HomeBootstrap) {
  const client = createQueryClient(initial);
  try {
    return renderToString(
      <StrictMode>
        <QueryClientProvider client={client}>
          <App initialHome={Home} initialTimezone={initial.timezone} />
        </QueryClientProvider>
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
        <QueryClientProvider client={client}>
          <PublicHome initial={initial} />
        </QueryClientProvider>
      </StrictMode>,
    );
  } finally {
    client.clear();
  }
}
