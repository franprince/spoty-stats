import type { MouseEvent } from 'react';
import { locationSearch } from '../../navigation';
import { ChapterMark } from './ChapterMarks';
import { monthName } from './format';
import { chapterRange, chaptersInMonth } from './names-data';
import type { NamesData } from './names-types';

/**
 * The owner's names for one month: its era name and the life chapters that
 * cover it. Two different things, so each row says which it is.
 */
export function MonthNames({
  month,
  names,
  onOpenChapters,
}: {
  month: string;
  names: NamesData;
  onOpenChapters?: () => void;
}) {
  const chapters = chaptersInMonth(names.chapters, month);
  const era = names.eras[month];
  const open = (event: MouseEvent) => {
    // Keep new-tab clicks working; otherwise stay inside the app.
    if (!onOpenChapters || event.metaKey || event.ctrlKey || event.shiftKey)
      return;
    event.preventDefault();
    onOpenChapters();
  };
  if (!era && !chapters.length && !names.problems.length) return null;
  return (
    <div className="home-names">
      {(era || chapters.length > 0) && (
        <ul aria-label={`Your names for ${monthName(month)}`}>
          {era && (
            <li>
              <span className="home-name-kind">Era name</span>
              <strong>{era}</strong>
            </li>
          )}
          {chapters.map((chapter) => (
            <li key={chapter.id}>
              <span className="home-name-kind">Chapter</span>
              <ChapterMark chapter={chapter} />
              <strong>{chapter.title}</strong>
              <span className="home-name-range">{chapterRange(chapter)}</span>
            </li>
          ))}
        </ul>
      )}
      {chapters.length > 0 && (
        <a
          className="home-names-link"
          href={locationSearch({ tab: 'explore', section: 'chapters' })}
          onClick={open}
        >
          Open Life chapters in Explore
        </a>
      )}
      {names.problems.length > 0 && (
        <p className="home-note" role="note">
          {names.problems.join(' and ')} couldn’t be loaded. The rest of Home is
          unaffected.
        </p>
      )}
    </div>
  );
}
