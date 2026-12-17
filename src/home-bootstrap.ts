import { QueryClient } from '@tanstack/react-query';
import type { AnalyticsRevision } from './shared/analytics-cache';
import type { SessionStatus } from './shared/auth';
import type { HomeTimeline } from './shared/home-timeline';
import type { Filters } from './shared/types';

export interface HomeBootstrap {
  timezone: string;
  session: SessionStatus;
  timeline: HomeTimeline;
  revision: AnalyticsRevision;
  /** Home's `?month=` from the request, so the server draws the same deck. */
  month?: string;
}

export function defaultFilters(timezone: string): Filters {
  return {
    timezone,
    range: 'all',
    anchor: 'latest',
    from: '',
    to: '',
    content: 'music',
    minimum_ms: 0,
  };
}

export function filterQuery(filters: Filters) {
  return new URLSearchParams(
    Object.entries(filters).map(([key, value]) => [key, String(value)]),
  ).toString();
}

// Seed exactly the queries used by the first render, in a fresh client per request.
export function createQueryClient(initial?: HomeBootstrap) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: 1, staleTime: 30000 } },
  });
  if (initial) {
    const { timezone, session, timeline, revision } = initial;
    client.setQueryData(['session'], session);
    client.setQueryData(['analytics-revision', timezone], revision);
    client.setQueryData(
      ['home-timeline', filterQuery(defaultFilters(timezone))],
      timeline,
    );
  }
  return client;
}
