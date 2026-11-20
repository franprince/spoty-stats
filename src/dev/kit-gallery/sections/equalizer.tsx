import { Equalizer } from '../../../components/motion/Equalizer';
import { Tile } from '../Tile';

export const title = 'Equalizer';
export const order = 30;

export function Section() {
  return (
    <>
      <Tile title="Near" moment="equalizer-near">
        <span className="kit-gallery-box">
          <Equalizer share={0.92} fast />
        </span>
      </Tile>
      <Tile title="Far">
        <span className="kit-gallery-box">
          <Equalizer share={0.12} />
        </span>
      </Tile>
      <Tile title="Full">
        <span className="kit-gallery-box">
          <Equalizer share={1} />
        </span>
      </Tile>
      <Tile title="Sized by values">
        <span className="kit-gallery-box">
          <Equalizer values={[3, 9, 4, 12, 7]} />
        </span>
      </Tile>
      <Tile title="Values, four lit">
        <span className="kit-gallery-box">
          <Equalizer values={[3, 9, 4, 12, 7, 5, 10]} lit={4} />
        </span>
      </Tile>
    </>
  );
}
