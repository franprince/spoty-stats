import type { Ranking } from './types';

/** Ranking kinds served by /api/rankings. Append a kind here to add one. */
export const rankingKinds = [
  'tracks',
  'artists',
  'albums',
  'genres',
  'decades',
] as const;
export type RankingKind = (typeof rankingKinds)[number];
export const isRankingKind = (value: unknown): value is RankingKind =>
  (rankingKinds as readonly unknown[]).includes(value);
/**
 * Kinds counted from saved catalog metadata rather than from the records
 * alone. They change with the catalog revision, so they are never part of the
 * ranked selection that only the archive revision invalidates, nor of the
 * report. Their pages are described in ./metadata-rankings.
 */
export const metadataRankingKinds = ['genres', 'decades'] as const;
export type MetadataRankingKind = (typeof metadataRankingKinds)[number];
export const isMetadataRankingKind = (
  value: unknown,
): value is MetadataRankingKind =>
  (metadataRankingKinds as readonly unknown[]).includes(value);
/** Kinds ranked from the records themselves: tracks, artists and albums. */
export type EntityRankingKind = Exclude<RankingKind, MetadataRankingKind>;

/** Ranking orders served by /api/rankings. */
export const rankingSorts = ['events', 'measured_time'] as const;
export type RankingSort = (typeof rankingSorts)[number];
export const isRankingSort = (value: unknown): value is RankingSort =>
  (rankingSorts as readonly unknown[]).includes(value);

/** /api/report lists this many leaders per kind; /api/rankings pages the rest. */
export const reportRankingLimit = 100;
export const rankingPageLimit = 100;
export const rankingSearchLimit = 100;

export interface RankedItem extends Ranking {
  /** 1-based position in the full, unsearched ordering of the selection. */
  rank: number;
  /** Artist ranking key for track and album entries, giving one artist identity everywhere. */
  artist_key?: string;
}
export interface RankingSelectionSummary {
  events: number;
  measured_ms: number;
}
export interface RankingPage {
  kind: RankingKind;
  /** Entries matching the search, or every ranked entry without one. */
  total: number;
  offset: number;
  limit: number;
  items: RankedItem[];
  /** Resolved local calendar bounds of the selection. */
  period?: { from: string | null; to: string | null };
  /** Counted events and measured time across the selection. */
  selection?: RankingSelectionSummary;
}
