import {
  Countdown,
  type CountdownEntry,
} from '../../../components/motion/Countdown';
import { useCountdown } from '../../../components/motion/useCountdown';
import { NAMES } from '../fixtures';
import { Picture } from '../Picture';
import { Tile } from '../Tile';

export const title = 'Countdown';
export const order = 300;

const NAMES_IN_CHART = [
  NAMES.cjk,
  NAMES.short,
  'Leo Ieiri',
  NAMES.long,
  NAMES.longCjk,
  'Incubus',
  'Ran',
  'Queen',
  'Korn',
  'Rammstein',
  'Almafuerte',
  'Monty Python',
];
// Two entries level at number 9, so the chart shows a shared place.
const VALUES = [
  14000, 13707, 5036, 3798, 3308, 2457, 2195, 1918, 1828, 1828, 1737, 1695,
];

const entries = (count: number): CountdownEntry[] =>
  NAMES_IN_CHART.slice(0, count).map((name, index) => ({
    key: name,
    rank: 1 + VALUES.filter((value) => value > VALUES[index]).length,
    value: VALUES[index],
    art: <Picture name={name} size="100%" />,
    thumb: <Picture name={name} size="44px" />,
  }));

function Stage({ count }: { count: number }) {
  const list = entries(count);
  const countdown = useCountdown(list.length);
  const shown =
    countdown.phase === 'count' ? list[countdown.at] : (list[0] ?? null);
  return (
    <Countdown
      entries={list}
      state={countdown}
      head={<strong>Top {list.length}</strong>}
      callout={
        countdown.phase === 'roll' ? (
          <p>And at number one…</p>
        ) : (
          shown && (
            <p>
              At number {shown.rank}: <strong>{shown.key}</strong>
            </p>
          )
        )
      }
      controls={
        <p>
          {countdown.playing ? (
            <button type="button" onClick={() => countdown.finish()}>
              Skip to number one
            </button>
          ) : (
            <button type="button" onClick={countdown.play}>
              Play
            </button>
          )}
        </p>
      }
    />
  );
}

export function Section() {
  return (
    <>
      <Tile title="Stage" moment="countdown-stage">
        <Stage count={12} />
      </Tile>
      <Tile title="Three entries">
        <Stage count={3} />
      </Tile>
    </>
  );
}
