/** Artwork comes only from the current saved catalog. Null means unavailable. */
export interface StoryMedia {
  image: string | null;
  kind: 'artist' | 'track' | 'album';
  name: string;
  artist?: string;
  artwork_kind: 'artist' | 'album' | null;
}
export interface StoryAlbum {
  key: string;
  name: string;
  artist: string;
  image: string | null;
  events: number;
  measured_ms: number;
}
/** All values describe counted archive observations, never inferred preferences. */
export interface StoryValue {
  key: string;
  name: string;
  events: number;
  measured_ms: number;
  share: number;
  time_share: number;
}
export const storyMetrics = ['share', 'events', 'hours'] as const;
export type StoryMetric = (typeof storyMetrics)[number];
export interface StoryGenreArtist {
  key: string;
  name: string;
  events: number;
  measured_ms: number;
  share: number;
}
export interface StoryMonth {
  albums?: StoryAlbum[];
  leaders?: StoryValue[];
  month: string;
  events: number;
  measured_ms: number;
  measured_events: number;
  active_days: number;
  partial: boolean;
  supported: boolean;
  artists: StoryValue[];
  genres: StoryValue[];
  genre_artists: Record<string, StoryGenreArtist[]>;
  genre_coverage: number;
}
export interface StoryEraMonth {
  month: string;
  events: number;
  measured_ms: number;
  leaders: StoryValue[];
}
export interface ListeningStoriesEras {
  from: string | null;
  to: string | null;
  era_names: EraName[];
  months: StoryEraMonth[];
  turning_points: { month: string }[];
  media: Record<string, StoryMedia>;
}
export interface StoryOriginMonth {
  month: string;
  countries: StoryValue[];
  origin_coverage: number;
}
export interface StoryOriginsData {
  entries: ArtistOrigin[];
  artists: {
    key: string;
    name: string;
    events: number;
    countries: string[];
  }[];
  countries: (StoryValue & { artist_count: number })[];
  unknown_events: number;
}
export interface ListeningStoriesOrigins {
  origins: StoryOriginsData;
  months: StoryOriginMonth[];
}
export interface ListeningStoriesGenreArtists {
  genre: string;
  months: Record<string, StoryGenreArtist[]>;
  media: Record<string, StoryMedia>;
}
export interface ArtistOrigin {
  artist_key: string;
  countries: string[];
  meaning: 'birthplace' | 'formation' | 'origin' | 'associated country';
  source_url: string;
  note: string;
  updated_at: string;
}
export interface OriginArtistSearchItem {
  key: string;
  name: string;
  count: number;
  ms: number;
  rank: number;
  origin?: ArtistOrigin;
}
export interface OriginArtistSearchResponse {
  total: number;
  archive_total: number;
  artists: OriginArtistSearchItem[];
}
export interface StoryCheckpoint {
  months_after: number;
  month: string;
  supported: boolean;
  distance_from_before: number | null;
  distance_from_after: number | null;
}
export interface TurningPoint {
  id: string;
  month: string;
  onset_from: string;
  onset_to: string;
  distance: number;
  kind: 'abrupt' | 'gradual';
  before: StoryValue[];
  after: StoryValue[];
  contributors: {
    key: string;
    name: string;
    before: number;
    after: number;
    change: number;
  }[];
  genre_before: StoryValue[];
  genre_after: StoryValue[];
  genre_distance: number | null;
  interpretation: string;
  checkpoints: StoryCheckpoint[];
  persistence:
    | 'mixed evidence'
    | 'brief phase'
    | 'sustained shift'
    | 'gradual return'
    | 'not enough later history';
  sustained_through: string | null;
}
export interface FavoriteRank extends StoryValue {
  rank: number;
  first_recorded: string;
  active_days: number;
}
export interface FavoriteWindow {
  measured_events: number;
  measured_ms: number;
  from: string;
  to: string;
  events: number;
  active_days: number;
  supported: boolean;
  ranks: FavoriteRank[];
  leaders: string[];
}
export interface FavoriteMoment {
  id: string;
  day: string;
  type:
    | 'new number one'
    | 'instant obsession'
    | 'slow burn'
    | 'comeback favorite'
    | 'rivalry'
    | 'long reign'
    | 'passing phase';
  keys: string[];
  previous_leaders: string[];
  evidence: string;
  follow_up: string;
}
export interface FavoriteTimeline {
  kind: 'artist' | 'track';
  metric: 'events' | 'hours';
  windows: FavoriteWindow[];
  moments: FavoriteMoment[];
}
export interface EraName {
  month: string;
  name: string;
  updated_at: string;
}
/**
 * Favorites, origins, eras and full genre contributors are requested separately
 * so initial Stories, Life chapters and Entity details payloads stay compact.
 */
export interface ListeningStories {
  /** Keys are artist:${canonicalKey}, track:${canonicalKey}, album:${albumDetailKey}. */
  media?: Record<string, StoryMedia>;
  era_names: EraName[];
  revision: string;
  mapping_revision: string;
  from: string | null;
  to: string | null;
  truncated: boolean;
  rules: string[];
  months: StoryMonth[];
  artist_categories: StoryValue[];
  genre_categories: StoryValue[];
  turning_points: TurningPoint[];
}
