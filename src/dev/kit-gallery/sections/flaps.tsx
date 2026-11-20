import { Flaps } from '../../../components/motion/Flaps';
import { Tile } from '../Tile';

export const title = 'Flaps';
export const order = 20;

export function Section() {
  return (
    <>
      <Tile title="Flipping in" moment="flaps-number">
        <Flaps text="13" />
      </Tile>
      <Tile title="A date" moment="flaps-date">
        <Flaps text="19 NOV" />
      </Tile>
    </>
  );
}
