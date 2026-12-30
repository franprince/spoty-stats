import { useEffect, useEffectEvent } from 'react';
import {
  useQuery,
  useQueryClient,
  type Query,
  type QueryClient,
} from '@tanstack/react-query';
import { api, listenToApi, type SessionEndReason } from './api';

import {
  analyticalPaths,
  analyticsQueryNames,
  pathPolicy,
  queryPolicy,
  dependsOnDay,
  type AnalyticsRevision,
} from './shared/analytics-cache';

const analytical = (query: Query) => !!queryPolicy(query.queryKey[0]);
const decorated = (query: Query) => !!queryPolicy(query.queryKey[0])?.catalog;
const storiesDependent = (query: Query) =>
  !!queryPolicy(query.queryKey[0])?.stories;
const storiesPaths = new Set<string>(
  analyticalPaths.filter((path) => pathPolicy(path).stories),
);
function clockDependent(query: Query, timezone: string) {
  const policy = queryPolicy(query.queryKey[0]);
  return (
    !!policy &&
    query.queryKey.some((part) => {
      if (typeof part !== 'string') return false;
      const params = new URLSearchParams(part);
      return (
        params.get('timezone') === timezone && dependsOnDay(policy, params)
      );
    })
  );
}
function isRevision(value: unknown): value is AnalyticsRevision {
  if (!value || typeof value !== 'object') return false;
  const v = value as AnalyticsRevision;
  return (
    Number.isSafeInteger(v.revision) &&
    Number.isSafeInteger(v.catalog_revision) &&
    (v.stories_revision === undefined ||
      Number.isSafeInteger(v.stories_revision)) &&
    typeof v.instance === 'string' &&
    typeof v.version === 'string' &&
    typeof v.day === 'string'
  );
}

/** Check late HTTP responses before they enter React Query. */
export function installAnalyticsFreshness(
  client: QueryClient,
  inactiveBytes = 32 * 1024 * 1024,
  onSessionLost?: (reason?: SessionEndReason) => void,
) {
  for (const name of analyticsQueryNames)
    client.setQueryDefaults([name], {
      staleTime: Infinity,
      gcTime: 300000,
      structuralSharing: false,
    });
  // Compare even the first revision poll with the server-rendered snapshot.
  let known = client
    .getQueriesData<AnalyticsRevision>({
      queryKey: ['analytics-revision'],
    })
    .find(([, data]) => isRevision(data))?.[1];
  let lastRevisionRequest = 0;
  let lastStoriesMutation = 0;
  const days = new Map<string, string>();
  const sizes = new WeakMap<object, number>();
  const clocks = new WeakMap<object, string>();
  function usesClock(query: Query, timezone: string) {
    const data = query.state.data;
    return data && typeof data === 'object' && clocks.has(data)
      ? clocks.get(data) === timezone
      : clockDependent(query, timezone);
  }
  const timers = new Set<ReturnType<typeof setTimeout>>();
  function later(action: () => void) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      action();
    }, 0);
    timers.add(timer);
  }
  function invalidate(predicate = analytical) {
    later(() => {
      void client.invalidateQueries({ predicate }, { cancelRefetch: false });
    });
  }
  function stale() {
    void client.invalidateQueries(
      { queryKey: ['analytics-revision'] },
      { cancelRefetch: false },
    );
    throw new Error('Your archive changed. Retrying this view.');
  }
  const stopApi = listenToApi((event) => {
    if (event.type === 'session-lost') {
      known = undefined;
      lastStoriesMutation = 0;
      days.clear();
      onSessionLost?.(event.reason);
      void client
        .cancelQueries({
          predicate: (query) => query.queryKey[0] !== 'session',
        })
        .then(() => {
          client.removeQueries({
            predicate: (query) => query.queryKey[0] !== 'session',
          });
          client.setQueryData(['session'], (previous: object | undefined) => ({
            ...previous,
            preferences: undefined,
            ...event.session,
            authenticated: false,
          }));
        });
      return;
    }
    if (
      event.type === 'mutation' ||
      event.type === 'catalog-mutation' ||
      event.type === 'stories-mutation'
    ) {
      if (event.type === 'stories-mutation')
        lastStoriesMutation = Math.max(lastStoriesMutation, event.requestId);
      invalidate(
        event.type === 'catalog-mutation'
          ? (query) => analytical(query) && decorated(query)
          : event.type === 'stories-mutation'
            ? (query) => analytical(query) && storiesDependent(query)
            : analytical,
      );
      void client.invalidateQueries(
        { queryKey: ['analytics-revision'] },
        { cancelRefetch: false },
      );
      return;
    }
    const url = new URL(event.path, 'http://local');
    const timezone = url.searchParams.get('timezone') || 'UTC';
    if (url.pathname === '/api/analytics/revision' && isRevision(event.body)) {
      if (event.requestId < lastRevisionRequest) return;
      lastRevisionRequest = event.requestId;
      const next: AnalyticsRevision = {
        ...event.body,
        stories_revision:
          event.body.stories_revision ?? known?.stories_revision ?? 0,
      };
      const knownStories = known?.stories_revision ?? 0;
      const nextStories = next.stories_revision ?? 0;
      if (
        known &&
        next.instance === known.instance &&
        (next.revision < known.revision ||
          next.catalog_revision < known.catalog_revision ||
          nextStories < knownStories)
      )
        return;
      const archiveChanged =
        known &&
        (next.instance !== known.instance ||
          next.version !== known.version ||
          next.revision !== known.revision);
      const catalogChanged =
        known && next.catalog_revision !== known.catalog_revision;
      const storiesChanged = known && nextStories !== knownStories;
      const dayChanged = days.has(timezone) && days.get(timezone) !== next.day;
      known = next;
      days.set(timezone, next.day);
      if (archiveChanged) invalidate();
      else if (catalogChanged || storiesChanged || dayChanged)
        invalidate(
          (query) =>
            analytical(query) &&
            ((!!catalogChanged && decorated(query)) ||
              (!!storiesChanged && storiesDependent(query)) ||
              (!!dayChanged && usesClock(query, timezone))),
        );
      return;
    }
    const instance = event.headers.get('X-Analytics-Instance');
    if (!instance) return;
    const revision = Number(event.headers.get('X-Analytics-Revision'));
    const catalogHeader = event.headers.get('X-Analytics-Catalog-Revision');
    const catalog = catalogHeader === null ? null : Number(catalogHeader);
    const storiesHeader = event.headers.get('X-Analytics-Stories-Revision');
    const stories = storiesHeader === null ? null : Number(storiesHeader);
    const storiesResponse = stories !== null || storiesPaths.has(url.pathname);
    const version = event.headers.get('X-Analytics-Version') || '';
    const day = event.headers.get('X-Analytics-Day') || '';
    const knownStories = known?.stories_revision ?? 0;
    if (
      (storiesResponse && event.requestId < lastStoriesMutation) ||
      (known &&
        (known.instance !== instance ||
          known.version !== version ||
          revision < known.revision ||
          (catalog !== null && catalog < known.catalog_revision) ||
          (stories !== null && stories < knownStories) ||
          (day && days.has(timezone) && day < days.get(timezone)!)))
    )
      stale();
    if (known) {
      if (revision > known.revision) invalidate();
      else {
        const catalogAdvanced =
          catalog !== null && catalog > known.catalog_revision;
        const storiesAdvanced = stories !== null && stories > knownStories;
        if (catalogAdvanced || storiesAdvanced)
          invalidate(
            (query) =>
              analytical(query) &&
              ((catalogAdvanced && decorated(query)) ||
                (storiesAdvanced && storiesDependent(query))),
          );
      }
    }
    known = {
      revision,
      catalog_revision: catalog ?? known?.catalog_revision ?? 0,
      stories_revision: stories ?? known?.stories_revision ?? 0,
      instance,
      version,
      day,
    };
    if (day) days.set(timezone, day);
    if (event.body && typeof event.body === 'object') {
      sizes.set(
        event.body,
        Number(event.headers.get('X-Analytics-Bytes')) || 0,
      );
      clocks.set(event.body, day ? timezone : '');
    }
  });
  let pruning = false;
  const stopCache = client.getQueryCache().subscribe((event) => {
    if (pruning || !analytical(event.query)) return;
    pruning = true;
    later(() => {
      const inactive = client
        .getQueryCache()
        .findAll({
          predicate: (query) =>
            analytical(query) && query.getObserversCount() === 0,
        })
        .sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt);
      const size = (query: Query) =>
        query.state.data && typeof query.state.data === 'object'
          ? (sizes.get(query.state.data) ?? 0)
          : 0;
      let bytes = inactive.reduce((sum, query) => sum + size(query), 0);
      for (const query of inactive) {
        if (bytes <= inactiveBytes) break;
        bytes -= size(query);
        client.removeQueries({ queryKey: query.queryKey, exact: true });
      }
      pruning = false;
    });
  });
  return () => {
    stopApi();
    stopCache();
    for (const timer of timers) clearTimeout(timer);
  };
}

export function useAnalyticsFreshness(
  authenticated: boolean,
  timezone: string,
  onSessionLost?: (reason?: SessionEndReason) => void,
) {
  const client = useQueryClient();
  const handleSessionLost = useEffectEvent((reason?: SessionEndReason) => {
    onSessionLost?.(reason);
  });
  useEffect(
    () =>
      installAnalyticsFreshness(client, undefined, (reason) => {
        handleSessionLost(reason);
      }),
    [client],
  );
  const revision = useQuery({
    queryKey: ['analytics-revision', timezone],
    queryFn: () =>
      api<AnalyticsRevision>(
        '/api/analytics/revision?' + new URLSearchParams({ timezone }),
      ),
    enabled: authenticated,
    staleTime: 0,
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  useEffect(() => {
    if (revision.isError)
      void client.invalidateQueries({
        predicate: analytical,
        refetchType: 'none',
      });
  }, [client, revision.isError]);
  return revision;
}
