// First on purpose: it fixes the cascade-layer order before any other CSS.
import './styles/layers.css';
import './styles/tokens.css';
import './styles/base.css';
import './components/ui/styles';
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { createQueryClient, type HomeBootstrap } from './home-bootstrap';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import './shell.css';
import './components/motion/motion.css';

const root = document.getElementById('root')!;
// The kit gallery, in development only: the production build replaces DEV
// with false and drops this branch, and its chunk with it.
if (
  import.meta.env.DEV &&
  new URLSearchParams(location.search).get('kit') === 'gallery'
) {
  void import('./dev/kit-gallery/KitGallery').then(({ KitGallery }) =>
    createRoot(root).render(
      <StrictMode>
        <KitGallery />
      </StrictMode>,
    ),
  );
} else {
  const data = document.getElementById('home-bootstrap');
  if (data) {
    const initial: HomeBootstrap = JSON.parse(data.textContent!);
    data.remove();
    const client = createQueryClient(initial);
    const { timezone } = initial;
    void import('./components/home/Home').then(({ Home }) => {
      hydrateRoot(
        root,
        <StrictMode>
          <QueryClientProvider client={client}>
            <App initialHome={Home} initialTimezone={timezone} />
          </QueryClientProvider>
        </StrictMode>,
      );
    });
  } else {
    createRoot(root).render(
      <StrictMode>
        <QueryClientProvider client={createQueryClient()}>
          <App />
        </QueryClientProvider>
      </StrictMode>,
    );
  }
}
