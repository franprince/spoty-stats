import { Button, Card, Panel, PanelHeading } from '../../../components/ui';
import { Tile } from '../Tile';

export const title = 'Panel';
export const order = 620;

export function Section() {
  return (
    <>
      <Tile title="Panel with heading and action">
        <Panel>
          <PanelHeading
            kicker="Your data, kept intact"
            title="Add your listening history"
            line="Extended and standard exports are supported. Reimporting files is safe."
            action={<Button>Choose files</Button>}
          />
          <Card>A card is a tile on a panel.</Card>
        </Panel>
      </Tile>
      <Tile title="Roomy panel">
        <Panel roomy>
          <PanelHeading title="One subject, more air" />
        </Panel>
      </Tile>
    </>
  );
}
