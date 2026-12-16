import { createContext } from 'react';

/**
 * What the nearest ErrorBoundary tells the lazy components under it.
 * `token` changes only when the boundary resets (Try again, a new reset key,
 * or a kept-alive tool becoming active again), so a lazy that failed loads
 * again on a reset and never on React's own Suspense retries.
 * `quiet` marks a silent widget: its chunk failures never reload the page.
 */
export type LazyRetrySignal = { token: object; quiet: boolean };

export const LazyRetryContext = createContext<LazyRetrySignal>({
  token: {},
  quiet: false,
});
