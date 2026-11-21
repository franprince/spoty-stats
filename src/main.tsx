// First on purpose: it fixes the cascade-layer order before any other CSS.
import './styles/layers.css';
import './styles/tokens.css';
import './components/ui/styles';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import './index.css';
import './music-stats.css';
import './shell.css';
import './poster-ui.css';
import './components/motion/motion.css';

const root = createRoot(document.getElementById('root')!);
// The kit gallery, in development only: the production build replaces DEV
// with false and drops this branch, and its chunk with it.
if (
  import.meta.env.DEV &&
  new URLSearchParams(location.search).get('kit') === 'gallery'
) {
  void import('./dev/kit-gallery/KitGallery').then(({ KitGallery }) =>
    root.render(
      <StrictMode>
        <KitGallery />
      </StrictMode>,
    ),
  );
} else {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: 1, staleTime: 30000 } },
  });
  root.render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
}
