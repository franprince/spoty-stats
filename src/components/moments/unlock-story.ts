import { MILESTONE_RULES, type Milestone } from '../../shared/milestones';
import { number } from '../../api';
import { pillText, tierOf, type Tier } from '../motion/certification';
import { dayName } from './panel-query';

/** What the plaque says about a milestone. Names are plain strings. */
export type Story = {
  figure: string;
  suffix?: string;
  unit: string;
  name?: string;
  by?: string;
  line: string;
  more?: string;
  /** The sentence "Copy text" copies. */
  plain: string;
  /** Read before the figure, as "Gold milestone:". */
  spoken: string;
  pill: string;
};

const TIER: Record<Tier, string> = {
  gold: 'Gold',
  silver: 'Silver',
  bronze: 'Bronze',
  archive: 'Archive',
};
const ORDINALS = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
];
/** "first" to "tenth" in words, then "11th", "12th", "21st"… */
function ordinal(n: number) {
  if (n <= ORDINALS.length) return ORDINALS[n - 1];
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
}
const monthYearFormat = new Intl.DateTimeFormat('en', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const utc = (day: string) => new Date(day + 'T00:00:00Z');
const monthYear = (day: string) => monthYearFormat.format(utc(day));
const daysBetween = (from: string, to: string) => {
  const days = Math.round((utc(to).getTime() - utc(from).getTime()) / 864e5);
  return `${number(days)} ${days === 1 ? 'day' : 'days'}`;
};

/** The artist entry or the track a mark belongs to. */
const ownerKey = (item: Milestone) =>
  item.kind === 'artist' ? item.artist?.key : item.track?.key;
const ownerName = (item: Milestone) =>
  (item.kind === 'artist' ? item.artist?.name : item.track?.name) ?? '';

/**
 * The marks of the same kind and number reached before this one, oldest
 * first. `reached` is newest first, so on the same day a later place in it
 * came earlier.
 */
function earlierPeers(item: Milestone, reached: Milestone[]) {
  const at = reached.findIndex((other) => other.id === item.id);
  return reached
    .filter(
      (other, index) =>
        other.id !== item.id &&
        other.kind === item.kind &&
        other.threshold === item.threshold &&
        (other.day < item.day || (other.day === item.day && index > at)),
    )
    .reverse()
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** The highest lower mark of the same kind, and of the same owner if any. */
function previous(item: Milestone, reached: Milestone[], sameOwner: boolean) {
  return reached
    .filter(
      (other) =>
        other.kind === item.kind &&
        other.threshold < item.threshold &&
        (!sameOwner || ownerKey(other) === ownerKey(item)),
    )
    .sort((a, b) => b.threshold - a.threshold)[0];
}

/** "The second artist to get here, after A in Jan 2021." and the like. */
function place(item: Milestone, reached: Milestone[], noun: string) {
  const before = earlierPeers(item, reached);
  const n = before.length + 1;
  if (n === 1) return `The first ${noun} to get here.`;
  if (before.length <= 2) {
    const after = before
      .map((other) => `${ownerName(other)} in ${monthYear(other.day)}`)
      .join(' and ');
    return `The ${ordinal(n)} ${noun} to get here, after ${after}.`;
  }
  return `The ${ordinal(n)} ${noun} in your archive to reach ${number(item.threshold)}.`;
}

/**
 * What the unlock plaque says, as mockup 07's `story()`, from the reached
 * list only. Song marks beyond the newest `MILESTONE_RULES.kept` are left out
 * of the answer, so a song's place is only told while none may be missing.
 */
export function plaqueStory(item: Milestone, reached: Milestone[]): Story {
  const figure = number(item.threshold);
  const day = dayName(item.day);
  const common = {
    figure,
    spoken: `${TIER[tierOf(item)]} milestone:`,
    pill: pillText(item),
  };
  const took = (prev: Milestone | undefined, unit = '') =>
    prev && {
      more: `${number(prev.threshold)} to ${figure}${unit} took ${daysBetween(prev.day, item.day)}.`,
    };

  if (item.kind === 'artist') {
    const name = ownerName(item);
    return {
      ...common,
      unit: 'counted listens of',
      name,
      line: `Reached on ${day}. ${place(item, reached, 'artist')}`,
      ...took(previous(item, reached, true)),
      plain: `${name} reached ${figure} counted listens on ${day}.`,
    };
  }
  if (item.kind === 'song') {
    const name = ownerName(item);
    const artist = item.track?.artist ?? '';
    const songs = reached.filter((other) => other.kind === 'song').length;
    const complete = songs < MILESTONE_RULES.kept;
    return {
      ...common,
      unit: 'counted listens of',
      name,
      by: `by ${artist}`,
      line: complete
        ? `Reached on ${day}. ${place(item, reached, 'song')}`
        : `Reached on ${day}.`,
      ...took(previous(item, reached, true)),
      plain: `${name} by ${artist} reached ${figure} counted listens on ${day}.`,
    };
  }
  if (item.kind === 'listens') {
    const name = ownerName(item);
    const artist = item.track?.artist ?? '';
    const prev = previous(item, reached, false);
    return {
      ...common,
      suffix: 'th',
      unit: 'counted listen',
      name,
      by: `by ${artist}`,
      line: `Played on ${day}.`,
      ...(prev && {
        more: `${daysBetween(prev.day, item.day)} after the ${number(prev.threshold)}th, ${ownerName(prev)} by ${prev.track?.artist ?? ''}.`,
      }),
      plain: `My ${figure}th counted listen was ${name} by ${artist}, on ${day}.`,
    };
  }
  return {
    ...common,
    unit: 'measured hours of music',
    line: `Reached on ${day}. About ${number(Math.round(item.threshold / 24))} days of nonstop music.`,
    ...took(previous(item, reached, false), ' hours'),
    plain: `I reached ${figure} measured hours of music on ${day}.`,
  };
}
