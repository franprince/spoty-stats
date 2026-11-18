import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LifeChapter } from '../../shared/explore';
import type { EraName } from '../../shared/listening-stories';
import { api } from '../../api';

/**
 * A life chapter as Home shows it: title and days only. The private note is
 * dropped here, so no Home component can render it.
 */
export interface HomeChapter {
  id: string;
  title: string;
  from_day: string;
  to_day: string;
  /** 1 for the earliest chapter; the text shown on a marker. */
  number: number;
}
export interface TimelineNames {
  chapters: HomeChapter[];
  /** Era name by local month (YYYY-MM). */
  eras: Record<string, string>;
  /** What could not be loaded, in plain words. */
  problems: string[];
}
/** Markers shown on one month tile before "+N". */
export const TILE_MARKERS = 2;
/** Chapters named beside one year before "+N more". */
export const YEAR_CHAPTERS = 6;

const isDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Read `/api/chapters`, oldest first. Anything malformed is left out. */
export function homeChapters(body: unknown): HomeChapter[] {
  const list = (body as { chapters?: unknown } | null | undefined)?.chapters;
  if (!Array.isArray(list)) return [];
  return (list as Partial<LifeChapter>[])
    .filter(
      (item) =>
        !!item &&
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
      from_day: item.from_day!,
      to_day: item.to_day!,
    }))
    .sort(
      (a, b) =>
        a.from_day.localeCompare(b.from_day) ||
        a.to_day.localeCompare(b.to_day) ||
        a.id.localeCompare(b.id),
    )
    .map((item, index) => ({ ...item, number: index + 1 }));
}
/** Read `/api/listening-era-names` into a month lookup. */
export function eraNames(body: unknown): Record<string, string> {
  const list = (body as { era_names?: unknown } | null | undefined)?.era_names;
  const names: Record<string, string> = {};
  if (!Array.isArray(list)) return names;
  for (const item of list as Partial<EraName>[])
    if (
      item &&
      typeof item.month === 'string' &&
      /^\d{4}-\d{2}$/.test(item.month) &&
      typeof item.name === 'string' &&
      item.name.trim()
    )
      names[item.month] = item.name.trim();
  return names;
}
/**
 * Chapters are whole local days, inclusive at both ends. A chapter covers a
 * month when at least one of its days falls in it: one that ends on the 1st or
 * starts on the last day still counts.
 */
export const chaptersInMonth = (chapters: HomeChapter[], month: string) =>
  chapters.filter(
    (chapter) =>
      chapter.from_day.slice(0, 7) <= month &&
      month <= chapter.to_day.slice(0, 7),
  );
/** Chapters covering any of the given months, each once. */
export const chaptersInMonths = (chapters: HomeChapter[], months: string[]) =>
  chapters.filter((chapter) =>
    months.some(
      (month) =>
        chapter.from_day.slice(0, 7) <= month &&
        month <= chapter.to_day.slice(0, 7),
    ),
  );

const dayFormat = new Intl.DateTimeFormat('en', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
// Chapter days are calendar labels already, so format them in UTC.
const dayName = (day: string) => dayFormat.format(new Date(day + 'T00:00:00Z'));
export const chapterRange = (chapter: HomeChapter) =>
  chapter.from_day === chapter.to_day
    ? dayName(chapter.from_day)
    : `${dayName(chapter.from_day)} – ${dayName(chapter.to_day)}`;
/** The tile's spoken suffix: the same cap as the visible markers. */
export function chapterLabel(chapters: HomeChapter[]) {
  if (!chapters.length) return '';
  const shown = chapters.slice(0, TILE_MARKERS).map((item) => item.title);
  const more = chapters.length - shown.length;
  return `, ${chapters.length === 1 ? 'chapter' : 'chapters'}: ${shown.join(', ')}${more ? ` and ${more} more` : ''}`;
}

/**
 * Owner-written names for the timeline. They are not part of the cached
 * timeline: each has its own small request, sent once the timeline has
 * answered, and Home carries on without either.
 */
export function useTimelineNames(enabled: boolean): TimelineNames {
  // The same key Explore's Life chapters reads and invalidates after an edit.
  const chapters = useQuery({
    queryKey: ['chapters'],
    queryFn: () => api<{ chapters: LifeChapter[] }>('/api/chapters'),
    enabled,
  });
  const eras = useQuery({
    queryKey: ['era-names'],
    queryFn: () => api<{ era_names: EraName[] }>('/api/listening-era-names'),
    enabled,
  });
  const chaptersFailed = chapters.isError && chapters.data === undefined;
  const erasFailed = eras.isError && eras.data === undefined;
  return useMemo(
    () => ({
      chapters: homeChapters(chapters.data),
      eras: eraNames(eras.data),
      problems: [
        chaptersFailed ? 'Life chapters' : '',
        erasFailed ? 'Era names' : '',
      ].filter(Boolean),
    }),
    [chapters.data, eras.data, chaptersFailed, erasFailed],
  );
}
