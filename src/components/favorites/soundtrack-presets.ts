import { isValidIsoDate } from '../../shared/calendar';
import type { ParsedChapter } from '../../shared/chapters';
import type { Filters } from '../../shared/types';
import { selectedChapter } from '../filters/period-chapters';
import {
  yearDates,
  type RecordedSpan,
  type YearChoice,
} from '../filters/period-years';
import { datedPeriod } from '../filters/selection-label';

export interface DateRange {
  from: string;
  to: string;
}

export type SoundtrackPresetMatch =
  | { kind: 'full' }
  | { kind: 'chapter'; chapter: ParsedChapter }
  | { kind: 'year'; year: number }
  | { kind: 'custom' };

export type PreferredSoundtrackPreset =
  { kind: 'chapter'; id: string } | { kind: 'year'; year: number };

export interface ResolvedDashboardPeriod extends DateRange {
  label: string;
}

const rollingLabels: Record<'12m' | '6m' | '28d', string> = {
  '12m': 'Last 12 months',
  '6m': 'Last 6 months',
  '28d': 'Last 28 days',
};

function shiftDay(day: string, amount: number): string {
  const date = new Date(day + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function monthsBefore(day: string, months: number): string {
  const date = new Date(day + 'T12:00:00Z');
  const originalDay = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - months);
  const last = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(originalDay, last));
  return date.toISOString().slice(0, 10);
}

function formatLocalDay(timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(Date.now());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/** Clamp a valid date range into [boundsFrom, boundsTo]; null when invalid or disjoint. */
export function clampDateRange(
  from: string,
  to: string,
  boundsFrom: string,
  boundsTo: string,
): DateRange | null {
  if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) return null;
  if (
    !isValidIsoDate(boundsFrom) ||
    !isValidIsoDate(boundsTo) ||
    boundsFrom > boundsTo
  ) {
    return null;
  }
  if (to < boundsFrom || from > boundsTo) return null;
  const clampedFrom = from < boundsFrom ? boundsFrom : from;
  const clampedTo = to > boundsTo ? boundsTo : to;
  return clampedFrom <= clampedTo ? { from: clampedFrom, to: clampedTo } : null;
}

/** Calendar year bounds clamped to the available soundtrack bounds. */
export function clampYearRange(
  year: number,
  boundsFrom: string,
  boundsTo: string,
): DateRange | null {
  const { from, to } = yearDates(year);
  return clampDateRange(from, to, boundsFrom, boundsTo);
}

/**
 * Resolve the active dashboard filter into a clamped soundtrack date span
 * when it is valid and strictly narrower than full history.
 */
export function resolveDashboardPeriod(
  filters: Filters | undefined,
  archive: RecordedSpan | undefined,
  boundsFrom: string,
  boundsTo: string,
  timezone: string,
  chapters: readonly ParsedChapter[] = [],
): ResolvedDashboardPeriod | null {
  if (!filters || filters.range === 'all') return null;
  let rawFrom = '';
  let rawTo = '';
  let label = '';

  if (filters.range === 'custom') {
    rawFrom = filters.from;
    rawTo = filters.to;
    label =
      selectedChapter(filters, chapters)?.title ??
      datedPeriod(filters) ??
      'Custom dates';
  } else {
    // The dashboard anchors "latest" to the selected content, and the soundtrack
    // bounds end on the last music listen; the archive span covers all content.
    const endCandidate =
      filters.anchor === 'latest'
        ? filters.content === 'music'
          ? boundsTo
          : (archive?.last_day ?? boundsTo)
        : (archive?.day ?? formatLocalDay(filters.timezone || timezone));
    if (!isValidIsoDate(endCandidate)) return null;
    rawTo = endCandidate;
    rawFrom =
      filters.range === '28d'
        ? shiftDay(endCandidate, -27)
        : filters.range === '6m'
          ? monthsBefore(endCandidate, 6)
          : monthsBefore(endCandidate, 12);
    label = rollingLabels[filters.range];
  }

  const clamped = clampDateRange(rawFrom, rawTo, boundsFrom, boundsTo);
  if (!clamped) return null;
  if (clamped.from === boundsFrom && clamped.to === boundsTo) return null;
  return { ...clamped, label };
}

function chapterMatchesRange(
  chapter: ParsedChapter,
  from: string,
  to: string,
  boundsFrom: string,
  boundsTo: string,
): boolean {
  const clamped = clampDateRange(
    chapter.from_day,
    chapter.to_day,
    boundsFrom,
    boundsTo,
  );
  return (
    (from === chapter.from_day && to === chapter.to_day) ||
    (clamped !== null && from === clamped.from && to === clamped.to)
  );
}

function yearMatchesRange(
  year: number,
  from: string,
  to: string,
  boundsFrom: string,
  boundsTo: string,
): boolean {
  const exact = yearDates(year);
  const clamped = clampYearRange(year, boundsFrom, boundsTo);
  return (
    (from === exact.from && to === exact.to) ||
    (clamped !== null && from === clamped.from && to === clamped.to)
  );
}

/** Match custom soundtrack dates against saved chapters or recorded calendar years. */
export function matchSoundtrackPreset(
  period: 'full' | 'custom',
  from: string,
  to: string,
  years: readonly YearChoice[],
  chapters: readonly ParsedChapter[],
  boundsFrom: string,
  boundsTo: string,
  preferredPreset?: PreferredSoundtrackPreset | null,
): SoundtrackPresetMatch {
  if (period === 'full') return { kind: 'full' };

  if (preferredPreset?.kind === 'chapter') {
    const preferred = chapters.find(
      (chapter) => chapter.id === preferredPreset.id,
    );
    if (
      preferred &&
      chapterMatchesRange(preferred, from, to, boundsFrom, boundsTo)
    ) {
      return { kind: 'chapter', chapter: preferred };
    }
  } else if (preferredPreset?.kind === 'year') {
    const preferred = years.find(
      (choice) => choice.year === preferredPreset.year,
    );
    if (
      preferred &&
      yearMatchesRange(preferred.year, from, to, boundsFrom, boundsTo)
    ) {
      return { kind: 'year', year: preferred.year };
    }
  }

  for (const chapter of chapters) {
    if (chapterMatchesRange(chapter, from, to, boundsFrom, boundsTo)) {
      return { kind: 'chapter', chapter };
    }
  }

  for (const choice of years) {
    if (yearMatchesRange(choice.year, from, to, boundsFrom, boundsTo)) {
      return { kind: 'year', year: choice.year };
    }
  }

  return { kind: 'custom' };
}
