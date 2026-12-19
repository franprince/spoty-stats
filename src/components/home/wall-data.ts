import type { HomeMonth } from '../../shared/home-timeline';
import type { StoryValue } from '../../shared/listening-stories';

/** How much a month's record can be trusted: the waveform's bar states. */
export type WallState = 'full' | 'partial' | 'few' | 'none' | 'unknown';

/** One month of a year row: its column, leader, share and state. */
export interface WallMonth {
  month: string;
  column: number;
  data: HomeMonth;
  lead: StoryValue | undefined;
  share: number;
  state: WallState;
}

/** A run of consecutive columns one artist led, within one half of a year. */
export interface WallBand {
  key: string;
  name: string;
  start: number;
  span: number;
  half: 1 | 2;
  joins: boolean;
}

/** One year's row: its months, tallest share, leader and bands. */
export interface WallYear {
  year: string;
  months: WallMonth[];
  tallest: number;
  counted: number;
  leader: { key: string; name: string; months: number } | null;
  bands: WallBand[];
}

const leaderOf = (m: HomeMonth) => (m.events > 0 ? m.leaders[0] : undefined);

function stateOf(m: HomeMonth, lead: StoryValue | undefined): WallState {
  if (m.events === 0) return 'none';
  if (!lead) return 'unknown';
  if (m.partial) return 'partial';
  return m.supported ? 'full' : 'few';
}

interface Tally {
  name: string;
  months: number;
  events: number;
  last: number;
}

function yearLeader(months: WallMonth[]): WallYear['leader'] {
  const tally = new Map<string, Tally>();
  months.forEach(({ lead }, index) => {
    if (!lead) return;
    const t = tally.get(lead.key) ?? {
      name: lead.name,
      months: 0,
      events: 0,
      last: index,
    };
    t.months++;
    t.events += lead.events;
    t.last = index;
    tally.set(lead.key, t);
  });
  let best: { key: string; t: Tally } | null = null;
  for (const [key, t] of tally) {
    if (
      !best ||
      t.months > best.t.months ||
      (t.months === best.t.months &&
        (t.events > best.t.events ||
          (t.events === best.t.events && t.last > best.t.last)))
    )
      best = { key, t };
  }
  return best && { key: best.key, name: best.t.name, months: best.t.months };
}

function bandsOf(months: WallMonth[]): WallBand[] {
  const bands: WallBand[] = [];
  for (const { lead, column } of months) {
    if (!lead) continue;
    const last = bands.at(-1);
    if (
      last &&
      last.key === lead.key &&
      last.start + last.span === column &&
      column !== 7
    ) {
      last.span++;
      continue;
    }
    bands.push({
      key: lead.key,
      name: lead.name,
      start: column,
      span: 1,
      half: column <= 6 ? 1 : 2,
      joins:
        column === 7 && last?.key === lead.key && last.start + last.span === 7,
    });
  }
  return bands;
}

/** Year rows, newest first. */
export function wallYears(months: HomeMonth[]): WallYear[] {
  const byYear = new Map<string, WallMonth[]>();
  [...months]
    .sort((a, b) => a.month.localeCompare(b.month))
    .forEach((data) => {
      const lead = leaderOf(data);
      const entry: WallMonth = {
        month: data.month,
        column: Number(data.month.slice(5, 7)),
        data,
        lead,
        share: lead?.share ?? 0,
        state: stateOf(data, lead),
      };
      const year = data.month.slice(0, 4);
      let bucket = byYear.get(year);
      if (!bucket) {
        bucket = [];
        byYear.set(year, bucket);
      }
      bucket.push(entry);
    });
  return [...byYear]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([year, row]) => ({
      year,
      months: row,
      tallest: Math.max(...row.map((m) => m.share)),
      counted: row.filter((m) => m.data.events > 0).length,
      leader: yearLeader(row),
      bands: bandsOf(row),
    }));
}

/** Whether the deck lists this month with the same counted listens. */
export function coversWhole(
  deck: HomeMonth[] | null,
  month: HomeMonth,
): boolean {
  return !!deck?.some(
    (m) => m.month === month.month && m.events === month.events,
  );
}
