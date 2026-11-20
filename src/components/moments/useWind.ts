import { useCallback, useEffect, useRef, useState } from 'react';
import type { Reels } from '../motion/TapeDeck';
import { useMotionPreference } from '../motion/motion-preference';
import { WIND_STEP_MS } from './time-machine';

type Wind = {
  /** The year under the head: the counter's year. */
  shown: number;
  /** -1 rewinding, 1 winding forward, 0 at rest. */
  dir: -1 | 0 | 1;
  /** The last year the tape came to rest on. */
  settled: number;
  /** Where the tape is headed: the year asked for last. */
  goal: number;
};

const sign = (n: number) => (n < 0 ? -1 : n > 0 ? 1 : 0) as -1 | 0 | 1;

/**
 * A tape that winds a year at a time toward the year asked for, as a deck's
 * counter does. `goTo` starts a wind from where the tape is, or `from` a
 * given year after a `lead` (the rewind's lead-in on today); every step takes
 * `step` ms, and the tape rests one step after it arrives. A new `goTo`
 * takes over from wherever the tape is. Under reduced motion (the system's
 * or the app's) the tape jumps there. The hook owns its one timer and clears
 * it on unmount.
 */
export function useWind(initial: number) {
  const { reducedMotion } = useMotionPreference();
  const [wind, setWind] = useState<Wind>({
    shown: initial,
    dir: 0,
    settled: initial,
    goal: initial,
  });
  const at = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const stop = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
  }, []);
  useEffect(() => stop, [stop]);

  const goTo = useCallback(
    (
      year: number,
      {
        from,
        step = WIND_STEP_MS,
        lead,
      }: { from?: number; step?: number; lead?: number } = {},
    ) => {
      stop();
      if (from !== undefined) at.current = from;
      if (reducedMotion || at.current === year) {
        at.current = year;
        setWind({ shown: year, dir: 0, settled: year, goal: year });
        return;
      }
      const start = at.current;
      setWind((w) => ({
        ...w,
        shown: start,
        dir: sign(year - start),
        goal: year,
      }));
      // One year per step; the tape rests a step after it arrives.
      const tick = () => {
        if (at.current === year) {
          timer.current = undefined;
          setWind({ shown: year, dir: 0, settled: year, goal: year });
          return;
        }
        const dir = sign(year - at.current);
        const shown = (at.current += dir);
        setWind((w) => ({ ...w, shown, dir }));
        timer.current = setTimeout(tick, step);
      };
      timer.current = setTimeout(tick, lead ?? step);
    },
    [reducedMotion, stop],
  );

  const reels: Reels =
    wind.dir < 0 ? 'rewind' : wind.dir > 0 ? 'wind' : 'still';
  return { ...wind, reels, goTo };
}
