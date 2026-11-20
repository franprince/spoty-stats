import { useEffect, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useMotionPreference } from './useStoryPlayback';

/** Every moment animation (1200ms plus at most 800ms of stagger) ends within this. */
export const MOMENT_MS = 2000;

export type Moment = {
  state: 'play' | 'still';
  replay: () => void;
  canReplay: boolean;
};

const keyFor = (id: string) => `spotystats-moment:${id}`;

function seen(id: string) {
  try {
    return sessionStorage.getItem(keyFor(id)) === '1';
  } catch {
    return false;
  }
}

export function useMoment(
  id: string,
  root: RefObject<HTMLElement | null>,
  ready = true,
): Moment {
  const { reducedMotion } = useMotionPreference();
  const [state, setState] = useState<'play' | 'still'>(() =>
    seen(id) ? 'still' : 'play',
  );
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (!ready || state !== 'play') return;
    try {
      sessionStorage.setItem(keyFor(id), '1');
    } catch {
      /* Storage may be unavailable; the moment just plays again next visit. */
    }
    const timer = setTimeout(() => setState('still'), MOMENT_MS);
    return () => clearTimeout(timer);
  }, [id, ready, state, run]);

  const replay = () => {
    flushSync(() => setState('still'));
    // Force a style flush so the CSS animations restart from their first frame.
    root.current?.getBoundingClientRect();
    setState('play');
    setRun((count) => count + 1);
  };

  return {
    state: reducedMotion ? 'still' : state,
    replay,
    canReplay: !reducedMotion,
  };
}
