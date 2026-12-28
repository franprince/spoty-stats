import type { ParsedChapter } from '../../shared/chapters';
import type { Filters } from '../../shared/types';

/** Newest first by start day, breaking ties by end day descending then id. */
export function orderPeriodChapters(
  chapters: readonly ParsedChapter[],
): ParsedChapter[] {
  return [...chapters].sort(
    (a, b) =>
      b.from_day.localeCompare(a.from_day) ||
      b.to_day.localeCompare(a.to_day) ||
      a.id.localeCompare(b.id),
  );
}

/** The saved chapter whose span matches an active custom range, or null. */
export function selectedChapter(
  filters: Pick<Filters, 'range' | 'from' | 'to'>,
  chapters: readonly ParsedChapter[] = [],
): ParsedChapter | null {
  if (filters.range !== 'custom' || !filters.from || !filters.to) return null;
  return (
    chapters.find(
      (chapter) =>
        chapter.from_day === filters.from && chapter.to_day === filters.to,
    ) ?? null
  );
}
