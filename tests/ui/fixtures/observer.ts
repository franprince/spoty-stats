import { act } from '@testing-library/react';
import { vi } from 'vitest';

/**
 * Stubs `IntersectionObserver` for one test: `callback` is the last one
 * constructed, and `instances` counts constructions.
 */
export function stubObserver() {
  const spies = {
    instances: 0,
    callback: (() => {}) as IntersectionObserverCallback,
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
  };
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        spies.instances++;
        spies.callback = callback;
      }
      observe = spies.observe;
      unobserve = spies.unobserve;
      disconnect = spies.disconnect;
    },
  );
  return spies;
}

/** Tells the stubbed observer that `node` left the viewport. */
export const leaveView = (io: ReturnType<typeof stubObserver>, node: Element) =>
  act(() =>
    io.callback(
      [{ target: node, isIntersecting: false }] as IntersectionObserverEntry[],
      {} as IntersectionObserver,
    ),
  );
