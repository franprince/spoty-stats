import { lazyWithRetry } from '../../lib/lazy-recovery';
import { routeLoaders } from '../../route-prefetch';

export const ImportSection = lazyWithRetry(
  routeLoaders.dataImport,
  'ImportSection',
  { key: 'data-import' },
);

export const LibrarySection = lazyWithRetry(
  routeLoaders.dataLibrary,
  'LibrarySection',
  { key: 'data-library' },
);

export const ConnectionsSection = lazyWithRetry(
  routeLoaders.dataConnections,
  'ConnectionsSection',
  { key: 'data-connections' },
);

export const AccessSection = lazyWithRetry(
  routeLoaders.dataAccess,
  'AccessSection',
  { key: 'data-access' },
);
