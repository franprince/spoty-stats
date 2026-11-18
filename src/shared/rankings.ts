import type { Ranking } from './types';

/** Ranking kinds served by /api/rankings. Append a kind here to add one. */
export const rankingKinds = ['tracks', 'artists', 'albums'] as const;
export type RankingKind = (typeof rankingKinds)[number];
export const isRankingKind = (value: unknown): value is RankingKind =>
  (rankingKinds as readonly unknown[]).includes(value);

/** /api/report lists this many leaders per kind; /api/rankings pages the rest. */
export const reportRankingLimit = 100;
export const rankingPageLimit = 100;
export const rankingSearchLimit = 100;

export interface RankedItem extends Ranking {
  /** 1-based position in the full, unsearched ordering of the selection. */
  rank: number;
}
export interface RankingPage {
  kind: RankingKind;
  /** Entries matching the search, or every ranked entry without one. */
  total: number;
  offset: number;
  limit: number;
  items: RankedItem[];
}
