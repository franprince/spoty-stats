import type { CatalogListItem, Source } from './types';
import type { InsightEntity } from './insights';

export interface LifeChapter {
  id: string;
  title: string;
  note: string;
  from_day: string;
  to_day: string;
  created_at: string;
  updated_at: string;
}

export interface ComparePeriods {
  earlier_from: string;
  earlier_to: string;
  later_from: string;
  later_to: string;
}

export interface EraSummary {
  from: string;
  to: string;
  events: number;
  measured_ms: number;
  measured_events: number;
  active_days: number;
  relationship: {
    shared_artists: number;
    new_artists: number;
    past_artists: number;
    overlap_percent: number;
  };
  earlier: {
    from: string;
    to: string;
    events: number;
    measured_ms: number;
    measured_events: number;
    active_days: number;
  };
  later: {
    from: string;
    to: string;
    events: number;
    measured_ms: number;
    measured_events: number;
    active_days: number;
  };
  leaders: {
    key: string;
    name: string;
    earlier: number;
    later: number;
    change: number;
    earlier_rank: number | null;
    later_rank: number | null;
    music_artist: boolean;
    catalog?: CatalogListItem | null;
  }[];
}

export interface RediscoveryItem {
  key: string;
  title: string;
  artist: string;
  artist_key: string;
  uri: string | null;
  plays: number;
  last_day: string;
  days_away: number;
  catalog?: CatalogListItem | null;
}

export interface JourneyChoice {
  key: string;
  name: string;
  events: number;
  music_artist: boolean;
  catalog?: CatalogListItem | null;
}

export interface Journey {
  key: string;
  name: string;
  first_day: string;
  last_day: string;
  events: number;
  measured_ms: number;
  music_artist: boolean;
  catalog?: CatalogListItem | null;
  months: { month: string; events: number }[];
  returns: { day: string; days_away: number }[];
}

export interface ContextBucket {
  name: string;
  count: number;
}
export interface ContextRawValue {
  name: string;
  label: string;
  count: number;
}
export interface ContextRawOverflow {
  values: number;
  events: number;
}
export interface ContextField {
  supplied: number;
  values: ContextBucket[];
  raw?: ContextRawValue[];
  raw_more?: ContextRawOverflow;
}

export interface SessionOpener {
  entity: InsightEntity;
  count: number;
}
export interface EstimatedSession {
  /** Derived start of the first event, or its recorded timestamp. */
  start: string;
  start_derived: boolean;
  /** Local calendar day the session started. */
  day: string;
  events: number;
  /** Sum of source-supplied listening time; null when no event supplied any. */
  measured_ms: number | null;
  measured_events: number;
  artists: SessionOpener[];
}
export interface SessionSummary {
  gap_minutes: number;
  events: number;
  sessions: number;
  measured_sessions: number;
  median_measured_ms: number | null;
  average_measured_ms: number | null;
  median_events: number | null;
  average_events: number | null;
  lengths: { label: string; count: number }[];
  start_hours: number[];
  longest: EstimatedSession[];
  openers: {
    minimum_events: number;
    minimum_sessions: number;
    /** Sessions with enough events and a determinable first event. */
    eligible_sessions: number;
    /** Sessions with enough events whose earliest timestamp is shared. */
    undetermined_sessions: number;
    artists: SessionOpener[];
    tracks: SessionOpener[];
  };
}
export interface AlbumRunAlbum {
  /** Entity-details album identity: one credited artist and album name. */
  key: string;
  name: string;
  /** Credited artist text; `artist_name` and `artist_key` reflect artist grouping. */
  artist: string;
  artist_name: string;
  artist_key: string;
  runs: number;
  /** Different track identities in this album's longest run. */
  longest_run_tracks: number;
  /** Local day the latest run started. */
  last_day: string;
  catalog?: CatalogListItem | null;
  album_artwork?: import('./types').AlbumArtwork | null;
}
export interface AlbumRunSummary {
  minimum_tracks: number;
  /** Counted music events, and those with a recorded album name. */
  music_events: number;
  album_events: number;
  runs: number;
  albums: number;
  top: AlbumRunAlbum[];
  years: { year: string; runs: number; album_events: number }[];
}
export interface ExploreSessions {
  /** The local days the filters resolved to; null ends for All history. */
  period?: { from: string | null; to: string | null };
  sessions: SessionSummary;
  album_runs: AlbumRunSummary;
}

export type CoverageDayRecord = {
  day: string;
  total: number;
  sources: Record<Source, number>;
};

export type CoverageGap = {
  from: string;
  to: string;
  days: number;
};

export type CoverageYearSummary = {
  year: number;
  onTape: number;
  recorded: number;
  records: number;
  monthOnTape: number[];
  monthRecorded: number[];
  gapCount: number;
  longestGap: CoverageGap | null;
};

export type YearCoverage = {
  year: number;
  days: CoverageDayRecord[];
  first: string | null;
  last: string | null;
};

export type ArchiveCoverage = {
  first: string | null;
  last: string | null;
  years: Record<string, CoverageDayRecord[]>;
};

export type CompactArchiveCoverage = {
  first: string | null;
  last: string | null;
  year: number | null;
  days: CoverageDayRecord[];
  yearSummaries: CoverageYearSummary[];
};
