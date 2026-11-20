import type { CSSProperties, ReactNode } from 'react';
import { clamp01 } from './clamp';
import { Odometer } from './Odometer';
import { useInView } from './useInView';
import './tape-deck.css';

/** What the reels do: rest, play, wind forward or rewind. */
export type Reels = 'still' | 'play' | 'wind' | 'rewind';

/**
 * A cassette deck: a tape counter, a cassette whose paper label carries a
 * stripe in `color`, a `picture`, a `title` and a `subtitle`, two reels, and
 * a level meter. `progress` (0 to 1) is the share of the tape wound onto the
 * right reel, so the packs show how much lies before and after; `level` (0 to
 * 1) swings the meter's needle, and leaving it out leaves the meter out. The
 * counter's digits roll from value to value.
 *
 * A `blank` tape keeps every slot (a dashed stripe and an empty picture box),
 * so nothing shifts between a tape with records and one without.
 *
 * The hubs turn unless `reels` is `'still'`, and only then does the deck
 * watch whether it is on screen, to pause them when it is not. The deck owns
 * no timers: a page that winds sets `reels`, then sets it back.
 *
 * Decorative (`aria-hidden`): the page says the same in words.
 */
export function TapeDeck({
  title,
  subtitle,
  picture,
  color,
  blank = false,
  counter,
  reels = 'still',
  progress = 0.5,
  level,
  className = '',
}: {
  title: string;
  subtitle?: string;
  picture?: ReactNode;
  /** The label's stripe, any CSS colour, such as `identityColor(key)`. */
  color?: string;
  blank?: boolean;
  counter?: string;
  reels?: Reels;
  progress?: number;
  level?: number;
  className?: string;
}) {
  const inView = useInView<HTMLSpanElement>();
  const right = clamp01(progress);
  const style = {
    '--deck-left': 1 - right,
    '--deck-right': right,
    ...(level !== undefined && { '--deck-level': clamp01(level) }),
    ...(color && !blank && { '--deck-color': color }),
  } as CSSProperties;
  return (
    <span
      ref={reels === 'still' ? undefined : inView}
      className={['kit-deck', className].filter(Boolean).join(' ')}
      aria-hidden="true"
      data-reels={reels}
      data-blank={blank ? '' : undefined}
      style={style}
    >
      {counter !== undefined && (
        <span className="kit-deck-counter">
          <Odometer value={counter} roll />
        </span>
      )}
      <span className="kit-deck-cassette">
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
      {level !== undefined && (
        <span className="kit-deck-meter">
          <span className="kit-deck-needle" />
        </span>
      )}
    </span>
  );
}
