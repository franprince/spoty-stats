import { useEffect, useState } from 'react';
import {
  keepPreviousData,
  useQuery,
  type QueryKey,
} from '@tanstack/react-query';
import { api } from './api';

export const searchDelayMs = 250;

/**
 * Debounces non-empty string input by `delayMs` while resetting immediately
 * when the value is cleared (empty or whitespace-only).
 */
export function useDebouncedValue(
  value: string,
  delayMs = searchDelayMs,
): string {
  const [debounced, setDebounced] = useState(value);
  const cleared = value.trim() === '';
  if (cleared && debounced !== '') setDebounced('');

  useEffect(() => {
    if (cleared || value === debounced) return;
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, debounced, delayMs, cleared]);

  return cleared ? '' : debounced;
}

/**
 * Queries an API endpoint while keeping previous results mounted during
 * parameter changes and forwarding TanStack Query's AbortSignal to `api()`.
 */
export function useRetainedQuery<T>({
  queryKey,
  path,
  enabled = true,
}: {
  queryKey: QueryKey;
  path: string;
  enabled?: boolean;
}) {
  return useQuery<T>({
    queryKey,
    queryFn: ({ signal }) => api<T>(path, { signal }),
    placeholderData: keepPreviousData,
    enabled,
  });
}
