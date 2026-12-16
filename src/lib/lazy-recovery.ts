import {
  createElement,
  lazy,
  type ComponentProps,
  type ComponentType,
} from 'react';

const RELOAD_STORAGE_PREFIX = 'spotystats-chunk-reload:';

const CHUNK_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /importing a module script failed/i,
  /error loading dynamically imported module/i,
  /loading chunk [\d\w-]+ failed/i,
  /loading css chunk [\d\w-]+ failed/i,
  /unable to preload css/i,
  /dynamically imported module/i,
];

/** Returns true when an error looks like a stale or unreachable lazy chunk. */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  if (typeof error === 'object') {
    const name = 'name' in error ? String(error.name) : '';
    const message = 'message' in error ? String(error.message) : '';
    if (name === 'ChunkLoadError') return true;
    return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(message));
  }
  if (typeof error === 'string') {
    return CHUNK_ERROR_PATTERNS.some((pattern) => pattern.test(error));
  }
  return false;
}

function reloadKey(key: string): string {
  return `${RELOAD_STORAGE_PREFIX}${key}`;
}

/**
 * Triggers a single session-guarded reload per key to recover from stale
 * post-deploy chunks without entering an infinite reload loop.
 */
export function trySessionReload(
  key = 'default',
  reload: () => void = () => window.location.reload(),
): boolean {
  if (typeof window === 'undefined') return false;
  const storageKey = reloadKey(key);
  try {
    if (window.sessionStorage.getItem(storageKey) === '1') return false;
    window.sessionStorage.setItem(storageKey, '1');
  } catch {
    // If sessionStorage is blocked, avoid automatic reload loops and let the
    // error boundary offer a manual Reload page button.
    return false;
  }
  reload();
  return true;
}

/** Clears the session reload guard once a chunk loads cleanly. */
export function clearSessionReload(key = 'default'): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(reloadKey(key));
  } catch {
    /* Session storage may be unavailable. */
  }
}

export type LazyWithRetryOptions = {
  /** Session storage key used to cap automatic reload attempts to one. */
  key?: string;
  /** Override reload implementation (used by tests). */
  reload?: () => void;
};

/**
 * Wraps React.lazy so a failed dynamic import never permanently poisons the
 * component with a cached rejected promise. On stale chunk errors, attempts one
 * session-guarded reload before propagating to the nearest ErrorBoundary.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
  options?: LazyWithRetryOptions,
): ComponentType<ComponentProps<T>> {
  const key = options?.key ?? 'chunk';
  let Inner = createLazy();

  function createLazy() {
    return lazy(() =>
      loader().then(
        (module) => {
          clearSessionReload(key);
          return module;
        },
        (error: unknown) => {
          // Replace the cached React.lazy wrapper so the next render / Try again
          // invokes `loader()` fresh instead of re-throwing the rejected promise.
          Inner = createLazy();
          if (
            isChunkLoadError(error) &&
            trySessionReload(key, options?.reload)
          ) {
            return new Promise<{ default: T }>(() => {});
          }
          throw error;
        },
      ),
    );
  }

  function RetryableLazy(props: ComponentProps<T>) {
    const Component = Inner;
    return createElement(Component, props);
  }

  return RetryableLazy;
}

/**
 * Listens for Vite's `vite:preloadError` event and recovers stale chunk
 * preloads with at most one session-guarded reload.
 */
export function installChunkRecovery(
  reload: () => void = () => window.location.reload(),
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handlePreloadError = (event: Event) => {
    if (trySessionReload('vite-preload', reload)) {
      event.preventDefault();
    }
  };
  window.addEventListener('vite:preloadError', handlePreloadError);
  return () => {
    window.removeEventListener('vite:preloadError', handlePreloadError);
  };
}
