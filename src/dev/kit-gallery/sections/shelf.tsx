import { useState } from 'react';
import { identityColor } from '../../../components/motion/identityColor';
import {
  Shelf,
  type ShelfLegend,
  type ShelfSpine,
} from '../../../components/motion/Shelf';
import { NAMES } from '../fixtures';
import { Tile } from '../Tile';

export const title = 'Shelf';
export const order = 400;

const units = (months: number) => Math.min(16, 3 + 0.36 * months);
const ARTISTS = [NAMES.short, NAMES.cjk, NAMES.long, NAMES.longCjk];

/** Records of the given lengths, by turns of the fixture artists, the newest open. */
function records(lengths: number[], names = ARTISTS): ShelfSpine[] {
  let year = 2026 - lengths.length;
  return lengths.map((months, k) => {
    const name = names[k % names.length];
    const from = year;
    year += 1;
    return {
      id: String(k + 1),
      cat: String(k + 1).padStart(2, '0'),
      title: name,
      years: months > 12 ? `${from}–${String(year).slice(2)}` : String(from),
      label: `${name}, ${months} months`,
      color: identityColor(name),
      units: units(months),
      short: months <= 2,
      pressing: k === lengths.length - 1,
    };
  });
}

const LEGEND: ShelfLegend = {
  title: 'Thicker spine, longer era',
  items: [
    { label: 'Single, 1–2 months', units: units(2), short: true },
    { label: 'EP, 3–5 months', units: units(4) },
    { label: 'LP, 6–23 months', units: units(12) },
    { label: 'Double LP, 24–35', units: units(30) },
    { label: 'Box set, 36 or more', units: units(40) },
  ],
};

function PullAShelf({ spines }: { spines: ShelfSpine[] }) {
  const [pulled, setPulled] = useState(spines[spines.length - 1].id);
  const record = spines.find((s) => s.id === pulled);
  return (
    <>
      <Shelf
        spines={spines}
        pulled={pulled}
        onPull={setPulled}
        label="Records, oldest first"
        legend={LEGEND}
      />
      <p className="kit-gallery-note">Pulled: {record?.label}.</p>
    </>
  );
}

const MIXED = [8, 2, 41, 4, 14, 1, 26, 5, 9, 3];
const THIRTY = Array.from({ length: 30 }, (_, k) => [2, 4, 8, 14, 5, 1][k % 6]);

export function Section() {
  return (
    <>
      <Tile title="Shelf" moment="shelf">
        <div className="kit-gallery-wide kit-gallery-span">
          <Shelf
            spines={records(MIXED)}
            pulled="10"
            onPull={() => {}}
            label="Records, oldest first"
            legend={LEGEND}
          />
        </div>
      </Tile>
      <Tile title="Pull a record">
        <div className="kit-gallery-wide kit-gallery-span">
          <PullAShelf spines={records([6, 12, 3, 20, 2])} />
        </div>
      </Tile>
      <Tile title="30 records">
        <div className="kit-gallery-wide kit-gallery-span">
          <PullAShelf spines={records(THIRTY)} />
        </div>
      </Tile>
      <Tile title="CJK names">
        <div className="kit-gallery-wide kit-gallery-span">
          <PullAShelf
            spines={records([5, 8, 3, 16], [NAMES.longCjk, NAMES.cjk])}
          />
        </div>
      </Tile>
      <Tile title="Phone pile">
        <div className="kit-gallery-wide" style={{ maxWidth: 360 }}>
          <PullAShelf spines={records([8, 2, 41, 4, 14])} />
        </div>
      </Tile>
    </>
  );
}
