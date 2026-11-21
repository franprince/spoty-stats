import { Kicker, PageHeading } from '../../../components/ui';
import { Tile } from '../Tile';

export const title = 'Page heading';
export const order = 600;

export function Section() {
  return (
    <>
      <Tile title="Section of a destination">
        <PageHeading
          eyebrow="Explore"
          title="Compare eras"
          line="See what changed between two stretches of your listening."
        />
      </Tile>
      <Tile title="Long title">
        <PageHeading eyebrow="Your data" title="Connections & artwork" />
      </Tile>
      <Tile title="Kicker">
        <Kicker>Your data, kept intact</Kicker>
      </Tile>
    </>
  );
}
