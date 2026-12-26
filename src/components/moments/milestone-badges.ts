import { MILESTONE_RULES, type Milestone } from '../../shared/milestones';
import type { StoryMedia } from '../../shared/listening-stories';
import { number } from '../../api';
import type { Marked } from '../motion/certification';
import { unlockRank } from './unlock-seen';

// The certification helpers live in the motion kit; Moments keeps its imports.
export {
  albumCertification,
  pillText,
  tierOf,
  type Tier,
} from '../motion/certification';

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

export function yearBadges(
  items: Milestone[],
  media: Record<string, StoryMedia>,
): YearBadges {
  const pictured = (item: Milestone) => {
    const key = mediaKey(item);
    return key && media[key]?.image ? 1 : 0;
  };
  const ranked = items.toSorted(
    (a, b) =>
      unlockRank(b) - unlockRank(a) ||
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

const monthDayFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
});

export const monthDay = (day: string) =>
  monthDayFormat.format(new Date(`${day}T00:00:00Z`));

/** How close a Next goal feels, from the share of the way already covered. */
export const goalMood = (share: number) =>
  share >= 0.9
    ? 'So close'
    : share >= 0.75
      ? 'Almost there'
      : share >= 0.5
        ? 'Past halfway'
        : 'Under way';

/**
 * A badge's column: no narrower than 128px, no wider than 168px, 16px apart.
 * A phone too narrow for two of those still gets two, down to 96px each.
 * MilestoneYear hands the result to the stylesheet; only the fallback for
 * browsers without ResizeObserver repeats the 128px in moments.css.
 */
const BADGE_COLUMN = 128;
const BADGE_COLUMN_PHONE = 96;
const BADGE_COLUMN_MAX = 168;
export const BADGE_GAP = 16;

/** How many badge columns fit in a list `width` pixels wide. */
function columnsThatFit(width: number) {
  const fit = Math.floor((width + BADGE_GAP) / (BADGE_COLUMN + BADGE_GAP));
  if (fit >= 2) return fit;
  return width >= 2 * BADGE_COLUMN_PHONE + BADGE_GAP ? 2 : 1;
}

/**
 * The column width for a list `width` pixels wide. It depends on the width
 * alone, never on a year's badge count, so every year's columns line up down
 * the page.
 */
export function badgeTrack(width: number) {
  const fit = columnsThatFit(width);
  return Math.min(BADGE_COLUMN_MAX, (width - (fit - 1) * BADGE_GAP) / fit);
}

/**
 * As many columns as fit, then as few as still give the same number of rows,
 * so a year's badges fill their rows evenly (four and three, not five and two).
 */
export function balancedColumns(count: number, width: number) {
  const rows = Math.ceil(count / columnsThatFit(width));
  return Math.max(1, Math.ceil(count / rows));
}
