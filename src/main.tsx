// First on purpose: it fixes the cascade-layer order before any other CSS.
import './styles/layers.css';
import './styles/tokens.css';
import './styles/base.css';
import './components/ui/styles';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { mountMainApp } from './bootstrap';
import { installChunkRecovery } from './lib/lazy-recovery';
import './shell.css';
import './components/motion/motion.css';

installChunkRecovery();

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
  void mountMainApp(root);
}
