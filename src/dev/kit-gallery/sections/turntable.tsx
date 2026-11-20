import { useState } from 'react';
import { identityColor } from '../../../components/motion/identityColor';
import { Turntable, type Groove } from '../../../components/motion/Turntable';
import { NAMES } from '../fixtures';
import { Picture } from '../Picture';
import { Tile } from '../Tile';

export const title = 'Turntable';
export const order = 70;

// A record's months: its artist leads most of them, by shares that wander,
// with a guest leading every fifth.
const grooves = (count: number, artist: string): Groove[] =>
  Array.from({ length: count }, (_, k) => ({
    share: 0.25 + ((k * 37) % 70) / 100,
    color: identityColor(k % 5 === 4 ? NAMES.long : artist),
  }));

const PULLS = [NAMES.cjk, NAMES.short, NAMES.longCjk, NAMES.long];

function PullARecord() {
  const [pulls, setPulls] = useState(0);
  const name = PULLS[pulls % PULLS.length];
  return (
    <>
      <Turntable
        key={pulls}
        label={<Picture name={name} />}
        grooves={grooves(9, name)}
        progress={0.3}
        playing
        enter={pulls > 0}
      />
      <button type="button" onClick={() => setPulls((n) => n + 1)}>
        Pull a record
      </button>
      <p className="kit-gallery-note">Playing {name}.</p>
    </>
  );
}

export function Section() {
  return (
    <>
      <Tile title="Drop" moment="turntable-drop">
        <Turntable
          label={<Picture name={NAMES.cjk} />}
          tier="gold"
          grooves={grooves(14, NAMES.cjk)}
          progress={0.4}
          playing
        />
      </Tile>
      <Tile title="Pull a record">
        <PullARecord />
      </Tile>
      <Tile title="Stopped">
        <Turntable
          label={<Picture name={NAMES.short} />}
          grooves={grooves(6, NAMES.short)}
          progress={0.5}
        />
      </Tile>
      <Tile title="Empty platter">
        <Turntable />
      </Tile>
      <Tile title="Near the end">
        <Turntable
          label={<Picture name={NAMES.longCjk} />}
          tier="silver"
          grooves={grooves(40, NAMES.longCjk)}
          progress={0.95}
          playing
        />
      </Tile>
      <Tile title="45 rpm single">
        <Turntable
          label={<Picture name={NAMES.long} />}
          grooves={grooves(2, NAMES.long)}
          progress={0.7}
          rpm={45}
          playing
        />
      </Tile>
      <Tile title="Side by side">
        <span className="kit-gallery-pair">
          <Turntable
            label={<Picture name={NAMES.short} />}
            grooves={grooves(12, NAMES.short)}
            progress={0.6}
            playing
          />
          <Turntable
            label={<Picture name={NAMES.cjk} />}
            grooves={grooves(8, NAMES.cjk)}
            progress={0.6}
            playing
          />
        </span>
      </Tile>
    </>
  );
}
