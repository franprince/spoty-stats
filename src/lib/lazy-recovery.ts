import {
  createElement,
  lazy,
  useContext,
  type ComponentProps,
  type ComponentType,
} from 'react';
import { LazyRetryContext, type LazyRetrySignal } from './lazy-retry-signal';

const RELOAD_STORAGE_PREFIX = 'spotystats-chunk-reload:';
const PRELOAD_KEY = 'vite-preload';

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

// Chunks loading under a silent widget or route prefetch: their failures never
// reload the page, so the Vite preload listener stands aside while any is in flight.
let quietLoads = 0;

/**
 * Starts a dynamic import in the background without letting transient preload
 * errors trigger an automatic reload or an unhandled promise rejection.
 */
export function prefetchChunk(loader: () => Promise<unknown>): void {
  quietLoads += 1;
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    quietLoads -= 1;
  };
  try {
    void Promise.resolve(loader()).then(settle, settle);
  } catch {
    settle();
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyComponent = ComponentType<any>;

type ComponentExportKeys<M extends object> = {
  [K in keyof M & string]: M[K] extends AnyComponent ? K : never;
}[keyof M & string];

/**
 * Wraps React.lazy so a failed dynamic import never permanently poisons the
 * component with a cached rejected promise. On stale chunk errors, attempts one
 * session-guarded reload (never under a silent widget) before propagating to
 * the nearest ErrorBoundary.
 *
 * A failed load is rendered as rejected, so the error reaches the boundary
 * and its Try again card. Only when that boundary resets (a new retry token)
 * does a fresh lazy call `loader()` again; React's own Suspense retries reuse
 * the rejected one, so a chunk that keeps failing is never fetched in a loop.
 * Keep a Suspense between the boundary and the lazy, so the boundary commits
 * (and keeps its token) while the chunk loads.
 *
 * Pass `exportName` to load a named export instead of the module's default.
 */
export function lazyWithRetry<T extends AnyComponent>(
  loader: () => Promise<{ default: T }>,
  options?: LazyWithRetryOptions,
): ComponentType<ComponentProps<T>>;
export function lazyWithRetry<
  M extends object,
  K extends ComponentExportKeys<M>,
>(
  loader: () => Promise<M>,
  exportName: K,
  options?: LazyWithRetryOptions,
): ComponentType<M[K] extends AnyComponent ? ComponentProps<M[K]> : never>;
export function lazyWithRetry(
  loader: () => Promise<Record<string, unknown>>,
  exportNameOrOptions?: string | LazyWithRetryOptions,
  maybeOptions?: LazyWithRetryOptions,
): ComponentType<Record<string, unknown>> {
  const exportName =
    typeof exportNameOrOptions === 'string' ? exportNameOrOptions : undefined;
  const options =
    typeof exportNameOrOptions === 'string'
      ? maybeOptions
      : exportNameOrOptions;
  const loadDefault: () => Promise<{ default: AnyComponent }> =
    exportName === undefined
      ? (loader as () => Promise<{ default: AnyComponent }>)
      : () =>
          loader().then((module) => ({
            default: module[exportName] as AnyComponent,
          }));
  const key = options?.key ?? 'chunk';
  let failed = false;
  // Retry tokens of the boundaries that rendered the current lazy.
  let seen = new WeakSet<object>();
  let quiet = false;
  let Inner = createLazy();

  function createLazy() {
    failed = false;
    seen = new WeakSet();
    return lazy(() => {
      const silent = quiet;
      if (silent) quietLoads += 1;
      const settle = () => {
        if (silent) quietLoads -= 1;
      };
      return loadDefault().then(
        (module) => {
          settle();
          clearSessionReload(key);
          return module;
        },
        (error: unknown) => {
          settle();
          if (
            !silent &&
            isChunkLoadError(error) &&
            trySessionReload(key, options?.reload)
          ) {
            // The page is reloading; stay suspended until it does.
            return new Promise<{ default: AnyComponent }>(() => {});
          }
          failed = true;
          throw error;
        },
      );
    });
  }

  // The lazy to render under a boundary's retry signal. A boundary that has
  // not seen this failure yet has been reset (or is new): load again. The one
  // that has keeps getting the rejected lazy, so its error card stays up.
  function lazyFor(signal: LazyRetrySignal) {
    quiet = signal.quiet;
    if (failed && !seen.has(signal.token)) Inner = createLazy();
    seen.add(signal.token);
    return Inner;
  }

  function RetryableLazy(props: Record<string, unknown>) {
    return createElement(lazyFor(useContext(LazyRetryContext)), props);
  }

  return RetryableLazy;
}

/**
 * Listens for Vite's `vite:preloadError` event and recovers stale chunk
 * preloads with at most one session-guarded reload. The guard is cleared once
 * the page has run `settleMs` without a preload error, so a later deploy can
 * recover again; a page whose chunks fail as it opens keeps it, so a chunk
 * that never loads cannot reload the page in a loop.
 */
export function installChunkRecovery(
  reload: () => void = () => window.location.reload(),
  { settleMs = 30_000 }: { settleMs?: number } = {},
): () => void {
  if (typeof window === 'undefined') return () => {};
  let failedHere = false;
  const handlePreloadError = (event: Event) => {
    failedHere = true;
    // A silent widget's chunk: let its error reach the widget, which hides.
    if (quietLoads > 0) return;
    if (trySessionReload(PRELOAD_KEY, reload)) {
      event.preventDefault();
    }
  };
  window.addEventListener('vite:preloadError', handlePreloadError);
  const settled = window.setTimeout(() => {
    if (!failedHere) clearSessionReload(PRELOAD_KEY);
  }, settleMs);
  return () => {
    window.clearTimeout(settled);
    window.removeEventListener('vite:preloadError', handlePreloadError);
  };
}
