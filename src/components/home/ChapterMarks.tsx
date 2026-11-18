import { identityColor } from '../motion/identityColor';
import {
  TILE_MARKERS,
  YEAR_CHAPTERS,
  chaptersInMonth,
  chaptersInMonths,
} from './names-data';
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

/** Markers inside a month tile. The tile's own label names the chapters. */
export function TileChapters({
  names,
  month,
}: {
  names: NamesData;
  month: string;
}) {
  const chapters = chaptersInMonth(names.chapters, month);
  if (!chapters.length) return null;
  const more = chapters.length - TILE_MARKERS;
  return (
    <span
      className="home-tile-chapters"
      aria-hidden="true"
      title={chapters.map((item) => item.title).join(' · ')}
    >
      {chapters.slice(0, TILE_MARKERS).map((item) => (
        <ChapterMark key={item.id} chapter={item} />
      ))}
      {more > 0 && <span className="home-chapter-more">+{more}</span>}
    </span>
  );
}

/** The chapters behind one year's markers, by number and title. */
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
    <ul className="home-year-chapters" aria-label={`Life chapters in ${year}`}>
      {chapters.slice(0, YEAR_CHAPTERS).map((item) => (
        <li key={item.id} title={item.title}>
          <ChapterMark chapter={item} />
          <span className="home-chapter-title">{item.title}</span>
        </li>
      ))}
      {more > 0 && <li className="home-chapter-more">+{more} more</li>}
    </ul>
  );
}
