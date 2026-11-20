import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { useMotionPreference } from './motion-preference';

/**
 * Every moment animation ends within this: its duration plus its delay is at
 * most 2000ms. A part animates for at most `--motion-moment` (1200ms), and a
 * stagger is capped at 800ms, as `min(var(--i) * step, 800ms)`, so the last
 * tile of a long row ends on time.
 */
export const MOMENT_MS = 2000;

export type Moment = {
  state: 'play' | 'still';
  replay: () => void;
  canReplay: boolean;
};

/**
 * Where a moment remembers that it played: `'session'` (the default) plays it
 * once per browser session, `'local'` once on this device until storage is
 * cleared.
 */
export type MomentScope = 'session' | 'local';

const keyFor = (id: string) => `spotystats-moment:${id}`;

// Moments that played while storage refused to remember them, so a remount in
// the same page load (a new period, say) still opens finished.
const playedInMemory = new Set<string>();
const memoryKey = (id: string, scope: MomentScope) => `${scope}:${keyFor(id)}`;
const storage = (scope: MomentScope) =>
  scope === 'local' ? localStorage : sessionStorage;

function seen(id: string, scope: MomentScope) {
  if (playedInMemory.has(memoryKey(id, scope))) return true;
  try {
    return storage(scope).getItem(keyFor(id)) === '1';
  } catch {
    return false;
  }
}

function markSeen(id: string, scope: MomentScope) {
  try {
    storage(scope).setItem(keyFor(id), '1');
  } catch {
    playedInMemory.add(memoryKey(id, scope));
  }
}

type Run = {
  id: string;
  scope: MomentScope;
  state: 'play' | 'still';
  count: number;
};
const fresh = (id: string, scope: MomentScope): Run => ({
  id,
  scope,
  state: seen(id, scope) ? 'still' : 'play',
  count: 0,
});

/**
 * A page's one moment: `state` is `'play'` the first time the page is seen
 * with motion on (per `scope`) and `'still'` after `MOMENT_MS`, on later
 * visits, and always under reduced motion. The page puts it on its root as
 * `data-moment={moment.state}`, and CSS under `[data-moment='play']` plays
 * the entrances. `replay` plays it again.
 *
 * Rules for every moment:
 * - Never animate the `[data-moment]` root itself; animate its descendants,
 *   so the reduced-motion guards (which stop descendants) cover everything.
 * - Gate the moment's markup on `ready`: pass `ready: false` until the
 *   animated parts are drawn, and render them only then, so the moment does
 *   not run out before anything is on screen.
 * - Moment roots never nest. A dialog opened from a page portals out of the
 *   page's root, so it is never inside another moment.
 * - Entrances inside a `useInView` root wait until it is on screen: they are
 *   paused while it carries `data-offscreen`.
 * - Keep each animation's duration plus delay within `MOMENT_MS` (see it).
 *
 * A new `id` (or `scope`) while mounted starts over with that moment's own
 * state. When one playing moment gives way to another, the entrances restart
 * in place: the root passes through `'still'` for one style flush, so the page
 * need not remount it. Under reduced motion (the system's or the app's)
 * nothing is marked seen, so turning motion back on while mounted plays the
 * moment, and marks it then. When storage throws, played moments are
 * remembered in memory for the rest of the page load.
 *
 * `root` must be the element that carries `data-moment`: a restart and a
 * replay rewrite and flush that element, so a ref to anything else would
 * leave the entrances where they were.
 */
export function useMoment(
  id: string,
  root: RefObject<HTMLElement | null>,
  {
    ready = true,
    scope = 'session',
  }: { ready?: boolean; scope?: MomentScope } = {},
): Moment {
  const { reducedMotion } = useMotionPreference();
  const [run, setRun] = useState(() => fresh(id, scope));
  // A different moment: start over with its own state, during render.
  const current = run.id === id && run.scope === scope ? run : fresh(id, scope);
  if (current !== run) setRun(current);
  const { state, count } = current;

  useEffect(() => {
    if (!ready || state !== 'play' || reducedMotion) return;
    markSeen(id, scope);
    const timer = setTimeout(
      () =>
        setRun((r) =>
          r.id === id && r.scope === scope ? { ...r, state: 'still' } : r,
        ),
      MOMENT_MS,
    );
    return () => clearTimeout(timer);
  }, [id, scope, ready, state, count, reducedMotion]);

  const shown = reducedMotion ? 'still' : state;
  const last = useRef({ id, scope, shown });
  useLayoutEffect(() => {
    const before = last.current;
    last.current = { id, scope, shown };
    const changed = before.id !== id || before.scope !== scope;
    if (!changed || before.shown !== 'play' || shown !== 'play') return;
    // Play to play leaves the attribute as it was, so the entrances would not
    // restart: pass through 'still' for one style flush.
    const node = root.current;
    if (!node) return;
    node.setAttribute('data-moment', 'still');
    // Load-bearing: reading layout flushes style while the root is 'still'.
    // Without it the two writes coalesce into no change and nothing restarts.
    node.getBoundingClientRect();
    node.setAttribute('data-moment', 'play');
  }, [id, scope, shown, root]);

  const replay = () => {
    flushSync(() => setRun((r) => ({ ...r, state: 'still' })));
    // Force a style flush so the CSS animations restart from their first frame.
    root.current?.getBoundingClientRect();
    setRun((r) => ({ ...r, state: 'play', count: r.count + 1 }));
  };

  return {
    state: shown,
    replay,
    canReplay: !reducedMotion,
  };
}
