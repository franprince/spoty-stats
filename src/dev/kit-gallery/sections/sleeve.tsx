import { useState } from 'react';
import { identityColor } from '../../../components/motion/identityColor';
import { Sleeve } from '../../../components/motion/Sleeve';
import { NAMES } from '../fixtures';
import { Picture } from '../Picture';
import { Tile } from '../Tile';

export const title = 'Sleeve';
export const order = 100;

// A sleeve's size is its case's side, record or not: every case in the crate
// is 96px square, and those with a record take the room it slides into.
const CASE = 96;
const CRATE = [
  { name: NAMES.short },
  { name: NAMES.cjk, record: true },
  { name: NAMES.long },
  { name: NAMES.longCjk },
  { name: 'Leo Ieiri', record: true },
  { name: 'Ran' },
];

// Standing records: each rises by its share of the record above the case, and
// the row keeps the room above for the tallest.
const STANDING = [
  { name: NAMES.short, rise: 0.13 },
  { name: NAMES.cjk, rise: 0.26 },
  { name: NAMES.long, rise: 0.5 },
  { name: 'Leo Ieiri', rise: 0.64 },
];

// The record waits wholly in the case, as a Countdown's does until #1, then
// slides out and turns; nothing round it moves.
function PullOut() {
  const [out, setOut] = useState(false);
  return (
    <>
      <Sleeve
        art={<Picture name={NAMES.cjk} />}
        record={out ? 'out' : 'in'}
        label={<Picture name={NAMES.cjk} />}
        tier="gold"
        size="160px"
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
            size={`${CASE}px`}
          />
        ))}
      </Tile>
      <Tile title="Standing">
        <div
          className="kit-gallery-standing"
          style={{ paddingTop: CASE * 0.64 * 0.92 }}
        >
          {STANDING.map(({ name, rise }) => (
            <Sleeve
              key={name}
              art={<Picture name={name} />}
              record="up"
              rise={rise}
              pressing={identityColor(name)}
              size={`${CASE}px`}
            />
          ))}
        </div>
      </Tile>
      <Tile title="Pull out">
        <PullOut />
      </Tile>
      <Tile title="Flip one in">
        <FlipOneIn />
      </Tile>
      <Tile title="Sizes">
        {['48px', '96px', '144px'].map((size) => (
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
      <Tile title="Default size">
        <Sleeve art={<Picture name={NAMES.long} />} />
        <Sleeve
          art={<Picture name={NAMES.long} />}
          record="peek"
          label={<Picture name={NAMES.long} />}
        />
      </Tile>
    </>
  );
}
