import type { ContentType } from './types';

export interface InsightEntity {
  key: string;
  name: string;
  artist: string;
  uri: string | null;
  content_type: ContentType;
}
export interface ArtistCount {
  entity: InsightEntity;
  count: number;
}
export interface ListeningInsights {
  totals: {
    events: number;
    unique_tracks: number;
    repeat_events: number;
    single_play_tracks: number;
    known_artist_events: number;
    top_five_artist_events: number;
    measured_events: number;
    average_measured_ms: number | null;
    events_per_active_day: number | null;
    night_events: number;
    first_observed_tracks: number;
    busiest_day: { day: string; count: number } | null;
  };
  heatmap: {
    weekday: number;
    hour: number;
    count: number;
    artists: ArtistCount[];
  }[];
  dayparts: {
    name: string;
    hours: string;
    count: number;
    artists: ArtistCount[];
  }[];
  connections: {
    left: InsightEntity;
    right: InsightEntity;
    count: number;
    days: number;
  }[];
  connected_transitions: number;
  repeat_runs: {
    entity: InsightEntity;
    count: number;
    start: string;
    end: string;
  }[];
  rediscoveries: {
    entity: InsightEntity;
    gap_days: number;
    previous: string;
    returned: string;
  }[];
  months: {
    month: string;
    count: number;
    first_observed_tracks: number;
    first_observed_artists: number;
    leader: ArtistCount | null;
  }[];
  artist_depth: {
    entity: InsightEntity;
    count: number;
    unique_tracks: number;
    active_months: number;
    top_track: InsightEntity;
    top_track_count: number;
  }[];
}
