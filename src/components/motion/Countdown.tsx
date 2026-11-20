import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { PULL_MS, rankWeight } from './countdown-timing';
import type { CountdownState } from './useCountdown';
import { Equalizer } from './Equalizer';
import { Odometer } from './Odometer';
import { Sleeve } from './Sleeve';
import { useInView } from './useInView';
import './countdown.css';

export type CountdownEntry = {
  key: string;
  /** Its place, shared by ties, so two entries can both be number one. */
  rank: number;
  /** What sizes its bar in the rack, such as its listens. */
  value: number;
  /** The sleeve's picture, filling its box. */
  art: ReactNode;
  /** A small copy of the picture for the rack. */
  thumb: ReactNode;
};

// Rack labels: number one, every fifth place and the last.
const labelled = (index: number, length: number) =>
  index === 0 || (index + 1) % 5 === 0 || index === length - 1;

/**
 * A chart counted down on a lit stage, from the last entry to number one. The
 * entry on the podium shows its place as a big numeral that rolls from step
 * to step and grows heavier near the top, and its sleeve flips in from the
 * crate. The rack below is an equalizer of every entry's value, revealed from
 * the bottom of the list. In the drum roll the numeral blurs, a blank sleeve
 * shakes and the lights close in; then number one drops in, its record slides
 * out and turns, and the lights flare.
 *
 * `state` comes from `useCountdown`, which keeps the time; the page fills the
 * `head`, the `callout` for the entry on the podium and the `controls`. The
 * stage and the rack are decorative (`aria-hidden`): the page says the same
 * in words, in the callout and a full chart. Colours come from
 * `--countdown-a` and `--countdown-b`, set by the page. Under a playing
 * moment the podium's parts make their usual entrances; the lights sweep
 * while the stage is on screen. Reduced motion stops all of it.
 */
export function Countdown({
  entries,
  state,
  head,
  callout,
  controls,
  className = '',
}: {
  entries: readonly CountdownEntry[];
  state: CountdownState;
  head: ReactNode;
  callout: ReactNode;
  controls: ReactNode;
  className?: string;
}) {
  const inView = useInView<HTMLDivElement>();
  const { phase, playing, reveal, run } = state;
  const length = entries.length;
  const at = phase === 'count' ? Math.min(state.at, length - 1) : 0;
  // Entries from `lit` on are revealed: the podium's and the ones before it.
  const lit = phase === 'count' ? at : phase === 'roll' ? 1 : 0;
  // Number one's record waits in its sleeve, then slides out a beat after it
  // drops in.
  const [pulled, setPulled] = useState(reveal);
  useEffect(() => {
    if (pulled === reveal) return;
    const timer = setTimeout(() => setPulled(reveal), PULL_MS);
    return () => clearTimeout(timer);
  }, [pulled, reveal]);
  if (!length) return null;
  const shown = entries[at];
  const rank = phase === 'count' ? shown.rank : entries[0].rank;
  const weight =
    phase === 'count' ? rankWeight(rank, length) : phase === 'roll' ? 700 : 800;
  return (
    <div
      ref={inView}
      className={['kit-countdown', className].filter(Boolean).join(' ')}
      data-phase={phase}
      data-live={playing || reveal > 0 ? '' : undefined}
      style={{ '--countdown-weight': weight } as CSSProperties}
    >
      <span className="kit-countdown-lights" aria-hidden="true">
        <span key={`l${reveal}`} className="kit-countdown-beam is-left" />
        <span key={`r${reveal}`} className="kit-countdown-beam is-right" />
      </span>
      {head}
      <div className="kit-countdown-show">
        <span className="kit-countdown-podium" aria-hidden="true">
          <span className="kit-countdown-rank">
            <span className="kit-countdown-digits">
              <Odometer value={String(rank)} roll />
            </span>
          </span>
          <span className="kit-countdown-slot">
            {reveal > 0 && phase === 'one' && (
              <span key={reveal} className="kit-countdown-burst" />
            )}
            {phase === 'count' ? (
              <Sleeve
                key={`${run}:${at}`}
                art={shown.art}
                enter={playing}
                size="var(--countdown-case)"
              />
            ) : phase === 'roll' ? (
              <span className="kit-countdown-shake">
                <Sleeve
                  key={`${run}:roll`}
                  art={<span className="kit-countdown-blank">?</span>}
                  enter
                  size="var(--countdown-case)"
                />
              </span>
            ) : (
              <span
                key={`one:${reveal}`}
                className="kit-countdown-drop"
                data-drop={reveal > 0 ? '' : undefined}
              >
                <Sleeve
                  art={entries[0].art}
                  record={pulled === reveal ? 'out' : 'in'}
                  label={entries[0].art}
                  size="var(--countdown-case)"
                />
              </span>
            )}
          </span>
        </span>
        <div key={`${run}:${at}:${phase}`} className="kit-countdown-callout">
          {callout}
        </div>
      </div>
      <div
        className="kit-countdown-rack"
        aria-hidden="true"
        style={{ '--n': length, '--lit': lit } as CSSProperties}
      >
        <span className="kit-countdown-bars">
          <span className="kit-countdown-tracks">
            {entries.map((entry) => (
              <span key={entry.key} />
            ))}
          </span>
          {/* The bars run from the last entry, lit as they are revealed,
              and are laid out right to left, so number one stands at the
              left as in the chart. */}
          <span className="kit-countdown-eq" dir="rtl">
            <Equalizer
              values={entries.map((entry) => entry.value).reverse()}
              lit={phase === 'one' ? undefined : length - lit}
            />
          </span>
          <span className="kit-countdown-cover" />
        </span>
        <span className="kit-countdown-cols">
          {entries.map((entry, index) => (
            <span
              key={entry.key}
              className="kit-countdown-col"
              data-lit={index >= lit ? '' : undefined}
              data-current={phase === 'count' && index === at ? '' : undefined}
            >
              <span className="kit-countdown-thumb">{entry.thumb}</span>
              <span
                className="kit-countdown-place"
                data-minor={labelled(index, length) ? undefined : ''}
              >
                {entry.rank}
              </span>
            </span>
          ))}
        </span>
      </div>
      {controls}
    </div>
  );
}
