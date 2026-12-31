import type { QueryClient } from '@tanstack/react-query';

import { analyticsQueryNames } from './shared/analytics-cache';
export const dependentAnalyticsKeys = analyticsQueryNames.filter(
  (key) => key !== 'report',
);

/** Ignore late responses computed before a global exclusion preference changed. */
export async function refreshAfterExclusion(client: QueryClient) {
  await client.cancelQueries();
  await client.invalidateQueries();
}
