import { useId } from 'react';
import { identityColor } from '../motion/identityColor';
import { YEAR_CHAPTERS, chaptersInMonths } from './names-data';
import type { HomeChapter, NamesData } from './names-types';
import './home-names.css';

/** A chapter's number over its own color: the number carries the meaning. */
export function ChapterMark({ chapter }: { chapter: HomeChapter }) {
  return (
    <span
      className="home-chapter-mark"
      style={{ borderBottomColor: identityColor(chapter.id) }}
      aria-hidden="true"
    >
      {chapter.number}
    </span>
  );
}

/**
 * The life chapters reaching the timeline's months, year by year, after the
 * summary or month view: they arrive late, so they never sit above it. Nothing
 * is drawn when no chapter reaches a month shown.
 */
export function TimelineChapters({
  names,
  months,
}: {
  names: NamesData;
  /** The timeline's months (YYYY-MM). */
  months: string[];
}) {
  const headingId = useId();
  const ordered = [...months].sort();
  const years = [...new Set(ordered.map((month) => month.slice(0, 4)))]
    .map((year) => ({
      year,
      chapters: chaptersInMonths(
        names.chapters,
        ordered.filter((month) => month.startsWith(year)),
      ),
    }))
    .filter((item) => item.chapters.length > 0);
  if (!years.length) return null;
  return (
    <section className="home-chapters" aria-labelledby={headingId}>
      <h2 id={headingId} className="home-subhead">
        Your life chapters
      </h2>
      {years.map((item) => (
        <YearChapters key={item.year} {...item} />
      ))}
    </section>
  );
}

/**
 * One year's life chapters, headed by the year, by number and title. A chapter
 * that crosses a new year is listed under both.
 */
function YearChapters({
  year,
  chapters,
}: {
  year: string;
  /** The chapters reaching a month shown in this year. */
  chapters: HomeChapter[];
}) {
  const more = chapters.length - YEAR_CHAPTERS;
  return (
    <div className="home-chapters-year">
      <h3>{year}</h3>
      <ul
        className="home-year-chapters"
        aria-label={`Life chapters in ${year}`}
      >
        {chapters.slice(0, YEAR_CHAPTERS).map((item) => (
          <li key={item.id} title={item.title}>
            <ChapterMark chapter={item} />
            <span className="home-chapter-title">{item.title}</span>
          </li>
        ))}
        {more > 0 && <li className="home-chapter-more">+{more} more</li>}
      </ul>
    </div>
  );
}
