import React from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { dehydrate, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';

export async function render(url: string, token: string | null, baseUrl: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60 * 1000,
      },
    },
  });

  if (token) {
    try {
      // Prefetch profile - using absolute URL for server-side fetch
      const profileUrl = `${baseUrl}/api/spotify/me`;
      await queryClient.prefetchQuery({
        queryKey: ['profile', token],
        queryFn: async () => {
          const res = await fetch(profileUrl, {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (!res.ok) throw new Error('Failed to fetch profile on server');
          return res.json();
        },
      });

      // Prefetch historical stats if we're on a page that needs it or just always
      const statsUrl = `${baseUrl}/api/stats`;
      await queryClient.prefetchQuery({
        queryKey: ['historical-stats', token],
        queryFn: async () => {
          const res = await fetch(statsUrl, {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (!res.ok) throw new Error('Failed to fetch stats on server');
          return res.json();
        },
      });
    } catch (error) {
      console.error('Prefetch error:', error);
    }
  }

  const html = renderToString(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <StaticRouter location={url}>
          <App initialToken={token} />
        </StaticRouter>
      </QueryClientProvider>
    </React.StrictMode>
  );

  return { 
    html,
    dehydratedState: dehydrate(queryClient)
  };
}
