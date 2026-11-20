import { createElement, useEffect, useState } from 'react';
import type { NamesLoader, TimelineNames } from './names-types';

/**
 * Life chapters and era names for the timeline. Their code and their two small
 * requests start only once the timeline has answered; until they arrive, or if
 * they never do, `names` stays null and Home renders as it always did.
 */
export function useTimelineNames(ready: boolean) {
  const [Loader, setLoader] = useState<NamesLoader | null>(null);
  const [names, setNames] = useState<TimelineNames | null>(null);
  useEffect(() => {
    if (!ready) return;
    let current = true;
    import('./TimelineNames').then(
      (module) => {
        if (current) setLoader(() => module.TimelineNamesLoader);
      },
      // A chunk that cannot be fetched only costs the chapters and era names.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [ready]);
  return {
    names,
    loader: Loader ? createElement(Loader, { onChange: setNames }) : null,
  };
}
