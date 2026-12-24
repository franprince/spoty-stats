export interface ParsedChapter {
  id: string;
  title: string;
  note: string;
  from_day: string;
  to_day: string;
}

const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Read `/api/chapters`, keeping each note. Anything malformed is left out. */
export function parseChapters(body: unknown): ParsedChapter[] {
  const list = (body as { chapters?: unknown } | null | undefined)?.chapters;
  if (!Array.isArray(list)) return [];
  return (list as Partial<ParsedChapter>[])
    .filter(
      (item) =>
        !!item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        !!item.title.trim() &&
        isDay(item.from_day) &&
        isDay(item.to_day) &&
        item.from_day <= item.to_day,
    )
    .map((item) => ({
      id: item.id!,
      title: item.title!.trim(),
      note: typeof item.note === 'string' ? item.note : '',
      from_day: item.from_day!,
      to_day: item.to_day!,
    }));
}

function lastDayOf(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Exact calendar-day span used when storing an observed era as a chapter. */
export function eraDateRange(month: string, endMonth?: string) {
  return {
    from_day: `${month}-01`,
    to_day: lastDayOf(endMonth ?? month),
  };
}

/** True only when a chapter's boundaries match the observed era span exactly. */
export function chapterMatchesEra(
  chapter: ParsedChapter | null | undefined,
  month: string,
  endMonth?: string,
): chapter is ParsedChapter {
  if (!chapter) return false;
  const { from_day, to_day } = eraDateRange(month, endMonth);
  return chapter.from_day === from_day && chapter.to_day === to_day;
}
