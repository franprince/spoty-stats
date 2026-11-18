import type { QueryClient } from '@tanstack/react-query';

export const dependentAnalyticsKeys = [
  'activity',
  'entity',
  'chapter-report',
  'explore-compare',
  'explore-rediscovery',
  'explore-coverage',
  'explore-journeys',
  'explore-context',
  'explore-sessions',
  'listening-stories',
  'home-timeline',
  'rankings',
  'on-this-day',
  'milestones',
  'spoken',
  'spoken-episodes',
] as const;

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
