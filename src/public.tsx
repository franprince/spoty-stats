import './styles/layers.css';
import './styles/tokens.css';
import './styles/base.css';
import './components/ui/styles';
import { StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { PublicHome } from './components/public/PublicHome';
import { createPublicClient } from './components/public/public-client';
import type { PublicHomeBootstrap } from './shared/public-page';
import './shell.css';
import './components/motion/motion.css';

const data = document.getElementById('public-home')!;
const initial: PublicHomeBootstrap = JSON.parse(data.textContent!);
data.remove();
hydrateRoot(
  document.getElementById('root')!,
  <StrictMode>
    <QueryClientProvider client={createPublicClient(initial)}>
      <PublicHome initial={initial} />
    </QueryClientProvider>
  </StrictMode>,
);
