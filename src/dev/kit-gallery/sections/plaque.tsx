import type { CSSProperties } from 'react';
import type { Tier } from '../../../components/motion/certification';
import { identityColor } from '../../../components/motion/identityColor';
import { Medal } from '../../../components/motion/Medal';
import { Plaque } from '../../../components/motion/Plaque';
import { Turntable, type Groove } from '../../../components/motion/Turntable';
import { NAMES } from '../fixtures';
import { Picture } from '../Picture';
import { Tile } from '../Tile';

export const title = 'Plaque';
export const order = 210;

const FOOT = 'Recorded since Sep 6, 2015';

// A record's months, led by its artist, by shares that wander.
const grooves = (count: number, artist: string): Groove[] =>
  Array.from({ length: count }, (_, k) => ({
    share: 0.3 + ((k * 41) % 65) / 100,
    color: identityColor(artist),
  }));

// The art a page gives a plaque: the record on its turntable, with the medal
// over the deck's lower right corner. The medal flips in as the arm swings
// on, after the record's 640ms drop.
const deck = {
  position: 'relative',
  display: 'block',
  '--medal-delay': 'calc(2 * var(--motion-base))',
} as CSSProperties;
// A wide plaque is as wide as the unlock dialog's, at most. Its medal's
// notes are clipped sideways 32px past the tile's content, at the screen's
// edge on a phone, so they never scroll the page.
const clipped: CSSProperties = {
  marginInline: -32,
  paddingInline: 32,
  overflowX: 'clip',
};
const wide: CSSProperties = { maxWidth: 860 };
const corner: CSSProperties = {
  position: 'absolute',
  right: '-8%',
  bottom: '-12%',
  width: '36%',
};

function Art({
  name,
  tier,
  text,
  label,
  burst = false,
}: {
  name: string;
  tier: Tier;
  text: string;
  label: string;
  burst?: boolean;
}) {
  return (
    <span style={deck}>
      <Turntable
        label={<Picture name={name} />}
        tier={tier}
        grooves={grooves(12, name)}
        progress={0.6}
        playing
      />
      <span style={corner}>
        <Medal
          tier={tier}
          text={text}
          label={label}
          burst={burst}
          size="100%"
        />
      </span>
    </span>
  );
}

export function Section() {
  return (
    <>
      <Tile title="Gold artist" moment="plaque-gold">
        <div className="kit-gallery-wide kit-gallery-span" style={clipped}>
          <div style={wide}>
            <Plaque
              tier="gold"
              art={
                <Art
                  name={NAMES.cjk}
                  tier="gold"
                  text="10K"
                  label="Gold"
                  burst
                />
              }
              figure="10,000"
              unit="counted listens of"
              name={NAMES.cjk}
              spoken="Gold milestone:"
              headingLevel={3}
              foot={FOOT}
            >
              <p>
                Reached on Sep 4, 2025. The second artist to get here, after{' '}
                {NAMES.short} in Jan 2021.
              </p>
              <p>5,000 to 10,000 took 602 days.</p>
            </Plaque>
          </div>
        </div>
      </Tile>
      <Tile title="Archive listen">
        <div className="kit-gallery-wide kit-gallery-span" style={clipped}>
          <div style={wide}>
            <Plaque
              tier="archive"
              art={
                <Art
                  name={NAMES.short}
                  tier="archive"
                  text="100K"
                  label="Archive"
                />
              }
              figure="100,000"
              suffix="th"
              unit="counted listen"
              name="Yellow Ledbetter"
              by={`by ${NAMES.short}`}
              spoken="Archive milestone:"
              headingLevel={3}
              foot={FOOT}
            >
              <p>Played on Mar 2, 2024.</p>
              <p>412 days after the 50,000th, Black by {NAMES.short}.</p>
            </Plaque>
          </div>
        </div>
      </Tile>
      <Tile title="Narrow">
        <div style={{ flex: '0 1 320px', minWidth: 0 }}>
          <Plaque
            tier="silver"
            art={
              <Art
                name={NAMES.longCjk}
                tier="silver"
                text="5K"
                label="Silver"
              />
            }
            figure="5,000"
            unit="counted listens of"
            name={NAMES.longCjk}
            spoken="Silver milestone:"
            headingLevel={3}
            foot={FOOT}
          >
            Reached on Jun 18, 2023. The fourth artist in your archive to reach
            5,000.
          </Plaque>
        </div>
      </Tile>
    </>
  );
}
