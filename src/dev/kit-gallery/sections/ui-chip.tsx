import { useState } from 'react';
import { Chip, Chips } from '../../../components/ui';
import { Tile } from '../Tile';

export const title = 'Chip';
export const order = 650;

const PERIODS = ['All history', 'Last 12 months', '6 months', '28 days'];

function Period() {
  const [chosen, setChosen] = useState(PERIODS[0]);
  return (
    <Chips label="Period">
      {PERIODS.map((name) => (
        <Chip
          key={name}
          selected={chosen === name}
          onClick={() => setChosen(name)}
        >
          {name}
        </Chip>
      ))}
    </Chips>
  );
}

export function Section() {
  return (
    <Tile title="One chosen">
      <Period />
    </Tile>
  );
}
