import {
  yearDates,
  type RecordedSpan,
  type YearChoice,
} from '../filters/period-years';
import type { ParsedChapter } from '../../shared/chapters';
import type { ComparePeriods } from './discography/Liner';

export interface DeckPresetMatch {
  value: string;
  readoutLabel: string | null;
}

export interface QuickPairPreset {
  id: 'this-vs-last' | 'first-vs-latest' | 'last-two-chapters';
  label: string;
  periods: ComparePeriods;
}

const isIsoDay = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** Calendar year bounds, clamping the end date to `archive.last_day` when in progress. */
export function yearRange(
  year: number,
  archive?: RecordedSpan,
): { from: string; to: string } {
  const bounds = yearDates(year);
  const last = archive?.last_day;
  if (isIsoDay(last) && last.startsWith(`${year}-`) && last < bounds.to) {
    return { from: bounds.from, to: last };
  }
  return bounds;
}

/** Order saved chapters newest-first for deck preset menus. */
export function sortChaptersNewestFirst(
  chapters: ParsedChapter[],
): ParsedChapter[] {
  return [...chapters].sort(
    (a, b) =>
      b.from_day.localeCompare(a.from_day) ||
      b.to_day.localeCompare(a.to_day) ||
      a.id.localeCompare(b.id),
  );
}

/** Match an era's date bounds against saved chapters or recorded calendar years. */
export function matchDeckPreset(
  from: string,
  to: string,
  years: YearChoice[],
  chapters: ParsedChapter[],
  archive?: RecordedSpan,
): DeckPresetMatch {
  const chapter = chapters.find(
    (item) => item.from_day === from && item.to_day === to,
  );
  if (chapter) {
    return {
      value: `chapter:${chapter.id}`,
      readoutLabel: chapter.title,
    };
  }
  for (const choice of years) {
    const exact = yearDates(choice.year);
    const clamped = yearRange(choice.year, archive);
    if (from === exact.from && (to === clamped.to || to === exact.to)) {
      return {
        value: `year:${choice.year}`,
        readoutLabel: String(choice.year),
      };
    }
  }
  return { value: 'custom', readoutLabel: null };
}

/** Build the header quick-pair preset chips from available archive years and chapters. */
export function quickPairPresets(
  years: YearChoice[],
  chapters: ParsedChapter[],
  archive?: RecordedSpan,
): QuickPairPreset[] {
  const presets: QuickPairPreset[] = [];
  if (years.length >= 2) {
    const latest = yearRange(years[0].year, archive);
    const previous = yearRange(years[1].year, archive);
    presets.push({
      id: 'this-vs-last',
      label: 'This year vs last',
      periods: {
        earlier_from: previous.from,
        earlier_to: previous.to,
        later_from: latest.from,
        later_to: latest.to,
      },
    });
    if (years.length >= 3) {
      const first = yearRange(years[years.length - 1].year, archive);
      presets.push({
        id: 'first-vs-latest',
        label: 'First year vs latest',
        periods: {
          earlier_from: first.from,
          earlier_to: first.to,
          later_from: latest.from,
          later_to: latest.to,
        },
      });
    }
  }
  if (chapters.length >= 2) {
    const chronological = [...chapters].sort(
      (a, b) =>
        a.from_day.localeCompare(b.from_day) ||
        a.to_day.localeCompare(b.to_day) ||
        a.id.localeCompare(b.id),
    );
    const earlier = chronological[chronological.length - 2];
    const later = chronological[chronological.length - 1];
    presets.push({
      id: 'last-two-chapters',
      label: 'Last two chapters',
      periods: {
        earlier_from: earlier.from_day,
        earlier_to: earlier.to_day,
        later_from: later.from_day,
        later_to: later.to_day,
      },
    });
  }
  return presets;
}
