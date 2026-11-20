import { TierPill } from '../../../components/motion/TierPill';
import { Tile } from '../Tile';

export const title = 'TierPill';
export const order = 50;

export function Section() {
  return (
    <>
      <Tile title="Tiers">
        <TierPill
          tier="bronze"
          text="1K"
          spoken="Certified at 1,000 counted listens"
        />
        <TierPill
          tier="silver"
          text="5K"
          spoken="Certified at 5,000 counted listens"
        />
        <TierPill
          tier="gold"
          text="10K"
          spoken="Certified at 10,000 counted listens"
        />
        <TierPill
          tier="archive"
          text="100K"
          spoken="The archive's 100,000th listen"
        />
        <TierPill text="250" spoken="250 counted listens, no tier yet" />
      </Tile>
      <Tile title="Large">
        <TierPill
          tier="gold"
          text="10K"
          size="large"
          spoken="Certified at 10,000 counted listens"
        />
        <TierPill
          tier="archive"
          text="100K"
          size="large"
          spoken="The archive's 100,000th listen"
        />
      </Tile>
    </>
  );
}
