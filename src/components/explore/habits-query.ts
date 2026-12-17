import { queryOptions } from '@tanstack/react-query';
import { api } from '../../api';
import { GATEWAY_RETRY_DELAY, retryGateway } from '../../lib/gateway-retry';
import type { HabitsReport } from '../../shared/types';

/** Shared by Habits and the app's coverage banner, which shows its period. */
export function habitsQuery(query: string) {
  return queryOptions({
    queryKey: ['explore-habits', query],
    queryFn: ({ signal }) =>
      api<HabitsReport>('/api/explore/habits?' + query, { signal }),
    retry: retryGateway,
    retryDelay: GATEWAY_RETRY_DELAY,
  });
}
