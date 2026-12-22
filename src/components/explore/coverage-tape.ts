/**
 * Coverage as tape: a year of the archive cut into month tapes. The tape runs
 * from the archive's first local day with a record to its last. A day on the
 * tape with no record is part of a blank stretch (a gap); a day before the
 * first or after the last is not on the tape at all, so it is never a gap.
 */
export type CoverageDay = {
  day: string;
  total: number;
  sources: Record<string, number>;
};
export type Gap = { from: string; to: string; days: number };
export type MonthTape = {
  /** 0–11. */
  month: number;
  /** Days in the month. */
  days: number;
  /** Days within [first, last]. */
  onTape: number;
  /** Days with records. */
  recorded: number;
  /** The sum of the days' totals. */
  records: number;
  /** Blank stretches, clipped to the month. */
  gaps: Gap[];
};
export type YearTape = {
  year: number;
  onTape: number;
  recorded: number;
  records: number;
  months: MonthTape[];
  /** Blank stretches, clipped to the year. */
  gaps: Gap[];
};
export type YearSummary = {
  year: number;
  onTape: number;
  recorded: number;
  records: number;
  monthOnTape: number[];
  monthRecorded: number[];
  gapCount: number;
  longestGap: Gap | null;
};

const pad = (n: number) => String(n).padStart(2, '0');
/** The `YYYY-MM-DD` label of a day, counted in UTC (labels are local days). */
const label = (year: number, month: number, day: number) =>
  `${year}-${pad(month + 1)}-${pad(day)}`;
export const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/** Where a day sits on the tape: off it, recorded, or in a blank stretch. */
export function dayState(
  day: string,
  recorded: boolean,
  first: string | null,
  last: string | null,
): 'off' | 'recorded' | 'gap' {
  if (recorded) return 'recorded';
  if (!first || !last || day <= first || day >= last) return 'off';
  return 'gap';
}

/** Runs of gap days in order, as gaps. */
function runs(states: { day: string; gap: boolean }[]): Gap[] {
  const gaps: Gap[] = [];
  let open: Gap | null = null;
  for (const { day, gap } of states) {
    if (gap) {
      if (open) {
        open.to = day;
        open.days++;
      } else {
        open = { from: day, to: day, days: 1 };
        gaps.push(open);
      }
    } else open = null;
  }
  return gaps;
}

export function yearTape(
  year: number,
  days: CoverageDay[],
  first: string | null,
  last: string | null,
): YearTape {
  const totals = new Map(days.map((item) => [item.day, item.total]));
  const all: { day: string; gap: boolean }[] = [];
  const months = Array.from({ length: 12 }, (_, month): MonthTape => {
    const length = daysInMonth(year, month);
    const states = Array.from({ length }, (_, index) => {
      const day = label(year, month, index + 1);
      const total = totals.get(day) ?? 0;
      const state = dayState(day, total > 0, first, last);
      const onTape =
        state !== 'off' || (!!first && !!last && day >= first && day <= last);
      return { day, total, state, onTape, gap: state === 'gap' };
    });
    all.push(...states);
    return {
      month,
      days: length,
      onTape: states.filter((s) => s.onTape).length,
      recorded: states.filter((s) => s.state === 'recorded').length,
      records: states.reduce((sum, s) => sum + s.total, 0),
      gaps: runs(states),
    };
  });
  return {
    year,
    onTape: months.reduce((sum, m) => sum + m.onTape, 0),
    recorded: months.reduce((sum, m) => sum + m.recorded, 0),
    records: months.reduce((sum, m) => sum + m.records, 0),
    months,
    gaps: runs(all),
  };
}

/** A day's colour step by its records: 0; 1; under 4; under 8; more. */
export function dayLevel(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count < 4) return 2;
  if (count < 8) return 3;
  return 4;
}

const short = new Intl.DateTimeFormat('en', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});
const dayWords = (day: string) => short.format(new Date(day + 'T00:00:00Z'));
const span = (gap: Gap) =>
  gap.days === 1
    ? `1 day, ${dayWords(gap.from)}`
    : `${gap.days} days, ${dayWords(gap.from)} – ${dayWords(gap.to)}`;

/** The blank stretches in words, so a gap is never only drawn. */
export function gapWords(
  tape:
    | {
        gaps: Gap[];
        recorded: number;
        onTape: number;
      }
    | {
        gapCount: number;
        longestGap: Gap | null;
        recorded: number;
        onTape: number;
      },
): string {
  if (tape.recorded === 0) return 'No records';
  if ('gaps' in tape) {
    if (!tape.gaps.length) return 'No blank stretches';
    if (tape.gaps.length === 1) return `1 blank stretch, ${span(tape.gaps[0])}`;
    const longest = tape.gaps.reduce((a, b) => (b.days > a.days ? b : a));
    return `${tape.gaps.length} blank stretches, longest ${span(longest)}`;
  }
  if (!tape.gapCount || !tape.longestGap) return 'No blank stretches';
  if (tape.gapCount === 1) return `1 blank stretch, ${span(tape.longestGap)}`;
  return `${tape.gapCount} blank stretches, longest ${span(tape.longestGap)}`;
}

/**
 * A month's cell in a year's strip, by the share of its days on the tape that
 * have records: `off` (none on the tape), `blank` (none recorded), then 1–4
 * for up to a quarter, a half, three quarters, and more.
 */
export function monthShare(month: {
  onTape: number;
  recorded: number;
}): 'off' | 'blank' | '1' | '2' | '3' | '4' {
  if (!month.onTape) return 'off';
  if (!month.recorded) return 'blank';
  const share = month.recorded / month.onTape;
  return share <= 0.25 ? '1' : share <= 0.5 ? '2' : share <= 0.75 ? '3' : '4';
}

/** Recorded ÷ on the tape, 0 when nothing is on the tape. */
export const tapeLevel = (tape: { recorded: number; onTape: number }) =>
  tape.onTape ? tape.recorded / tape.onTape : 0;
