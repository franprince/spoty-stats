import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { RankingKind } from '../../shared/rankings';
import { api } from '../../api';

export const pageSize = 50;
export const searchDelayMs = 250;

export interface RankingQueryPage {
  kind: RankingKind;
  total: number;
  offset: number;
}

const readUrlSearch = () =>
  typeof window === 'undefined'
    ? ''
    : (new URLSearchParams(window.location.search).get('search') ?? '');

export function useRankingQuery<T extends RankingQueryPage>(
  kind: RankingKind,
  query: string,
  shouldFetch: (params: { offset: number; term: string }) => boolean = () =>
    true,
) {
  const [search, setSearch] = useState(() => readUrlSearch());
  // The search the server was last asked for; typing settles before it changes.
  const [term, setTerm] = useState(() => readUrlSearch().trim());
  // A page belongs to the ranking it was opened in; another kind or filter starts over.
  const [page, setPage] = useState({ kind, offset: 0 });
  const [lastQuery, setLastQuery] = useState(query);
  if (query !== lastQuery) {
    setLastQuery(query);
    setPage({ kind, offset: 0 });
  }
  const offset = page.kind === kind ? page.offset : 0;
  const setOffset = (next: number) => setPage({ kind, offset: next });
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
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const current = (params.get('search') ?? '').trim();
    if (term === current) return;
    if (term) params.set('search', term);
    else params.delete('search');
    const nextSearch = params.toString();
    const nextUrl = nextSearch ? '?' + nextSearch : window.location.pathname;
    window.history.replaceState(null, '', nextUrl);
  }, [term]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = () => {
      const next = readUrlSearch();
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
    queryKey: ['rankings', query, kind, offset, term],
    queryFn: ({ signal }) =>
      api<T>(
        `/api/rankings?${query}&` +
          new URLSearchParams({
            kind,
            offset: String(offset),
            limit: String(pageSize),
            search: term,
          }),
        { signal },
      ),
    enabled: shouldFetch({ offset, term }),
    // Keep the previous page of the same ranking visible while the next loads.
    placeholderData: (previous) =>
      previous?.kind === kind ? previous : undefined,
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
