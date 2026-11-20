import { Odometer } from '../../../components/motion/Odometer';
import { Tile } from '../Tile';

export const title = 'Odometer';
export const order = 10;

export function Section() {
  return (
    <>
      <Tile title="Rolling in" moment="odometer-rolling">
        <span className="kit-gallery-number">
          <Odometer value="12,345" />
        </span>
      </Tile>
      <Tile title="Long" moment="odometer-long">
        <span className="kit-gallery-number">
          <Odometer value="1,234,567" />
        </span>
      </Tile>
    </>
  );
}
