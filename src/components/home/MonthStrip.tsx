import {
  useId,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import type { HomeMonth } from '../../shared/home-timeline';
import type { StoryMedia } from '../../shared/listening-stories';
import { identityColor } from '../motion/identityColor';
import { Frame } from './Frame';
import { date, pct, shortMonth, tileLabel } from './format';
import type { TimelineNames } from './names-types';

/**
 * The timeline: one row per year, one square portrait per month with the
 * month and the leader's share under it, and a band under each run of months
 * the same artist led, so an era reads as one line.
 */
export function MonthStrip({
  months,
  media,
  selected,
  onSelect,
  names,
}: {
  months: HomeMonth[];
  media: Record<string, StoryMedia>;
  selected: string | null;
  onSelect: (month: string, how: 'pointer' | 'keys') => void;
  /** Life chapters, once they have loaded. The strip works without them. */
  names?: TimelineNames | null;
}) {
  const headingId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const tiles = useRef(new Map<string, HTMLButtonElement>());
  const listened = months.filter((m) => m.events > 0).map((m) => m.month);
  const years = [...new Set(months.map((m) => m.month.slice(0, 4)))].sort(
    (a, b) => b.localeCompare(a),
  );
  // With no month open, the latest listened month is the sheet's one tab stop.
  const current = selected ?? listened[listened.length - 1];
  // Narrow screens scroll the sheet sideways: start with that frame in view.
  // Done before the first paint, so nothing is seen to move.
  const initial = useRef(current);
  useLayoutEffect(() => {
    const box = scroller.current;
    const tile = initial.current && tiles.current.get(initial.current);
    if (!box || !tile || box.scrollWidth <= box.clientWidth) return;
    const edge = tile.offsetLeft + tile.offsetWidth + 16;
    if (edge > box.clientWidth) box.scrollLeft = edge - box.clientWidth;
  }, []);
  const move = (event: KeyboardEvent, month: string) => {
    const index = listened.indexOf(month);
    const target = {
      ArrowLeft: listened[index - 1],
      ArrowRight: listened[index + 1],
      Home: listened[0],
      End: listened[listened.length - 1],
    }[event.key];
    if (event.key in { ArrowLeft: 1, ArrowRight: 1, Home: 1, End: 1 })
      event.preventDefault();
    if (!target) return;
    onSelect(target, 'keys');
    tiles.current.get(target)?.focus();
  };
  return (
    <section className="home-sheet" aria-labelledby={headingId}>
      <div className="home-section-head">
        <h2 id={headingId}>Who led each month</h2>
        <p>
          Each picture is the month’s leading artist, with their share of its
          counted listens. A band runs under the months the same artist kept the
          lead. Choose a month to see it above.
        </p>
      </div>
      <div className="home-sheet-scroll" ref={scroller}>
        <div className="home-strip">
          {years.map((year) => {
            const rows = months
              .filter((m) => m.month.startsWith(year))
              .sort((a, b) => a.month.localeCompare(b.month));
            return (
              <section
                className="home-year"
                key={year}
                aria-labelledby={`home-year-${year}`}
              >
                <div className="home-year-head">
                  <h3 id={`home-year-${year}`}>{year}</h3>
                  {/* The year's chapters load later; their line is held. */}
                  <div className="home-year-names">
                    {names && (
                      <names.Year
                        names={names}
                        year={year}
                        months={rows.map((m) => m.month)}
                      />
                    )}
                  </div>
                </div>
                <div className="home-year-body">
                  <div className="home-year-row">
                    {rows.map((m, index) => {
                      const lead = m.leaders[0];
                      const state = !m.events
                        ? 'gap'
                        : m.partial
                          ? 'partial'
                          : !m.supported
                            ? 'unsupported'
                            : 'full';
                      return (
                        <button
                          key={m.month}
                          ref={(node) => {
                            if (node) tiles.current.set(m.month, node);
                            else tiles.current.delete(m.month);
                          }}
                          type="button"
                          className={`home-tile home-tile-${state}`}
                          style={
                            index === 0
                              ? { gridColumnStart: Number(m.month.slice(5)) }
                              : undefined
                          }
                          aria-label={
                            tileLabel(m) + (names?.label(m.month) ?? '')
                          }
                          aria-pressed={m.month === selected}
                          disabled={!m.events}
                          tabIndex={m.month === current ? 0 : -1}
                          onClick={() => onSelect(m.month, 'pointer')}
                          onKeyDown={(event) => move(event, m.month)}
                        >
                          <span className="home-tile-frame">
                            {m.events > 0 && lead ? (
                              <Frame
                                className="home-tile-art"
                                media={media['artist:' + lead.key]}
                                name={lead.name}
                                identity={lead.key}
                                width="110px"
                              />
                            ) : (
                              <span className="home-tile-art home-tile-blank" />
                            )}
                          </span>
                          <span className="home-tile-edge" aria-hidden="true">
                            <span className="home-tile-month">
                              {shortMonth.format(date(m.month))}
                            </span>
                            <span className="home-tile-share">
                              {m.events ? (lead ? pct(lead.share) : '?') : '–'}
                            </span>
                          </span>
                          {/* Chapter markers sit under the picture, never on it. */}
                          <span className="home-tile-marks">
                            {names && (
                              <names.Tile names={names} month={m.month} />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="home-year-reigns" aria-hidden="true">
                    {reigns(rows).map((run) => (
                      <span
                        key={run.start}
                        className="home-reign"
                        style={
                          {
                            gridColumn: `${run.start} / span ${run.span}`,
                            '--reign-color': identityColor(run.key),
                          } as CSSProperties
                        }
                        title={run.name}
                      >
                        {run.name}
                      </span>
                    ))}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      </div>
      <ul className="home-legend" aria-label="Month tile key">
        <li>
          <span
            className="home-swatch home-swatch-partial"
            aria-hidden="true"
          />
          Dashed outline: partial month, the selection or archive starts or ends
          inside it.
        </li>
        <li>
          <span
            className="home-swatch home-swatch-unsupported"
            aria-hidden="true"
          />
          Faded: fewer than 40 listens on 7 days, so shares can swing.
        </li>
        <li>
          <span className="home-swatch home-swatch-gap" aria-hidden="true" />
          Hatched: no recorded listening that month.
        </li>
      </ul>
    </section>
  );
}

/** Runs of consecutive recorded months in one year led by the same artist. */
function reigns(rows: HomeMonth[]) {
  const runs: { key: string; name: string; start: number; span: number }[] = [];
  for (const m of rows) {
    const lead = m.events > 0 ? m.leaders[0] : undefined;
    const column = Number(m.month.slice(5));
    const last = runs.at(-1);
    if (
      lead &&
      last &&
      last.key === lead.key &&
      last.start + last.span === column
    )
      last.span++;
    else if (lead)
      runs.push({ key: lead.key, name: lead.name, start: column, span: 1 });
  }
  return runs;
}
