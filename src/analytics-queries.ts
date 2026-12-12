import type { QueryClient } from '@tanstack/react-query';

import { analyticsQueryNames } from './shared/analytics-cache';
export const dependentAnalyticsKeys = analyticsQueryNames.filter(
  (key) => key !== 'report',
);

/** Revalidate existing keys so matching results stay visible during refresh. */
export function refreshDependentAnalytics(client: QueryClient) {
  return client.invalidateQueries({
    predicate: (query) =>
      dependentAnalyticsKeys.some((key) => query.queryKey[0] === key),
  });
}

/** Ignore late responses computed before a global exclusion preference changed. */
export async function refreshAfterExclusion(client: QueryClient) {
  await client.cancelQueries();
  await client.invalidateQueries();
}
