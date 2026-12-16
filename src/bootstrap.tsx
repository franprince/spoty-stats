import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { createQueryClient, type HomeBootstrap } from './home-bootstrap';
import { ErrorBoundary } from './components/ui';

/**
 * Safely parses an inline JSON bootstrap script element and removes it from
 * the DOM. Returns `null` if the element is absent or contains invalid JSON.
 */
export function parseBootstrap<T extends object>(
  element: HTMLElement | null,
): T | null {
  if (!element) return null;
  const raw = element.textContent ?? '';
  element.remove();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as T;
    }
    return null;
  } catch {
    return null;
  }
}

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
            <App />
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
              <App initialHome={Home} initialTimezone={timezone} />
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
