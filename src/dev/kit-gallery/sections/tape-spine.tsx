import { useState } from 'react';
import { identityColor } from '../../../components/motion/identityColor';
import { TapeSpine } from '../../../components/motion/TapeSpine';
import { NAMES } from '../fixtures';
import { Tile } from '../Tile';

export const title = 'TapeSpine';
export const order = 90;

const LONG_TITLE = `${NAMES.longCjk}と${NAMES.cjk}の夜`;

type Tape = { title: string; sub: string; leader?: string; listens?: number };
const RACK: Tape[] = [
  {
    title: '2025',
    sub: 'Wednesday, a year ago',
    leader: NAMES.cjk,
    listens: 43,
  },
  {
    title: '2024',
    sub: 'Tuesday, 2 years ago',
    leader: NAMES.longCjk,
    listens: 72,
  },
  { title: '2023', sub: 'Sunday, 3 years ago' },
  {
    title: LONG_TITLE,
    sub: 'Saturday, 4 years ago',
    leader: NAMES.longCjk,
    listens: 17,
  },
  {
    title: '2021',
    sub: 'Friday, 5 years ago',
    leader: NAMES.long,
    listens: 50,
  },
  {
    title: '2020',
    sub: 'Thursday, 6 years ago',
    leader: NAMES.short,
    listens: 24,
  },
  { title: '2019', sub: 'Tuesday, 7 years ago', leader: NAMES.cjk, listens: 3 },
  {
    title: '2016',
    sub: 'Saturday, 10 years ago',
    leader: NAMES.short,
    listens: 97,
  },
];

function Rack() {
  const [current, setCurrent] = useState(RACK.length - 1);
  return (
    <ol className="kit-gallery-list">
      {RACK.map((tape, i) => (
        <li key={tape.title}>
          <button
            type="button"
            className="kit-spine-button"
            aria-current={i === current ? 'true' : undefined}
            onClick={() => setCurrent(i)}
          >
            <TapeSpine
              title={tape.title}
              sub={tape.sub}
              color={tape.leader && identityColor(tape.leader)}
              blank={!tape.leader}
              current={i === current}
              index={i}
            >
              {tape.listens === undefined
                ? 'No records'
                : `${tape.listens} listens`}
            </TapeSpine>
          </button>
        </li>
      ))}
    </ol>
  );
}

// 02's tower: large spines whose names are buttons, so each spine is loaded
// by a separate load button laid over it, under the names.
const TOWER = [
  { year: 2025, names: [NAMES.cjk, NAMES.short], listens: 43 },
  { year: 2024, names: [NAMES.longCjk, NAMES.long, NAMES.cjk], listens: 72 },
  { year: 2023 },
  { year: 2016, names: [NAMES.short], listens: 97 },
] as const satisfies readonly {
  year: number;
  names?: readonly string[];
  listens?: number;
}[];
const LOUDEST = 97;
const ago = (year: number) =>
  2026 - year === 1 ? 'a year ago' : `${2026 - year} years ago`;

function Tower() {
  const [current, setCurrent] = useState<number>(2016);
  const [picked, setPicked] = useState<string>();
  return (
    <>
      <ol className="kit-gallery-tower kit-gallery-span">
        {TOWER.map((tape, i) => {
          const names = 'names' in tape ? tape.names : undefined;
          const listens = 'listens' in tape ? tape.listens : undefined;
          const isCurrent = tape.year === current;
          return (
            <li key={tape.year}>
              <TapeSpine
                title={String(tape.year)}
                sub={ago(tape.year)}
                color={names && identityColor(names[0])}
                blank={!names}
                current={isCurrent}
                index={i}
                size="large"
                level={listens === undefined ? undefined : listens / LOUDEST}
                side={
                  <>
                    {listens !== undefined && (
                      <span className="kit-spine-count">
                        <strong>{listens}</strong> listens
                      </span>
                    )}
                    {isCurrent && (
                      <span className="kit-spine-tag">In the deck</span>
                    )}
                  </>
                }
              >
                <button
                  type="button"
                  className="kit-gallery-load"
                  aria-current={isCurrent ? 'true' : undefined}
                  onClick={() => setCurrent(tape.year)}
                >
                  <span className="sr-only">
                    Load {tape.year} into the deck
                  </span>
                </button>
                {names ? (
                  <span className="kit-gallery-names">
                    {names.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onClick={() => setPicked(`${name}, ${tape.year}`)}
                      >
                        {name}
                      </button>
                    ))}
                  </span>
                ) : (
                  'No records on this date.'
                )}
              </TapeSpine>
            </li>
          );
        })}
      </ol>
      <p className="kit-gallery-note" aria-live="polite">
        {picked ? `Details: ${picked}` : 'Pick a name, or a spine to load it.'}
      </p>
    </>
  );
}

export function Section() {
  return (
    <>
      <Tile title="Rack" moment="tape-spine-rack">
        <Rack />
      </Tile>
      <Tile title="Tower" moment="tape-spine-tower">
        <Tower />
      </Tile>
      <Tile title="Plain button host">
        <button type="button">
          <TapeSpine
            title="2016"
            sub="Saturday, 10 years ago"
            color={identityColor(NAMES.short)}
          >
            97 listens
          </TapeSpine>
        </button>
      </Tile>
      <Tile title="Narrow">
        <span className="kit-gallery-column">
          <TapeSpine
            title={LONG_TITLE}
            sub="Saturday, 4 years ago"
            color={identityColor(NAMES.longCjk)}
          >
            17 listens
          </TapeSpine>
        </span>
      </Tile>
    </>
  );
}
