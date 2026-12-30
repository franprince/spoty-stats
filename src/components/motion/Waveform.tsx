import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react';
import { useInView } from './useInView';
import {
  barAt,
  goalRoom,
  keyTarget,
  nearestEnabled,
  spacedTicks,
  spanStep,
} from './wave-geometry';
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
  /** The bar of the latest listen: it breathes, a loop that pauses off-screen, under [data-paused] and under reduced motion. */
  live?: boolean;
};

/** A run of bars, named and ruled under the axis. */
export type WaveBand = {
  start: number;
  span: number;
  color: string;
  label: string;
  /** Said after the name when both fit, such as ", 31 months in a row". */
  detail?: string;
};

/**
 * A mark past the last bar: a dotted track from `from` to a dashed flag at
 * `at`, labelled. Positions count bars from the left edge (bar i spans i to
 * i + 1). Decorative: the page says the same in words.
 */
export type WaveGoal = { from: number; at: number; label: string };

/** Text over the playhead: `title` in bold, then `text`, with a swatch when `color` is set. Decorative: the page says the same in words. */
export type WaveTag = { title: string; text?: string; color?: string };

/**
 * Lets a drag, or Shift with the arrow keys and then Enter, pick a run of
 * bars in place of browsing them.
 */
export type WaveSpan = {
  /** Called once, on release or Enter, with the earlier bar's key first. */
  onSelect: (from: string, to: string) => void;
  /** Names a span in progress: the tag over it and what is said of it. */
  describe: (from: string, to: string) => { tag: WaveTag; spoken: string };
};

/** A span being picked, by bar index; `from` is where it began. */
type Marked = { from: number; to: number; how: 'pointer' | 'keys' };

/** Past this many bars, they touch. */
const DENSE = 120;
/** A press that travels less than this, in pixels, is a click, not a drag. */
const DRAG_PX = 4;
/** The least space, in pixels, between two tick labels. */
const TICK_GAP = 8;
/** The least space, in pixels, after a band's name before the next band. */
const BAND_GAP = 6;
const KEYS = new Set(['ArrowLeft', 'ArrowRight', 'Home', 'End']);
const EMPTY_BANDS: WaveBand[] = [];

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

type WaveProps = {
  bars: WaveBar[];
  bands?: WaveBand[];
  /** The group's accessible name; for a read-only wave, its summary. */
  label: string;
  /** The id of the text that explains the bars. */
  describedBy?: string;
  look?: 'bars' | 'mirrored';
  goal?: WaveGoal;
  tag?: WaveTag;
  className?: string;
} & (
  | {
      readOnly?: false;
      selected: string | null;
      onSelect: (key: string, how: 'pointer' | 'keys') => void;
      /** When set, a drag picks a span and no longer browses. */
      span?: WaveSpan;
    }
  | {
      /** Drawn only: no buttons, no tab stop; one picture named by `label`. */
      readOnly: true;
      /** Places the playhead and its tag, as on a pressable wave. */
      selected?: string | null;
      onSelect?: never;
    }
);

/**
 * A timeline of bars, each a button, with a playhead on the selection (else
 * the latest enabled bar). A click selects a bar with `'pointer'`; the arrow
 * keys, Home and End, and a horizontal drag select with `'keys'`, so a page
 * can browse in place. Gaps are skipped. Ticks, bands and a goal are
 * decorative; the bars' labels say everything. Under a playing moment the
 * bars rise in turn and the playhead sweeps in.
 *
 * The `'mirrored'` look draws the bars about a midline, rounded and glowing,
 * with the knob at the playhead's foot and the bands above the ticks. A
 * `goal` keeps room past the last bar for its flag; the pointer maps over
 * that room too, and it picks the last bar. A `tag` names the playhead above
 * the bars. A `live` bar breathes, and only then does the wave watch whether
 * it is on screen, to pause the loop when it is not.
 *
 * With `span`, a drag marks the bars from the press to the pointer, gaps
 * included, and its release hands them to `span.onSelect`; it follows the
 * pointer outside the bars, and Escape or a lost window drops it. Shift with
 * the arrows, Home or End marks a span from the focused bar, Enter hands it
 * over and Escape drops it. The marked span is tinted, and its tag is the
 * one `span.describe` gives.
 *
 * `readOnly` draws the same wave as one picture (`role="img"`, named by
 * `label` and described by `describedBy`): the bars are spans, nothing is
 * pressed or focused, and the bars' own labels go unread, so `label` must
 * summarise them. Ticks, bands, the tag and the playhead draw as before.
 */
export function Waveform(props: WaveProps) {
  const {
    bars,
    bands = EMPTY_BANDS,
    selected = null,
    label,
    describedBy,
    look = 'bars',
    goal,
    tag,
    className = '',
  } = props;
  const readOnly = props.readOnly === true;
  const span = props.readOnly ? undefined : props.span;
  const [marked, setMarked] = useState<Marked | null>(null);
  const barsBox = useRef<HTMLDivElement>(null);
  /** Ends a pointer span's listeners; set only while one is held. */
  const endSpan = useRef<(() => void) | null>(null);
  useEffect(() => () => endSpan.current?.(), []);
  const gesture = useRef<Gesture | null>(null);
  const inView = useInView<HTMLDivElement>();
  const count = bars.length;
  const derived = useMemo(() => {
    let live = false;
    let max = 0;
    let latest = -1;
    const disabled: boolean[] = new Array(bars.length);
    const ticks: { start: number; tick: string }[] = [];
    const indexByKey = new Map<string, number>();

    for (let i = 0; i < bars.length; i++) {
      const bar = bars[i];
      if (bar.live) live = true;
      if (bar.value > max) max = bar.value;
      const isDisabled = Boolean(bar.disabled);
      disabled[i] = isDisabled;
      if (!isDisabled) latest = i;
      if (bar.tick) ticks.push({ start: i, tick: bar.tick });
      if (!indexByKey.has(bar.key)) indexByKey.set(bar.key, i);
    }

    const barClasses: string[] = new Array(bars.length);
    const barStyles: CSSProperties[] = new Array(bars.length);
    for (let i = 0; i < bars.length; i++) {
      const bar = bars[i];
      barClasses[i] = barClass(bar);
      barStyles[i] = barStyle(bar, i, max);
    }

    const ticksKey = ticks.map(({ start }) => start).join(' ');

    return {
      live,
      disabled,
      latest,
      ticks,
      ticksKey,
      indexByKey,
      barClasses,
      barStyles,
    };
  }, [bars]);
  const bandsKey = useMemo(
    () =>
      bands
        .map(
          ({ start, span: bandSpan, label: bandLabel, detail }) =>
            `${start}+${bandSpan}:${bandLabel}|${detail ?? ''}`,
        )
        .join(' '),
    [bands],
  );
  const {
    live,
    disabled,
    latest,
    ticks,
    ticksKey,
    indexByKey,
    barClasses,
    barStyles,
  } = derived;
  // One scale for every position: the bars, then any room kept for a goal.
  const {
    room,
    at: goalAt,
    beyond,
  } = goal ? goalRoom(count, goal.at) : { room: 0, at: 0, beyond: false };
  const slots = Math.max(count, 1) + room;
  const chosen = selected !== null ? (indexByKey.get(selected) ?? -1) : -1;
  // A selected gap can't take focus, so the latest bar keeps the tab stop.
  const stop = chosen >= 0 && !disabled[chosen] ? chosen : latest;
  const at = chosen >= 0 ? chosen : Math.max(latest, 0);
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
        // In slots: how wide a label is, and the gap after it.
        const inBars = (px: number) => (width > 0 ? (px / width) * slots : 0);
        const { shown, end } = spacedTicks(
          starts,
          inBars(widest),
          inBars(TICK_GAP),
          slots,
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
    [slots],
  );

  // A band names its artist only when the whole name fits inside it, with
  // BAND_GAP to spare, and adds its detail only when that fits too. Bands
  // start bare (`data-bare` hides the name; the band keeps its colour and its
  // title), and lose it once measured to fit: as soon as the row is drawn,
  // then whenever a band, a name or a detail changes size. `data-short` hides
  // a detail that doesn't fit; it keeps its width, so the measure holds. A
  // band that isn't laid out can't be measured, so it stays bare.
  const fitBands = useCallback((row: HTMLDivElement | null) => {
    if (!row) return;
    const items = [...row.children] as HTMLElement[];
    const detailOf = (name: Element | null) =>
      name?.querySelector('.kit-wave-band-detail') ?? null;
    const fit = () => {
      // Every width is read before any band is marked, so the row lays out
      // once, not once per band.
      const fits = items.map((band) => {
        const name = band.firstElementChild;
        const room = band.getBoundingClientRect().width;
        if (!name || room <= 0) return { full: false, short: false };
        const whole = name.getBoundingClientRect().width;
        const detail = detailOf(name);
        const rest = detail ? detail.getBoundingClientRect().width : 0;
        return {
          full: whole + BAND_GAP <= room,
          short: whole - rest + BAND_GAP <= room,
        };
      });
      items.forEach((band, i) => {
        const { full, short } = fits[i];
        band.toggleAttribute('data-bare', !short);
        band.toggleAttribute('data-short', short && !full);
      });
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    for (const band of items) {
      observer.observe(band);
      const name = band.firstElementChild;
      if (name) observer.observe(name);
      const detail = detailOf(name);
      if (detail) observer.observe(detail);
    }
    return () => observer.disconnect();
  }, []);

  const choose = (index: number, how: 'pointer' | 'keys') => {
    const bar = bars[index];
    if (bar && !props.readOnly) props.onSelect(bar.key, how);
  };
  const focus = (index: number) => {
    const node = barsBox.current?.children[index];
    if (node instanceof HTMLButtonElement) node.focus({ preventScroll: true });
  };

  const handOver = (span: WaveSpan, from: number, to: number) => {
    const low = bars[Math.min(from, to)];
    const high = bars[Math.max(from, to)];
    if (low && high && low !== high) span.onSelect(low.key, high.key);
  };

  // A span follows the pointer wherever it goes, so it listens on the
  // document until the button is released.
  const startSpan = (span: WaveSpan, from: number, first: number) => {
    let to = first;
    setMarked({ from, to, how: 'pointer' });
    const finish = (apply: boolean) => {
      endSpan.current?.();
      setMarked(null);
      if (gesture.current) gesture.current.held = false;
      if (apply) handOver(span, from, to);
    };
    const follow = (event: globalThis.PointerEvent) => {
      const box = barsBox.current?.getBoundingClientRect();
      if (!box) return;
      const index = Math.min(
        barAt(event.clientX, box.left, box.width, slots),
        count - 1,
      );
      if (index === to) return;
      to = index;
      setMarked({ from, to, how: 'pointer' });
    };
    const up = () => finish(true);
    const drop = () => finish(false);
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') finish(false);
    };
    document.addEventListener('pointermove', follow);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', drop);
    document.addEventListener('keydown', key);
    window.addEventListener('blur', drop);
    endSpan.current = () => {
      endSpan.current = null;
      document.removeEventListener('pointermove', follow);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', drop);
      document.removeEventListener('keydown', key);
      window.removeEventListener('blur', drop);
    };
  };

  const move = (event: KeyboardEvent, from: number) => {
    if (span) {
      const keyed = marked?.how === 'keys' ? marked : null;
      if (keyed && (event.key === 'Enter' || event.key === 'Escape')) {
        // Enter would also click the bar and open it.
        event.preventDefault();
        setMarked(null);
        if (event.key === 'Enter') handOver(span, keyed.from, keyed.to);
        return;
      }
      const far = event.shiftKey
        ? spanStep(count, keyed ? keyed.to : from, event.key)
        : null;
      if (far !== null) {
        event.preventDefault();
        setMarked({ from: keyed ? keyed.from : from, to: far, how: 'keys' });
        return;
      }
      if (keyed && KEYS.has(event.key)) setMarked(null);
    }
    if (!KEYS.has(event.key)) return;
    event.preventDefault();
    const target = keyTarget(disabled, from, event.key);
    if (target === null) return;
    choose(target, 'keys');
    focus(target);
  };

  // Over the room kept for a goal, the pointer is on the last bar.
  const indexAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(
      barAt(event.clientX, box.left, box.width, slots),
      count - 1,
    );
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
    // A span in progress follows the document's moves.
    if (span && drag.scrubbing) return;
    const index = indexAt(event);
    if (
      !drag.scrubbing &&
      (Math.abs(event.clientX - drag.x) < DRAG_PX || index === drag.baseline)
    )
      return;
    drag.scrubbing = true;
    if (span) {
      startSpan(span, drag.baseline, index);
      return;
    }
    const target = nearestEnabled(disabled, index);
    if (target < 0 || target === drag.last) return;
    drag.last = target;
    choose(target, 'keys');
  };
  // A drag leaves focus on the bar it chose, so the keys carry on from there.
  const release = () => {
    const drag = gesture.current;
    if (!drag?.held) return;
    // A span ends on the document's release, wherever the pointer is.
    if (span && drag.scrubbing) return;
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
  const clickBar = (event: MouseEvent<HTMLDivElement>) => {
    const index = barIndexFromTarget(event.target, event.currentTarget);
    if (index >= 0 && !disabled[index]) choose(index, 'pointer');
  };
  const keyBar = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = barIndexFromTarget(event.target, event.currentTarget);
    if (index >= 0) move(event, index);
  };

  // Drawn over the bars, pressable or not: a goal's flag and the playhead.
  const low = marked ? Math.min(marked.from, marked.to) : 0;
  const high = marked ? Math.max(marked.from, marked.to) : 0;
  const naming =
    marked && span && bars[low] && bars[high]
      ? span.describe(bars[low].key, bars[high].key)
      : null;
  const shownTag = naming?.tag ?? tag;
  const marks = (
    <>
      {marked && (
        <span
          className="kit-wave-span"
          aria-hidden="true"
          style={
            {
              '--span-start': String(low),
              '--span-size': String(high - low + 1),
            } as CSSProperties
          }
        />
      )}
      {goal && (
        <span
          className="kit-wave-goal"
          aria-hidden="true"
          data-beyond={beyond ? '' : undefined}
          style={
            {
              '--goal-from': String(goal.from),
              '--goal-at': String(goalAt),
            } as CSSProperties
          }
        >
          <span className="kit-wave-goal-track" />
          <span className="kit-wave-goal-flag">
            <span className="kit-wave-goal-label">{goal.label}</span>
          </span>
        </span>
      )}
      {count > 0 && <span className="kit-wave-playhead" aria-hidden="true" />}
    </>
  );

  return (
    <div
      // Watched only while a bar breathes: off-screen, its loop pauses.
      ref={live ? inView : undefined}
      className={[
        'kit-wave',
        count > DENSE && 'is-dense',
        look === 'mirrored' && 'is-mirrored',
        readOnly && 'is-readonly',
        (tag || span) && 'has-tag',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      data-spanning={marked ? '' : undefined}
      style={
        {
          '--count': String(Math.max(count, 1)),
          '--slots': String(slots),
          '--at': String(at),
        } as CSSProperties
      }
    >
      {shownTag && (
        // Placed at the playhead's share of the width, and anchored there by
        // the same share of its own, so it never leaves the wave.
        <span
          className="kit-wave-tag"
          aria-hidden="true"
          style={
            {
              '--tag-at': String(
                (marked ? (low + high + 1) / 2 : at + 0.5) / slots,
              ),
            } as CSSProperties
          }
        >
          <b>{shownTag.title}</b>
          {shownTag.text !== undefined && (
            <>
              {' '}
              {shownTag.color && (
                <span
                  className="kit-wave-tag-swatch"
                  aria-hidden="true"
                  style={{ '--tag-color': shownTag.color } as CSSProperties}
                />
              )}
              {shownTag.text}
            </>
          )}
        </span>
      )}
      {readOnly ? (
        <div
          className="kit-wave-bars"
          role="img"
          aria-label={label}
          aria-describedby={describedBy}
        >
          {bars.map((bar, i) => (
            <span
              key={bar.key}
              className={barClasses[i]}
              data-gap={bar.disabled ? '' : undefined}
              data-live={bar.live ? '' : undefined}
              style={barStyles[i]}
            >
              <span className="kit-wave-fill" />
            </span>
          ))}
          {marks}
        </div>
      ) : (
        // No pointer capture: Chromium would send a plain click to the
        // group, not to the bar under it.
        <div
          ref={barsBox}
          className="kit-wave-bars"
          role="group"
          aria-label={label}
          aria-describedby={describedBy}
          onBlur={(event) => {
            if (
              marked?.how === 'keys' &&
              !event.currentTarget.contains(event.relatedTarget)
            )
              setMarked(null);
          }}
          onPointerDown={press}
          onPointerMove={scrub}
          onPointerUp={release}
          onPointerCancel={release}
          onPointerLeave={release}
          onClickCapture={settle}
          onClick={clickBar}
          onKeyDown={keyBar}
        >
          {bars.map((bar, i) => (
            <button
              key={bar.key}
              type="button"
              className={barClasses[i]}
              aria-label={bar.label}
              aria-pressed={bar.key === selected}
              data-index={i}
              data-live={bar.live ? '' : undefined}
              data-outside={marked && (i < low || i > high) ? '' : undefined}
              disabled={bar.disabled}
              tabIndex={i === stop ? 0 : -1}
              style={barStyles[i]}
            >
              <span className="kit-wave-fill" />
            </button>
          ))}
          {marks}
        </div>
      )}
      {span && (
        <p className="sr-only" role="status">
          {marked?.how === 'keys' ? naming?.spoken : ''}
        </p>
      )}
      {ticks.length > 0 && (
        <div
          // New ticks are a new row, so the observer sees every label.
          key={ticksKey}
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
          key={bandsKey}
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
              title={band.label + (band.detail ?? '')}
              // Bare until measured to fit. React never rewrites this
              // unchanged prop, and new bands are a new row, bare again.
              data-bare=""
            >
              <span className="kit-wave-band-name">
                {band.label}
                {band.detail && (
                  <span className="kit-wave-band-detail">{band.detail}</span>
                )}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const barIndexFromTarget = (
  target: EventTarget | null,
  container: HTMLElement,
): number => {
  if (!(target instanceof Element)) return -1;
  const button = target.closest('button.kit-wave-bar');
  if (!button || !container.contains(button)) return -1;
  const raw = button.getAttribute('data-index');
  if (raw === null) return -1;
  const index = Number(raw);
  return Number.isInteger(index) ? index : -1;
};

const barClass = (bar: WaveBar) =>
  ['kit-wave-bar', bar.hollow && 'is-hollow', bar.faded && 'is-faded']
    .filter(Boolean)
    .join(' ');

const barStyle = (bar: WaveBar, i: number, max: number) =>
  ({
    '--i': String(i),
    '--h': max > 0 ? String(bar.value / max) : '0',
    ...(bar.color ? { '--bar-color': bar.color } : {}),
  }) as CSSProperties;
