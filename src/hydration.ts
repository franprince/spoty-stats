import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
// Local settings are available only after the browser has matched the server HTML.
export const useHydrating = () =>
  useSyncExternalStore(
    subscribe,
    () => false,
    () => true,
  );
