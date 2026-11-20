import type { StoryMedia, StoryValue } from '../../../shared/listening-stories';

/**
 * The Discography's records, pressed from the app's own eras (P4-R1):
 *
 * - every life chapter is a record with its own days;
 * - the months no chapter covers are cut at Listening stories' turning
 *   points, the months Stories offers "Name this era" on, and each piece is
 *   titled by its era name, else by the artist with the most listens in it.
 *
 * Artists arrive grouped by the server, so nothing here aliases a name.
 */

export type RecordFormat = 'single' | 'ep' | 'lp' | 'double' | 'box';

export interface ShelfChapter {
  id: string;
  title: string;
  note: string;
  from_day: string;
  to_day: string;
}
export interface PressedMonth {
  month: string;
  events: number;
  measured_ms: number;
  /** The month's top artist; null for a silent month. */
  leader: StoryValue | null;
}
export interface PressedRecord {
  /** `chapter:<id>` or `era:<first month>`. */
  id: string;
  source: 'chapter' | 'era';
  chapter: ShelfChapter | null;
  /** Catalogue number by shelf order, from '01'. */
  cat: string;
  title: string;
  /** The title is the owner's: a chapter title or an era name. */
  named: boolean;
  /** YYYY-MM, clipped to the selection. */
  first: string;
  last: string;
  /** Every month from `first` to `last`, one groove each. */
  months: PressedMonth[];
  /** The artist with the most listens across the record. */
  leader: { key: string; name: string } | null;
  /** Months whose top artist is `leader`. */
  led: number;
  /** The leader's listens across the record, from the months' leaders. */
  leaderEvents: number;
  events: number;
  measured_ms: number;
  format: RecordFormat;
  /** Other months' top artists, credited as features. */
  guests: { key: string; name: string; months: string[] }[];
}
export interface MonthInput {
  month: string;
  events: number;
  measured_ms: number;
  leaders?: readonly StoryValue[];
}
export interface StoriesInput {
  /** The selection's first and last counted days. */
  from: string | null;
  to: string | null;
  months: MonthInput[];
  turns: string[];
  names: Record<string, string>;
  media: Record<string, StoryMedia>;
}

const MONTH = /^\d{4}-\d{2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Single 1–2 months, EP 3–5, LP 6–23, double LP 24–35, box set 36 or more. */
export const formatOf = (months: number): RecordFormat =>
  months <= 2
    ? 'single'
    : months <= 5
      ? 'ep'
      : months <= 23
        ? 'lp'
        : months <= 35
          ? 'double'
          : 'box';

/** A spine's thickness in shelf units: longer eras, thicker spines (P4-R3). */
export const spineUnits = (months: number) => Math.min(16, 3 + 0.36 * months);

export const nextMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
/** Every month from `first` to `last`, inclusive. */
export function monthsBetween(first: string, last: string): string[] {
  const out: string[] = [];
  for (let m = first; m <= last && out.length < 1200; m = nextMonth(m))
    out.push(m);
  return out;
}
export const lastDayOf = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** The days a record lasts: a chapter's own, else its whole months. */
export function recordDays(record: PressedRecord): {
  from: string;
  to: string;
} {
  return record.chapter
    ? { from: record.chapter.from_day, to: record.chapter.to_day }
    : { from: `${record.first}-01`, to: lastDayOf(record.last) };
}

function press(
  id: string,
  source: PressedRecord['source'],
  chapter: ShelfChapter | null,
  list: string[],
  byMonth: Map<string, MonthInput>,
  title: string | null,
): Omit<PressedRecord, 'cat'> {
  const months: PressedMonth[] = list.map((month) => {
    const data = byMonth.get(month);
    const events = data?.events ?? 0;
    return {
      month,
      events,
      measured_ms: data?.measured_ms ?? 0,
      leader: events > 0 ? (data?.leaders?.[0] ?? null) : null,
    };
  });
  // The record's leader: the most listens summed over its months' leaders.
  const totals = new Map<string, { name: string; events: number }>();
  for (const month of list)
    for (const value of byMonth.get(month)?.leaders ?? []) {
      const total = totals.get(value.key);
      if (total) total.events += value.events;
      else totals.set(value.key, { name: value.name, events: value.events });
    }
  const top = [...totals].sort(
    ([a, x], [b, y]) => y.events - x.events || (a < b ? -1 : a > b ? 1 : 0),
  )[0];
  const leader = top ? { key: top[0], name: top[1].name } : null;
  const guests: PressedRecord['guests'] = [];
  for (const month of months) {
    if (!month.leader || month.leader.key === leader?.key) continue;
    const guest = guests.find((g) => g.key === month.leader!.key);
    if (guest) guest.months.push(month.month);
    else
      guests.push({
        key: month.leader.key,
        name: month.leader.name,
        months: [month.month],
      });
  }
  return {
    id,
    source,
    chapter,
    title: title ?? leader?.name ?? 'Untitled',
    named: title !== null,
    first: list[0],
    last: list[list.length - 1],
    months,
    leader,
    led: months.filter((m) => m.leader && m.leader.key === leader?.key).length,
    leaderEvents: top ? top[1].events : 0,
    events: months.reduce((sum, m) => sum + m.events, 0),
    measured_ms: months.reduce((sum, m) => sum + m.measured_ms, 0),
    format: formatOf(list.length),
    guests,
  };
}

export function pressRecords({
  months,
  turns,
  names,
  chapters,
}: {
  months: readonly MonthInput[];
  turns: readonly string[];
  names: Readonly<Record<string, string>>;
  chapters: readonly ShelfChapter[];
}): { records: PressedRecord[]; outside: ShelfChapter[] } {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const order = months.map((m) => m.month).sort();
  const from = order[0];
  const to = order[order.length - 1];
  const records: Omit<PressedRecord, 'cat'>[] = [];
  const outside: ShelfChapter[] = [];
  const covered = new Set<string>();
  // A chapter covers a month when any of its days falls in it; with no
  // months to read, it shelves from its own days.
  for (const chapter of chapters) {
    let first = chapter.from_day.slice(0, 7);
    let last = chapter.to_day.slice(0, 7);
    if (from) {
      if (first < from) first = from;
      if (last > to) last = to;
    }
    if (first > last) {
      outside.push(chapter);
      continue;
    }
    const list = monthsBetween(first, last);
    for (const month of list) covered.add(month);
    records.push(
      press(
        `chapter:${chapter.id}`,
        'chapter',
        chapter,
        list,
        byMonth,
        chapter.title,
      ),
    );
  }
  // Observed eras: cut at turning points, then split around chapters.
  const cuts = new Set(turns);
  const eras: string[][] = [];
  for (const month of order)
    if (!eras.length || cuts.has(month)) eras.push([month]);
    else eras[eras.length - 1].push(month);
  for (const era of eras) {
    let piece: string[] = [];
    const flush = () => {
      // The first name saved on one of the piece's months, so a name on a
      // month that is no boundary in this selection still titles its era,
      // and a chapter splitting an era leaves the name on one piece only.
      const name = piece.map((m) => names[m]).find(Boolean) ?? null;
      if (piece.length)
        records.push(
          press(`era:${piece[0]}`, 'era', null, piece, byMonth, name),
        );
      piece = [];
    };
    for (const month of era) {
      if (covered.has(month)) flush();
      else piece.push(month);
    }
    flush();
  }
  const rank = (r: Omit<PressedRecord, 'cat'>) =>
    `${r.first}|${r.source === 'chapter' ? 0 : 1}|${r.chapter?.from_day ?? ''}|${r.id}`;
  records.sort((a, b) => (rank(a) < rank(b) ? -1 : rank(a) > rank(b) ? 1 : 0));
  return {
    records: records.map((record, index) => ({
      ...record,
      cat: String(index + 1).padStart(2, '0'),
    })),
    outside,
  };
}

/** `/api/chapters`, keeping each note. Anything malformed is left out. */
export function readChapters(body: unknown): ShelfChapter[] {
  const list = (body as { chapters?: unknown } | null | undefined)?.chapters;
  if (!Array.isArray(list)) return [];
  return (list as Partial<ShelfChapter>[])
    .filter(
      (item) =>
        !!item &&
        typeof item.id === 'string' &&
        typeof item.title === 'string' &&
        !!item.title.trim() &&
        typeof item.from_day === 'string' &&
        DAY.test(item.from_day) &&
        typeof item.to_day === 'string' &&
        DAY.test(item.to_day) &&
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

/**
 * `/api/listening-stories`: its months, turning points, era names and media.
 * Null when the body is not a stories response.
 */
export function readStories(body: unknown): StoriesInput | null {
  const data = body as
    | {
        from?: unknown;
        to?: unknown;
        months?: unknown;
        turning_points?: unknown;
        era_names?: unknown;
        media?: unknown;
      }
    | null
    | undefined;
  if (!data || !Array.isArray(data.months)) return null;
  const months = (data.months as Partial<MonthInput>[]).filter(
    (m): m is MonthInput =>
      !!m &&
      typeof m.month === 'string' &&
      MONTH.test(m.month) &&
      typeof m.events === 'number' &&
      typeof m.measured_ms === 'number',
  );
  const turns = Array.isArray(data.turning_points)
    ? (data.turning_points as { month?: unknown }[])
        .map((t) => t?.month)
        .filter((m): m is string => typeof m === 'string' && MONTH.test(m))
    : [];
  const names: Record<string, string> = {};
  if (Array.isArray(data.era_names))
    for (const item of data.era_names as { month?: unknown; name?: unknown }[])
      if (
        item &&
        typeof item.month === 'string' &&
        MONTH.test(item.month) &&
        typeof item.name === 'string' &&
        item.name.trim()
      )
        names[item.month] = item.name.trim();
  const media =
    data.media && typeof data.media === 'object'
      ? (data.media as Record<string, StoryMedia>)
      : {};
  const day = (value: unknown) =>
    typeof value === 'string' && DAY.test(value.slice(0, 10))
      ? value.slice(0, 10)
      : null;
  return {
    from: day(data.from),
    to: day(data.to),
    months,
    turns,
    names,
    media,
  };
}
