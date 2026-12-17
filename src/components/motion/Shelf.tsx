import {
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { nameLength } from './shelf-name';
import { useInView } from './useInView';
import './shelf.css';

/** One record's spine: what it shows, what it is called, how thick it is. */
export type ShelfSpine = {
  id: string;
  /** Catalogue number, printed at the top. */
  cat: string;
  title: string;
  /** Printed at the foot, such as '2016–17'. */
  years: string;
  /** The spine button's accessible name: the printed text is decoration. */
  label: string;
  /** Any CSS colour, such as `identityColor(key)`; the ink is --on-accent. */
  color: string;
  /** Thickness in shelf units; a longer era is a thicker spine. */
  units: number;
  /** A single stands shorter than an album. */
  short?: boolean;
  /** A white-label test pressing with a "Now pressing" tag: the open record. */
  pressing?: boolean;
};
export type ShelfLegend = {
  title: string;
  items: { label: string; units: number; short?: boolean }[];
};

/** The gap between spines, in shelf units. */
export const SHELF_GAP = 0.6;

const STEPS: Record<string, number> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/**
 * Records on a shelf: spines standing on a ledge against a wall, oldest
 * first, each as thick as its `units`. Pressing a spine pulls it (`onPull`,
 * with the spine's button, so a page can fly something from it); the pulled
 * spine stands proud and is `aria-pressed`. One spine is a tab stop (the
 * pulled one, else the newest); arrow keys, Home and End move focus without
 * pulling.
 *
 * The unit scales so every spine fits the shelf's width, up to 10px. In a
 * narrow container (600px or less) the shelf becomes a pile, newest on top,
 * with names across. Under a playing moment the spines rise onto the shelf
 * one after another. The "Now pressing" dot pulses only while in view.
 */
export function Shelf({
  spines,
  pulled,
  onPull,
  label,
  legend,
  pressingLabel = 'Now pressing',
  className = '',
}: {
  spines: readonly ShelfSpine[];
  pulled: string | null;
  onPull: (id: string, spine: HTMLButtonElement) => void;
  /** The list's accessible name, such as "Records, oldest first". */
  label: string;
  legend?: ShelfLegend;
  pressingLabel?: string;
  className?: string;
}) {
  const inView = useInView<HTMLDivElement>();
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const [focused, setFocused] = useState<string | null>(null);
  const ids = spines.map((s) => s.id);
  const stop =
    (focused && ids.includes(focused) && focused) ||
    (pulled && ids.includes(pulled) && pulled) ||
    ids[ids.length - 1];
  const units =
    spines.reduce((sum, s) => sum + s.units, 0) +
    SHELF_GAP * Math.max(0, spines.length - 1);
  const move = (event: KeyboardEvent) => {
    const at = ids.indexOf((event.target as HTMLElement).dataset.spine ?? '');
    if (at < 0) return;
    let next: number | null = null;
    // In the pile the newest is on top, so up is the newer record.
    const pile =
      getComputedStyle(event.currentTarget).flexDirection === 'column-reverse';
    const vertical = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    if (event.key in STEPS) {
      const step = STEPS[event.key] * (pile && vertical ? -1 : 1);
      next = Math.min(ids.length - 1, Math.max(0, at + step));
    }
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = ids.length - 1;
    if (next === null) return;
    event.preventDefault();
    setFocused(ids[next]);
    buttons.current.get(ids[next])?.focus();
  };
  return (
    <div
      ref={inView}
      className={['kit-shelf', className].filter(Boolean).join(' ')}
      style={{ '--shelf-units': units } as CSSProperties}
    >
      <div className="kit-shelf-row">
        <div className="kit-shelf-stack">
          <ol className="kit-shelf-spines" aria-label={label} onKeyDown={move}>
            {spines.map((spine, index) => (
              <li key={spine.id} style={{ '--i': index } as CSSProperties}>
                <button
                  ref={(node) => {
                    if (node) buttons.current.set(spine.id, node);
                    else buttons.current.delete(spine.id);
                  }}
                  type="button"
                  className="kit-shelf-spine"
                  data-spine={spine.id}
                  data-short={spine.short ? '' : undefined}
                  data-pressing={spine.pressing ? '' : undefined}
                  data-long-years={spine.years.length > 4 ? '' : undefined}
                  aria-pressed={spine.id === pulled}
                  aria-label={spine.label}
                  tabIndex={spine.id === stop ? 0 : -1}
                  style={
                    {
                      '--spine': spine.color,
                      '--units': spine.units,
                      '--len': Math.max(4, nameLength(spine.title)),
                    } as CSSProperties
                  }
                  onFocus={() => setFocused(spine.id)}
                  onClick={(event) => onPull(spine.id, event.currentTarget)}
                >
                  <span className="kit-shelf-cat" aria-hidden="true">
                    {spine.cat}
                  </span>
                  <span className="kit-shelf-name" aria-hidden="true">
                    {spine.title}
                  </span>
                  <span className="kit-shelf-years" aria-hidden="true">
                    {spine.years}
                  </span>
                </button>
                {spine.pressing && (
                  <span className="kit-shelf-tag" aria-hidden="true">
                    <span className="kit-shelf-dot" />
                    {pressingLabel}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
        {legend && (
          <div className="kit-shelf-legend">
            <p>{legend.title}</p>
            <ul>
              {legend.items.map((item) => (
                <li key={item.label}>
                  <span
                    className="kit-shelf-mini"
                    aria-hidden="true"
                    data-short={item.short ? '' : undefined}
                    style={{ '--units': item.units } as CSSProperties}
                  />
                  {item.label}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
