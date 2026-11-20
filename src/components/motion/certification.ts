import { MILESTONE_RULES, type Milestone } from '../../shared/milestones';
import { number } from '../../api';

/** A certification tier: three artist marks, and the archive's own colour. */
export type Tier = 'bronze' | 'silver' | 'gold' | 'archive';

/** A mark: what was counted, and the number it reached. */
export type Marked = Pick<Milestone, 'kind' | 'threshold'>;

/** The tier of a mark: listens and hours are the archive's; artist and song
 * marks rise from bronze to gold with their rule's three thresholds. */
export function tierOf(item: Marked): Tier {
  if (item.kind === 'listens' || item.kind === 'hours') return 'archive';
  const marks: readonly number[] = MILESTONE_RULES[item.kind];
  if (item.threshold >= marks[2]) return 'gold';
  if (item.threshold >= marks[1]) return 'silver';
  return 'bronze';
}

/** A mark's short, visual number for a pill: "25K", "500" or "1,000 h". */
export function pillText(item: Marked): string {
  const { kind, threshold } = item;
  if (kind === 'hours') return `${number(threshold)} h`;
  if (threshold >= 1000 && threshold % 1000 === 0)
    return `${threshold / 1000}K`;
  return number(threshold);
}

/**
 * An album's certification: the highest artist mark its counted listens
 * reached (1,000, 5,000 or 10,000), the next one, and the share of the way
 * from the one to the other (1 past the last mark).
 */
export function albumCertification(events: number): {
  tier: Tier | null;
  mark: number | null;
  next: number | null;
  progress: number;
} {
  const marks: readonly number[] = MILESTONE_RULES.artist;
  const mark = marks.filter((value) => events >= value).at(-1) ?? null;
  const next = marks.find((value) => events < value) ?? null;
  const from = mark ?? 0;
  return {
    tier: mark === null ? null : tierOf({ kind: 'artist', threshold: mark }),
    mark,
    next,
    progress: next === null ? 1 : (events - from) / (next - from),
  };
}
