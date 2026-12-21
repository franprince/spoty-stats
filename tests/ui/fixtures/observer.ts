import { act } from '@testing-library/react';
import { vi } from 'vitest';

/**
 * Stubs `IntersectionObserver` for one test: `callback` is the last one
 * constructed, `callbacks` records every constructed callback, and `instances`
 * counts constructions.
 */
export function stubObserver() {
  const watched: Array<{
    callback: IntersectionObserverCallback;
    targets: Set<Element>;
    observer: IntersectionObserver;
  }> = [];
  const spies = {
    instances: 0,
    callback: (() => {}) as IntersectionObserverCallback,
    callbacks: [] as IntersectionObserverCallback[],
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
    notify(entry: Partial<IntersectionObserverEntry>) {
      act(() => {
        for (const item of watched) {
          if (entry.target && !item.targets.has(entry.target)) continue;
          item.callback([entry as IntersectionObserverEntry], item.observer);
        }
      });
    },
  };
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      #targets = new Set<Element>();
      constructor(callback: IntersectionObserverCallback) {
        spies.instances++;
        spies.callback = callback;
        spies.callbacks.push(callback);
        watched.push({
          callback,
          targets: this.#targets,
          observer: this as unknown as IntersectionObserver,
        });
      }
      observe = (target: Element) => {
        this.#targets.add(target);
        spies.observe(target);
      };
      unobserve = (target: Element) => {
        this.#targets.delete(target);
        spies.unobserve(target);
      };
      disconnect = () => {
        this.#targets.clear();
        spies.disconnect();
      };
    },
  );
  return spies;
}

/**
 * Stubs `ResizeObserver` for one test: `callback` is the last one constructed,
 * `callbacks` records every constructed callback, and `trigger()` invokes all
 * recorded callbacks inside `act()`.
 */
export function stubResizeObserver() {
  const spies = {
    instances: 0,
    callback: (() => {}) as ResizeObserverCallback,
    callbacks: [] as ResizeObserverCallback[],
    observe: vi.fn(),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
    trigger(entries: ResizeObserverEntry[] = []) {
      act(() => {
        for (const callback of spies.callbacks)
          callback(entries, {} as ResizeObserver);
      });
    },
  };
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: ResizeObserverCallback) {
        spies.instances++;
        spies.callback = callback;
        spies.callbacks.push(callback);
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
