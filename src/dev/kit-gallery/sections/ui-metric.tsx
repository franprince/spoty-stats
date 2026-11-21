import { Metric } from '../../../components/ui';
import { Tile } from '../Tile';

export const title = 'Metric';
export const order = 680;

export function Section() {
  return (
    <Tile title="Figures">
      <Metric label="Counted listens" value="11,614" />
      <Metric
        label="Measured time"
        value="105 h"
        note="over 903 timed listens"
      />
    </Tile>
  );
}
