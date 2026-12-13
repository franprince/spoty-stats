import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { Home } from './components/home/Home';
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
