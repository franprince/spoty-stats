import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { ArtistFramesProvider } from './components/artwork/ArtistFramesProvider';
import { PublicHome } from './components/public/PublicHome';
import { createPublicClient } from './components/public/public-client';
import type { PublicHomeBootstrap } from './shared/public-page';
import { AppErrorFallback, ErrorBoundary } from './components/ui';
import { parseBootstrap } from './parse-bootstrap';

export type PublicMountDeps = {
  createRootFn?: typeof createRoot;
  hydrateRootFn?: typeof hydrateRoot;
  bootstrapElement?: HTMLElement | null;
};

/**
 * Hydrates the public page when valid bootstrap JSON is present, or renders
 * the standalone app recovery screen on missing/corrupted JSON.
 */
export function mountPublicApp(root: HTMLElement, deps: PublicMountDeps = {}) {
  const createRootFn = deps.createRootFn ?? createRoot;
  const hydrateRootFn = deps.hydrateRootFn ?? hydrateRoot;
  const bootstrapEl =
    deps.bootstrapElement !== undefined
      ? deps.bootstrapElement
      : document.getElementById('public-home');

  const initial = parseBootstrap<PublicHomeBootstrap>(bootstrapEl);
  if (!initial) {
    createRootFn(root).render(
      <StrictMode>
        <AppErrorFallback />
      </StrictMode>,
    );
    return 'fallback' as const;
  }

  hydrateRootFn(
    root,
    <StrictMode>
      <ErrorBoundary tier="app">
        <QueryClientProvider client={createPublicClient(initial)}>
          <ArtistFramesProvider readOnly>
            <PublicHome initial={initial} />
          </ArtistFramesProvider>
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>,
  );
  return 'hydrated' as const;
}
