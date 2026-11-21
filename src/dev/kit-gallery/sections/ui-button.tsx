import { Play } from 'lucide-react';
import { Button, ButtonLink, IconButton } from '../../../components/ui';
import { Tile } from '../Tile';

export const title = 'Button';
export const order = 630;

export function Section() {
  return (
    <>
      <Tile title="Variants">
        <Button variant="primary">Open archive</Button>
        <Button>Manage data</Button>
        <Button variant="quiet">Not now</Button>
        <Button variant="text">Paper Lanterns</Button>
      </Tile>
      <Tile title="Compact, icon and pressed">
        <Button size="compact">See every week</Button>
        <Button aria-pressed="true">Pause motion</Button>
        <IconButton label="Play as story">
          <Play size={16} aria-hidden="true" />
        </IconButton>
        <ButtonLink href="#kit-gallery-ui-button">A link</ButtonLink>
      </Tile>
      <Tile title="Disabled">
        <Button variant="primary" disabled>
          Signing in…
        </Button>
        <Button disabled>Export</Button>
      </Tile>
    </>
  );
}
