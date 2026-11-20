import type { OnThisDay, OnThisDayYear } from '../../shared/on-this-day';

/** One tape in the tower: a year's date, and its records, or none. */
export type Tape = { year: number; day: string; record: OnThisDayYear | null };

const leap = (year: number) =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/**
 * Every year the date can be looked back on, newest first: from the first
 * year whose date falls on or after the first counted day, to last year under
 * All history, or to the newest year with records under any other period
 * (later years lie outside it). Years in that span without records are blank
 * tapes. 29 February is a tape only in leap years. No records at all, no
 * tower.
 */
export function tapeYears(data: OnThisDay, wholeHistory: boolean): Tape[] {
  if (!data.years.length || !data.first_day) return [];
  const monthDay = data.day.slice(5);
  const records = new Map(data.years.map((year) => [year.year, year]));
  const recorded = [...records.keys()];
  const startsLate = data.first_day.slice(5) > monthDay;
  const first = Math.min(
    Number(data.first_day.slice(0, 4)) + (startsLate ? 1 : 0),
    ...recorded,
  );
  const last = wholeHistory
    ? Math.max(Number(data.day.slice(0, 4)) - 1, ...recorded)
    : Math.max(...recorded);
  const tapes: Tape[] = [];
  for (let year = last; year >= first; year--) {
    if (monthDay === '02-29' && !leap(year)) continue;
    const record = records.get(year) ?? null;
    tapes.push({ year, day: record?.day ?? `${year}-${monthDay}`, record });
  }
  return tapes;
}

/** The oldest year with records: where the rewind stops. */
export function landingYear(tapes: Tape[]): number | null {
  for (let i = tapes.length - 1; i >= 0; i--)
    if (tapes[i].record) return tapes[i].year;
  return null;
}

/** "a year ago", "10 years ago". */
export function yearsAgo(year: number, thisYear: number): string {
  const years = thisYear - year;
  return years === 1 ? 'a year ago' : `${years} years ago`;
}

/** How much of the history, first year to today, lies before a year. */
export function woundShare(year: number, first: number, today: number) {
  if (today <= first) return 1;
  return Math.min(Math.max((year - first) / (today - first), 0), 1);
}

/** The rewind's lead-in on today, before the first step. */
export const REWIND_LEAD_MS = 300;
/** A user's wind steps a year at a time at this pace. */
export const WIND_STEP_MS = 240;

/** A rewind's step, so the lead-in and every step fit within 1.9s. */
export function stepDelay(steps: number): number {
  return Math.min(WIND_STEP_MS, Math.floor(1600 / Math.max(1, steps)));
}
