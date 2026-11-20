import type { CSSProperties, ReactNode } from 'react';
import { clamp01 } from './clamp';
import { Odometer } from './Odometer';
import { useInView } from './useInView';
import './tape-deck.css';

/** What the reels do: rest, play, wind forward or rewind. */
export type Reels = 'still' | 'play' | 'wind' | 'rewind';

/**
 * A cassette deck: a header, a cassette and a controls row. The cassette's
 * paper label carries a stripe in `color`, a `picture`, a `title` and a
 * `subtitle`, over two reels. `progress` (0 to 1) is the share of the tape
 * wound onto the right reel, so the packs show how much lies before and
 * after.
 *
 * The header holds the page's name `plate` (such as "Time machine" over "19
 * November, every year") opposite the tape `counter`, whose digits roll from
 * value to value. The controls row follows the cassette: the level meter
 * first, when `level` (0 to 1) swings its needle, then the page's `children`
 * (transport keys, a scrub), each a flex item of the row; give the one that
 * should fill the rest `flex: 1`. A header or row with nothing in it isn't
 * drawn, so a deck of `title` alone is a cassette.
 *
 * A `blank` tape keeps every slot (a dashed stripe and an empty picture box),
 * so nothing shifts between a tape with records and one without.
 *
 * The hubs turn unless `reels` is `'still'`: one turn per `turn` (a CSS time,
 * 2400ms by default) while playing, faster while winding either way. Only
 * then does the deck watch whether it is on screen, to pause them when it is
 * not. The deck owns no timers: a page that winds sets `reels`, then sets it
 * back.
 *
 * The deck fills its host's width (a size container, so its insides scale
 * with it), and is never narrower than 180px, the cassette's smallest; give
 * a shrink-to-fit host (an inline-block, a float) a width.
 *
 * The counter, cassette and meter are drawn (`aria-hidden`): the page says
 * the same in words. The plate and the children are read and operable.
 */
export function TapeDeck({
  title,
  subtitle,
  picture,
  color,
  blank = false,
  counter,
  plate,
  reels = 'still',
  progress = 0.5,
  level,
  turn,
  children,
  className = '',
}: {
  title: string;
  subtitle?: string;
  picture?: ReactNode;
  /** The label's stripe, any CSS colour, such as `identityColor(key)`. */
  color?: string;
  blank?: boolean;
  counter?: string;
  /** The deck's name plate, in the header opposite the counter. */
  plate?: ReactNode;
  reels?: Reels;
  progress?: number;
  level?: number;
  /** One reel turn while playing, a CSS time such as '1800ms'. */
  turn?: string;
  /** The controls row after the cassette, after the meter. */
  children?: ReactNode;
  className?: string;
}) {
  const inView = useInView<HTMLSpanElement>();
  const right = clamp01(progress);
  const style = {
    '--deck-left': 1 - right,
    '--deck-right': right,
    ...(level !== undefined && { '--deck-level': clamp01(level) }),
    ...(color && !blank && { '--deck-color': color }),
    ...(turn && { '--deck-turn': turn }),
  } as CSSProperties;
  const named = filled(plate);
  const controls = filled(children);
  return (
    <span
      ref={reels === 'still' ? undefined : inView}
      className={['kit-deck', className].filter(Boolean).join(' ')}
      data-reels={reels}
      data-blank={blank ? '' : undefined}
      style={style}
    >
      {(named || counter !== undefined) && (
        <span className="kit-deck-head">
          {named && <span className="kit-deck-plate">{plate}</span>}
          {counter !== undefined && (
            <span className="kit-deck-counter" aria-hidden="true">
              <Odometer value={counter} roll />
            </span>
          )}
        </span>
      )}
      <span className="kit-deck-cassette" aria-hidden="true">
        <span className="kit-deck-label">
          <span className="kit-deck-stripe" />
          <span className="kit-deck-photo">{blank ? null : picture}</span>
          <span className="kit-deck-text">
            <span className="kit-deck-title">{title}</span>
            {subtitle && <span className="kit-deck-subtitle">{subtitle}</span>}
          </span>
        </span>
        <span className="kit-deck-window">
          <span className="kit-deck-reel is-left">
            <span className="kit-deck-pack" />
            <span className="kit-deck-hub" />
          </span>
          <span className="kit-deck-reel is-right">
            <span className="kit-deck-pack" />
            <span className="kit-deck-hub" />
          </span>
        </span>
      </span>
      {(level !== undefined || controls) && (
        <span className="kit-deck-controls">
          {level !== undefined && (
            <span className="kit-deck-meter" aria-hidden="true">
              <span className="kit-deck-needle" />
            </span>
          )}
          {children}
        </span>
      )}
    </span>
  );
}

/** Whether a slot has anything to draw. */
const filled = (node: ReactNode) =>
  node !== undefined && node !== null && node !== false && node !== '';
