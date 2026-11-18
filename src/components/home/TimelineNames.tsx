import { useEffect, useMemo } from 'react';
import { TileChapters, YearChapters } from './ChapterMarks';
import { MonthNames } from './MonthNames';
import { chapterLabel, chaptersInMonth, useNamesData } from './names-data';
import type { TimelineNames } from './names-types';

/** Reads life chapters and era names and hands them, ready to draw, to Home. */
export function TimelineNamesLoader({
  onChange,
}: {
  onChange: (names: TimelineNames) => void;
}) {
  const data = useNamesData();
  const names = useMemo<TimelineNames>(
    () => ({
      ...data,
      label: (month) => chapterLabel(chaptersInMonth(data.chapters, month)),
      Tile: TileChapters,
      Year: YearChapters,
      Detail: MonthNames,
    }),
    [data],
  );
  useEffect(() => onChange(names), [names, onChange]);
  return null;
}
