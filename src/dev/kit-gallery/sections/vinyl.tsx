import type { Tier } from '../../../components/motion/certification';
import { identityColor } from '../../../components/motion/identityColor';
import { TierPill } from '../../../components/motion/TierPill';
import { Vinyl } from '../../../components/motion/Vinyl';
import { NAMES } from '../fixtures';
import { Picture } from '../Picture';
import { Tile } from '../Tile';

export const title = 'Vinyl';
export const order = 40;

const TIERS: { tier?: Tier; text: string; name: string }[] = [
  { tier: 'bronze', text: '1K', name: NAMES.short },
  { tier: 'silver', text: '5K', name: NAMES.long },
  { tier: 'gold', text: '10K', name: NAMES.cjk },
  { tier: 'archive', text: '100K', name: NAMES.longCjk },
  { text: '250', name: 'No tier' },
];

export function Section() {
  return (
    <>
      <Tile title="Tiers">
        {TIERS.map(({ tier, text, name }) => (
          <figure key={text} className="kit-gallery-figure">
            <Vinyl label={<Picture name={name} />} tier={tier} size="96px" />
            <TierPill tier={tier} text={text} />
          </figure>
        ))}
      </Tile>
      <Tile title="Band near">
        <Vinyl
          label={<Picture name={NAMES.short} />}
          tier="gold"
          progress={0.92}
          size="120px"
        />
      </Tile>
      <Tile title="Band far">
        <Vinyl
          label={<Picture name={NAMES.long} />}
          progress={0.08}
          size="120px"
        />
      </Tile>
      <Tile title="Room for a band">
        <Vinyl label={<Picture name={NAMES.long} />} band size="120px" />
        <Vinyl
          label={<Picture name={NAMES.short} />}
          progress={0.5}
          size="120px"
        />
      </Tile>
      <Tile title="Pressings">
        {[NAMES.short, NAMES.long, NAMES.cjk, NAMES.longCjk].map((name) => (
          <Vinyl
            key={name}
            label={null}
            pressing={identityColor(name)}
            size="96px"
          />
        ))}
      </Tile>
      <Tile title="Spinning">
        <Vinyl label={<Picture name={NAMES.cjk} />} spin size="160px" />
      </Tile>
    </>
  );
}
