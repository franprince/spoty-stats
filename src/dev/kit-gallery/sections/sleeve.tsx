import { useState } from 'react';
import { Sleeve } from '../../../components/motion/Sleeve';
import { NAMES } from '../fixtures';
import { Picture } from '../Picture';
import { Tile } from '../Tile';

export const title = 'Sleeve';
export const order = 100;

// A sleeve's size is its whole width: with a record it is half again as wide
// as its case, so these keep every case in the crate 96px square.
const CASE = 96;
const CRATE = [
  { name: NAMES.short },
  { name: NAMES.cjk, record: true },
  { name: NAMES.long },
  { name: NAMES.longCjk },
  { name: 'Leo Ieiri', record: true },
  { name: 'Ran' },
];

function PullOut() {
  const [out, setOut] = useState(false);
  return (
    <>
      <Sleeve
        art={<Picture name={NAMES.cjk} />}
        record={out ? 'out' : 'peek'}
        label={<Picture name={NAMES.cjk} />}
        tier="gold"
        size="240px"
      />
      <button type="button" aria-pressed={out} onClick={() => setOut(!out)}>
        Pull out
      </button>
    </>
  );
}

function FlipOneIn() {
  const [flips, setFlips] = useState(0);
  const name = [NAMES.long, NAMES.longCjk, NAMES.short][flips % 3];
  return (
    <>
      <Sleeve
        key={flips}
        art={<Picture name={name} />}
        enter={flips > 0}
        size="140px"
      />
      <button type="button" onClick={() => setFlips((n) => n + 1)}>
        Flip one in
      </button>
    </>
  );
}

export function Section() {
  return (
    <>
      <Tile title="Crate" moment="sleeve-crate">
        {CRATE.map(({ name, record }, i) => (
          <Sleeve
            key={name}
            art={<Picture name={name} />}
            record={record ? 'peek' : undefined}
            label={<Picture name={name} />}
            index={i}
            size={`${record ? CASE * 1.5 : CASE}px`}
          />
        ))}
      </Tile>
      <Tile title="Pull out">
        <PullOut />
      </Tile>
      <Tile title="Flip one in">
        <FlipOneIn />
      </Tile>
      <Tile title="Sizes">
        {['64px', '120px', '220px'].map((size) => (
          <Sleeve
            key={size}
            art={<Picture name={NAMES.short} />}
            record="peek"
            label={<Picture name={NAMES.short} />}
            tier="silver"
            size={size}
          />
        ))}
      </Tile>
    </>
  );
}
