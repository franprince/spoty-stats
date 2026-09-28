import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

const preferenceKey = 'spotystats-reduced-motion';
const preferenceEvent = 'spotystats-motion-change';
const systemQuery = '(prefers-reduced-motion: reduce)';
const readPreference = () => {
  try {
    return localStorage.getItem(preferenceKey) === 'true';
  } catch {
    return false;
  }
};
const subscribe = (notify: () => void) => {
  const media = window.matchMedia?.(systemQuery);
  media?.addEventListener('change', notify);
  window.addEventListener(preferenceEvent, notify);
  window.addEventListener('storage', notify);
  return () => {
    media?.removeEventListener('change', notify);
    window.removeEventListener(preferenceEvent, notify);
    window.removeEventListener('storage', notify);
  };
};
export function useMotionPreference() {
  const appReduced = useSyncExternalStore(
    subscribe,
    readPreference,
    () => false,
  );
  const reducedMotion = useSyncExternalStore(
    subscribe,
    () => readPreference() || Boolean(window.matchMedia?.(systemQuery).matches),
    () => true,
  );
  const setAppReduced = (value: boolean) => {
    try {
      localStorage.setItem(preferenceKey, String(value));
    } catch {
      /* Storage may be unavailable. */
    }
    window.dispatchEvent(new Event(preferenceEvent));
  };
  return { appReduced, reducedMotion, setAppReduced };
}

export function useStoryPlayback({
  count,
  datasetKey,
  durationMs = 16000,
  active = true,
  preservePositionOnResize = false,
}: {
  count: number;
  datasetKey: string;
  durationMs?: number;
  active?: boolean;
  preservePositionOnResize?: boolean;
}) {
  const { reducedMotion } = useMotionPreference();
  const storyId = useId();
  const ref = useRef<HTMLElement>(null);
  const viewportObserver = useRef<IntersectionObserver | null>(null);
  const attach = useCallback((node: HTMLElement | null) => {
    if (ref.current) viewportObserver.current?.unobserve(ref.current);
    ref.current = node;
    if (node) viewportObserver.current?.observe(node);
  }, []);
  const visible = useRef(true);
  // Fractional time stays outside React; large stories render only at checkpoints.
  const cursor = useRef({ key: datasetKey, count, position: 0 });
  const [state, setState] = useState({
    key: datasetKey,
    count,
    position: 0,
    playing: false,
  });
  if (state.key !== datasetKey || state.count !== count) {
    setState({
      key: datasetKey,
      count,
      position:
        preservePositionOnResize && state.key === datasetKey
          ? Math.min(Math.max(0, count - 1), state.position)
          : 0,
      playing: false,
    });
  }
  const position =
    state.key === datasetKey
      ? Math.min(Math.max(0, count - 1), state.position)
      : 0;
  const playing =
    state.playing &&
    state.key === datasetKey &&
    active &&
    !reducedMotion &&
    count > 1;
  const pause = useCallback(
    () => setState((s) => (s.playing ? { ...s, playing: false } : s)),
    [],
  );
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) pause();
    };
    const onOtherStory = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== storyId) pause();
    };
    window.addEventListener('spotystats-story-start', onOtherStory);
    document.addEventListener('visibilitychange', onVisibility);
    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            visible.current = entries.some((entry) => entry.isIntersecting);
            if (!visible.current) pause();
          })
        : null;
    viewportObserver.current = observer;
    if (ref.current) observer?.observe(ref.current);
    return () => {
      observer?.disconnect();
      viewportObserver.current = null;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('spotystats-story-start', onOtherStory);
    };
  }, [pause, storyId]);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last: number | null = null;
    let committedIndex = Math.floor(cursor.current.position);
    const tick = (now: number) => {
      if (document.hidden || !visible.current) {
        pause();
        return;
      }
      const elapsed = last === null ? 0 : Math.min(now - last, 100);
      last = now;
      const next = Math.min(
        count - 1,
        cursor.current.position +
          (elapsed / Math.max(1, durationMs)) * (count - 1),
      );
      cursor.current = { key: datasetKey, count, position: next };
      const nextIndex = Math.floor(next);
      if (nextIndex !== committedIndex) {
        committedIndex = nextIndex;
        setState({
          key: datasetKey,
          count,
          position: nextIndex,
          playing: next < count - 1,
        });
      }
      if (next >= count - 1) return;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, count, durationMs, datasetKey, pause]);
  // Cancel, rather than resume, when a mounted panel is disabled or motion changes.
  if (state.playing && (!active || reducedMotion))
    setState({ ...state, playing: false });
  const seek = (index: number) => {
    const next = Math.max(0, Math.min(count - 1, Math.floor(index)));
    cursor.current = { key: datasetKey, count, position: next };
    setState({ key: datasetKey, count, position: next, playing: false });
  };
  const start = (restart: boolean) => {
    if (
      reducedMotion ||
      !active ||
      count < 2 ||
      document.hidden ||
      !visible.current
    )
      return;
    if (restart || position >= count - 1) {
      cursor.current = { key: datasetKey, count, position: 0 };
    } else if (
      cursor.current.key !== datasetKey ||
      cursor.current.count !== count
    ) {
      cursor.current = { key: datasetKey, count, position };
    }
    window.dispatchEvent(
      new CustomEvent('spotystats-story-start', { detail: storyId }),
    );
    setState({
      key: datasetKey,
      count,
      position: Math.floor(cursor.current.position),
      playing: true,
    });
  };
  return {
    attachRef: attach,
    index: Math.floor(position),
    progress: count > 1 ? position / (count - 1) : 0,
    playing,
    reducedMotion,
    count,
    play: () => start(false),
    replay: () => start(true),
    pause,
    seek,
  };
}
export type StoryPlayback = Omit<
  ReturnType<typeof useStoryPlayback>,
  'attachRef'
>;
