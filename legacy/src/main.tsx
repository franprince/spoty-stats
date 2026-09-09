import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider, HydrationBoundary } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import App from './App.tsx'
import './index.css'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5 * 60 * 1000, // 5 minutes
    },
  },
})

declare global {
  interface Window {
    __INITIAL_TOKEN__?: string | null;
    __REACT_QUERY_STATE__?: any;
  }
}

const initialToken = window.__INITIAL_TOKEN__ || null;
const dehydratedState = window.__REACT_QUERY_STATE__;

const AppContainer = () => (
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <HydrationBoundary state={dehydratedState}>
        <BrowserRouter>
          <App initialToken={initialToken} />
        </BrowserRouter>
      </HydrationBoundary>
    </QueryClientProvider>
  </React.StrictMode>
);

const rootElement = document.getElementById('root')!;
const isSSR = rootElement.hasChildNodes();

if (isSSR) {
  ReactDOM.hydrateRoot(rootElement, <AppContainer />);
} else {
  ReactDOM.createRoot(rootElement).render(<AppContainer />);
}
