import { createContext, useContext } from 'react';
import type { PublicHomeBootstrap } from './shared/public-page';

export const ReadOnlyContext = createContext<
  PublicHomeBootstrap['frames'] | null
>(null);
export const useReadOnly = () => useContext(ReadOnlyContext);
