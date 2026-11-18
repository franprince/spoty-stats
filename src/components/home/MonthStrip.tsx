import { useRef, type KeyboardEvent } from 'react';
import type { HomeMonth } from '../../shared/home-timeline';
import type { StoryMedia } from '../../shared/listening-stories';
import { StoryArtwork } from '../listening-stories/StoryArtwork';
import { date, pct, shortMonth, tileLabel } from './format';
import { TileChapters, YearChapters } from './ChapterMarks';
import {
  chapterLabel,
  chaptersInMonth,
  chaptersInMonths,
  type HomeChapter,
} from './timeline-names';

export function MonthStrip({
  months,
  media,
  selected,
  onSelect,
  chapters = [],
}: {
  months: HomeMonth[];
  media: Record<string, StoryMedia>;
  selected: string | null;
  onSelect: (month: string) => void;
  /** Life chapters, when they have loaded. The strip works without them. */
  chapters?: HomeChapter[];
}) {
  const tiles = useRef(new Map<string, HTMLButtonElement>());
  const listened = months.filter((m) => m.events > 0).map((m) => m.month);
  const years = [...new Set(months.map((m) => m.month.slice(0, 4)))].sort(
    (a, b) => b.localeCompare(a),
  );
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
    onSelect(target);
    tiles.current.get(target)?.focus();
  };
  return (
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
            <h2 id={`home-year-${year}`}>{year}</h2>
            <YearChapters
              year={year}
              chapters={chaptersInMonths(
                chapters,
                rows.map((m) => m.month),
              )}
            />
            <div className="home-year-row">
              {rows.map((m, index) => {
                const lead = m.leaders[0];
                const covering = chaptersInMonth(chapters, m.month);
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
                    aria-label={tileLabel(m) + chapterLabel(covering)}
                    aria-pressed={m.month === selected}
                    disabled={!m.events}
                    tabIndex={m.month === selected ? 0 : -1}
                    onClick={() => onSelect(m.month)}
                    onKeyDown={(event) => move(event, m.month)}
                  >
                    {m.events > 0 && lead ? (
                      <StoryArtwork
                        className="home-tile-art"
                        media={media['artist:' + lead.key]}
                        name={lead.name}
                        identity={lead.key}
                      />
                    ) : (
                      <span className="home-tile-art home-tile-blank" />
                    )}
                    <span className="home-tile-month" aria-hidden="true">
                      {shortMonth.format(date(m.month))}
                    </span>
                    <span className="home-tile-share" aria-hidden="true">
                      {m.events ? (lead ? pct(lead.share) : '?') : '–'}
                    </span>
                    <TileChapters chapters={covering} />
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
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
    </div>
  );
}
