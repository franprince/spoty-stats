import type { HomeTimeline } from '../../shared/home-timeline';
import { MILESTONE_RULES } from '../../shared/milestones';
import { number, monthName } from './format';

const HOUR = 3_600_000;

/** The first mark above `value`: the listed ones, then every `every` after. */
export function nextMark(
  value: number,
  listed: readonly number[],
  every: number,
): number {
  for (let index = 0; ; index++) {
    const mark =
      index < listed.length
        ? listed[index]
        : listed.at(-1)! + every * (index - listed.length + 1);
    if (mark > value) return mark;
  }
}

export type HomeGoal = {
  threshold: number; // next listens mark
  remaining: number; // listens to it
  pace: {
    perMonth: number;
    months: number;
    first: string;
    last: string;
  } | null;
  eta: number | null; // months to the mark at that pace, rounded to halves
  hours: { threshold: number; remaining: number } | null; // remaining in whole hours, rounded up
  wave: { from: number; at: number } | null; // bars from the left edge; at is unrounded
};

const PACE_MONTHS = 12;
const daysIn = (month: string) =>
  new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();

/**
 * The way to the next listens and hours marks, computed as the server does,
 * and paced by the average of the latest twelve complete months with
 * listening. Only over All history, with at least one counted listen.
 */
export function homeGoal(
  timeline: HomeTimeline,
  allHistory: boolean,
): HomeGoal | null {
  const { summary, to } = timeline;
  if (!allHistory || summary.events <= 0 || !to) return null;
  const rules = MILESTONE_RULES;
  const threshold = nextMark(summary.events, rules.listens, rules.listensEvery);
  const remaining = threshold - summary.events;
  const sorted = [...timeline.months].sort((a, b) =>
    a.month.localeCompare(b.month),
  );
  const paced = sorted
    .filter((x) => x.events > 0 && !x.partial)
    .slice(-PACE_MONTHS);
  const pace = paced.length
    ? {
        perMonth: paced.reduce((sum, x) => sum + x.events, 0) / paced.length,
        months: paced.length,
        first: paced[0].month,
        last: paced.at(-1)!.month,
      }
    : null;
  const hours =
    summary.measured_events === 0
      ? null
      : (() => {
          const mark = nextMark(
            summary.measured_ms / HOUR,
            rules.hours,
            rules.hoursEvery,
          );
          return {
            threshold: mark,
            remaining: Math.ceil((mark * HOUR - summary.measured_ms) / HOUR),
          };
        })();
  let wave: HomeGoal['wave'] = null;
  if (pace && sorted.length) {
    const last = sorted.at(-1)!.month;
    const elapsed =
      to.slice(0, 7) === last ? +to.slice(8, 10) / daysIn(last) : 1;
    const from = sorted.length - 1 + elapsed;
    wave = { from, at: from + remaining / pace.perMonth };
  }
  return {
    threshold,
    remaining,
    pace,
    eta: pace ? Math.round((remaining / pace.perMonth) * 2) / 2 : null,
    hours,
    wave,
  };
}

/** Time to the mark in halves of a month. */
export function etaWords(eta: number): string {
  if (eta < 1) return 'under a month';
  if (eta === 1) return 'about 1 month';
  return `about ${Math.floor(eta)}${eta % 1 ? '½' : ''} months`;
}

/** The goal as a sentence tail: the mark, the time at the pace, the hours. */
export function goalWords(
  goal: HomeGoal,
  options?: { readOnly?: boolean },
): string {
  const { pace, eta, hours } = goal;
  const scope = options?.readOnly ? 'the' : 'your';
  let words = `to ${number(goal.threshold)} listens`;
  if (pace && eta !== null)
    words += `: ${etaWords(eta)} at the pace of ${
      pace.months === 1
        ? `${scope} last month`
        : `${scope} last ${pace.months} months`
    }`;
  words += '.';
  if (hours)
    words += ` ${
      hours.remaining === 1 ? '1 hour' : `${number(hours.remaining)} hours`
    } to ${number(hours.threshold)} hours.`;
  return words;
}

/** The gap to the mark as a figure, with a true minus sign. */
export const gapFigure = (goal: HomeGoal) => `−${number(goal.remaining)}`;

/** How the pace was worked out, or null without one. */
export function paceNote(
  goal: HomeGoal,
  options?: { readOnly?: boolean },
): string | null {
  const { pace } = goal;
  if (!pace) return null;
  const scope = options?.readOnly ? 'the' : 'your';
  const perMonth = Math.round(pace.perMonth);
  if (pace.months === 1)
    return `The pace is ${scope} last complete month with listening, ${monthName(pace.first)}: ${number(perMonth)} ${perMonth === 1 ? 'listen' : 'listens'}.`;
  return `The pace is the average of ${scope} last ${pace.months} complete months with listening, ${monthName(pace.first)} to ${monthName(pace.last)}: ${number(perMonth)} listens a month.`;
}
