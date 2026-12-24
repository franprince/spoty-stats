import { afterEach, vi } from 'vitest';
import { configure } from '@testing-library/react';

// Lazy section chunks load slowly when every UI file runs in parallel.
configure({ asyncUtilTimeout: 5000 });

// Reset URL query parameters between tests so URL-synced views stay isolated.
afterEach(() => {
  if (typeof window !== 'undefined') {
    window.history.replaceState(null, '', '/');
  }
});

// Testing Library only advances fake timers it recognises as Jest's. Without this,
// user-event interactions never settle in tests that fake the clock.
Object.assign(globalThis, {
  jest: { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) },
});
