import { useState } from 'react';

/**
 * Picture loading in two steps. A srcset offers every size Spotify serves,
 * inferred from the saved URL; if the size the browser picked fails, the
 * saved URL is tried on its own before the frame falls back to its empty
 * state, so a wrong guess never costs a picture that would have loaded.
 */
export function useImageFallback(key: string | null | undefined) {
  const [bare, setBare] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  return {
    /** Load the saved URL alone, without the inferred sizes. */
    bare: !!key && bare === key,
    failed: !!key && failed === key,
    onError(hadSrcSet: boolean) {
      if (!key) return;
      if (hadSrcSet && bare !== key) setBare(key);
      else setFailed(key);
    },
  };
}
