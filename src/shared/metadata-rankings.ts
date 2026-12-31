import type { MetadataRankingKind } from './rankings';

/** Leading artists or albums listed when a genre or decade is expanded. */
export const metadataLeaderLimit = 10;

/**
 * How much of a selection's counted music listens the saved catalog describes.
 * `music_events` is the denominator of every share in these rankings.
 */
export interface MetadataCoverage {
  /** Counted music listens of the selection, with or without metadata. */
  music_events: number;
  /** Listens with a known genre or release year; fractional for genres. */
  known_events: number;
  /** The rest: reported as Unknown, never spread over a genre or decade. */
  unknown_events: number;
  /** Measured time of all counted music listens, and of the Unknown part. */
  measured_ms: number;
  unknown_measured_ms: number;
}

/** An artist of a genre or an album of a decade, with its part of the bucket. */
export interface MetadataLeader {
  key: string;
  name: string;
  artist: string;
  count: number;
  measured_ms: number;
  /** False when no record of the selection names it, so no details exist. */
  detail: boolean;
}

interface MetadataRankedItem {
  /** 1-based position in the full, unsearched ordering of the selection. */
  rank: number;
  key: string;
  name: string;
  count: number;
  measured_ms: number;
  measured_events: number;
  /** Track length of unmeasured listens: an estimate, never measured time. */
  estimated_ms: number;
  estimated_events: number;
  /** count ÷ coverage.music_events. */
  share: number;
}
export interface GenreRankedItem extends MetadataRankedItem {
  artist_count: number;
  artists: MetadataLeader[];
}
export interface DecadeRankedItem extends MetadataRankedItem {
  /** Distinct albums named by the records or by the saved track. */
  album_count: number;
  /** Listens of the decade that identify an album. */
  album_events: number;
  albums: MetadataLeader[];
  years: { year: number; count: number; measured_ms: number }[];
}

interface MetadataPage {
  /** Entries matching the search, or every ranked entry without one. */
  total: number;
  offset: number;
  limit: number;
  coverage: MetadataCoverage;
  /** Resolved local calendar bounds of the selection. */
  period?: { from: string | null; to: string | null };
}
export interface GenreRankingPage extends MetadataPage {
  kind: 'genres';
  items: GenreRankedItem[];
}
export interface DecadeRankingPage extends MetadataPage {
  kind: 'decades';
  items: DecadeRankedItem[];
}
export type MetadataRankingPage = GenreRankingPage | DecadeRankingPage;

/** The counting rules, shown with the lists so the figures can be checked. */
export const metadataRankingRules: Record<MetadataRankingKind, string[]> = {
  genres: [
    'Genres are the tags saved in your catalog for the artists of each counted music listen. They are never guessed from a name.',
    'One listen always counts as one. It is split equally among its credited catalog artists, and each artist’s part equally among that artist’s genres, so genre listens can be fractions and an artist with three genres adds a third of each listen to each. This is the same rule as Explore → Stories.',
    'An artist without a saved profile or without genres keeps its part as Unknown. Unknown is reported on its own and never added to a genre.',
    'Share is a genre’s listens divided by all counted music listens of the selection, Unknown included.',
  ],
  decades: [
    'A listen is dated by the release date saved in your catalog for the track that was played. That date wins; the saved album matched by the record’s album name is used only when the track has no date.',
    'Only the year is used, so a date saved with year, month or day precision counts the same: 1999 is in the 1990s, 2000 in the 2000s.',
    'The date is the one the catalog holds for that edition. A remaster, reissue or compilation counts under its own release year; original release years are not guessed.',
    'Listens without a saved release date are Unknown: reported on their own and never added to a decade. Share is a decade’s listens divided by all counted music listens of the selection, Unknown included.',
  ],
};
