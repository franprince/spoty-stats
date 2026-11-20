import { number } from '../../api';
import { MILESTONE_RULES } from '../../shared/milestones';
import type { CatalogKind, EntityMonth } from '../../shared/types';
import { listens, monthName } from '../home/format';
import { tierOf, type Tier } from '../motion/certification';
import type { WaveBand, WaveBar } from '../motion/Waveform';

/** An artist's key as the server makes it for an ungrouped name. */
export const artistKeyOf = (name: string) =>
  name.normalize('NFC').trim().toLocaleLowerCase('en-US');

/**
 * The identity the deck is lit by (`identityColor`) and its initials are
 * drawn on: an artist's own key, and a song's or an album's artist's, so one
 * artist is one colour everywhere.
 */
export const detailsIdentity = (
  kind: CatalogKind,
  data: { key: string; artist: string },
) => (kind === 'artist' ? data.key : artistKeyOf(data.artist));

/**
 * One bar per month in the deck's colour, as tall as its counted listens; a
 * month without any is a gap. A year's tick on the first bar and each
 * January. Each label says the month's listens and the chart place.
 */
export function monthBars(months: EntityMonth[], color: string): WaveBar[] {
  return months.map((m, i) => ({
    key: m.month,
    value: m.events,
    label: !m.events
      ? `${monthName(m.month)}: no listens`
      : m.rank === null
        ? `${monthName(m.month)}: ${listens(m.events)}`
        : `${monthName(m.month)}: ${listens(m.events)}, number ${m.rank} that month`,
    color,
    ...(m.events === 0 && { disabled: true }),
    ...((i === 0 || m.month.endsWith('-01')) && { tick: m.month.slice(0, 4) }),
  }));
}

/** Each run of months at number one, as a band in the deck's colour. */
export function numberOneRuns(
  months: EntityMonth[],
  color: string,
): WaveBand[] {
  const bands: WaveBand[] = [];
  months.forEach((m, i) => {
    if (m.rank !== 1) return;
    const last = bands.at(-1);
    if (last && last.start + last.span === i) last.span++;
    else bands.push({ start: i, span: 1, color, label: 'Number one' });
  });
  for (const band of bands)
    if (band.span > 1) band.detail = `, ${band.span} months`;
  return bands;
}

/** The month with the most listens, the earlier on a tie; null without any. */
export function busiestMonth(months: EntityMonth[]): EntityMonth | null {
  let top: EntityMonth | null = null;
  for (const m of months) if (m.events > (top?.events ?? 0)) top = m;
  return top;
}

/**
 * The chart peak: the best monthly place, the first month it was reached,
 * and how many months held it. Null without a ranked month.
 */
export function chartPeak(
  months: EntityMonth[],
): { rank: number; first: string; months: number } | null {
  const ranked = months.filter((m) => m.rank !== null);
  if (!ranked.length) return null;
  const rank = Math.min(...ranked.map((m) => m.rank!));
  const at = ranked.filter((m) => m.rank === rank);
  return { rank, first: at[0].month, months: at.length };
}

/** What the read-only wave says as one picture. */
export function waveSummary(months: EntityMonth[]): string {
  const top = busiestMonth(months);
  if (!months.length || !top) return 'No counted listens per month.';
  const first = monthName(months[0].month);
  const last = monthName(months[months.length - 1].month);
  const most = `${monthName(top.month)}: ${number(top.events)}`;
  return months.length === 1
    ? `Counted listens in ${first}: ${number(top.events)}.`
    : `Counted listens per month, ${first} to ${last}. Most in ${most}.`;
}

export type Certification = {
  /** The rule the marks come from: artists and albums, or songs. */
  rule: 'artist' | 'song';
  tier: Tier | null;
  /** The highest mark reached, or null. */
  mark: number | null;
  /** The next mark, over All history only (R16); null past the last. */
  next: number | null;
  /** The way from `mark` to `next`, 0 to 1, over All history only. */
  progress: number | undefined;
};

/**
 * A certification within the selection: artists and albums at the artist
 * marks (1,000, 5,000, 10,000), as Home's albums; songs at the song marks
 * (250, 500, 1,000), as Milestones. Outside All history only what was
 * reached shows: no next mark and no progress (R16).
 */
export function certification(
  kind: CatalogKind,
  events: number,
  allHistory: boolean,
): Certification {
  const rule = kind === 'track' ? 'song' : 'artist';
  const marks: readonly number[] = MILESTONE_RULES[rule];
  const mark = marks.filter((value) => events >= value).at(-1) ?? null;
  const ahead = marks.find((value) => events < value) ?? null;
  const from = mark ?? 0;
  return {
    rule,
    tier: mark === null ? null : tierOf({ kind: rule, threshold: mark }),
    mark,
    next: allHistory ? ahead : null,
    progress: allHistory
      ? ahead === null
        ? 1
        : (events - from) / (ahead - from)
      : undefined,
  };
}
