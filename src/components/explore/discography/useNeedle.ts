import { useCallback, useEffect, useRef, useState } from 'react';
import { useMotionPreference } from '../../motion/motion-preference';

/** The record drops and the arm swings on before the needle reaches groove 1. */
export const DROP_MS = 1200;
/** A whole record plays in 260ms a month, between 2.6 and 9 seconds. */
export const runMs = (count: number) =>
  Math.max(2600, Math.min(9000, count * 260));

type Needle = { record: string | null; index: number; running: boolean };
const REST: Needle = { record: null, index: -1, running: false };

/**
 * The needle's run across one record, a groove (month) at a time. `play`
 * starts a record from its first groove, stopping any other run; `lift` ends
 * the run. `index` is the groove under the needle, −1 before the first and
 * after the last. Under reduced motion nothing runs, and a run in progress
 * reads as stopped. Unmounting clears every timer.
 */
export function useNeedle() {
  const { reducedMotion } = useMotionPreference();
  const [needle, setNeedle] = useState<Needle>(REST);
  const timers = useRef<number[]>([]);
  const clear = useCallback(() => {
    for (const timer of timers.current) window.clearTimeout(timer);
    timers.current = [];
  }, []);
  useEffect(() => clear, [clear]);
  const play = useCallback(
    (record: string, count: number) => {
      clear();
      if (reducedMotion || count < 1) {
        setNeedle(REST);
        return;
      }
      setNeedle({ record, index: -1, running: true });
      const at = (delay: number, next: Needle) =>
        timers.current.push(window.setTimeout(() => setNeedle(next), delay));
      const step = runMs(count) / count;
      for (let k = 0; k < count; k++)
        at(DROP_MS + k * step, { record, index: k, running: true });
      at(DROP_MS + count * step, { record, index: -1, running: false });
    },
    [clear, reducedMotion],
  );
  const lift = useCallback(() => {
    clear();
    setNeedle(REST);
  }, [clear]);
  const running = needle.running && !reducedMotion;
  return {
    record: running ? needle.record : null,
    index: running ? needle.index : -1,
    running,
    play,
    lift,
  };
}
