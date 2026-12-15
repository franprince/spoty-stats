import { QueryClient } from '@tanstack/react-query';
import { defaultFilters, filterQuery } from '../../home-bootstrap';
import type { PublicHomeBootstrap } from '../../shared/public-page';

export function createPublicClient(initial: PublicHomeBootstrap) {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: Infinity,
        gcTime: Infinity,
        retry: false,
        queryFn: () => {
          throw new Error('The public page makes no requests.');
        },
      },
    },
  });
  client.setQueryData(
    ['home-timeline', filterQuery(defaultFilters(initial.timezone))],
    { ...initial.timeline, revision: '' },
  );
  return client;
}
