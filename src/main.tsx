import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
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
  }
}

const initialToken = window.__INITIAL_TOKEN__ || null;

ReactDOM.hydrateRoot(
  document.getElementById('root')!,
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App initialToken={initialToken} />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
)
