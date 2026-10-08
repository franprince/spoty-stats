import { vi } from 'vitest';
import { configure } from '@testing-library/react';

// Lazy section chunks load slowly when every UI file runs in parallel.
configure({ asyncUtilTimeout: 5000 });

// Testing Library only advances fake timers it recognises as Jest's. Without this,
// user-event interactions never settle in tests that fake the clock.
Object.assign(globalThis, {
  jest: { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) },
});
