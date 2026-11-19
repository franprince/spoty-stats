import type { Filters } from './types';
import type { StoryMedia } from './listening-stories';

/** The round numbers that count as milestones, and how many are listed. */
export const MILESTONE_RULES = {
  /** Counted listens: these, then every `listensEvery` after the last. */
  listens: [1000, 5000, 10000, 25000, 50000],
  listensEvery: 50000,
  /** Measured hours: these, then every `hoursEvery` after the last. */
  hours: [100, 500, 1000],
  hoursEvery: 1000,
  /** Counted listens of one song or one artist entry. */
  song: [100, 250, 500, 1000],
  artist: [1000, 5000, 10000],
  /** Reached milestones shown before the disclosure, and kept in the answer. */
  shown: 4,
  kept: 100,
  /** Anniversaries: the most-recorded artists considered, and the look-ahead. */
  anniversaryArtists: 50,
  anniversaryMinimumListens: 20,
  anniversaryDays: 30,
} as const;

export type MilestoneKind = 'listens' | 'hours' | 'song' | 'artist';
/** A round number reached in the recorded archive, and the local day it happened. */
export interface Milestone {
  id: string;
  kind: MilestoneKind;
  /** Counted listens, or measured hours when kind is 'hours'. */
  threshold: number;
  day: string; // YYYY-MM-DD, local calendar
  /** The Nth counted listen ('listens') or the song that crossed ('song'). */
  track?: { key: string; name: string; artist: string };
  /** The artist entry that crossed ('artist'). */
  artist?: { key: string; name: string };
}
/** An upcoming anniversary of an artist's first recorded listen. */
export interface Anniversary {
  key: string;
  name: string;
  first_day: string; // first recorded local day
  day: string; // the anniversary's local date
  years: number;
  days_until: number; // 0 means today
  events: number; // counted listens in full history
}
export interface Milestones {
  today: string; // local date the anniversaries are counted from
  content: Filters['content'];
  events: number; // counted listens in full history
  measured_ms: number;
  measured_events: number; // zero means measured time is unknown
  total: number; // every reached milestone, including those not kept
  reached: Milestone[]; // newest first, at most MILESTONE_RULES.kept
  next: {
    listens: { threshold: number; remaining: number };
    /** Null while no listen has a measured duration. */
    hours: { threshold: number; remaining_ms: number } | null;
  };
  upcoming: Anniversary[]; // soonest first
  media: Record<string, StoryMedia>; // 'artist:'|'track:' + key
}
