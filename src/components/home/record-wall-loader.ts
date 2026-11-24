import { useEffect, useState } from 'react';
import type { RecordWall } from './RecordWall';

/**
 * The record wall's code, its own chunk, fetched once Home has its first
 * answer so it never holds back the deck. Until it arrives, or if it never
 * does, this is null and Home renders as it always did.
 */
export function useRecordWall(ready: boolean) {
  const [Wall, setWall] = useState<typeof RecordWall | null>(null);
  useEffect(() => {
    if (!ready) return;
    let current = true;
    import('./RecordWall').then(
      (module) => {
        if (current) setWall(() => module.RecordWall);
      },
      // A chunk that cannot be fetched only costs the wall.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [ready]);
  return Wall;
}
