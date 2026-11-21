import { Button, Empty, Notice } from '../../../components/ui';
import { Tile } from '../Tile';

export const title = 'State';
export const order = 670;

export function Section() {
  return (
    <>
      <Tile title="Empty">
        <Empty
          title="No listening events in this selection"
          action={<Button>Open your data</Button>}
        >
          Choose all recorded history, or import a newer export.
        </Empty>
      </Tile>
      <Tile title="Notice and error">
        <Notice>Choose a valid start and end date.</Notice>
        <Notice tone="error">The report could not be loaded.</Notice>
      </Tile>
    </>
  );
}
