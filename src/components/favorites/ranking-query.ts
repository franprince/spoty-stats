import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  isRankingSort,
  type RankingKind,
  type RankingSort,
} from '../../shared/rankings';
import { api } from '../../api';
import { GATEWAY_RETRY_DELAY, retryGateway } from '../../lib/gateway-retry';
import { readUrlParam, writeUrlParam } from '../../navigation';

export const pageSize = 50;
export const searchDelayMs = 250;
export const rankingsRecoveryLabel =
  'Rankings are taking longer than expected. Retrying the same selection…';

export interface RankingQueryPage {
  kind: RankingKind;
  total: number;
  offset: number;
}

export function readRankingSort(): RankingSort {
  const raw = readUrlParam('sort', { trim: true });
  return isRankingSort(raw) ? raw : 'events';
}

export function useRankingSort() {
  const [sort, setSortState] = useState<RankingSort>(readRankingSort);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = () => setSortState(readRankingSort());
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  const setSort = useCallback((next: RankingSort) => {
    setSortState(next);
    writeUrlParam(
      'sort',
      next === 'measured_time' ? 'measured_time' : '',
      'push',
    );
  }, []);

  return [sort, setSort] as const;
}

export function rankingPageQueryKey(
  query: string,
  kind: RankingKind,
  sort: RankingSort,
  offset: number,
  term: string,
) {
  return ['rankings', query, kind, sort, offset, term] as const;
}

export function fetchRankingPage<T extends RankingQueryPage>(
  query: string,
  kind: RankingKind,
  sort: RankingSort,
  offset: number,
  term: string,
  signal?: AbortSignal,
) {
  const params = new URLSearchParams({
    kind,
    offset: String(offset),
    limit: String(pageSize),
    search: term,
  });
  if (sort !== 'events') params.set('sort', sort);
  return api<T>(`/api/rankings?${query}&${params}`, { signal });
}

export const rankingPageQueryOptions = <T extends RankingQueryPage>(
  query: string,
  kind: RankingKind,
  sort: RankingSort,
  offset: number,
  term: string,
) =>
  queryOptions({
    queryKey: rankingPageQueryKey(query, kind, sort, offset, term),
    queryFn: ({ signal }) =>
      fetchRankingPage<T>(query, kind, sort, offset, term, signal),
    retry: retryGateway,
    retryDelay: GATEWAY_RETRY_DELAY,
  });

type RankingPeriod = { from: string | null; to: string | null };

/** Reads the resolved period from the most recent current rankings page for this query without extra requests. */
export function useRankingPeriod(query: string, enabled: boolean) {
  const cache = useQueryClient().getQueryCache();
  const read = useCallback(() => {
    if (!enabled) return undefined;
    let best: { p?: RankingPeriod; r: number; t: number } = { r: -1, t: -1 };
    for (const e of cache.findAll({ queryKey: ['rankings', query] })) {
      const p = (e.state.data as { period?: RankingPeriod })?.period;
      const active = e.isActive();
      const valid = !e.state.isInvalidated;
      if (!p || (!active && !valid)) continue;
      const r = active ? (valid ? 2 : 1) : 0;
      const t = e.state.dataUpdatedAt;
      if (r > best.r || (r === best.r && t >= best.t)) best = { p, r, t };
    }
    return best.p;
  }, [cache, enabled, query]);
  const subscribe = useCallback(
    (fn: () => void) => (enabled ? cache.subscribe(fn) : () => {}),
    [cache, enabled],
  );
  return useSyncExternalStore(subscribe, read, read);
}

export function useRankingQuery<T extends RankingQueryPage>(
  kind: RankingKind,
  query: string,
  shouldFetch: (params: {
    offset: number;
    term: string;
    sort: RankingSort;
  }) => boolean = () => true,
  sort: RankingSort = 'events',
) {
  const [search, setSearch] = useState(() => readUrlParam('search'));
  // The search the server was last asked for; typing settles before it changes.
  const [term, setTerm] = useState(() =>
    readUrlParam('search', { trim: true }),
  );
  // A page belongs to the ranking it was opened in; another kind, sort or filter starts over.
  const [page, setPage] = useState({ kind, sort, offset: 0 });
  const [lastQuery, setLastQuery] = useState(query);
  if (query !== lastQuery || page.kind !== kind || page.sort !== sort) {
    if (query !== lastQuery) setLastQuery(query);
    setPage({ kind, sort, offset: 0 });
  }
  const offset = page.kind === kind && page.sort === sort ? page.offset : 0;
  const setOffset = (next: number) => setPage({ kind, sort, offset: next });
  const tableRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const next = search.trim();
    if (next === term) return;
    const timer = setTimeout(() => {
      setTerm(next);
      setPage((current) => ({ ...current, offset: 0 }));
    }, searchDelayMs);
    return () => clearTimeout(timer);
  }, [search, term]);

  useEffect(() => {
    writeUrlParam('search', term, 'replace');
  }, [term]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = () => {
      const next = readUrlParam('search');
      setSearch(next);
      setTerm(next.trim());
      setPage((current) =>
        current.offset === 0 ? current : { ...current, offset: 0 },
      );
    };
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  const rankings = useQuery({
    ...rankingPageQueryOptions<T>(query, kind, sort, offset, term),
    enabled: shouldFetch({ offset, term, sort }),
    // Keep the previous page of the same filter, ranking, and sort visible while paging or searching.
    placeholderData: (previous, previousQuery) => {
      if (!previous || !previousQuery) return undefined;
      const [, previousFilterQuery, previousKind, previousSort] =
        previousQuery.queryKey;
      return previousFilterQuery === query &&
        previous.kind === kind &&
        previousKind === kind &&
        previousSort === sort
        ? previous
        : undefined;
    },
  });

  const loaded = rankings.isPlaceholderData ? undefined : rankings.data;
  // The list can shrink under a later page; step back to its last page.
  if (
    loaded &&
    loaded.offset === offset &&
    offset > 0 &&
    offset >= loaded.total
  ) {
    setOffset(Math.floor(Math.max(0, loaded.total - 1) / pageSize) * pageSize);
  }

  const onSearchChange = (value: string) => {
    setSearch(value);
    // Clearing the search restores the full list without a pause.
    if (!value.trim()) {
      setTerm('');
      setOffset(0);
    }
  };

  const go = (next: number) => {
    setOffset(next);
    tableRef.current?.scrollIntoView?.({ block: 'start' });
  };

  return {
    search,
    term,
    offset,
    onSearchChange,
    rankings,
    loaded,
    tableRef,
    go,
  };
}
