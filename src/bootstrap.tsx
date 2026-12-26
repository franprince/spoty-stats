import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { ArtistFramesProvider } from './components/artwork/ArtistFramesProvider';
import { createQueryClient, type HomeBootstrap } from './home-bootstrap';
import { ErrorBoundary } from './components/ui';
import { parseBootstrap } from './parse-bootstrap';

export { parseBootstrap };

export type MainMountDeps = {
  createRootFn?: typeof createRoot;
  hydrateRootFn?: typeof hydrateRoot;
  loadHome?: () => Promise<typeof import('./components/home/Home').Home>;
  bootstrapElement?: HTMLElement | null;
};

/**
 * Hydrates the main application when valid SSR bootstrap JSON is present, or
 * falls back cleanly to a client mount on missing/corrupted JSON or a failed
 * dynamic `Home` import.
 */
export function mountMainApp(root: HTMLElement, deps: MainMountDeps = {}) {
  const createRootFn = deps.createRootFn ?? createRoot;
  const hydrateRootFn = deps.hydrateRootFn ?? hydrateRoot;
  const loadHome =
    deps.loadHome ??
    (() => import('./components/home/Home').then((module) => module.Home));
  const bootstrapEl =
    deps.bootstrapElement !== undefined
      ? deps.bootstrapElement
      : document.getElementById('home-bootstrap');

  const mountClient = () => {
    createRootFn(root).render(
      <StrictMode>
        <ErrorBoundary tier="app">
          <QueryClientProvider client={createQueryClient()}>
            <ArtistFramesProvider>
              <App />
            </ArtistFramesProvider>
          </QueryClientProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
  };

  const initial = parseBootstrap<HomeBootstrap>(bootstrapEl);
  if (!initial) {
    mountClient();
    return Promise.resolve('client' as const);
  }

  const client = createQueryClient(initial);
  const { timezone } = initial;
  return loadHome().then(
    (Home) => {
      hydrateRootFn(
        root,
        <StrictMode>
          <ErrorBoundary tier="app">
            <QueryClientProvider client={client}>
              <ArtistFramesProvider>
                <App initialHome={Home} initialTimezone={timezone} />
              </ArtistFramesProvider>
            </QueryClientProvider>
          </ErrorBoundary>
        </StrictMode>,
      );
      return 'hydrated' as const;
    },
    () => {
      mountClient();
      return 'client' as const;
    },
  );
}
