import {
  useCallback,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { barAt, keyTarget, nearestEnabled, spacedTicks } from './wave-geometry';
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
/** A press that travels less than this, in pixels, is a click, not a drag. */
const DRAG_PX = 4;
/** The least space, in pixels, between two tick labels. */
const TICK_GAP = 8;
/** The least space, in pixels, after a band's name before the next band. */
const BAND_GAP = 6;
const KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);

/** One press on the bars, kept until its click (if any) arrives. */
type Gesture = {
  /** Where the press began: client x, and the bar under it. */
  x: number;
  baseline: number;
  /** The button is still down, so moves may scrub. */
  held: boolean;
  /** The press became a drag. */
  scrubbing: boolean;
  /** The last bar the drag selected, or -1. */
  last: number;
};

/**
 * A timeline of bars, each a button, with a playhead on the selection (else
 * the latest enabled bar). A click selects a bar with `'pointer'`; the arrow
 * keys, Home and End, and a horizontal drag select with `'keys'`, so a page
 * can browse in place. Gaps are skipped. Ticks and bands are decorative; the
 * bars' labels say everything. Under a playing moment the bars rise in turn
 * and the playhead sweeps in.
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
  const gesture = useRef<Gesture | null>(null);
  const count = bars.length;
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
  // Whenever the ticks row or a label changes size, mark `data-skip` on the
  // labels that would touch a neighbour, so the rest stay TICK_GAP apart, and
  // `data-end` on a last label too close to the edge to fit after its tick.
  // It runs before paint; without ResizeObserver every label shows in place.
  const spaceTicks = useCallback(
    (row: HTMLDivElement | null) => {
      if (!row || typeof ResizeObserver === 'undefined') return;
      const labels = [...row.children] as HTMLElement[];
      const starts = labels.map((tick) =>
        Number(tick.style.getPropertyValue('--start')),
      );
      const observer = new ResizeObserver(() => {
        const width = row.getBoundingClientRect().width;
        const widest = Math.max(
          0,
          ...labels.map((tick) => tick.getBoundingClientRect().width),
        );
        // In bars: how wide a label is, and the gap after it.
        const inBars = (px: number) => (width > 0 ? (px / width) * count : 0);
        const { shown, end } = spacedTicks(
          starts,
          inBars(widest),
          inBars(TICK_GAP),
          count,
        );
        labels.forEach((tick, i) => {
          tick.toggleAttribute('data-skip', !shown[i]);
          tick.toggleAttribute('data-end', end && i === labels.length - 1);
        });
      });
      observer.observe(row);
      for (const tick of labels) observer.observe(tick);
      return () => observer.disconnect();
    },
    [count],
  );

  // A band names its artist only when the whole name fits inside it, with
  // BAND_GAP to spare. Bands start bare (`data-bare` hides the name; the band
  // keeps its colour and its title), and lose it once measured to fit: as
  // soon as the row is drawn, then whenever a band or a name changes size. A
  // band that isn't laid out can't be measured, so it stays bare.
  const fitBands = useCallback((row: HTMLDivElement | null) => {
    if (!row) return;
    const items = [...row.children] as HTMLElement[];
    const fit = () => {
      // Every width is read before any band is marked, so the row lays out
      // once, not once per band.
      const fits = items.map((band) => {
        const name = band.firstElementChild;
        const room = band.getBoundingClientRect().width;
        return (
          !!name &&
          room > 0 &&
          name.getBoundingClientRect().width + BAND_GAP <= room
        );
      });
      items.forEach((band, i) => band.toggleAttribute('data-bare', !fits[i]));
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    for (const band of items) {
      observer.observe(band);
      if (band.firstElementChild) observer.observe(band.firstElementChild);
    }
    return () => observer.disconnect();
  }, []);

  const choose = (index: number, how: 'pointer' | 'keys') => {
    const bar = bars[index];
    if (bar) onSelect(bar.key, how);
  };
  const focus = (index: number) => {
    const bar = bars[index];
    if (bar) buttons.current.get(bar.key)?.focus({ preventScroll: true });
  };

  const move = (event: KeyboardEvent, from: number) => {
    if (!KEYS.has(event.key)) return;
    event.preventDefault();
    const target = keyTarget(disabled, from, event.key);
    if (target === null) return;
    choose(target, 'keys');
    focus(target);
  };

  const indexAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return barAt(event.clientX, box.left, box.width, count);
  };
  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    gesture.current = {
      x: event.clientX,
      baseline: indexAt(event),
      held: true,
      scrubbing: false,
      last: -1,
    };
  };
  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    const drag = gesture.current;
    if (!drag?.held || !(event.buttons & 1)) return;
    const index = indexAt(event);
    if (
      !drag.scrubbing &&
      (Math.abs(event.clientX - drag.x) < DRAG_PX || index === drag.baseline)
    )
      return;
    drag.scrubbing = true;
    const target = nearestEnabled(disabled, index);
    if (target < 0 || target === drag.last) return;
    drag.last = target;
    choose(target, 'keys');
  };
  // A drag leaves focus on the bar it chose, so the keys carry on from there.
  const release = () => {
    const drag = gesture.current;
    if (!drag?.held) return;
    drag.held = false;
    if (drag.scrubbing) focus(drag.last);
  };
  // Pointer clicks only (keys and scripts click with detail 0). A drag's own
  // selections stand, so the click that ends it is dropped. A short slip
  // across thin bars ends on the group, not a bar: it picks the bar it began
  // on, as a click on that bar would.
  const settle = (event: MouseEvent<HTMLDivElement>) => {
    const drag = gesture.current;
    if (event.detail === 0 || !drag) return;
    gesture.current = null;
    if (drag.scrubbing) event.stopPropagation();
    else if (event.target === event.currentTarget && !disabled[drag.baseline])
      choose(drag.baseline, 'pointer');
  };

  return (
    <div
      className={['kit-wave', count > DENSE && 'is-dense', className]
        .filter(Boolean)
        .join(' ')}
      style={
        {
          '--count': String(Math.max(count, 1)),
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
        onClickCapture={settle}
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
        {count > 0 && <span className="kit-wave-playhead" aria-hidden="true" />}
      </div>
      {ticks.length > 0 && (
        <div
          // New ticks are a new row, so the observer sees every label.
          key={ticks.map(({ start }) => start).join(' ')}
          ref={spaceTicks}
          className="kit-wave-ticks"
          aria-hidden="true"
        >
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
        <div
          // New bands are a new row, so every band is measured and observed.
          key={bands
            .map(({ start, span, label }) => `${start}+${span}:${label}`)
            .join(' ')}
          ref={fitBands}
          className="kit-wave-bands"
          aria-hidden="true"
        >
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
              // Bare until measured to fit. React never rewrites this
              // unchanged prop, and new bands are a new row, bare again.
              data-bare=""
            >
              <span className="kit-wave-band-name">{band.label}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
