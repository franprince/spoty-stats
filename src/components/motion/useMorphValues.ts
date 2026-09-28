import { useEffect, useRef, useState } from 'react';

/** Match positions by hour; never interpolate labels or selected identity. */
export function useMorphValues(
  target: number[],
  reducedMotion: boolean,
  durationMs = 450,
) {
  const key = target.join(',');
  const [values, setValues] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    const next = key.split(',').map(Number);
    const from = current.current;
    let start: number | undefined;
    let frame: number;
    const update = (now: number) => {
      start ??= now;
      const t =
        reducedMotion || document.hidden
          ? 1
          : Math.min(1, (now - start) / durationMs);
      const ease = 1 - (1 - t) ** 3;
      const result = next.map(
        (n, i) => (from[i] ?? n) + (n - (from[i] ?? n)) * ease,
      );
      current.current = result;
      setValues(result);
      if (t < 1) frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [key, reducedMotion, durationMs]);
  return reducedMotion ? target : values;
}
