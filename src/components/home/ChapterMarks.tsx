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
 * One year's life chapters under the timeline, headed by the year, by number
 * and title. A chapter that crosses a new year is listed under both.
 */
export function YearChapters({
  names,
  year,
  months,
}: {
  names: NamesData;
  year: string;
  /** The months shown for this year: only chapters reaching one are named. */
  months: string[];
}) {
  const chapters = chaptersInMonths(names.chapters, months);
  if (!chapters.length) return null;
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
