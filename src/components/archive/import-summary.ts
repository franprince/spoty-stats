import { number } from '../../api';
import type { Milestone } from '../../shared/milestones';
import { tierOf, type Tier } from '../motion/certification';
import { dayName } from '../moments/panel-query';
import {
  planUnlocks,
  readSeen,
  writeFresh,
  writeSeen,
} from '../moments/unlock-seen';
import { plaqueStory } from '../moments/unlock-story';
import type { CoverageSnapshot, FinishedBatch } from './import-tape';

/** A milestone the import unlocked, as the summary lists it. */
export type Unlocked = {
  id: string;
  tier: Tier;
  /** The pill's short number, "10K". */
  pill: string;
  /** Read before the pill's line, "Gold milestone:". */
  spoken: string;
  /** "10,000 counted listens of Pearl Jam". */
  line: string;
};

/** The latest finished import, as the summary keeps it. */
export type StoredSummary = FinishedBatch & {
  /** The archive after the import; null when it could not be read. */
  after?: CoverageSnapshot | null;
  /** What the import unlocked; [] when nothing or when unreadable. */
  unlocked?: Unlocked[];
  /** Milestones seeded silently past the shown ones. */
  quiet?: number;
  dismissed?: boolean;
};

const SUMMARY_KEY = 'spotystats-import-summary';
let inMemory: StoredSummary | null = null;

/** The latest finished import, or null. Never throws. */
export function readSummary(): StoredSummary | null {
  try {
    const raw = localStorage.getItem(SUMMARY_KEY);
    if (raw === null) return inMemory;
    const value = JSON.parse(raw) as StoredSummary;
    return value &&
      typeof value.key === 'string' &&
      typeof value.inserted === 'number' &&
      typeof value.files === 'number'
      ? value
      : null;
  } catch {
    return inMemory;
  }
}

/** Keep the latest finished import. Never throws. */
export function writeSummary(summary: StoredSummary): void {
  try {
    localStorage.setItem(SUMMARY_KEY, JSON.stringify(summary));
    inMemory = null;
  } catch {
    inMemory = summary;
  }
}

/**
 * What an import unlocked, through Milestones' own queue and seen set: a
 * first run shows none and seeds every id; later, at most `QUEUE_MAX` are
 * shown and the rest are seeded silently. The summary owns the celebration,
 * so the shown ones are written as seen too (Milestones never celebrates them
 * again) and as this session's new ones (Milestones marks them New).
 */
export function planImportUnlocks(
  reached: Milestone[],
  content: string,
): { unlocked: Unlocked[]; quiet: number } {
  const { queue, seed } = planUnlocks(reached, readSeen(content));
  writeSeen(content, [...queue.map((item) => item.id), ...seed]);
  if (queue.length)
    writeFresh(
      content,
      queue.map((item) => item.id),
    );
  return {
    unlocked: queue.map((item) => {
      const story = plaqueStory(item, reached);
      return {
        id: item.id,
        tier: tierOf(item),
        pill: story.pill,
        spoken: story.spoken,
        line: [
          story.figure + (story.suffix ?? ''),
          story.unit,
          story.name,
          story.by,
        ]
          .filter(Boolean)
          .join(' '),
      };
    }),
    quiet: queue.length ? seed.length : 0,
  };
}

const plural = (n: number, word: string) =>
  `${number(n)} ${word}${n === 1 ? '' : 's'}`;

/** The time between two days, in years and months, or days under a month. */
function span(from: string, to: string): string {
  const a = new Date(from + 'T00:00:00Z');
  const b = new Date(to + 'T00:00:00Z');
  let months =
    (b.getUTCFullYear() - a.getUTCFullYear()) * 12 +
    (b.getUTCMonth() - a.getUTCMonth());
  if (b.getUTCDate() < a.getUTCDate()) months--;
  if (months < 1) return plural(Math.round((+b - +a) / 864e5), 'day');
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return [years && plural(years, 'year'), rest && plural(rest, 'month')]
    .filter(Boolean)
    .join(' and ');
}

const day = (value: string | null) => value?.slice(0, 10) ?? null;

/** What the import did to the archive's range, in words. */
export function rangeLines(
  before: CoverageSnapshot | null,
  after: CoverageSnapshot,
): string[] {
  const first = day(after.first);
  const last = day(after.last);
  if (!first || !last) return [];
  const lines = [
    `The tape now runs from ${dayName(first)} to ${dayName(last)}.`,
  ];
  if (!before) return lines;
  const was = { first: day(before.first), last: day(before.last) };
  if (!was.first || !was.last)
    return [...lines, 'Your archive was empty before.'];
  const earlier = first < was.first;
  const later = last > was.last;
  if (earlier)
    lines.push(
      `It reaches back ${span(first, was.first)} further than before.`,
    );
  if (later) lines.push(`It runs ${span(was.last, last)} later than before.`);
  if (!earlier && !later)
    lines.push('Everything fell inside the range you already had.');
  return lines;
}

/** A count for a medal's face: "999", "12K", "1.3M". */
export function shortCount(n: number): string {
  if (n >= 1e6) return `${Number((n / 1e6).toFixed(1))}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`;
  return number(n);
}

/** The app's filters over All history, as Milestones plans its unlocks. */
export function allHistoryQuery(query: string): string {
  const params = new URLSearchParams(query);
  params.set('range', 'all');
  params.set('from', '');
  params.set('to', '');
  return params.toString();
}
