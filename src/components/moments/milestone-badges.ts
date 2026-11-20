import { MILESTONE_RULES, type Milestone } from '../../shared/milestones';
import type { StoryMedia } from '../../shared/listening-stories';
import { number } from '../../api';
import type { Tier } from '../motion/Record';

export type { Tier };
type Marked = Pick<Milestone, 'kind' | 'threshold'>;

export function tierOf(item: Marked): Tier {
  if (item.kind === 'listens' || item.kind === 'hours') return 'archive';
  const marks: readonly number[] = MILESTONE_RULES[item.kind];
  if (item.threshold >= marks[2]) return 'gold';
  if (item.threshold >= marks[1]) return 'silver';
  return 'bronze';
}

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

export const spokenAmount = (item: Marked) =>
  item.kind === 'hours'
    ? `${number(item.threshold)} measured hours`
    : `${number(item.threshold)} counted listens`;

export function mediaKey(item: Milestone): string | null {
  if (item.kind === 'artist')
    return item.artist ? `artist:${item.artist.key}` : null;
  if (item.kind === 'hours') return null;
  return item.track ? `track:${item.track.key}` : null;
}

export interface YearBadges {
  headline: Milestone;
  badges: Milestone[];
  songs: Milestone[];
}

function rank(item: Milestone) {
  const tier = tierOf(item);
  if (tier === 'gold') return 5;
  if (item.kind === 'listens') return 4;
  if (tier === 'silver') return 3;
  if (item.kind === 'hours') return 2;
  return 1;
}

export function yearBadges(
  items: Milestone[],
  media: Record<string, StoryMedia>,
): YearBadges {
  const pictured = (item: Milestone) => {
    const key = mediaKey(item);
    return key && media[key]?.image ? 1 : 0;
  };
  const ranked = [...items].sort(
    (a, b) =>
      rank(b) - rank(a) ||
      pictured(b) - pictured(a) ||
      Number(b.kind === 'artist') - Number(a.kind === 'artist') ||
      b.threshold - a.threshold ||
      b.day.localeCompare(a.day),
  );
  const [headline, ...rest] = ranked;
  const isFirstSong = (item: Milestone) =>
    item.kind === 'song' && item.threshold === MILESTONE_RULES.song[0];
  const foldable = rest.filter(isFirstSong);
  const folded = new Set(foldable.length >= 2 ? foldable : []);
  return {
    headline,
    badges: rest.filter((item) => !folded.has(item)),
    songs: items.filter((item) => folded.has(item)),
  };
}

export function yearSummary(items: Milestone[]): string {
  const songItems = items.filter((item) => item.kind === 'song');
  const songs = new Set(songItems.map((item) => item.track?.key)).size;
  const badges = items.length - songItems.length;
  return [
    badges && `${badges} ${badges === 1 ? 'badge' : 'badges'}`,
    songs && `${songs} ${songs === 1 ? 'song' : 'songs'}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

export const monthDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

/** How close a Next goal feels, from the share of the way already covered. */
export const goalMood = (share: number) =>
  share >= 0.9
    ? 'So close'
    : share >= 0.75
      ? 'Almost there'
      : share >= 0.5
        ? 'Past halfway'
        : 'Under way';
