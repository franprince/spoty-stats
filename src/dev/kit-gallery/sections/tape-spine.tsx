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

export function Section() {
  return (
    <>
      <Tile title="Rack" moment="tape-spine-rack">
        <Rack />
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
