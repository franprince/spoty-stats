import { useState, type CSSProperties } from 'react';
import type { Tier } from '../../../components/motion/certification';
import { Medal } from '../../../components/motion/Medal';
import { Tile } from '../Tile';

export const title = 'Medal';
export const order = 200;

// One medal per tier and one without, the archive's with the longest text.
const MEDALS: { tier?: Tier; text: string; label: string }[] = [
  { tier: 'bronze', text: '1K', label: 'Bronze' },
  { tier: 'silver', text: '5K', label: 'Silver' },
  { tier: 'gold', text: '10K', label: 'Gold' },
  { tier: 'archive', text: '8,000 h', label: 'Archive' },
  { text: '250', label: 'Plain' },
];

// Notes fly up to about 2.6 coin widths out, so a page clips them sideways.
// Here the stage reaches 32px past the tile's content, to the screen's edge
// on a phone, and clips there: a burst never scrolls the page sideways.
const stage: CSSProperties = {
  display: 'flex',
  flex: '1 1 100%',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 12,
  marginInline: -32,
  paddingInline: 32,
  overflowX: 'clip',
};

function EnterOnClick() {
  const [entries, setEntries] = useState(0);
  const medal = MEDALS[(entries + 2) % MEDALS.length];
  return (
    <span style={stage}>
      <Medal key={entries} {...medal} burst enter={entries > 0} />
      <button type="button" onClick={() => setEntries((n) => n + 1)}>
        Strike the next
      </button>
      <span className="kit-gallery-note">
        {medal.label}, {medal.text}.
      </span>
    </span>
  );
}

export function Section() {
  return (
    <>
      <Tile title="Flip in" moment="medal-flip">
        <span style={stage}>
          {MEDALS.map((medal) => (
            <Medal key={medal.label} {...medal} burst />
          ))}
        </span>
      </Tile>
      <Tile title="Enter on click">
        <EnterOnClick />
      </Tile>
      <Tile title="Small">
        {MEDALS.map((medal) => (
          <Medal key={medal.label} {...medal} size="64px" />
        ))}
      </Tile>
    </>
  );
}
