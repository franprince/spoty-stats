import type { CSSProperties, ReactNode } from 'react';
import type { Tier } from './certification';
import { clamp01 } from './clamp';
import {
  grooveRings,
  litGrooves,
  needleReach,
  TURN,
  type Groove,
} from './turntable-geometry';
import { Vinyl } from './Vinyl';
import './turntable.css';

export type { Groove } from './turntable-geometry';

/**
 * A record on a turntable: a plinth, a platter and a tonearm. The record is a
 * `Vinyl` with `label` as its picture, one groove per month (`grooves`,
 * outermost first, each as long as its share), and turns at `rpm` while
 * `playing`. The arm rests until then, and follows `progress` (0 to 1) in
 * across the grooves, which light as it passes them. Without a `label` the
 * platter is empty, and `playing` does nothing.
 *
 * Under a playing moment, the record drops onto the platter and then the arm
 * swings on. `enter` plays that drop now, outside the page's moment, as when
 * a record is pulled from a shelf; the page keys the Turntable on its record,
 * so each pulled record drops. Reduced motion stops both.
 *
 * Decorative (`aria-hidden`): the page names the record in words.
 */
export function Turntable({
  label,
  tier,
  grooves = [],
  progress = 0,
  playing = false,
  rpm = 33,
  enter = false,
  size = '100%',
  className = '',
}: {
  label?: ReactNode;
  tier?: Tier;
  grooves?: readonly Groove[];
  progress?: number;
  playing?: boolean;
  rpm?: 33 | 45;
  enter?: boolean;
  /** The plinth's width, any CSS length; it is 5 wide by 4 high. */
  size?: string;
  className?: string;
}) {
  const record = label !== undefined;
  const turning = playing && record;
  const rings = grooveRings(grooves.length);
  const lit = litGrooves(progress, grooves.length);
  return (
    <span
      className={['kit-tt', className].filter(Boolean).join(' ')}
      aria-hidden="true"
      data-playing={turning ? '' : undefined}
      data-enter={enter ? '' : undefined}
      data-empty={record ? undefined : ''}
      style={
        {
          '--tt-size': size,
          '--tt-reach': needleReach(progress, grooves.length),
        } as CSSProperties
      }
    >
      <span className="kit-tt-platter">
        {record && (
          <span className="kit-tt-record">
            <Vinyl
              label={label}
              tier={tier}
              spin={turning}
              turn={TURN[rpm]}
              size="100%"
              face={
                grooves.length > 0 && (
                  <svg className="kit-tt-grooves" viewBox="-50 -50 100 100">
                    {grooves.map((groove, k) => (
                      <circle
                        key={k}
                        className="kit-tt-groove"
                        r={rings[k].r}
                        strokeWidth={rings[k].stroke}
                        pathLength={1}
                        strokeDasharray={`${clamp01(groove.share)} 1`}
                        data-lit={k < lit ? '' : undefined}
                        style={{ '--groove': groove.color } as CSSProperties}
                      />
                    ))}
                  </svg>
                )
              }
            />
          </span>
        )}
      </span>
      <span className="kit-tt-arm">
        <span className="kit-tt-head" />
      </span>
    </span>
  );
}
