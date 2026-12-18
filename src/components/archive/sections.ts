import { lazyWithRetry } from '../../lib/lazy-recovery';

export const ImportSection = lazyWithRetry(
  () => import('./ImportSection').then((m) => ({ default: m.ImportSection })),
  { key: 'data-import' },
);

export const LibrarySection = lazyWithRetry(
  () => import('./LibrarySection').then((m) => ({ default: m.LibrarySection })),
  { key: 'data-library' },
);

export const ConnectionsSection = lazyWithRetry(
  () =>
    import('./ConnectionsSection').then((m) => ({
      default: m.ConnectionsSection,
    })),
  { key: 'data-connections' },
);

export const AccessSection = lazyWithRetry(
  () => import('./AccessSection').then((m) => ({ default: m.AccessSection })),
  { key: 'data-access' },
);
