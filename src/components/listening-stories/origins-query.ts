import { queryOptions } from '@tanstack/react-query';
import { api } from '../../api';
import type { ListeningStoriesOrigins } from '../../shared/listening-stories';

/** Shared by Origins and Stories, which starts it alongside the map's chunk. */
export function originsQuery(query: string) {
  return queryOptions({
    queryKey: ['listening-stories', query, 'origins'],
    queryFn: ({ signal }) =>
      api<ListeningStoriesOrigins>('/api/listening-stories/origins?' + query, {
        signal,
      }),
  });
}
