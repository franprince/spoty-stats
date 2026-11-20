import {
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { barAt, keyTarget, nearestEnabled } from './wave-geometry';
import './waveform.css';

export type WaveBar = {
  key: string;
  /** The bar's height, against the tallest bar. */
  value: number;
  /** What the bar is called; bars carry no visible text. */
  label: string;
  /** Any CSS colour, such as `identityColor(key)`; muted when absent. */
  color?: string;
  /** Drawn as an outline, as for a partial period. */
  hollow?: boolean;
  /** Drawn faintly, as for a period with little evidence. */
  faded?: boolean;
  /** A gap: drawn as a stub, never selected or focused. */
  disabled?: boolean;
  /** A label under the axis from this bar on, such as a year. */
  tick?: string;
};

/** A run of bars, named and ruled under the axis. */
export type WaveBand = {
  start: number;
  span: number;
  color: string;
  label: string;
};

/** Past this many bars, they touch. */
const DENSE = 120;
const KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);

type Drag = {
  /** The bar the press began on; scrubbing starts once the pointer leaves it. */
  baseline: number;
  scrubbing: boolean;
  /** The last bar the drag selected, or -1. */
  last: number;
};

/**
 * A timeline of bars, each a button, with a playhead on the selection (else
 * the latest enabled bar). Clicking a bar selects it with `'pointer'`; the
 * arrow keys, Home and End, and a horizontal drag select with `'keys'`, so a
 * page can browse in place. Gaps are skipped. Ticks and bands are decorative;
 * the bars' labels say everything. Under a playing moment the bars rise in
 * turn and the playhead sweeps in.
 */
export function Waveform({
  bars,
  bands = [],
  selected,
  onSelect,
  label,
  describedBy,
  className = '',
}: {
  bars: WaveBar[];
  bands?: WaveBand[];
  selected: string | null;
  onSelect: (key: string, how: 'pointer' | 'keys') => void;
  /** The group's accessible name. */
  label: string;
  /** The id of the text that explains the bars. */
  describedBy?: string;
  className?: string;
}) {
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const drag = useRef<Drag | null>(null);
  const disabled = bars.map((bar) => Boolean(bar.disabled));
  const max = Math.max(0, ...bars.map((bar) => bar.value));
  const chosen = bars.findIndex((bar) => bar.key === selected);
  const latest = disabled.lastIndexOf(false);
  // A selected gap can't take focus, so the latest bar keeps the tab stop.
  const stop = chosen >= 0 && !disabled[chosen] ? chosen : latest;
  const at = chosen >= 0 ? chosen : Math.max(latest, 0);
  const ticks = bars.flatMap((bar, i) =>
    bar.tick ? [{ start: i, tick: bar.tick }] : [],
  );

  const choose = (index: number, how: 'pointer' | 'keys') =>
    onSelect(bars[index].key, how);

  const move = (event: KeyboardEvent, from: number) => {
    if (!KEYS.has(event.key)) return;
    event.preventDefault();
    const target = keyTarget(disabled, from, event.key);
    if (target === null) return;
    choose(target, 'keys');
    buttons.current.get(bars[target].key)?.focus();
  };

  const indexAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return barAt(event.clientX, box.left, box.width, bars.length);
  };
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    drag.current = { baseline: indexAt(event), scrubbing: false, last: -1 };
  };
  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || !(event.buttons & 1)) return;
    const index = indexAt(event);
    if (!state.scrubbing && index === state.baseline) return;
    state.scrubbing = true;
    const target = nearestEnabled(disabled, index);
    if (target < 0 || target === state.last) return;
    state.last = target;
    choose(target, 'keys');
  };
  const release = () => {
    drag.current = null;
  };

  return (
    <div
      className={['kit-wave', bars.length > DENSE && 'is-dense', className]
        .filter(Boolean)
        .join(' ')}
      style={
        {
          '--count': String(Math.max(bars.length, 1)),
          '--at': String(at),
        } as CSSProperties
      }
    >
      {/* No pointer capture: Chromium would send a plain click to the group,
          not to the bar under it. */}
      <div
        className="kit-wave-bars"
        role="group"
        aria-label={label}
        aria-describedby={describedBy}
        onPointerDown={press}
        onPointerMove={scrub}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={release}
      >
        {bars.map((bar, i) => (
          <button
            key={bar.key}
            ref={(node) => {
              if (node) buttons.current.set(bar.key, node);
              else buttons.current.delete(bar.key);
            }}
            type="button"
            className={[
              'kit-wave-bar',
              bar.hollow && 'is-hollow',
              bar.faded && 'is-faded',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-label={bar.label}
            aria-pressed={bar.key === selected}
            disabled={bar.disabled}
            tabIndex={i === stop ? 0 : -1}
            style={
              {
                '--i': String(i),
                '--h': max > 0 ? String(bar.value / max) : '0',
                ...(bar.color ? { '--bar-color': bar.color } : {}),
              } as CSSProperties
            }
            onClick={() => choose(i, 'pointer')}
            onKeyDown={(event) => move(event, i)}
          >
            <span className="kit-wave-fill" />
          </button>
        ))}
        {bars.length > 0 && (
          <span className="kit-wave-playhead" aria-hidden="true" />
        )}
      </div>
      {ticks.length > 0 && (
        <div className="kit-wave-ticks" aria-hidden="true">
          {ticks.map(({ start, tick }) => (
            <span
              key={start}
              style={{ '--start': String(start) } as CSSProperties}
            >
              {tick}
            </span>
          ))}
        </div>
      )}
      {bands.length > 0 && (
        <div className="kit-wave-bands" aria-hidden="true">
          {bands.map((band) => (
            <span
              key={band.start}
              className="kit-wave-band"
              style={
                {
                  '--start': String(band.start),
                  '--span': String(band.span),
                  '--band-color': band.color,
                } as CSSProperties
              }
              title={band.label}
            >
              {band.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
