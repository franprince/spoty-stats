import type { CatalogItem } from './types';

export interface LifeChapter {
  id: string;
  title: string;
  note: string;
  from_day: string;
  to_day: string;
  created_at: string;
  updated_at: string;
}

export interface EraSummary {
  from: string;
  to: string;
  events: number;
  measured_ms: number;
  measured_events: number;
  active_days: number;
  relationship: {
    earlier_artists: number;
    later_artists: number;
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
    catalog?: CatalogItem | null;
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
  catalog?: CatalogItem | null;
}

export interface JourneyChoice {
  key: string;
  name: string;
  events: number;
  music_artist: boolean;
  catalog?: CatalogItem | null;
}

export interface Journey {
  key: string;
  name: string;
  first_day: string;
  last_day: string;
  events: number;
  measured_ms: number;
  music_artist: boolean;
  catalog?: CatalogItem | null;
  months: { month: string; events: number }[];
  returns: { day: string; days_away: number }[];
}

export interface ContextBucket {
  name: string;
  count: number;
}
export interface ContextField {
  supplied: number;
  values: ContextBucket[];
}
