import { lazyWithRetry } from '../../lib/lazy-recovery';

export const ImportSection = lazyWithRetry(
  () => import('./ImportSection'),
  'ImportSection',
  { key: 'data-import' },
);

export const LibrarySection = lazyWithRetry(
  () => import('./LibrarySection'),
  'LibrarySection',
  { key: 'data-library' },
);

export const ConnectionsSection = lazyWithRetry(
  () => import('./ConnectionsSection'),
  'ConnectionsSection',
  { key: 'data-connections' },
);

export const AccessSection = lazyWithRetry(
  () => import('./AccessSection'),
  'AccessSection',
  { key: 'data-access' },
);
