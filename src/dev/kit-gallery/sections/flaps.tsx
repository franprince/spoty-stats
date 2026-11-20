import { useState } from 'react';
import { Flaps } from '../../../components/motion/Flaps';
import { Tile } from '../Tile';

export const title = 'Flaps';
export const order = 20;

const WEEKS = ['WK 44', 'WK 45', 'WK 46', 'WK 47'];

// Each step is the user's own, so the tiles answer it with `enter`, keyed on
// the text; before the first step they sit still, as on page open.
function StepWeeks() {
  const [week, setWeek] = useState(WEEKS.length - 1);
  const [stepped, setStepped] = useState(false);
  const step = (by: -1 | 1) => {
    setWeek((w) => Math.min(Math.max(w + by, 0), WEEKS.length - 1));
    setStepped(true);
  };
  return (
    <>
      <Flaps text={WEEKS[week]} enter={stepped} />
      <button type="button" disabled={week === 0} onClick={() => step(-1)}>
        Earlier week
      </button>
      <button
        type="button"
        disabled={week === WEEKS.length - 1}
        onClick={() => step(1)}
      >
        Later week
      </button>
    </>
  );
}

export function Section() {
  return (
    <>
      <Tile title="Flipping in" moment="flaps-number">
        <Flaps text="13" />
      </Tile>
      <Tile title="A date" moment="flaps-date">
        <Flaps text="19 NOV" />
      </Tile>
      <Tile title="Flip on enter">
        <StepWeeks />
      </Tile>
    </>
  );
}
