import { useCallback, useEffect, useRef, useState } from 'react';
import { drum } from './countdown-sound';
import { ROLL_MS, stepMs } from './countdown-timing';

/**
 * Where a countdown stands: `'count'` while entries come up from the last one
 * to number two, `'roll'` for the drum roll, `'one'` once number one is in.
 */
export type CountdownPhase = 'count' | 'roll' | 'one';

export type CountdownState = {
  /** The index on the podium while counting; 0 in the roll and at the end. */
  at: number;
  phase: CountdownPhase;
  playing: boolean;
  /** Counts the times number one arrived with a drop, to replay its entrance. */
  reveal: number;
  /** Counts the plays, to key each play's entrances. */
  run: number;
};

export type Countdown = CountdownState & {
  /** Count down from the last entry; a list of one goes straight to the roll. */
  play(): void;
  /** End now on number one; with `drop` (the default) it drops in. */
  finish(drop?: boolean): void;
};

const FINISHED: CountdownState = {
  at: 0,
  phase: 'one',
  playing: false,
  reveal: 0,
  run: 0,
};

function advance(state: CountdownState): CountdownState {
  if (!state.playing) return state;
  if (state.phase === 'count')
    return state.at > 1
      ? { ...state, at: state.at - 1 }
      : { ...state, at: 0, phase: 'roll' };
  return {
    ...state,
    at: 0,
    phase: 'one',
    playing: false,
    reveal: state.reveal + 1,
  };
}

/**
 * The clock behind a `Countdown`: it starts finished, so a page opens on
 * number one, and `play` runs the reveal on its own timers (see
 * `countdown-timing.ts`), well past a moment's 2s. A page starts it when its
 * moment first plays and again on Replay. With `sound`, the drum roll plays
 * along. The clock owns no motion: under reduced motion the page simply
 * never calls `play`.
 */
export function useCountdown(
  length: number,
  { sound = false }: { sound?: boolean } = {},
): Countdown {
  const [state, setState] = useState<CountdownState>(FINISHED);

  // One timer for the step on screen, rescheduled whenever the step changes.
  useEffect(() => {
    if (!state.playing) return;
    const timer = setTimeout(
      () => setState(advance),
      state.phase === 'roll' ? ROLL_MS : stepMs(state.at),
    );
    return () => clearTimeout(timer);
  }, [state]);

  const heard = useRef(state);
  useEffect(() => {
    const before = heard.current;
    heard.current = state;
    if (!sound) return;
    if (state.reveal !== before.reveal) drum.crash();
    else if (state.phase === 'roll' && before.phase !== 'roll')
      drum.roll(ROLL_MS);
    else if (
      state.playing &&
      state.phase === 'count' &&
      (state.at !== before.at || state.run !== before.run)
    )
      drum.tick();
    else if (!state.playing && before.playing) drum.cancel();
  }, [state, sound]);
  useEffect(() => {
    if (!sound) drum.cancel();
  }, [sound]);
  useEffect(() => () => drum.cancel(), []);

  const play = useCallback(
    () =>
      setState((s) =>
        length < 1
          ? s
          : {
              ...s,
              at: length > 1 ? length - 1 : 0,
              phase: length > 1 ? 'count' : 'roll',
              playing: true,
              run: s.run + 1,
            },
      ),
    [length],
  );
  const finish = useCallback(
    (drop = true) =>
      setState((s) => ({
        ...s,
        at: 0,
        phase: 'one',
        playing: false,
        reveal: drop ? s.reveal + 1 : s.reveal,
      })),
    [],
  );
  return { ...state, play, finish };
}
